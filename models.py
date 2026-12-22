"""ORM models for Cyber Stealth."""
from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import Boolean, CheckConstraint, DateTime, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from database import Base


def utcnow() -> datetime:
    """Naive UTC timestamp (SQLite has no tz support)."""
    return datetime.now(timezone.utc).replace(tzinfo=None)


EVENT_TYPES = ("LOGIN_SUCCESS", "LOGIN_FAILED", "REGISTER", "BLOCKED_ATTEMPT")


class User(Base):
    __tablename__ = "users"
    __table_args__ = (CheckConstraint("role IN ('customer','admin')", name="ck_users_role"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    full_name: Mapped[str] = mapped_column(String(120), nullable=False)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True, nullable=False)
    password_hash: Mapped[str] = mapped_column(String(128), nullable=False)
    role: Mapped[str] = mapped_column(String(16), nullable=False, default="customer")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)


class IPLog(Base):
    __tablename__ = "ip_logs"
    __table_args__ = (
        CheckConstraint(
            "event_type IN ('LOGIN_SUCCESS','LOGIN_FAILED','REGISTER','BLOCKED_ATTEMPT')",
            name="ck_ip_logs_event",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_email: Mapped[str | None] = mapped_column(String(255), index=True)
    ip_address: Mapped[str] = mapped_column(String(64), index=True, nullable=False)
    country: Mapped[str | None] = mapped_column(String(8))
    isp: Mapped[str | None] = mapped_column(String(255))
    usage_type: Mapped[str | None] = mapped_column(String(120))
    abuse_score: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    is_tor: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    total_reports: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    ai_verdict: Mapped[str | None] = mapped_column(Text)
    event_type: Mapped[str] = mapped_column(String(24), nullable=False)
    timestamp: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True, nullable=False)


class SecuritySettings(Base):
    __tablename__ = "security_settings"
    __table_args__ = (CheckConstraint("id = 1", name="ck_settings_singleton"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, default=1)
    max_attempts_per_minute: Mapped[int] = mapped_column(Integer, default=10, nullable=False)
    site_lockdown: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)


class BlockedIP(Base):
    __tablename__ = "blocked_ips"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    ip_address: Mapped[str] = mapped_column(String(64), unique=True, index=True, nullable=False)
    reason: Mapped[str | None] = mapped_column(Text)
    attempts_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    ai_verdict: Mapped[str | None] = mapped_column(Text)
    blocked_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)


class ActiveSession(Base):
    __tablename__ = "active_sessions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    token: Mapped[str] = mapped_column(String(512), unique=True, index=True, nullable=False)
    user_email: Mapped[str] = mapped_column(String(255), index=True, nullable=False)
    ip_address: Mapped[str] = mapped_column(String(64), index=True, nullable=False)
    role: Mapped[str] = mapped_column(String(16), nullable=False, default="customer")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
