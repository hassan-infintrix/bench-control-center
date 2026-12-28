"""SQLite persistence (application metadata only — never Frappe site data)."""
from __future__ import annotations

import json
from contextlib import contextmanager
from typing import Any, Iterator

from sqlalchemy import event
from sqlmodel import Session, SQLModel, create_engine, select

from ..core.config import db_path
from ..models.tables import Setting

_engine = None

DEFAULT_SETTINGS: dict[str, Any] = {
    "theme": "dark",
    "preferred_dev_directory": "",
    "default_python": "",
    "discovery_directories": [],
    "log_retention_days": 30,
    "startup_behavior": "restore",  # restore | overview
    "notifications": True,
    "check_updates": False,
    "onboarded": False,
}


def init_engine(url: str | None = None):
    global _engine
    url = url or f"sqlite:///{db_path()}"
    _engine = create_engine(url, connect_args={"check_same_thread": False})

    @event.listens_for(_engine, "connect")
    def _pragmas(dbapi_con, _):  # pragma: no cover - driver hook
        cur = dbapi_con.cursor()
        cur.execute("PRAGMA journal_mode=WAL")
        cur.execute("PRAGMA foreign_keys=ON")
        cur.close()

    SQLModel.metadata.create_all(_engine)
    return _engine


def get_engine():
    if _engine is None:
        init_engine()
    return _engine


@contextmanager
def session_scope() -> Iterator[Session]:
    with Session(get_engine(), expire_on_commit=False) as s:
        yield s


def get_setting(key: str) -> Any:
    with session_scope() as s:
        row = s.get(Setting, key)
        if row is None:
            return DEFAULT_SETTINGS.get(key)
        return json.loads(row.value)


def get_all_settings() -> dict[str, Any]:
    out = dict(DEFAULT_SETTINGS)
    with session_scope() as s:
        for row in s.exec(select(Setting)).all():
            out[row.key] = json.loads(row.value)
    return out


def set_setting(key: str, value: Any) -> None:
    with session_scope() as s:
        row = s.get(Setting, key)
        if row is None:
            s.add(Setting(key=key, value=json.dumps(value)))
        else:
            row.value = json.dumps(value)
            s.add(row)
        s.commit()
