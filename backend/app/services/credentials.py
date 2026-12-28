"""OS credential storage (Secret Service / Keychain / Credential Manager) via `keyring`.

Secrets are never written to SQLite. If no usable keyring backend exists we say so and store nothing.
"""
from __future__ import annotations

import logging

log = logging.getLogger(__name__)
SERVICE = "bench-control-center"


def _kr():
    try:
        import keyring
        from keyring.backends import fail

        backend = keyring.get_keyring()
        if isinstance(backend, fail.Keyring):
            return None
        return keyring
    except Exception as e:  # pragma: no cover - platform dependent
        log.info("keyring unavailable: %s", e)
        return None


def available() -> bool:
    return _kr() is not None


def store(name: str, secret: str) -> bool:
    kr = _kr()
    if not kr:
        return False
    try:
        kr.set_password(SERVICE, name, secret)
        return True
    except Exception as e:  # pragma: no cover
        log.warning("keyring store failed: %s", type(e).__name__)
        return False


def load(name: str) -> str | None:
    kr = _kr()
    if not kr:
        return None
    try:
        return kr.get_password(SERVICE, name)
    except Exception:  # pragma: no cover
        return None


def delete(name: str) -> None:
    kr = _kr()
    if kr:
        try:
            kr.delete_password(SERVICE, name)
        except Exception:
            pass


def db_root_key(bench_path: str) -> str:
    return f"db-root-password:{bench_path}"
