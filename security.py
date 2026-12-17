"""Password hashing, signed cookies, client-IP extraction and rate limiting."""
from __future__ import annotations

import hmac
import ipaddress
import threading
import time
from collections import deque

import bcrypt
from fastapi import Request
from itsdangerous import BadSignature, SignatureExpired, URLSafeTimedSerializer

from config import ADMIN_PASSKEY, COOKIE_SECURE, DEFAULT_LOCAL_SIM_IP, RATE_WINDOW_SECONDS, SECRET_KEY

# --------------------------------------------------------------------------- #
# Passwords
# --------------------------------------------------------------------------- #
_BCRYPT_MAX_BYTES = 72
_DUMMY_HASH = bcrypt.hashpw(b"cyber-stealth-timing-guard", bcrypt.gensalt()).decode()


def hash_password(password: str) -> str:
    raw = password.encode("utf-8")
    if len(raw) > _BCRYPT_MAX_BYTES:
        raise ValueError("Password exceeds 72 bytes.")
    return bcrypt.hashpw(raw, bcrypt.gensalt(rounds=12)).decode("utf-8")


def verify_password(password: str, password_hash: str | None) -> bool:
    """Constant-ish time verification; runs a dummy check when user is unknown."""
    raw = password.encode("utf-8")[:_BCRYPT_MAX_BYTES]
    target = (password_hash or _DUMMY_HASH).encode("utf-8")
    try:
        ok = bcrypt.checkpw(raw, target)
    except ValueError:
        return False
    return ok and password_hash is not None


def verify_admin_passkey(candidate: str) -> bool:
    if not ADMIN_PASSKEY:
        return False
    return hmac.compare_digest(candidate.encode("utf-8"), ADMIN_PASSKEY.encode("utf-8"))


# --------------------------------------------------------------------------- #
# Signed cookies
# --------------------------------------------------------------------------- #
SESSION_COOKIE = "cs_session"
GATE_COOKIE = "cs_gate"
SESSION_MAX_AGE = 8 * 3600
GATE_MAX_AGE = 10 * 60

_session_signer = URLSafeTimedSerializer(SECRET_KEY, salt="cyber-stealth.session")
_gate_signer = URLSafeTimedSerializer(SECRET_KEY, salt="cyber-stealth.admin-gate")


def cookie_kwargs(max_age: int) -> dict:
    return {
        "max_age": max_age,
        "httponly": True,
        "secure": COOKIE_SECURE,
        "samesite": "strict",
        "path": "/",
    }


def make_session_token(email: str, role: str) -> str:
    return _session_signer.dumps({"email": email, "role": role})


def read_session_token(token: str | None) -> dict | None:
    if not token:
        return None
    try:
        data = _session_signer.loads(token, max_age=SESSION_MAX_AGE)
    except (BadSignature, SignatureExpired):
        return None
    if not isinstance(data, dict) or "email" not in data or "role" not in data:
        return None
    return data


def read_session(request: Request) -> dict | None:
    return read_session_token(request.cookies.get(SESSION_COOKIE))


def make_gate_token(client_ip: str) -> str:
    return _gate_signer.dumps({"gate": "ok", "ip": client_ip})


def gate_is_open(request: Request) -> bool:
    token = request.cookies.get(GATE_COOKIE)
    if not token:
        return False
    try:
        data = _gate_signer.loads(token, max_age=GATE_MAX_AGE)
    except (BadSignature, SignatureExpired):
        return False
    return isinstance(data, dict) and data.get("gate") == "ok" and data.get("ip") == get_client_ip(request)


# --------------------------------------------------------------------------- #
# Client IP
# --------------------------------------------------------------------------- #
def get_client_ip(request: Request) -> str:
    """`X-Forwarded-For` (left-most hop) -> `X-Real-IP` -> socket peer."""
    xff = request.headers.get("x-forwarded-for", "")
    if xff:
        first = xff.split(",")[0].strip()
        if _valid_ip(first):
            return first
    xri = request.headers.get("x-real-ip", "").strip()
    if xri and _valid_ip(xri):
        return xri
    return request.client.host if request.client else "0.0.0.0"


def _valid_ip(value: str) -> bool:
    try:
        ipaddress.ip_address(value)
        return True
    except ValueError:
        return False


def is_local_ip(value: str) -> bool:
    """True only for loopback callers (127.0.0.0/8, ::1) — i.e. local dev/testing."""
    try:
        ip = ipaddress.ip_address(value)
    except ValueError:
        return value in {"localhost", "testclient"}
    return ip.is_loopback


class InvalidSimulatedIP(ValueError):
    pass


def resolve_effective_ip(request: Request, simulated: str | None) -> str:
    """Real client IP, or — only for loopback callers — a simulated public IP.

    Remote callers can never override their IP via the simulation field.
    """
    real = get_client_ip(request)
    if not is_local_ip(real):
        return real
    sim = (simulated or "").strip()
    if not sim:
        return DEFAULT_LOCAL_SIM_IP
    if not _valid_ip(sim):
        raise InvalidSimulatedIP(f"'{sim}' is not a valid IPv4/IPv6 address.")
    return str(ipaddress.ip_address(sim))


async def resolve_effective_ip_async(request: Request, simulated: str | None) -> str:
    """Async version that auto-detects the machine's real public IP on localhost."""
    from threat_intel import detect_public_ip

    real = get_client_ip(request)
    if not is_local_ip(real):
        return real
    sim = (simulated or "").strip()
    if sim:
        if not _valid_ip(sim):
            raise InvalidSimulatedIP(f"'{sim}' is not a valid IPv4/IPv6 address.")
        return str(ipaddress.ip_address(sim))
    detected = await detect_public_ip()
    return detected or DEFAULT_LOCAL_SIM_IP


# --------------------------------------------------------------------------- #
# Sliding-window rate limiter (per process, thread-safe)
# --------------------------------------------------------------------------- #
class SlidingWindowLimiter:
    def __init__(self, window_seconds: int = RATE_WINDOW_SECONDS) -> None:
        self.window = window_seconds
        self._hits: dict[str, deque[float]] = {}
        self._lock = threading.Lock()

    def _prune(self, q: deque[float], now: float) -> None:
        cutoff = now - self.window
        while q and q[0] <= cutoff:
            q.popleft()

    def hit(self, key: str) -> int:
        """Record an attempt and return the count inside the current window."""
        now = time.monotonic()
        with self._lock:
            q = self._hits.setdefault(key, deque())
            self._prune(q, now)
            q.append(now)
            return len(q)

    def count(self, key: str) -> int:
        now = time.monotonic()
        with self._lock:
            q = self._hits.get(key)
            if not q:
                return 0
            self._prune(q, now)
            return len(q)

    def reset(self, key: str | None = None) -> None:
        with self._lock:
            if key is None:
                self._hits.clear()
            else:
                self._hits.pop(key, None)


auth_limiter = SlidingWindowLimiter()        # customer login / registration
admin_gate_limiter = SlidingWindowLimiter()  # passkey + admin login failures
ADMIN_GATE_MAX_FAILURES = 5
