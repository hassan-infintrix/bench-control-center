"""Read-only Git inspection through the `git` CLI (fixed argument lists only)."""
from __future__ import annotations

import re
from pathlib import Path
from typing import Any

from .environment_detection import run_quiet, which

def git_exe() -> str | None:
    return which("git")


def git_available() -> bool:
    return git_exe() is not None


def _git(path: Path, *args: str, timeout: float = 15) -> tuple[int, str, str]:
    g = git_exe()
    if not g:
        return 127, "", "git is not installed"
    return run_quiet([g, "-C", str(path), *args], timeout=timeout)


def is_git_repo(path: Path) -> bool:
    return (path / ".git").exists()


def inspect_repo(path: Path) -> dict[str, Any]:
    """Branch, commit, remote and working-tree status of the repository at `path`."""
    info: dict[str, Any] = {
        "is_git_repo": False, "branch": None, "commit": None, "commit_short": None, "remote_url": None,
        "dirty": None, "changed_files": 0, "ahead": None, "behind": None, "upstream": None, "error": None,
        "detached": False,
    }
    if not is_git_repo(path):
        return info
    if not git_available():
        info["is_git_repo"] = True
        info["error"] = "git is not installed"
        return info
    info["is_git_repo"] = True
    code, out, err = _git(path, "status", "--porcelain=v2", "--branch")
    if code != 0:
        info["error"] = err or "git status failed"
        return info
    changed = 0
    for line in out.splitlines():
        if line.startswith("# branch.oid "):
            oid = line.split(" ", 2)[2]
            info["commit"] = None if oid == "(initial)" else oid
            info["commit_short"] = info["commit"][:9] if info["commit"] else None
        elif line.startswith("# branch.head "):
            head = line.split(" ", 2)[2]
            info["detached"] = head == "(detached)"
            info["branch"] = None if info["detached"] else head
        elif line.startswith("# branch.upstream "):
            info["upstream"] = line.split(" ", 2)[2]
        elif line.startswith("# branch.ab "):
            m = re.match(r"# branch.ab \+(\d+) -(\d+)", line)
            if m:
                info["ahead"], info["behind"] = int(m.group(1)), int(m.group(2))
        elif line and not line.startswith("#"):
            changed += 1
    info["changed_files"] = changed
    info["dirty"] = changed > 0
    code, out, _ = _git(path, "config", "--get", "remote.origin.url")
    if code == 0 and out:
        info["remote_url"] = strip_url_credentials(out)
    return info


def strip_url_credentials(url: str) -> str:
    return re.sub(r"(://)[^/@\s]+@", r"\1", url)


def list_branches(path: Path) -> dict[str, Any]:
    code, out, err = _git(path, "branch", "-a", "--format=%(HEAD)|%(refname:short)|%(objectname:short)|%(committerdate:iso8601)")
    if code != 0:
        return {"error": err or "git branch failed", "branches": []}
    branches = []
    for line in out.splitlines():
        parts = line.split("|", 3)
        if len(parts) == 4:
            branches.append({
                "current": parts[0] == "*", "name": parts[1], "commit": parts[2], "date": parts[3],
                "remote": parts[1].startswith("origin/"),
            })
    return {"error": None, "branches": branches}


def recent_commits(path: Path, limit: int = 25) -> dict[str, Any]:
    limit = max(1, min(int(limit), 200))
    sep = "\x1f"
    code, out, err = _git(path, "log", f"-n{limit}", f"--format=%H{sep}%h{sep}%an{sep}%ad{sep}%s", "--date=iso8601")
    if code != 0:
        return {"error": err or "git log failed", "commits": []}
    commits = []
    for line in out.splitlines():
        p = line.split(sep)
        if len(p) == 5:
            commits.append({"hash": p[0], "short": p[1], "author": p[2], "date": p[3], "subject": p[4]})
    return {"error": None, "commits": commits}
