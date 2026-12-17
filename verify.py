"""End-to-end verification for Cyber Stealth.

Starts a real uvicorn server against `cyber_stealth.db`, exercises the auth,
admin-gate, logging and lockdown flows over HTTP, inspects the SQLite file,
then stops the server and (by default) removes the test data it created.

Usage:  python verify.py [--keep] [--port 8765]
"""
from __future__ import annotations

import argparse
import os
import sqlite3
import subprocess
import sys
import time
from pathlib import Path

import bcrypt
import httpx
from dotenv import dotenv_values

BASE = Path(__file__).resolve().parent
DB = BASE / "cyber_stealth.db"
ENV = dotenv_values(BASE / ".env")
PASSKEY = (ENV.get("ADMIN_PASSKEY") or "").strip()

results: list[tuple[bool, str]] = []


def check(cond: bool, label: str, detail: str = "") -> bool:
    results.append((bool(cond), label))
    mark = "PASS" if cond else "FAIL"
    print(f"  [{mark}] {label}" + (f"  -> {detail}" if detail and not cond else ""))
    return bool(cond)


def q(sql: str, params: tuple = ()) -> list[tuple]:
    with sqlite3.connect(DB) as conn:
        return conn.execute(sql, params).fetchall()


def max_log_id() -> int:
    if not DB.exists():
        return 0
    try:
        return q("SELECT COALESCE(MAX(id), 0) FROM ip_logs")[0][0]
    except sqlite3.OperationalError:
        return 0


def wait_for(url: str, timeout: float = 20.0) -> bool:
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            if httpx.get(url, timeout=1.0).status_code == 200:
                return True
        except httpx.HTTPError:
            pass
        time.sleep(0.3)
    return False


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument("--keep", action="store_true", help="keep test rows in the database")
    args = ap.parse_args()
    base = f"http://127.0.0.1:{args.port}"

    baseline_log_id = max_log_id()
    stamp = int(time.time())
    cust_email = f"verify.{stamp}@example.com"
    cust_pw = "Sup3r-Secret!"
    attacker_ip = "203.0.113.77"
    xff_ip = "198.51.100.9"

    print(f"Starting server on {base} ...")
    server = subprocess.Popen(
        [sys.executable, "-m", "uvicorn", "main:app", "--host", "127.0.0.1", "--port", str(args.port), "--log-level", "warning"],
        cwd=BASE,
        env={**os.environ, "PYTHONUNBUFFERED": "1"},
    )
    original_settings = None
    try:
        if not check(wait_for(f"{base}/healthz"), "Server boots and /healthz responds"):
            return 1

        # ---------------- Database schema & seed ----------------
        print("\nDatabase")
        tables = {r[0] for r in q("SELECT name FROM sqlite_master WHERE type='table'")}
        for t in ("users", "ip_logs", "security_settings", "blocked_ips"):
            check(t in tables, f"Table '{t}' exists")
        admin = q("SELECT email, role, password_hash FROM users WHERE email='harigk'")
        check(bool(admin) and admin[0][1] == "admin", "Default admin 'harigk' seeded with role=admin")
        check(bool(admin) and bcrypt.checkpw(b"0609", admin[0][2].encode()), "Admin passcode stored as bcrypt hash of '0609'")
        check(bool(admin) and admin[0][2] != "0609", "Admin passcode is not stored in plaintext")
        original_settings = q("SELECT max_attempts_per_minute, site_lockdown FROM security_settings WHERE id=1")[0]
        check(original_settings is not None, f"security_settings singleton present {tuple(original_settings)}")

        admin_c = httpx.Client(base_url=base, timeout=30)
        cust_c = httpx.Client(base_url=base, timeout=30)
        anon_c = httpx.Client(base_url=base, timeout=30)

        # ---------------- Admin gate ----------------
        print("\nAdmin passkey gate")
        r = anon_c.get("/")
        check(r.status_code == 200 and "Customer Login" in r.text and "Admin Access" in r.text, "Customer portal renders with tabs + footer Admin Access link")
        r = admin_c.post("/api/verify-passkey", json={"passkey": "definitely-wrong"})
        check(r.status_code == 401, "/api/verify-passkey rejects wrong passkey (401)", str(r.status_code))
        r = anon_c.post("/api/admin/login", json={"email": "harigk", "passcode": "0609"})
        check(r.status_code == 403, "Admin login refused without passkey verification (403)", str(r.status_code))
        r = admin_c.post("/api/verify-passkey", json={"passkey": PASSKEY})
        check(r.status_code == 200 and "cs_gate" in r.cookies, "/api/verify-passkey accepts .env ADMIN_PASSKEY (200 + gate cookie)", r.text)
        check("httponly" in r.headers.get("set-cookie", "").lower(), "Gate cookie is HttpOnly")
        r = admin_c.post("/api/admin/login", json={"email": "harigk", "passcode": "0609"})
        check(r.status_code == 200 and "cs_session" in r.cookies, "Admin login harigk/0609 succeeds after passkey", r.text)
        sc = r.headers.get("set-cookie", "").lower()
        check("httponly" in sc and "samesite=strict" in sc, "Session cookie is HttpOnly + SameSite=Strict")
        r = admin_c.get("/admin")
        check(r.status_code == 200 and "IP Audit Log" in r.text, "/admin dashboard renders for admin session")
        r = anon_c.get("/admin", follow_redirects=False)
        check(r.status_code == 303, "/admin redirects anonymous visitors", str(r.status_code))
        r = anon_c.get("/api/admin/stats")
        check(r.status_code == 401, "Admin API rejects anonymous callers (401)", str(r.status_code))

        # ---------------- Customer flow + logging ----------------
        print("\nCustomer registration / login logging")
        r = cust_c.post("/api/register", json={"full_name": "Verify Bot", "email": cust_email, "password": cust_pw, "simulated_ip": "1.1.1.1"})
        check(r.status_code == 200, "Customer registration succeeds", r.text)
        r = cust_c.post("/api/register", json={"full_name": "Verify Bot", "email": cust_email, "password": cust_pw, "simulated_ip": "1.1.1.1"})
        check(r.status_code == 409, "Duplicate email rejected (409)", str(r.status_code))
        r = cust_c.post("/api/login", json={"email": cust_email, "password": cust_pw, "simulated_ip": "1.1.1.1"})
        check(r.status_code == 200 and r.json().get("intel", {}).get("ip_address") == "1.1.1.1", "Customer login succeeds using simulated IP 1.1.1.1", r.text)
        r = cust_c.post("/api/login", json={"email": cust_email, "password": "wrong-password", "simulated_ip": "1.1.1.1"})
        check(r.status_code == 401, "Wrong password rejected (401)", str(r.status_code))
        r = cust_c.post("/api/login", json={"email": cust_email, "password": cust_pw})
        detected_ip = r.json().get("intel", {}).get("ip_address") if r.status_code == 200 else None
        check(
            r.status_code == 200 and bool(detected_ip) and detected_ip != "127.0.0.1",
            f"Blank simulated IP on localhost resolves to public IP ({detected_ip})",
            r.text,
        )
        r = cust_c.post("/api/login", json={"email": "harigk", "password": "0609"})
        check(r.status_code == 401, "Admin account cannot sign in through customer form", str(r.status_code))
        r = cust_c.post("/api/login", json={"email": cust_email, "password": cust_pw, "simulated_ip": "not-an-ip"})
        check(r.status_code == 400, "Invalid simulated IP rejected (400)", str(r.status_code))
        r = cust_c.get("/")
        check(r.status_code == 200 and "Signed in" in r.text, "Portal shows signed-in state for customer session")

        events = q("SELECT event_type, ip_address FROM ip_logs WHERE user_email=? ORDER BY id", (cust_email,))
        ev = [e[0] for e in events]
        check(ev.count("REGISTER") == 1, "REGISTER event logged in ip_logs", str(events))
        check(ev.count("LOGIN_SUCCESS") == 2, "LOGIN_SUCCESS events logged in ip_logs", str(events))
        check(ev.count("LOGIN_FAILED") == 1, "LOGIN_FAILED event logged in ip_logs", str(events))
        check(("LOGIN_SUCCESS", "1.1.1.1") in events and ("LOGIN_SUCCESS", detected_ip) in events, "Logged IPs reflect simulated / detected public IPs", str(events))
        row = q("SELECT country, isp, usage_type, abuse_score, is_tor, total_reports FROM ip_logs WHERE user_email=? ORDER BY id DESC LIMIT 1", (cust_email,))[0]
        print(f"         enrichment sample (8.8.8.8): country={row[0]} isp={row[1]} usage={row[2]} score={row[3]} tor={row[4]} reports={row[5]}")

        r = anon_c.post("/api/login", json={"email": "xff@example.com", "password": "x" * 8, "simulated_ip": "1.2.3.4"}, headers={"X-Forwarded-For": f"{xff_ip}, 10.0.0.1"})
        xff_row = q("SELECT ip_address FROM ip_logs WHERE user_email='xff@example.com' ORDER BY id DESC LIMIT 1")
        check(bool(xff_row) and xff_row[0][0] == xff_ip, "X-Forwarded-For used first; simulation ignored for remote callers", str(xff_row))

        # ---------------- Sliding window + lockdown ----------------
        print("\nSliding-window auto-block & site lockdown")
        r = admin_c.post("/api/admin/settings", json={"max_attempts_per_minute": 3})
        check(r.status_code == 200 and r.json()["max_attempts_per_minute"] == 3, "Admin sets max_attempts_per_minute=3")
        codes = []
        for i in range(4):
            r = anon_c.post("/api/login", json={"email": f"brute{i}@evil.test", "password": "guess-123", "simulated_ip": attacker_ip})
            codes.append(r.status_code)
        check(codes[:3] == [401, 401, 401] and codes[3] == 403 and r.json().get("lockdown"), "4th attempt in 60s exceeds limit -> 403 lockdown", str(codes))
        blk = q("SELECT is_active, attempts_count, ai_verdict FROM blocked_ips WHERE ip_address=?", (attacker_ip,))
        check(bool(blk) and blk[0][0] == 1, "Attacker IP recorded active in blocked_ips", str(blk))
        check(q("SELECT site_lockdown FROM security_settings WHERE id=1")[0][0] == 1, "security_settings.site_lockdown = True")
        bl = q("SELECT ai_verdict FROM ip_logs WHERE ip_address=? AND event_type='BLOCKED_ATTEMPT' ORDER BY id DESC LIMIT 1", (attacker_ip,))
        check(bool(bl) and bool(bl[0][0]), "BLOCKED_ATTEMPT logged with AI threat verdict")
        if bl and bl[0][0]:
            print("         verdict: " + bl[0][0].replace("\n", "\n                  "))
        r = anon_c.get("/")
        check(r.status_code == 403 and "Security Lockdown Active" in r.text and "Admin Access" in r.text, "Public '/' returns 403 lockdown page (admin link kept)")
        r = cust_c.post("/api/login", json={"email": cust_email, "password": cust_pw, "simulated_ip": "1.1.1.1"})
        check(r.status_code == 403, "Customer API blocked during lockdown (403)", str(r.status_code))
        r = anon_c.post("/api/verify-passkey", json={"passkey": PASSKEY})
        check(r.status_code == 200, "Passkey gate still reachable during lockdown")
        r = admin_c.get("/admin")
        check(r.status_code == 200, "/admin reachable during lockdown")
        s = admin_c.get("/api/admin/stats").json()
        check(s["site_lockdown"] is True and s["active_blocked_ips"] >= 1 and s["max_attempts_per_minute"] == 3, "Admin stats report lockdown + KPIs", str(s))
        logs = admin_c.get("/api/admin/logs", params={"q": attacker_ip}).json()["logs"]
        check(bool(logs) and all(l["ip_address"] == attacker_ip for l in logs) and logs[0]["is_blocked"], "Audit-log search filters by IP and flags blocked rows")
        r = admin_c.post("/api/admin/restore")
        check(r.status_code == 200 and r.json()["released"] >= 1, "Unblock & Restore Site succeeds", r.text)
        r = anon_c.get("/")
        check(r.status_code == 200, "Public portal back online after restore", str(r.status_code))

        # ---------------- Manual block / unblock ----------------
        print("\nManual block / unblock")
        r = admin_c.post("/api/admin/block", json={"ip_address": "1.1.1.1"})
        check(r.status_code == 200, "Admin manually blocks 1.1.1.1")
        r = cust_c.post("/api/login", json={"email": cust_email, "password": cust_pw, "simulated_ip": "1.1.1.1"})
        check(r.status_code == 403 and r.json().get("blocked"), "Blocked IP denied (403) while site stays online")
        r = admin_c.post("/api/admin/unblock", json={"ip_address": "1.1.1.1"})
        check(r.status_code == 200, "Admin unblocks 1.1.1.1")
        r = cust_c.post("/api/login", json={"email": cust_email, "password": cust_pw, "simulated_ip": "1.1.1.1"})
        check(r.status_code == 200, "Unblocked IP can sign in again")
    finally:
        server.terminate()
        try:
            server.wait(timeout=10)
        except subprocess.TimeoutExpired:
            server.kill()
        print("\nServer stopped.")

        if DB.exists() and original_settings is not None:
            with sqlite3.connect(DB) as conn:
                conn.execute(
                    "UPDATE security_settings SET max_attempts_per_minute=?, site_lockdown=? WHERE id=1",
                    (original_settings[0], original_settings[1]),
                )
                if not args.keep:
                    conn.execute("DELETE FROM ip_logs WHERE id > ?", (baseline_log_id,))
                    conn.execute("DELETE FROM users WHERE email = ?", (cust_email,))
                    conn.execute("DELETE FROM blocked_ips WHERE ip_address IN (?, ?)", (attacker_ip, "1.1.1.1"))
            print("Settings restored" + ("; test data kept (--keep)." if args.keep else "; test rows removed."))

    passed = sum(ok for ok, _ in results)
    print(f"\nRESULT: {passed}/{len(results)} checks passed")
    return 0 if passed == len(results) else 1


if __name__ == "__main__":
    sys.exit(main())
