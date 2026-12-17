"""Central configuration loaded from the workspace `.env` file."""
from __future__ import annotations

import logging
import os
import secrets
from pathlib import Path

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env")

log = logging.getLogger("cyber_stealth")

NVIDIA_API_KEY: str = os.getenv("NVIDIA_API_KEY", "").strip()
IP_API_KEY: str = os.getenv("IP_API_KEY", "").strip()
MAP_API_KEY: str = os.getenv("MAP_API_KEY", "").strip()
ADMIN_PASSKEY: str = os.getenv("ADMIN_PASSKEY", "").strip()
SECRET_KEY: str = os.getenv("SECRET_KEY", "").strip()
COOKIE_SECURE: bool = os.getenv("COOKIE_SECURE", "0").strip().lower() in {"1", "true", "yes"}

DB_PATH = Path(os.getenv("CYBER_STEALTH_DB", str(BASE_DIR / "cyber_stealth.db")))

NVIDIA_BASE_URL = "https://integrate.api.nvidia.com/v1"
NVIDIA_MODEL = "nvidia/nemotron-3.5-lightning-30b-a3b"
ABUSEIPDB_URL = "https://api.abuseipdb.com/api/v2/check"

HIGH_RISK_SCORE = 50
RATE_WINDOW_SECONDS = 60
DEFAULT_LOCAL_SIM_IP = "8.8.8.8"

if not SECRET_KEY:
    # Sessions still work, but are invalidated on every restart.
    SECRET_KEY = secrets.token_hex(32)
    log.warning("SECRET_KEY missing from .env — using an ephemeral key.")
if not ADMIN_PASSKEY:
    log.warning("ADMIN_PASSKEY missing from .env — admin gate will reject all passkeys.")
if not IP_API_KEY:
    log.warning("IP_API_KEY missing — AbuseIPDB enrichment disabled (neutral defaults used).")
if not NVIDIA_API_KEY:
    log.warning("NVIDIA_API_KEY missing — NIM verdicts replaced by heuristic fallback.")
