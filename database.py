"""SQLite engine/session management, schema creation and seeding."""
from __future__ import annotations

from collections.abc import Iterator

from sqlalchemy import create_engine, event, select
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from config import DB_PATH, log

engine = create_engine(
    f"sqlite:///{DB_PATH.as_posix()}",
    connect_args={"check_same_thread": False, "timeout": 15},
)


@event.listens_for(engine, "connect")
def _sqlite_pragmas(dbapi_conn, _record) -> None:  # pragma: no cover - driver hook
    cur = dbapi_conn.cursor()
    cur.execute("PRAGMA journal_mode=WAL")
    cur.execute("PRAGMA foreign_keys=ON")
    cur.close()


SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


def get_db() -> Iterator[Session]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


DEFAULT_ADMIN_EMAIL = "harigk"
DEFAULT_ADMIN_PASSCODE = "0609"


def init_db() -> None:
    """Create all tables, the settings singleton and the default admin."""
    import models  # noqa: F401  (registers mappers)
    from security import hash_password

    Base.metadata.create_all(bind=engine)

    with SessionLocal() as db:
        if db.get(models.SecuritySettings, 1) is None:
            db.add(models.SecuritySettings(id=1, max_attempts_per_minute=10, site_lockdown=False))
            log.info("Seeded security_settings singleton.")

        admin = db.scalar(select(models.User).where(models.User.email == DEFAULT_ADMIN_EMAIL))
        if admin is None:
            db.add(
                models.User(
                    full_name="SOC Administrator",
                    email=DEFAULT_ADMIN_EMAIL,
                    password_hash=hash_password(DEFAULT_ADMIN_PASSCODE),
                    role="admin",
                )
            )
            log.info("Seeded default admin user '%s'.", DEFAULT_ADMIN_EMAIL)
        db.commit()


def get_settings(db: Session):
    import models

    settings = db.get(models.SecuritySettings, 1)
    if settings is None:
        settings = models.SecuritySettings(id=1, max_attempts_per_minute=10, site_lockdown=False)
        db.add(settings)
        db.commit()
    return settings
