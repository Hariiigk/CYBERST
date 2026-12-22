"""Cyber Stealth — FastAPI application entry point.

Run with:  uvicorn main:app --host 127.0.0.1 --port 8000
"""
from __future__ import annotations

import hmac
import ipaddress
import re
from contextlib import asynccontextmanager
from datetime import timedelta

from fastapi import Depends, FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse, JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from pydantic import BaseModel, Field
from sqlalchemy import delete, distinct, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from config import BASE_DIR, HIGH_RISK_SCORE, MAP_API_KEY, RATE_WINDOW_SECONDS, log
from database import SessionLocal, get_db, get_settings, init_db
from models import ActiveSession, BlockedIP, IPLog, User, utcnow
from security import (
    ADMIN_GATE_MAX_FAILURES,
    GATE_COOKIE,
    GATE_MAX_AGE,
    SESSION_COOKIE,
    SESSION_MAX_AGE,
    InvalidSimulatedIP,
    admin_gate_limiter,
    auth_limiter,
    cookie_kwargs,
    gate_is_open,
    get_client_ip,
    hash_password,
    make_gate_token,
    make_session_token,
    read_session,
    read_session_token,
    resolve_effective_ip_async,
    verify_admin_passkey,
    verify_password,
)
from threat_intel import IPIntel, generate_threat_verdict, lookup_ip, lookup_ip_geo


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    log.info("Cyber Stealth ready.")
    yield


app = FastAPI(title="Cyber Stealth", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
app.mount("/static", StaticFiles(directory=BASE_DIR / "static"), name="static")
templates = Jinja2Templates(directory=BASE_DIR / "templates")

# Routes that stay reachable while the site is locked down (admin recovery path).
LOCKDOWN_EXEMPT_PREFIXES = (
    "/admin",
    "/api/admin",
    "/api/verify-passkey",
    "/api/logout",
    "/api/ext/logout",
    "/static",
    "/healthz",
    "/favicon.ico",
)


# --------------------------------------------------------------------------- #
# Middleware
# --------------------------------------------------------------------------- #
@app.middleware("http")
async def lockdown_and_headers(request: Request, call_next):
    path = request.url.path
    if not path.startswith(LOCKDOWN_EXEMPT_PREFIXES):
        with SessionLocal() as db:
            locked = get_settings(db).site_lockdown
        if locked:
            if path.startswith("/api/"):
                response = JSONResponse(
                    {"detail": "Security lockdown active. Access temporarily suspended.", "lockdown": True},
                    status_code=403,
                )
            else:
                response = templates.TemplateResponse(request, "lockdown.html", {}, status_code=403)
            _apply_security_headers(response, path)
            return response

    response = await call_next(request)
    _apply_security_headers(response, path)
    return response


def _apply_security_headers(response, path: str) -> None:
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "no-referrer")
    if not path.startswith("/static"):
        response.headers.setdefault("Cache-Control", "no-store")


app.add_middleware(
    CORSMiddleware,
    allow_origin_regex=r"^(chrome-extension://.*|https?://(localhost|127\.0\.0\.1)(:\d+)?)$",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# --------------------------------------------------------------------------- #
# Schemas
# --------------------------------------------------------------------------- #
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


class LoginIn(BaseModel):
    email: str = Field(min_length=1, max_length=255)
    password: str = Field(min_length=1, max_length=128)
    simulated_ip: str | None = Field(default=None, max_length=64)


class RegisterIn(BaseModel):
    full_name: str = Field(min_length=2, max_length=120)
    email: str = Field(min_length=3, max_length=255)
    password: str = Field(min_length=8, max_length=72)
    simulated_ip: str | None = Field(default=None, max_length=64)


class PasskeyIn(BaseModel):
    passkey: str = Field(min_length=1, max_length=256)


class AdminLoginIn(BaseModel):
    email: str = Field(min_length=1, max_length=255)
    passcode: str = Field(min_length=1, max_length=128)


class SettingsIn(BaseModel):
    max_attempts_per_minute: int = Field(ge=1, le=1000)


class IPActionIn(BaseModel):
    ip_address: str = Field(min_length=2, max_length=64)
    reason: str | None = Field(default=None, max_length=300)
    passkey: str | None = Field(default=None, max_length=256)


class BlockUserGateIn(BaseModel):
    email: str = Field(min_length=1, max_length=255)
    passcode: str = Field(min_length=1, max_length=64)


class LoginHistoryIn(BaseModel):
    email: str | None = Field(default=None, max_length=255)


BLOCK_USER_PASSCODE = "102938"


# --------------------------------------------------------------------------- #
# Helpers
# --------------------------------------------------------------------------- #
def add_log(db: Session, intel: IPIntel, email: str | None, event: str, verdict: str | None = None) -> IPLog:
    entry = IPLog(
        user_email=email,
        ip_address=intel.ip_address,
        country=intel.country_code,
        isp=intel.isp,
        usage_type=intel.usage_type,
        abuse_score=intel.abuse_confidence_score,
        is_tor=intel.is_tor,
        total_reports=intel.total_reports,
        ai_verdict=verdict,
        event_type=event,
    )
    db.add(entry)
    return entry


async def verdict_if_high_risk(intel: IPIntel, context: str) -> str | None:
    if intel.abuse_confidence_score >= HIGH_RISK_SCORE:
        return await generate_threat_verdict(intel, context)
    return None


def upsert_block(db: Session, ip: str, reason: str, attempts: int, verdict: str | None) -> BlockedIP:
    row = db.scalar(select(BlockedIP).where(BlockedIP.ip_address == ip))
    if row is None:
        row = BlockedIP(ip_address=ip, reason=reason, attempts_count=attempts, ai_verdict=verdict, is_active=True)
        db.add(row)
    else:
        row.reason = reason
        row.attempts_count = max(row.attempts_count, 0) + attempts
        row.ai_verdict = verdict or row.ai_verdict
        row.blocked_at = utcnow()
        row.is_active = True
    return row


def commit_safely(db: Session) -> None:
    try:
        db.commit()
    except IntegrityError:  # concurrent upsert of the same blocked IP
        db.rollback()
        log.info("Concurrent write resolved by rollback.")


def intel_public(intel: IPIntel) -> dict:
    return {
        "ip_address": intel.ip_address,
        "country": intel.country_code,
        "isp": intel.isp,
        "usage_type": intel.usage_type,
        "is_tor": intel.is_tor,
        "total_reports": intel.total_reports,
        "abuse_score": intel.abuse_confidence_score,
        "source": intel.source,
    }


async def guard_auth_attempt(request: Request, db: Session, simulated_ip: str | None, email: str | None):
    """Shared pre-flight for customer login/registration.

    Returns (ip, intel) on pass, or a JSONResponse to short-circuit.
    """
    try:
        ip = await resolve_effective_ip_async(request, simulated_ip)
    except InvalidSimulatedIP as exc:
        return JSONResponse({"detail": str(exc)}, status_code=400)

    settings = get_settings(db)

    blocked = db.scalar(select(BlockedIP).where(BlockedIP.ip_address == ip, BlockedIP.is_active.is_(True)))
    if blocked is not None:
        blocked.attempts_count += 1
        intel = await lookup_ip(ip)
        add_log(db, intel, email, "BLOCKED_ATTEMPT", verdict=blocked.ai_verdict)
        commit_safely(db)
        return JSONResponse(
            {"detail": "Access from your IP address has been blocked by security policy.", "blocked": True},
            status_code=403,
        )

    attempts = auth_limiter.hit(ip)
    limit = settings.max_attempts_per_minute
    if attempts > limit:
        intel = await lookup_ip(ip)
        context = (
            f"{attempts} authentication attempts within {RATE_WINDOW_SECONDS}s from one IP "
            f"(limit {limit}/min) — automatic block and full site lockdown triggered"
        )
        verdict = await generate_threat_verdict(intel, context)
        upsert_block(db, ip, f"Auto-block: {attempts} attempts in {RATE_WINDOW_SECONDS}s (limit {limit})", attempts, verdict)
        settings.site_lockdown = True
        add_log(db, intel, email, "BLOCKED_ATTEMPT", verdict=verdict)
        revoke_sessions_for_ip(db, ip, extra_email=email)
        commit_safely(db)
        log.warning("Auto-blocked %s after %d attempts; site lockdown engaged.", ip, attempts)
        return JSONResponse(
            {"detail": "Security lockdown triggered. Access suspended.", "lockdown": True},
            status_code=403,
        )

    return ip, await lookup_ip(ip)


def record_active_session(db: Session, token: str, email: str, ip: str, role: str) -> None:
    existing = db.scalar(select(ActiveSession).where(ActiveSession.token == token))
    if existing is not None:
        existing.ip_address = ip
        existing.created_at = utcnow()
    else:
        db.add(ActiveSession(token=token, user_email=email, ip_address=ip, role=role))


def revoke_session_token(db: Session, token: str | None) -> None:
    if not token:
        return
    _revoked_ext_tokens.add(token)
    db.execute(delete(ActiveSession).where(ActiveSession.token == token))


def revoke_sessions_for_ip(db: Session, ip: str, extra_email: str | None = None) -> int:
    """Delete all active customer sessions for `ip` or any customer recently seen on `ip`."""
    emails_on_ip = set(
        db.scalars(
            select(IPLog.user_email)
            .distinct()
            .where(IPLog.ip_address == ip, IPLog.user_email.is_not(None))
        ).all()
    )
    if extra_email:
        emails_on_ip.add(extra_email.strip().lower())

    cond = ActiveSession.ip_address == ip
    if emails_on_ip:
        cond = or_(cond, ActiveSession.user_email.in_(emails_on_ip))

    sessions = db.scalars(
        select(ActiveSession).where(ActiveSession.role == "customer", cond)
    ).all()
    for s in sessions:
        _revoked_ext_tokens.add(s.token)
        db.delete(s)
    return len(sessions)


def set_session_cookie(response, email: str, role: str, token: str | None = None) -> str:
    tok = token or make_session_token(email, role)
    response.set_cookie(SESSION_COOKIE, tok, **cookie_kwargs(SESSION_MAX_AGE))
    return tok


def require_admin(request: Request, db: Session = Depends(get_db)) -> User:
    session = read_session(request)
    if not session or session.get("role") != "admin":
        raise HTTPException(status_code=401, detail="Admin authentication required.")
    user = db.scalar(select(User).where(User.email == session["email"]))
    if user is None or user.role != "admin":
        raise HTTPException(status_code=401, detail="Admin authentication required.")
    return user


def iso(dt) -> str | None:
    return dt.isoformat() + "Z" if dt else None


# --------------------------------------------------------------------------- #
# Pages
# --------------------------------------------------------------------------- #
@app.get("/", response_class=HTMLResponse)
async def index(request: Request, db: Session = Depends(get_db)):
    user = None
    clear_cookie = False
    raw_token = request.cookies.get(SESSION_COOKIE)
    session = read_session_token(raw_token)
    if session and session.get("role") == "customer":
        active = db.scalar(select(ActiveSession).where(ActiveSession.token == raw_token))
        effective_ip = await resolve_effective_ip_async(request, None)
        ip_blocked = (
            db.scalar(
                select(BlockedIP.id).where(
                    BlockedIP.ip_address == effective_ip, BlockedIP.is_active.is_(True)
                )
            )
            is not None
        )
        if active is not None and not ip_blocked:
            user = db.scalar(select(User).where(User.email == session["email"]))
        else:
            clear_cookie = True
    response = templates.TemplateResponse(request, "index.html", {"user": user})
    if clear_cookie:
        response.delete_cookie(SESSION_COOKIE, path="/")
    return response


@app.get("/admin", response_class=HTMLResponse)
async def admin_page(request: Request, db: Session = Depends(get_db)):
    try:
        admin = require_admin(request, db)
    except HTTPException:
        return RedirectResponse("/?admin=1", status_code=303)
    return templates.TemplateResponse(request, "admin.html", {"admin": admin, "map_api_key": MAP_API_KEY})


@app.get("/healthz")
async def healthz():
    return {"status": "ok"}


@app.get("/api/my-ip")
async def my_ip(request: Request):
    ip = await resolve_effective_ip_async(request, None)
    intel = await lookup_ip(ip)
    return {"ip_address": ip, "intel": intel_public(intel)}


# --------------------------------------------------------------------------- #
# Customer auth
# --------------------------------------------------------------------------- #
@app.post("/api/register")
async def register(payload: RegisterIn, request: Request, db: Session = Depends(get_db)):
    email = payload.email.strip().lower()
    guard = await guard_auth_attempt(request, db, payload.simulated_ip, email)
    if isinstance(guard, JSONResponse):
        return guard
    _ip, intel = guard

    if not EMAIL_RE.match(email):
        return JSONResponse({"detail": "Please enter a valid email address."}, status_code=422)
    if db.scalar(select(User.id).where(User.email == email)) is not None:
        return JSONResponse({"detail": "An account with this email already exists."}, status_code=409)

    try:
        pw_hash = await run_in_threadpool(hash_password, payload.password)
    except ValueError as exc:
        return JSONResponse({"detail": str(exc)}, status_code=422)

    db.add(User(full_name=payload.full_name.strip(), email=email, password_hash=pw_hash, role="customer"))
    verdict = await verdict_if_high_risk(intel, f"New customer registration for {email}")
    add_log(db, intel, email, "REGISTER", verdict)
    token = make_session_token(email, "customer")
    record_active_session(db, token, email, _ip, "customer")
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        return JSONResponse({"detail": "An account with this email already exists."}, status_code=409)

    response = JSONResponse({"ok": True, "message": "Account created.", "token": token, "intel": intel_public(intel)})
    response.set_cookie(SESSION_COOKIE, token, **cookie_kwargs(SESSION_MAX_AGE))
    return response


@app.post("/api/login")
async def login(payload: LoginIn, request: Request, db: Session = Depends(get_db)):
    email = payload.email.strip().lower()
    guard = await guard_auth_attempt(request, db, payload.simulated_ip, email)
    if isinstance(guard, JSONResponse):
        return guard
    _ip, intel = guard

    user = db.scalar(select(User).where(User.email == email))
    # Admin accounts can only sign in through the hidden passkey gate.
    candidate_hash = user.password_hash if user and user.role == "customer" else None
    ok = await run_in_threadpool(verify_password, payload.password, candidate_hash)

    event = "LOGIN_SUCCESS" if ok else "LOGIN_FAILED"
    verdict = await verdict_if_high_risk(intel, f"Customer {event} for {email}")
    add_log(db, intel, email, event, verdict)
    if not ok:
        db.commit()
        return JSONResponse({"detail": "Invalid email or password."}, status_code=401)

    token = make_session_token(email, "customer")
    record_active_session(db, token, email, _ip, "customer")
    db.commit()
    response = JSONResponse(
        {"ok": True, "user": {"full_name": user.full_name, "email": user.email}, "token": token, "intel": intel_public(intel)}
    )
    response.set_cookie(SESSION_COOKIE, token, **cookie_kwargs(SESSION_MAX_AGE))
    return response


@app.post("/api/logout")
async def logout(request: Request, db: Session = Depends(get_db)):
    raw_token = _extract_ext_token(request)
    if raw_token:
        revoke_session_token(db, raw_token)
        db.commit()
    response = JSONResponse({"ok": True})
    response.delete_cookie(SESSION_COOKIE, path="/")
    response.delete_cookie(GATE_COOKIE, path="/")
    return response


@app.post("/api/customer/block-self")
async def customer_block_self(request: Request, db: Session = Depends(get_db)):
    session = read_session(request)
    if not session or session.get("role") != "customer":
        return JSONResponse({"detail": "Customer authentication required."}, status_code=401)
    email = session["email"]
    ip = await resolve_effective_ip_async(request, None)
    intel = await lookup_ip(ip)
    verdict = await verdict_if_high_risk(intel, f"Self-block triggered by customer {email}")
    upsert_block(db, ip, f"Blocked from client menu by {email}", 1, verdict)
    add_log(db, intel, email, "BLOCKED_ATTEMPT", verdict=verdict)
    revoke_sessions_for_ip(db, ip, extra_email=email)
    commit_safely(db)

    response = JSONResponse({"ok": True, "ip_address": ip, "blocked": True})
    response.delete_cookie(SESSION_COOKIE, path="/")
    return response


async def _verify_block_user_gate(
    payload: BlockUserGateIn, request: Request, db: Session
) -> tuple[User, str] | JSONResponse:
    if not hmac.compare_digest(payload.passcode.strip(), BLOCK_USER_PASSCODE):
        return JSONResponse({"detail": "Invalid secret passcode."}, status_code=401)
    email = payload.email.strip().lower()
    user = db.scalar(select(User).where(User.email == email, User.role == "customer"))
    if user is None:
        return JSONResponse({"detail": "Customer account not found."}, status_code=404)
    last_ip = db.scalar(
        select(IPLog.ip_address)
        .where(IPLog.user_email == email)
        .order_by(IPLog.timestamp.desc(), IPLog.id.desc())
        .limit(1)
    )
    target_ip = last_ip or await resolve_effective_ip_async(request, None)
    return user, target_ip


@app.post("/api/block-user/lookup")
async def block_user_lookup(
    payload: BlockUserGateIn, request: Request, db: Session = Depends(get_db)
):
    verified = await _verify_block_user_gate(payload, request, db)
    if isinstance(verified, JSONResponse):
        return verified
    user, target_ip = verified
    intel = await lookup_ip(target_ip)
    blocked_row = db.scalar(
        select(BlockedIP).where(BlockedIP.ip_address == target_ip, BlockedIP.is_active.is_(True))
    )
    return {
        "ok": True,
        "user": {"full_name": user.full_name, "email": user.email},
        "ip_address": target_ip,
        "is_blocked": blocked_row is not None,
        "intel": intel_public(intel),
    }


@app.post("/api/block-user/block")
async def block_user_execute(
    payload: BlockUserGateIn, request: Request, db: Session = Depends(get_db)
):
    verified = await _verify_block_user_gate(payload, request, db)
    if isinstance(verified, JSONResponse):
        return verified
    user, target_ip = verified
    intel = await lookup_ip(target_ip)
    verdict = await verdict_if_high_risk(intel, f"Blocked via Block User gate for {user.email}")
    upsert_block(db, target_ip, f"Blocked via Block User gate ({user.email})", 1, verdict)
    add_log(db, intel, user.email, "BLOCKED_ATTEMPT", verdict=verdict)
    revoke_sessions_for_ip(db, target_ip, extra_email=user.email)
    commit_safely(db)

    response = JSONResponse({"ok": True, "ip_address": target_ip, "is_blocked": True})
    response.delete_cookie(SESSION_COOKIE, path="/")
    return response


@app.post("/api/login-history")
async def customer_login_history(
    payload: LoginHistoryIn, request: Request, db: Session = Depends(get_db)
):
    session = read_session(request)
    email = (payload.email or "").strip().lower()
    if not email and session and session.get("role") == "customer":
        email = session["email"]
    if not email:
        return JSONResponse({"detail": "Please enter your email address."}, status_code=422)

    user = db.scalar(select(User).where(User.email == email, User.role == "customer"))
    if user is None:
        return JSONResponse({"detail": "Customer account not found."}, status_code=404)

    rows = db.scalars(
        select(IPLog)
        .where(IPLog.user_email == email)
        .order_by(IPLog.timestamp.desc(), IPLog.id.desc())
        .limit(3)
    ).all()
    return {
        "ok": True,
        "email": email,
        "history": [
            {
                "id": r.id,
                "timestamp": iso(r.timestamp),
                "ip_address": r.ip_address,
                "country": r.country,
                "isp": r.isp,
                "event_type": r.event_type,
            }
            for r in rows
        ],
    }


# --------------------------------------------------------------------------- #
# Hidden admin gate
# --------------------------------------------------------------------------- #
@app.post("/api/verify-passkey")
async def verify_passkey(payload: PasskeyIn, request: Request):
    real_ip = get_client_ip(request)
    if admin_gate_limiter.count(real_ip) >= ADMIN_GATE_MAX_FAILURES:
        return JSONResponse({"detail": "Too many attempts. Try again in a minute."}, status_code=429)
    if not verify_admin_passkey(payload.passkey):
        admin_gate_limiter.hit(real_ip)
        return JSONResponse({"detail": "Invalid passkey."}, status_code=401)
    response = JSONResponse({"ok": True})
    response.set_cookie(GATE_COOKIE, make_gate_token(real_ip), **cookie_kwargs(GATE_MAX_AGE))
    return response


@app.post("/api/admin/login")
async def admin_login(payload: AdminLoginIn, request: Request, db: Session = Depends(get_db)):
    real_ip = get_client_ip(request)
    if admin_gate_limiter.count(real_ip) >= ADMIN_GATE_MAX_FAILURES:
        return JSONResponse({"detail": "Too many attempts. Try again in a minute."}, status_code=429)
    if not gate_is_open(request):
        return JSONResponse({"detail": "Passkey verification required."}, status_code=403)

    email = payload.email.strip().lower()
    user = db.scalar(select(User).where(User.email == email))
    candidate_hash = user.password_hash if user and user.role == "admin" else None
    ok = await run_in_threadpool(verify_password, payload.passcode, candidate_hash)

    effective_ip = await resolve_effective_ip_async(request, None)
    intel = await lookup_ip(effective_ip)
    add_log(db, intel, email, "LOGIN_SUCCESS" if ok else "LOGIN_FAILED")
    db.commit()

    if not ok:
        admin_gate_limiter.hit(real_ip)
        return JSONResponse({"detail": "Invalid admin credentials."}, status_code=401)

    response = JSONResponse({"ok": True, "redirect": "/admin"})
    set_session_cookie(response, email, "admin")
    response.delete_cookie(GATE_COOKIE, path="/")
    return response


# --------------------------------------------------------------------------- #
# Admin API
# --------------------------------------------------------------------------- #
@app.get("/api/admin/stats")
async def admin_stats(_admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    settings = get_settings(db)
    since = utcnow() - timedelta(hours=1)
    active_blocks = db.scalars(
        select(BlockedIP).where(BlockedIP.is_active.is_(True)).order_by(BlockedIP.blocked_at.desc())
    ).all()
    return {
        "site_lockdown": settings.site_lockdown,
        "max_attempts_per_minute": settings.max_attempts_per_minute,
        "total_tracked_ips": db.scalar(select(func.count(distinct(IPLog.ip_address)))) or 0,
        "failed_last_hour": db.scalar(
            select(func.count(IPLog.id)).where(IPLog.event_type == "LOGIN_FAILED", IPLog.timestamp >= since)
        ) or 0,
        "active_blocked_ips": len(active_blocks),
        "active_blocks": [
            {
                "ip_address": b.ip_address,
                "reason": b.reason,
                "attempts_count": b.attempts_count,
                "ai_verdict": b.ai_verdict,
                "blocked_at": iso(b.blocked_at),
            }
            for b in active_blocks[:5]
        ],
    }


@app.get("/api/admin/logs")
async def admin_logs(
    q: str | None = Query(default=None, max_length=120),
    limit: int = Query(default=300, ge=1, le=1000),
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    stmt = select(IPLog).order_by(IPLog.timestamp.desc(), IPLog.id.desc()).limit(limit)
    if q:
        like = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                IPLog.user_email.ilike(like),
                IPLog.ip_address.ilike(like),
                IPLog.country.ilike(like),
                IPLog.isp.ilike(like),
                IPLog.event_type.ilike(like),
                IPLog.ai_verdict.ilike(like),
            )
        )
    rows = db.scalars(stmt).all()
    blocked = set(db.scalars(select(BlockedIP.ip_address).where(BlockedIP.is_active.is_(True))).all())
    return {
        "logs": [
            {
                "id": r.id,
                "timestamp": iso(r.timestamp),
                "user_email": r.user_email,
                "ip_address": r.ip_address,
                "country": r.country,
                "isp": r.isp,
                "usage_type": r.usage_type,
                "abuse_score": r.abuse_score,
                "is_tor": r.is_tor,
                "total_reports": r.total_reports,
                "ai_verdict": r.ai_verdict,
                "event_type": r.event_type,
                "is_blocked": r.ip_address in blocked,
            }
            for r in rows
        ]
    }


@app.post("/api/admin/settings")
async def admin_update_settings(payload: SettingsIn, _admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    settings = get_settings(db)
    settings.max_attempts_per_minute = payload.max_attempts_per_minute
    db.commit()
    return {"ok": True, "max_attempts_per_minute": settings.max_attempts_per_minute}


@app.post("/api/admin/restore")
async def admin_restore(_admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    settings = get_settings(db)
    settings.site_lockdown = False
    released = 0
    for row in db.scalars(select(BlockedIP).where(BlockedIP.is_active.is_(True))).all():
        row.is_active = False
        released += 1
    db.commit()
    auth_limiter.reset()
    log.info("Admin restored site access; %d IP block(s) released.", released)
    return {"ok": True, "site_lockdown": False, "released": released}


@app.post("/api/admin/block")
async def admin_block(payload: IPActionIn, _admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    if payload.passkey is not None and not verify_admin_passkey(payload.passkey):
        return JSONResponse({"detail": "Invalid admin password."}, status_code=403)
    ip = payload.ip_address.strip()
    intel = await lookup_ip(ip)
    verdict = await verdict_if_high_risk(intel, "IP manually blocked by SOC administrator")
    upsert_block(db, ip, payload.reason or "Manual block by administrator", 0, verdict)
    revoked = revoke_sessions_for_ip(db, ip)
    commit_safely(db)
    return {"ok": True, "ip_address": ip, "is_active": True, "revoked_sessions": revoked}


@app.post("/api/admin/unblock")
async def admin_unblock(payload: IPActionIn, _admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    ip = payload.ip_address.strip()
    row = db.scalar(select(BlockedIP).where(BlockedIP.ip_address == ip))
    if row is None or not row.is_active:
        return JSONResponse({"detail": "IP is not currently blocked."}, status_code=404)
    row.is_active = False
    db.commit()
    auth_limiter.reset(ip)
    return {"ok": True, "ip_address": ip, "is_active": False}


@app.get("/api/admin/ip-inspect")
async def admin_ip_inspect(
    request: Request,
    ip: str | None = Query(default=None, max_length=64),
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    target = (ip or "").strip()
    if not target:
        latest = db.scalar(select(IPLog.ip_address).order_by(IPLog.timestamp.desc(), IPLog.id.desc()).limit(1))
        target = latest or await resolve_effective_ip_async(request, None)
    try:
        target = str(ipaddress.ip_address(target))
    except ValueError:
        return JSONResponse({"detail": f"'{target}' is not a valid IPv4/IPv6 address."}, status_code=400)

    geo = await lookup_ip_geo(target)
    intel = await lookup_ip(target)
    blocked_row = db.scalar(select(BlockedIP).where(BlockedIP.ip_address == target, BlockedIP.is_active.is_(True)))

    geo["isp"] = geo["isp"] or intel.isp
    geo["services"] = intel.usage_type
    geo["country"] = geo["country"] or intel.country_code
    geo["abuse_score"] = intel.abuse_confidence_score
    geo["total_reports"] = intel.total_reports
    geo["is_tor"] = intel.is_tor
    geo["is_blocked"] = blocked_row is not None
    return geo


@app.post("/api/admin/blacklist-check")
async def admin_blacklist_check(
    payload: IPActionIn,
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    raw_ip = payload.ip_address.strip()
    try:
        ip = str(ipaddress.ip_address(raw_ip))
    except ValueError:
        return JSONResponse({"detail": f"'{raw_ip}' is not a valid IPv4/IPv6 address."}, status_code=400)

    intel = await lookup_ip(ip)
    blocked_row = db.scalar(select(BlockedIP).where(BlockedIP.ip_address == ip, BlockedIP.is_active.is_(True)))
    local_blocked = blocked_row is not None
    abuse_listed = intel.abuse_confidence_score >= HIGH_RISK_SCORE or intel.is_tor
    is_blacklisted = local_blocked or abuse_listed

    risk_level = (
        "CRITICAL"
        if intel.abuse_confidence_score >= 80 or (local_blocked and intel.abuse_confidence_score >= 50)
        else "BLACKLISTED"
        if is_blacklisted
        else "SUSPICIOUS"
        if intel.total_reports > 0 or intel.abuse_confidence_score > 0
        else "CLEAN"
    )
    verdict = await verdict_if_high_risk(intel, f"Admin blacklist check for {ip}")
    return {
        "ip_address": ip,
        "is_blacklisted": is_blacklisted,
        "local_blocked": local_blocked,
        "local_reason": blocked_row.reason if blocked_row else None,
        "abuse_listed": abuse_listed,
        "risk_level": risk_level,
        "abuse_score": intel.abuse_confidence_score,
        "total_reports": intel.total_reports,
        "is_tor": intel.is_tor,
        "source": intel.source,
        "ai_verdict": verdict,
    }


# --------------------------------------------------------------------------- #
# Manifest V3 Gatekeeper Extension API
# --------------------------------------------------------------------------- #
_revoked_ext_tokens: set[str] = set()


class ExtLoginIn(BaseModel):
    email: str = Field(min_length=1, max_length=255)
    password: str = Field(min_length=1, max_length=128)
    target_url: str | None = Field(default=None, max_length=2048)
    simulated_ip: str | None = Field(default=None, max_length=64)


def _extract_ext_token(request: Request, token_q: str | None = None) -> str | None:
    auth = request.headers.get("authorization", "").strip()
    if auth.lower().startswith("bearer "):
        return auth[7:].strip() or None
    if token_q:
        return token_q.strip() or None
    return request.cookies.get(SESSION_COOKIE)


@app.post("/api/ext/login")
async def ext_login(payload: ExtLoginIn, request: Request, db: Session = Depends(get_db)):
    email = payload.email.strip().lower()
    guard = await guard_auth_attempt(request, db, payload.simulated_ip, email)
    if isinstance(guard, JSONResponse):
        return guard
    _ip, intel = guard

    user = db.scalar(select(User).where(User.email == email))
    candidate_hash = user.password_hash if user and user.role == "customer" else None
    ok = await run_in_threadpool(verify_password, payload.password, candidate_hash)

    event = "LOGIN_SUCCESS" if ok else "LOGIN_FAILED"
    target_note = f" -> {payload.target_url}" if payload.target_url else ""
    verdict = await verdict_if_high_risk(intel, f"Extension {event} for {email}{target_note}")
    add_log(db, intel, email, event, verdict)
    if not ok:
        db.commit()
        return JSONResponse({"authenticated": False, "detail": "Invalid email or password."}, status_code=401)

    token = make_session_token(email, user.role)
    record_active_session(db, token, email, _ip, user.role)
    db.commit()
    response = JSONResponse(
        {
            "authenticated": True,
            "username": user.full_name,
            "email": user.email,
            "token": token,
            "intel": intel_public(intel),
        }
    )
    set_session_cookie(response, email, "customer", token=token)
    return response


@app.get("/api/session-status")
async def session_status(
    request: Request,
    token: str | None = Query(default=None, max_length=1024),
    db: Session = Depends(get_db),
):
    if get_settings(db).site_lockdown:
        response = JSONResponse(
            {"status": "lockdown", "authenticated": False, "lockdown": True, "detail": "Security lockdown active."},
            status_code=403,
        )
        response.delete_cookie(SESSION_COOKIE, path="/")
        return response

    effective_ip = await resolve_effective_ip_async(request, None)
    blocked = db.scalar(select(BlockedIP).where(BlockedIP.ip_address == effective_ip, BlockedIP.is_active.is_(True)))
    if blocked is not None:
        response = JSONResponse(
            {"status": "blocked", "authenticated": False, "blocked": True, "detail": "Your IP address has been blocked."},
            status_code=403,
        )
        response.delete_cookie(SESSION_COOKIE, path="/")
        return response

    raw_token = _extract_ext_token(request, token)
    if not raw_token or raw_token in _revoked_ext_tokens:
        response = JSONResponse(
            {"status": "revoked" if raw_token else "unauthenticated", "authenticated": False, "detail": "Session revoked or expired."},
            status_code=401,
        )
        response.delete_cookie(SESSION_COOKIE, path="/")
        return response

    session = read_session_token(raw_token)
    if not session:
        response = JSONResponse(
            {"status": "revoked", "authenticated": False, "detail": "Invalid or expired session."},
            status_code=401,
        )
        response.delete_cookie(SESSION_COOKIE, path="/")
        return response

    active = db.scalar(select(ActiveSession).where(ActiveSession.token == raw_token))
    if active is None:
        response = JSONResponse(
            {"status": "blocked", "authenticated": False, "detail": "Session has been revoked."},
            status_code=401,
        )
        response.delete_cookie(SESSION_COOKIE, path="/")
        return response

    return {
        "status": "ok",
        "authenticated": True,
        "email": session["email"],
        "role": session["role"],
    }


@app.get("/api/ext/verify")
async def ext_verify(
    request: Request,
    token: str | None = Query(default=None, max_length=1024),
    db: Session = Depends(get_db),
):
    if get_settings(db).site_lockdown:
        return JSONResponse({"valid": False, "status": "lockdown", "lockdown": True, "detail": "Security lockdown active."}, status_code=403)

    raw_token = _extract_ext_token(request, token)
    if not raw_token or raw_token in _revoked_ext_tokens:
        return JSONResponse({"valid": False, "status": "revoked", "authenticated": False, "detail": "Invalid or expired session."}, status_code=401)

    session = read_session_token(raw_token)
    if not session or session.get("role") != "customer":
        return JSONResponse({"valid": False, "status": "revoked", "authenticated": False, "detail": "Invalid or expired session."}, status_code=401)

    active = db.scalar(select(ActiveSession).where(ActiveSession.token == raw_token))
    if active is None:
        return JSONResponse({"valid": False, "status": "blocked", "authenticated": False, "detail": "Session revoked."}, status_code=401)

    user = db.scalar(select(User).where(User.email == session["email"], User.role == "customer"))
    if user is None:
        return JSONResponse({"valid": False, "status": "revoked", "authenticated": False, "detail": "Account not found."}, status_code=401)

    effective_ip = await resolve_effective_ip_async(request, None)
    blocked = db.scalar(select(BlockedIP).where(BlockedIP.ip_address == effective_ip, BlockedIP.is_active.is_(True)))
    if blocked is not None:
        return JSONResponse({"valid": False, "status": "blocked", "blocked": True, "detail": "IP address is blocked."}, status_code=403)

    return {
        "valid": True,
        "status": "ok",
        "authenticated": True,
        "username": user.full_name,
        "email": user.email,
        "lockdown": False,
    }


@app.post("/api/ext/logout")
async def ext_logout(
    request: Request,
    token: str | None = Query(default=None, max_length=1024),
    db: Session = Depends(get_db),
):
    raw_token = _extract_ext_token(request, token)
    if raw_token:
        revoke_session_token(db, raw_token)
        db.commit()
    response = JSONResponse({"ok": True, "authenticated": False})
    response.delete_cookie(SESSION_COOKIE, path="/")
    return response
