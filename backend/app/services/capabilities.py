"""Detect what the installed Bench CLI supports by parsing `--help` (never assume flags)."""
from __future__ import annotations

import re
import time
from pathlib import Path
from typing import Any

from ..discovery.environment_detection import run_quiet

_TTL = 300.0
_cache: dict[tuple[str, str], tuple[float, dict[str, Any]]] = {}
_FLAG = re.compile(r"(?<![\w-])(--[a-zA-Z][\w-]*)")
_CHOICE = re.compile(r"--db-type\s+\[([^\]]+)\]")


def parse_help(text: str) -> dict[str, Any]:
    flags: set[str] = set()
    for line in text.splitlines():
        if re.match(r"^\s{1,4}(-\w,\s*)?--", line):
            flags.update(_FLAG.findall(line.split("  ")[0] if "  " in line.strip() else line))
            flags.update(_FLAG.findall(line))
    m = _CHOICE.search(text)
    db_types = m.group(1).split("|") if m else []
    return {"flags": sorted(flags), "db_types": db_types, "ok": bool(flags)}


def command_capabilities(bench_exe: str, cwd: Path, command: str, force: bool = False) -> dict[str, Any]:
    key = (str(cwd), command)
    now = time.time()
    if not force and key in _cache and now - _cache[key][0] < _TTL:
        return _cache[key][1]
    code, out, err = run_quiet([bench_exe, command, "--help"], timeout=30, cwd=cwd)
    text = out if out else err
    if code != 0 and "Usage:" not in text:
        res = {"flags": [], "db_types": [], "ok": False, "error": err or out or f"exit {code}"}
    else:
        res = parse_help(text)
        res["error"] = None
    _cache[key] = (now, res)
    return res


def require_flags(caps: dict[str, Any], command: str, flags: list[str]) -> None:
    from .errors import UnsupportedOperation

    if not caps.get("ok"):
        raise UnsupportedOperation(f"Could not read `bench {command} --help`: {caps.get('error') or 'unknown error'}")
    missing = [f for f in flags if f not in caps["flags"]]
    if missing:
        raise UnsupportedOperation(f"The installed Bench CLI does not support {', '.join(missing)} for `{command}`.")
