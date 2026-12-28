from __future__ import annotations

from datetime import datetime, timezone
from typing import Optional

from sqlmodel import Field, SQLModel


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class RegisteredBench(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    path: str = Field(index=True, unique=True)
    name: str
    added_at: datetime = Field(default_factory=utcnow)
    last_discovered_at: Optional[datetime] = None


class Operation(SQLModel, table=True):
    id: str = Field(primary_key=True)
    type: str = Field(index=True)
    title: str
    status: str = Field(index=True)  # queued|running|completed|failed|cancelled
    bench_id: Optional[int] = Field(default=None, index=True)
    bench_path: Optional[str] = None
    bench_name: Optional[str] = None
    site: Optional[str] = None
    queued_at: datetime = Field(default_factory=utcnow)
    started_at: Optional[datetime] = None
    ended_at: Optional[datetime] = None
    exit_code: Optional[int] = None
    description: str = ""  # sanitized command description(s)
    error: Optional[str] = None
    hint: Optional[str] = None
    steps_total: int = 1
    steps_done: int = 0
    long_running: bool = False
    pid: Optional[int] = None


class OperationLog(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    operation_id: str = Field(index=True, foreign_key="operation.id")
    seq: int
    ts: datetime = Field(default_factory=utcnow)
    stream: str  # stdout|stderr|system
    line: str


class Setting(SQLModel, table=True):
    key: str = Field(primary_key=True)
    value: str  # JSON encoded


def iso(dt: datetime | None) -> str | None:
    """ISO-8601 UTC string with trailing Z (SQLite may hand back naive datetimes)."""
    if dt is None:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"
