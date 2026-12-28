"""Operation lifecycle, redaction, cancellation, locking — using a fake bench executable."""
import asyncio
import os
import time

import psutil
import pytest

from app.database.db import init_engine
from app.services.execution_service import (CommandSpec, ExecutionError, ExecutionService, OperationRequest)


@pytest.fixture
async def svc(tmp_path):
    init_engine(f"sqlite:///{tmp_path/'e.db'}")
    s = ExecutionService()
    await s.start()
    yield s
    await s.shutdown()


async def wait_final(svc, op_id, timeout=20):
    end = time.time() + timeout
    while time.time() < end:
        op = svc.get_operation(op_id)
        if op["status"] in ("completed", "failed", "cancelled"):
            return op
        await asyncio.sleep(0.05)
    raise AssertionError("timeout: " + str(svc.get_operation(op_id)))


def req(cwd, *argv, secrets=(), lock="k", **kw):
    return OperationRequest(type="test", title="t", steps=[CommandSpec(argv=list(argv), cwd=cwd, secrets=list(secrets))],
                            lock_key=lock, **kw)


async def test_success_and_logs(svc, tmp_path):
    op = await svc.submit(req(tmp_path, "/bin/sh", "-c", "echo hello; echo oops >&2"))
    done = await wait_final(svc, op["id"])
    assert done["status"] == "completed" and done["exit_code"] == 0
    lines = svc.logs(op["id"])
    assert any(l["stream"] == "stdout" and l["line"] == "hello" for l in lines)
    assert any(l["stream"] == "stderr" and l["line"] == "oops" for l in lines)


async def test_failure_records_exit_code_hint_and_tail(svc, tmp_path):
    op = await svc.submit(req(tmp_path, "/bin/sh", "-c", "echo \"Access denied for user 'root'\" >&2; exit 3"))
    done = await wait_final(svc, op["id"])
    assert done["status"] == "failed" and done["exit_code"] == 3
    assert "exited with code 3" in done["error"]
    assert "credentials" in done["hint"]


async def test_secrets_redacted_everywhere(svc, tmp_path):
    op = await svc.submit(req(tmp_path, "/bin/echo", "--admin-password", "TOPSECRET", secrets=["TOPSECRET"]))
    done = await wait_final(svc, op["id"])
    blob = str(done) + str(svc.logs(op["id"]))
    assert "TOPSECRET" not in blob
    # persisted logs too
    svc._live.clear()
    assert "TOPSECRET" not in str(svc.logs(op["id"]))


async def test_missing_executable_rejected_before_queue(svc, tmp_path):
    with pytest.raises(ExecutionError):
        await svc.submit(req(tmp_path, "/no/such/binary"))
    with pytest.raises(ExecutionError):
        await svc.submit(req(tmp_path / "missing", "/bin/true"))


async def test_cancel_kills_process_tree(svc, tmp_path):
    op = await svc.submit(req(tmp_path, "/bin/sh", "-c", "sleep 300 & echo $! > child.pid; wait"))
    for _ in range(100):
        if (tmp_path / "child.pid").exists() and (tmp_path / "child.pid").read_text().strip():
            break
        await asyncio.sleep(0.05)
    child = int((tmp_path / "child.pid").read_text())
    assert psutil.pid_exists(child)
    await svc.cancel(op["id"])
    done = await wait_final(svc, op["id"])
    assert done["status"] == "cancelled"
    await asyncio.sleep(0.3)
    assert not psutil.pid_exists(child) or psutil.Process(child).status() == psutil.STATUS_ZOMBIE


async def test_lock_serialises_same_key_but_not_others(svc, tmp_path):
    a = await svc.submit(req(tmp_path, "/bin/sh", "-c", "sleep 1", lock="A"))
    b = await svc.submit(req(tmp_path, "/bin/true", lock="A"))
    c = await svc.submit(req(tmp_path, "/bin/true", lock="B"))
    await asyncio.sleep(0.4)
    assert svc.get_operation(a["id"])["status"] == "running"
    assert svc.get_operation(b["id"])["status"] == "queued"
    assert svc.get_operation(c["id"])["status"] in ("running", "completed")
    assert (await wait_final(svc, b["id"]))["status"] == "completed"


async def test_cancel_queued_operation(svc, tmp_path):
    a = await svc.submit(req(tmp_path, "/bin/sh", "-c", "sleep 2", lock="A"))
    b = await svc.submit(req(tmp_path, "/bin/true", lock="A"))
    await svc.cancel(b["id"])
    await svc.cancel(a["id"])
    assert (await wait_final(svc, b["id"]))["status"] == "cancelled"


async def test_multi_step_stops_on_failure(svc, tmp_path):
    r = OperationRequest(type="t", title="t", lock_key="m", steps=[
        CommandSpec(argv=["/bin/true"], cwd=tmp_path), CommandSpec(argv=["/bin/false"], cwd=tmp_path),
        CommandSpec(argv=["/bin/sh", "-c", "touch should-not-exist"], cwd=tmp_path)])
    op = await svc.submit(r)
    done = await wait_final(svc, op["id"])
    assert done["status"] == "failed" and done["steps_done"] == 1 and done["steps_total"] == 3
    assert not (tmp_path / "should-not-exist").exists()


async def test_on_success_failure_marks_failed(svc, tmp_path):
    def boom():
        raise RuntimeError("register failed")
    op = await svc.submit(req(tmp_path, "/bin/true", on_success=boom))
    done = await wait_final(svc, op["id"])
    assert done["status"] == "failed" and "register failed" in done["error"]


async def test_stdin_is_closed_so_prompts_cannot_hang(svc, tmp_path):
    op = await svc.submit(req(tmp_path, "/bin/sh", "-c", "read x || echo eof"))
    done = await wait_final(svc, op["id"], 5)
    assert done["status"] == "completed"
    assert any(l["line"] == "eof" for l in svc.logs(op["id"]))


async def test_stale_ops_marked_interrupted_on_start(tmp_path):
    from app.database.db import session_scope
    from app.models.tables import Operation
    init_engine(f"sqlite:///{tmp_path/'s.db'}")
    with session_scope() as s:
        s.add(Operation(id="stale1", type="x", title="x", status="running"))
        s.commit()
    s2 = ExecutionService()
    await s2.start()
    op = s2.get_operation("stale1")
    assert op["status"] == "failed" and "Interrupted" in op["error"]
    await s2.shutdown()


async def test_subscribe_streams_until_final(svc, tmp_path):
    op = await svc.submit(req(tmp_path, "/bin/sh", "-c", "echo a; sleep 0.3; echo b"))
    got = []
    async for m in svc.subscribe(op["id"]):
        got.append(m)
    assert [m["line"] for m in got if m["type"] == "log" and m["stream"] == "stdout"] == ["a", "b"]
    assert got[-1]["type"] == "status" and got[-1]["operation"]["status"] == "completed"
