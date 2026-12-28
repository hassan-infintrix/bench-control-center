from typing import Any

from fastapi import APIRouter, Depends, HTTPException

from ...core.security import ValidationFailure, require_token, validate_directory_arg
from ...database.db import DEFAULT_SETTINGS, get_all_settings, set_setting
from ...services import credentials
from ...services.execution_service import get_execution_service

router = APIRouter(prefix="/settings", dependencies=[Depends(require_token)])

_TYPES: dict[str, type | tuple] = {
    "theme": str, "preferred_dev_directory": str, "default_python": str, "discovery_directories": list,
    "log_retention_days": int, "startup_behavior": str, "notifications": bool, "check_updates": bool, "onboarded": bool,
}


@router.get("")
def read():
    return {"settings": get_all_settings(), "keyring_available": credentials.available()}


@router.put("")
def write(body: dict[str, Any]):
    for k, v in body.items():
        if k not in DEFAULT_SETTINGS:
            raise HTTPException(422, f"Unknown setting '{k}'")
        t = _TYPES[k]
        if not isinstance(v, t) or (t is int and isinstance(v, bool)):
            raise HTTPException(422, f"Setting '{k}' has the wrong type")
        if k == "theme" and v not in ("dark", "light", "system"):
            raise HTTPException(422, "theme must be dark, light or system")
        if k == "startup_behavior" and v not in ("restore", "overview"):
            raise HTTPException(422, "startup_behavior must be restore or overview")
        if k == "log_retention_days" and not (1 <= v <= 3650):
            raise HTTPException(422, "log_retention_days must be 1-3650")
        if k in ("preferred_dev_directory",) and v:
            validate_directory_arg(v)
        if k == "discovery_directories":
            if not all(isinstance(x, str) for x in v):
                raise HTTPException(422, "discovery_directories must be a list of strings")
            for x in v:
                validate_directory_arg(x)
        if k == "default_python" and v:
            from pathlib import Path
            if not Path(v).is_file():
                raise ValidationFailure(f"Python executable not found: {v}")
    for k, v in body.items():
        set_setting(k, v)
    return {"settings": get_all_settings()}


@router.post("/prune-history")
def prune():
    """Delete operation history older than the retention window."""
    from datetime import timedelta
    from sqlmodel import select
    from ...database.db import get_setting, session_scope
    from ...models.tables import Operation, OperationLog, utcnow
    cutoff = utcnow() - timedelta(days=int(get_setting("log_retention_days") or 30))
    removed = 0
    with session_scope() as s:
        old = s.exec(select(Operation).where(Operation.ended_at != None, Operation.ended_at < cutoff)).all()  # noqa: E711
        for op in old:
            for l in s.exec(select(OperationLog).where(OperationLog.operation_id == op.id)).all():
                s.delete(l)
            s.delete(op)
            removed += 1
        s.commit()
    return {"removed": removed}
