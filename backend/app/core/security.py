"""Validation, redaction and authentication helpers.

Everything user-supplied that ends up in an argv, a path or a URL is validated here.
"""
from __future__ import annotations

import hmac
import re
from pathlib import Path
from typing import Iterable

from fastapi import Header, HTTPException, Query, status

SECRET_FLAGS = {
    "--admin-password",
    "--db-password",
    "--db-root-password",
    "--mariadb-root-password",
    "--root-password",
    "--encryption-key",
    "--password",
}
_SECRET_FLAG_EQ = re.compile(
    r"(--(?:admin-password|db-password|db-root-password|mariadb-root-password|root-password|encryption-key|password))=\S+"
)
_URL_CRED = re.compile(r"(?P<scheme>[a-zA-Z][a-zA-Z0-9+.-]*://)[^/\s:@]+:[^/\s@]+@")
_KV_SECRET = re.compile(
    r"(?i)\b(password|passwd|pwd|db_password|admin_password|token|secret|api_key)\b(\s*[=:]\s*)([^\s,;'\"]+)"
)
REDACTED = "••••••"


class ValidationFailure(ValueError):
    """Raised for rejected user input; surfaced as HTTP 422/400."""


def redact_text(text: str, secrets: Iterable[str] = ()) -> str:
    """Remove known secret values and common secret patterns from free text."""
    for s in secrets:
        if not s:
            continue
        if len(s) < 8:
            # Short secrets (e.g. "root") also occur inside ordinary words/flags such as --db-root-password;
            # only mask them when they stand alone as a token.
            text = re.sub(r"(?<![\w-])" + re.escape(s) + r"(?![\w-])", REDACTED, text)
        else:
            text = text.replace(s, REDACTED)
    text = _SECRET_FLAG_EQ.sub(r"\1=" + REDACTED, text)
    text = _URL_CRED.sub(r"\g<scheme>" + REDACTED + "@", text)
    text = _KV_SECRET.sub(lambda m: f"{m.group(1)}{m.group(2)}{REDACTED}", text)
    return text


def sanitize_argv(argv: list[str], secrets: Iterable[str] = ()) -> str:
    """Return a display string for argv with secret flag values removed."""
    out: list[str] = []
    skip_next = False
    for a in argv:
        if skip_next:
            out.append(REDACTED)
            skip_next = False
            continue
        if a in SECRET_FLAGS:
            out.append(a)
            skip_next = True
            continue
        out.append(a)
    rendered = " ".join(_quote(x) for x in out)
    return redact_text(rendered, secrets)


def _quote(s: str) -> str:
    if s and re.fullmatch(r"[A-Za-z0-9_@%+=:,./\\-]+|" + re.escape(REDACTED), s):
        return s
    return "'" + s.replace("'", "'\\''") + "'"


# ---------------------------------------------------------------- validators
_SITE_RE = re.compile(r"^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,251}[A-Za-z0-9])?$")
_APP_RE = re.compile(r"^[a-z][a-z0-9_]{0,99}$")
_BRANCH_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._/+-]{0,199}$")
_BENCH_NAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$")
_DBNAME_RE = re.compile(r"^[A-Za-z0-9_]{1,64}$")
_HOST_RE = re.compile(r"^[A-Za-z0-9.\-:]{1,253}$")
_USER_RE = re.compile(r"^[A-Za-z0-9_.@-]{1,64}$")
_GIT_SSH_RE = re.compile(r"^[A-Za-z0-9._-]+@[A-Za-z0-9.-]+:[A-Za-z0-9._~/-]+?(?:\.git)?/?$")
_GIT_URL_RE = re.compile(r"^(https?|ssh|git)://[A-Za-z0-9._~%+-]+(?::[A-Za-z0-9._~%+-]*)?@?[A-Za-z0-9.\-:\[\]]+(?:/[A-Za-z0-9._~%+@/-]*)?$")
_KNOWN_SHORT = re.compile(r"^[a-z][a-z0-9_]*$")


def _no_control(value: str, what: str) -> None:
    if any(ord(c) < 32 or ord(c) == 127 for c in value):
        raise ValidationFailure(f"{what} contains control characters")


def validate_site_name(name: str) -> str:
    name = (name or "").strip()
    if not _SITE_RE.fullmatch(name) or ".." in name:
        raise ValidationFailure(
            "Site name must contain only letters, digits, dots, hyphens and underscores (e.g. mysite.localhost)."
        )
    return name


def validate_app_name(name: str) -> str:
    name = (name or "").strip()
    if not _APP_RE.fullmatch(name):
        raise ValidationFailure("App name must be lowercase letters, digits and underscores, starting with a letter.")
    return name


def validate_branch(branch: str) -> str:
    branch = (branch or "").strip()
    if not _BRANCH_RE.fullmatch(branch) or ".." in branch or branch.endswith(("/", ".lock")):
        raise ValidationFailure("Invalid branch or tag name.")
    return branch


def validate_bench_name(name: str) -> str:
    name = (name or "").strip()
    if not _BENCH_NAME_RE.fullmatch(name) or name in {".", ".."} or ".." in name:
        raise ValidationFailure("Bench name must be letters, digits, dots, hyphens or underscores.")
    return name


def validate_db_identifier(value: str, what: str = "Database name") -> str:
    value = (value or "").strip()
    if not _DBNAME_RE.fullmatch(value):
        raise ValidationFailure(f"{what} may only contain letters, digits and underscores (max 64).")
    return value


def validate_db_host(value: str) -> str:
    value = (value or "").strip()
    if not _HOST_RE.fullmatch(value):
        raise ValidationFailure("Invalid database host.")
    return value


def validate_db_user(value: str) -> str:
    value = (value or "").strip()
    if not _USER_RE.fullmatch(value):
        raise ValidationFailure("Invalid database user name.")
    return value


def validate_git_source(src: str) -> str:
    """Accept https/http/ssh/git URLs, scp-style git@host:path, or a bare Frappe app name."""
    src = (src or "").strip()
    if not src:
        raise ValidationFailure("Repository URL is required.")
    _no_control(src, "Repository URL")
    if src.startswith("-") or " " in src:
        raise ValidationFailure("Repository URL must not start with '-' or contain spaces.")
    if "://" in src:
        if not _GIT_URL_RE.fullmatch(src):
            raise ValidationFailure("Repository URL is not a valid http(s)/ssh/git URL.")
        return src
    if _GIT_SSH_RE.fullmatch(src):
        return src
    if _KNOWN_SHORT.fullmatch(src):
        return src  # bare app name such as 'erpnext'; bench resolves it
    raise ValidationFailure("Repository must be an https/ssh URL, git@host:owner/repo, or a Frappe app name.")


def app_name_from_source(src: str) -> str | None:
    """Best-effort guess of the directory name `bench get-app` will create."""
    if "/" not in src and ":" not in src:
        return src
    tail = re.split(r"[/:]", src.rstrip("/"))[-1]
    if tail.endswith(".git"):
        tail = tail[:-4]
    return tail or None


def ensure_within(base: Path, candidate: Path) -> Path:
    """Resolve `candidate` and make sure it lives inside `base` (symlink-safe)."""
    base_r = base.resolve()
    cand_r = candidate.resolve()
    try:
        cand_r.relative_to(base_r)
    except ValueError as e:
        raise ValidationFailure(f"Path escapes its allowed directory: {candidate}") from e
    return cand_r


def validate_directory_arg(path: str, must_exist: bool = True) -> Path:
    if not path or not path.strip():
        raise ValidationFailure("Path is required.")
    _no_control(path, "Path")
    p = Path(path).expanduser()
    if not p.is_absolute():
        raise ValidationFailure("An absolute path is required.")
    p = p.resolve()
    if p == Path(p.anchor):
        raise ValidationFailure("Refusing to operate on a filesystem root.")
    if must_exist and not p.is_dir():
        raise ValidationFailure(f"Directory does not exist: {p}")
    return p


# ------------------------------------------------------------------- auth
class TokenAuth:
    token: str = ""


def configure_token(token: str) -> None:
    TokenAuth.token = token


def _check(token: str | None) -> None:
    if not TokenAuth.token or not token or not hmac.compare_digest(token, TokenAuth.token):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid or missing backend token")


async def require_token(authorization: str | None = Header(default=None)) -> None:
    token = None
    if authorization and authorization.lower().startswith("bearer "):
        token = authorization[7:].strip()
    _check(token)


def check_ws_token(token: str | None) -> bool:
    try:
        _check(token)
        return True
    except HTTPException:
        return False
