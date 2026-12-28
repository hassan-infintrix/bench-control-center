"""Centralised, safe command execution and operation tracking.

Every long-running action in the app is an *operation*: a persisted record plus one or more
`CommandSpec` steps run as subprocesses (argv lists, never shell strings), streamed to
subscribers, cancellable through process-group management and serialised per lock key.
"""
from __future__ import annotations

import asyncio
import contextlib
import logging
import os
import signal
import subprocess
import sys
import uuid
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Any, Awaitable, Callable, Optional

import psutil
from sqlmodel import select

from ..core.security import redact_text, sanitize_argv
from ..database.db import session_scope
from ..discovery.environment_detection import sanitized_env
from ..models.tables import Operation, OperationLog, iso, utcnow
from .hints import hint_for

log = logging.getLogger(__name__)

QUEUED, RUNNING, COMPLETED, FAILED, CANCELLED = "queued", "running", "completed", "failed", "cancelled"
FINAL = {COMPLETED, FAILED, CANCELLED}
MAX_MEMORY_LINES = 200_000
TERM_GRACE_SECONDS = 8.0


class ExecutionError(Exception):
    pass


@dataclass
class CommandSpec:
    argv: list[str]
    cwd: Path
    env: dict[str, str] = field(default_factory=dict)
    secrets: list[str] = field(default_factory=list)
    label: str | None = None  # optional human label for the step
    deferred_cwd: bool = False  # cwd/executable are created by an earlier step, so they are checked when the step runs

    def validate(self) -> None:
        if not self.argv or not all(isinstance(a, str) for a in self.argv):
            raise ExecutionError("Command must be a non-empty list of strings.")
        if any("\x00" in a for a in self.argv):
            raise ExecutionError("NUL byte in command argument.")
        exe = self.argv[0]
        if not self.deferred_cwd and (os.sep in exe or (os.altsep and os.altsep in exe)):
            if not os.path.isfile(exe) or not os.access(exe, os.X_OK):
                raise ExecutionError(f"Executable not found or not executable: {exe}")
        if not self.deferred_cwd and not Path(self.cwd).is_dir():
            raise ExecutionError(f"Working directory does not exist: {self.cwd}")

    @property
    def description(self) -> str:
        return sanitize_argv(self.argv, self.secrets)


@dataclass
class OperationRequest:
    type: str
    title: str
    steps: list[CommandSpec]
    lock_key: str | None = None
    bench_id: int | None = None
    bench_path: str | None = None
    bench_name: str | None = None
    site: str | None = None
    long_running: bool = False
    on_success: Callable[[], Awaitable[None] | None] | None = None
    precheck: Callable[[], None] | None = None


@dataclass
class _Live:
    op_id: str
    lines: list[dict[str, Any]] = field(default_factory=list)
    flushed: int = 0
    subscribers: set[asyncio.Queue] = field(default_factory=set)
    proc: Optional[asyncio.subprocess.Process] = None
    cancel_requested: bool = False
    stop_requested: bool = False  # graceful user stop of a long-running op (counts as completed)
    task: Optional[asyncio.Task] = None
    seq: int = 0


def _op_to_dict(op: Operation) -> dict[str, Any]:
    d = op.model_dump()
    for k in ("queued_at", "started_at", "ended_at"):
        d[k] = iso(d[k])
    return d


class ExecutionService:
    def __init__(self) -> None:
        self._live: dict[str, _Live] = {}
        self._locks: dict[str, asyncio.Lock] = defaultdict(asyncio.Lock)
        self._event_subs: set[asyncio.Queue] = set()
        self._flusher: asyncio.Task | None = None
        self._closing = False

    # ------------------------------------------------------------ lifecycle
    async def start(self) -> None:
        """Mark operations left over from an unclean shutdown as failed/interrupted."""
        with session_scope() as s:
            stale = s.exec(select(Operation).where(Operation.status.in_([QUEUED, RUNNING]))).all()
            for op in stale:
                op.status = FAILED
                op.error = "Interrupted: the application exited while this operation was active."
                op.ended_at = utcnow()
                s.add(op)
            s.commit()
        self._flusher = asyncio.create_task(self._flush_loop())

    async def shutdown(self) -> None:
        """Stop every child we own (no orphans) and persist logs."""
        self._closing = True
        for live in list(self._live.values()):
            live.cancel_requested = True
            live.stop_requested = live.stop_requested or False
            if live.proc and live.proc.returncode is None:
                await self._terminate(live.proc)
        tasks = [l.task for l in self._live.values() if l.task]
        if tasks:
            await asyncio.wait(tasks, timeout=TERM_GRACE_SECONDS + 4)
        if self._flusher:
            self._flusher.cancel()
        for live in list(self._live.values()):
            self._flush(live)

    # ------------------------------------------------------------ public API
    async def submit(self, req: OperationRequest) -> dict[str, Any]:
        if self._closing:
            raise ExecutionError("Application is shutting down.")
        if req.precheck:
            req.precheck()
        for st in req.steps:
            st.validate()
        op_id = uuid.uuid4().hex[:12]
        desc = "\n".join(s.description for s in req.steps)
        op = Operation(
            id=op_id, type=req.type, title=req.title, status=QUEUED, bench_id=req.bench_id,
            bench_path=req.bench_path, bench_name=req.bench_name, site=req.site, description=desc,
            steps_total=len(req.steps), long_running=req.long_running,
        )
        with session_scope() as s:
            s.add(op)
            s.commit()
        live = _Live(op_id=op_id)
        self._live[op_id] = live
        self._emit({"event": "operation", "id": op_id, "status": QUEUED})
        live.task = asyncio.create_task(self._run(req, live))
        return self.get_operation(op_id)

    def get_operation(self, op_id: str) -> dict[str, Any]:
        with session_scope() as s:
            op = s.get(Operation, op_id)
            if not op:
                raise KeyError(op_id)
            return _op_to_dict(op)

    def list_operations(self, status: str | None = None, bench_id: int | None = None, type_: str | None = None,
                        limit: int = 200) -> list[dict[str, Any]]:
        with session_scope() as s:
            q = select(Operation).order_by(Operation.queued_at.desc()).limit(limit)
            if status:
                q = q.where(Operation.status == status)
            if bench_id is not None:
                q = q.where(Operation.bench_id == bench_id)
            if type_:
                q = q.where(Operation.type == type_)
            return [_op_to_dict(o) for o in s.exec(q).all()]

    def logs(self, op_id: str, after: int = 0) -> list[dict[str, Any]]:
        live = self._live.get(op_id)
        if live:
            return [l for l in live.lines if l["seq"] > after]
        with session_scope() as s:
            rows = s.exec(select(OperationLog).where(OperationLog.operation_id == op_id, OperationLog.seq > after)
                          .order_by(OperationLog.seq)).all()
            return [{"seq": r.seq, "ts": iso(r.ts), "stream": r.stream, "line": r.line} for r in rows]

    def is_active(self, op_id: str) -> bool:
        return op_id in self._live

    def running_ops(self, type_: str | None = None) -> list[dict[str, Any]]:
        out = []
        for op_id in list(self._live):
            try:
                d = self.get_operation(op_id)
            except KeyError:
                continue
            if d["status"] in (QUEUED, RUNNING) and (type_ is None or d["type"] == type_):
                out.append(d)
        return out

    async def cancel(self, op_id: str, *, graceful_stop: bool = False) -> dict[str, Any]:
        live = self._live.get(op_id)
        if not live:
            raise ExecutionError("Operation is not active.")
        live.cancel_requested = True
        live.stop_requested = graceful_stop
        if live.proc and live.proc.returncode is None:
            await self._terminate(live.proc)
        return self.get_operation(op_id)

    async def subscribe(self, op_id: str, after: int = 0):
        """Async generator of log entries and a final status message for one operation."""
        live = self._live.get(op_id)
        if not live:
            for l in self.logs(op_id, after):
                yield {"type": "log", **l}
            yield {"type": "status", "operation": self.get_operation(op_id)}
            return
        q: asyncio.Queue = asyncio.Queue()
        live.subscribers.add(q)
        try:
            last = after
            for l in [l for l in live.lines if l["seq"] > after]:
                last = l["seq"]
                yield {"type": "log", **l}
            while True:
                item = await q.get()
                if item["type"] == "log":
                    if item["seq"] <= last:
                        continue
                    last = item["seq"]
                yield item
                if item["type"] == "status" and item["operation"]["status"] in FINAL:
                    return
        finally:
            live.subscribers.discard(q)

    def event_queue(self) -> asyncio.Queue:
        q: asyncio.Queue = asyncio.Queue(maxsize=1000)
        self._event_subs.add(q)
        return q

    def drop_event_queue(self, q: asyncio.Queue) -> None:
        self._event_subs.discard(q)

    # ------------------------------------------------------------- internals
    def _emit(self, ev: dict[str, Any]) -> None:
        for q in list(self._event_subs):
            with contextlib.suppress(asyncio.QueueFull):
                q.put_nowait(ev)

    def _log(self, live: _Live, stream: str, line: str, secrets: list[str]) -> None:
        line = redact_text(line.rstrip("\n"), secrets)
        live.seq += 1
        entry = {"seq": live.seq, "ts": iso(utcnow()), "stream": stream, "line": line}
        if len(live.lines) < MAX_MEMORY_LINES:
            live.lines.append(entry)
        for q in list(live.subscribers):
            q.put_nowait({"type": "log", **entry})

    def _flush(self, live: _Live) -> None:
        pending = live.lines[live.flushed:]
        if not pending:
            return
        with session_scope() as s:
            for e in pending:
                s.add(OperationLog(operation_id=live.op_id, seq=e["seq"],
                                   ts=datetime.fromisoformat(e["ts"].replace("Z", "+00:00")), stream=e["stream"], line=e["line"]))
            s.commit()
        live.flushed += len(pending)

    async def _flush_loop(self) -> None:
        while True:
            await asyncio.sleep(1.0)
            for live in list(self._live.values()):
                try:
                    self._flush(live)
                except Exception:  # pragma: no cover
                    log.exception("log flush failed")

    def _update(self, op_id: str, **fields: Any) -> dict[str, Any]:
        with session_scope() as s:
            op = s.get(Operation, op_id)
            for k, v in fields.items():
                setattr(op, k, v)
            s.add(op)
            s.commit()
            d = _op_to_dict(op)
        self._emit({"event": "operation", "id": op_id, "status": d["status"]})
        return d

    async def _run(self, req: OperationRequest, live: _Live) -> None:
        op_id = live.op_id
        secrets = [x for st in req.steps for x in st.secrets]
        lock = self._locks[req.lock_key] if req.lock_key else None
        final = FAILED
        error: str | None = None
        exit_code: int | None = None
        tail: list[str] = []
        try:
            if lock:
                if lock.locked():
                    self._log(live, "system", "Waiting for another operation on this bench to finish…", secrets)
                await lock.acquire()
            try:
                if live.cancel_requested:
                    final = CANCELLED
                    return
                self._update(op_id, status=RUNNING, started_at=utcnow())
                for i, step in enumerate(req.steps):
                    if live.cancel_requested:
                        final = COMPLETED if live.stop_requested else CANCELLED
                        break
                    if len(req.steps) > 1:
                        self._log(live, "system", f"── Step {i + 1}/{len(req.steps)}: {step.label or step.description}", secrets)
                    self._log(live, "system", f"$ {step.description}   (cwd: {step.cwd})", secrets)
                    exit_code = await self._run_step(step, live, tail)
                    if live.cancel_requested:
                        final = COMPLETED if live.stop_requested else CANCELLED
                        if final == CANCELLED:
                            self._log(live, "system", "Operation cancelled.", secrets)
                        break
                    if exit_code != 0:
                        final = FAILED
                        error = f"Command exited with code {exit_code}: {step.description}"
                        break
                    self._update(op_id, steps_done=i + 1)
                else:
                    final = COMPLETED
                if final == COMPLETED and not live.stop_requested and not live.cancel_requested and req.on_success:
                    try:
                        res = req.on_success()
                        if asyncio.iscoroutine(res):
                            await res
                    except Exception as e:  # post-step failure must be visible
                        final = FAILED
                        error = f"Post-operation step failed: {e}"
                        self._log(live, "system", error, secrets)
            finally:
                if lock:
                    lock.release()
        except ExecutionError as e:
            error = str(e)
            self._log(live, "system", f"Error: {e}", secrets)
        except Exception as e:  # never crash the backend because of one operation
            log.exception("operation %s crashed", op_id)
            error = f"Internal error: {e}"
            self._log(live, "system", error, secrets)
        finally:
            hint = None
            if final == FAILED:
                hint = hint_for("\n".join(tail[-60:]) + "\n" + (error or ""))
            err = redact_text(error, secrets) if error else None
            self._flush(live)
            d = self._update(op_id, status=final, ended_at=utcnow(), exit_code=exit_code, error=err, hint=hint, pid=None)
            for q in list(live.subscribers):
                q.put_nowait({"type": "status", "operation": d})
            self._flush(live)
            self._live.pop(op_id, None)

    async def _run_step(self, step: CommandSpec, live: _Live, tail: list[str]) -> int:
        env = sanitized_env(step.env)
        kwargs: dict[str, Any] = {}
        if sys.platform == "win32":
            kwargs["creationflags"] = subprocess.CREATE_NEW_PROCESS_GROUP
        else:
            kwargs["start_new_session"] = True  # own process group → clean tree kill
        try:
            proc = await asyncio.create_subprocess_exec(
                *step.argv, cwd=str(step.cwd), env=env, stdin=asyncio.subprocess.DEVNULL,
                stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE, limit=2**20, **kwargs,
            )
        except (FileNotFoundError, PermissionError, OSError) as e:
            raise ExecutionError(f"Could not start '{step.argv[0]}': {e}") from e
        live.proc = proc
        self._update(live.op_id, pid=proc.pid)

        async def pump(stream: asyncio.StreamReader, name: str) -> None:
            buf = b""
            while True:
                chunk = await stream.read(8192)
                if not chunk:
                    break
                buf += chunk.replace(b"\r\n", b"\n").replace(b"\r", b"\n")
                *lines, buf = buf.split(b"\n")
                for raw in lines:
                    text = raw.decode("utf-8", errors="replace")
                    if text.strip():
                        self._log(live, name, text, step.secrets)
                        tail.append(text)
                        if len(tail) > 200:
                            del tail[:100]
            if buf.strip():
                text = buf.decode("utf-8", errors="replace")
                self._log(live, name, text, step.secrets)
                tail.append(text)

        readers = [asyncio.create_task(pump(proc.stdout, "stdout")), asyncio.create_task(pump(proc.stderr, "stderr"))]
        try:
            code = await proc.wait()
            await asyncio.wait(readers, timeout=5)
        finally:
            for r in readers:
                if not r.done():
                    r.cancel()
            live.proc = None
        return code

    async def _terminate(self, proc: asyncio.subprocess.Process) -> None:
        """Terminate the whole process tree we spawned; escalate to KILL."""
        pid = proc.pid
        if proc.returncode is not None:
            return
        try:
            children = psutil.Process(pid).children(recursive=True)
        except psutil.Error:
            children = []
        if sys.platform == "win32":
            subprocess.run(["taskkill", "/PID", str(pid), "/T"], capture_output=True)
        else:
            with contextlib.suppress(ProcessLookupError, PermissionError):
                os.killpg(os.getpgid(pid), signal.SIGTERM)
        try:
            await asyncio.wait_for(proc.wait(), TERM_GRACE_SECONDS)
        except asyncio.TimeoutError:
            if sys.platform == "win32":
                subprocess.run(["taskkill", "/PID", str(pid), "/T", "/F"], capture_output=True)
            else:
                with contextlib.suppress(ProcessLookupError, PermissionError):
                    os.killpg(os.getpgid(pid), signal.SIGKILL)
            with contextlib.suppress(Exception):
                await asyncio.wait_for(proc.wait(), 5)
        # sweep stragglers that left the group (e.g. setsid'd workers) but descend from our child
        for c in children:
            with contextlib.suppress(psutil.Error):
                if c.is_running():
                    c.terminate()
        psutil.wait_procs(children, timeout=3)
        for c in children:
            with contextlib.suppress(psutil.Error):
                if c.is_running():
                    c.kill()


_service: ExecutionService | None = None


def get_execution_service() -> ExecutionService:
    global _service
    if _service is None:
        _service = ExecutionService()
    return _service


def reset_execution_service() -> None:
    global _service
    _service = None
