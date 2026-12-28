"""End-to-end API tests against a fake bench (no real Frappe is touched)."""
import time
from pathlib import Path

import psutil

from tests.conftest import H, TOKEN, make_bench


def wait_done(client, op_id, timeout=20):
    end = time.time() + timeout
    while time.time() < end:
        op = client.get(f"/api/operations/{op_id}").json()
        if op["status"] in ("completed", "failed", "cancelled"):
            return op
        time.sleep(0.05)
    raise AssertionError(op)


def logs(client, op_id):
    return "\n".join(l["line"] for l in client.get(f"/api/operations/{op_id}/logs").json())


def test_auth_required(client):
    assert client.get("/health").status_code == 200
    assert client.get("/api/benches", headers={"Authorization": "Bearer nope"}).status_code == 401
    assert client.get("/api/benches", headers={"Authorization": ""}).status_code == 401


def test_bad_host_header_rejected(client):
    assert client.get("/health", headers={"Host": "evil.example.com"}).status_code == 400


def test_register_validates(client, tmp_path):
    assert client.post("/api/benches/register", json={"path": str(tmp_path)}).status_code == 400  # not a bench
    assert client.post("/api/benches/register", json={"path": "relative"}).status_code == 422
    assert client.post("/api/benches/register", json={"path": "/nonexistent/zz"}).status_code == 422


def test_register_list_unregister_keeps_files(client, bench_dir):
    r = client.post("/api/benches/register", json={"path": str(bench_dir)}).json()
    assert r["frappe_version"] == "16.1.0"
    assert client.post("/api/benches/register", json={"path": str(bench_dir)}).status_code == 409
    assert len(client.get("/api/benches").json()) == 1
    assert client.delete(f"/api/benches/{r['id']}").status_code == 200
    assert client.get("/api/benches").json() == []
    assert (bench_dir / "apps" / "frappe").exists()


def test_site_listing_and_config_masking(client, registered):
    sites = client.get(f"/api/benches/{registered['id']}/sites").json()
    assert sites[0]["name"] == "one.localhost" and sites[0]["backup_count"] == 1
    cfg = client.get(f"/api/benches/{registered['id']}/sites/one.localhost/config").json()["config"]
    assert cfg["db_password"] != "sekret"
    bc = client.get(f"/api/benches/{registered['id']}/config").json()["common_site_config"]
    assert bc["db_password"] != "hunter2"


def test_site_name_traversal_rejected(client, registered):
    b = registered["id"]
    assert client.get(f"/api/benches/{b}/sites/..%2F..%2Fetc").status_code in (404, 422)
    assert client.post(f"/api/benches/{b}/sites/nonexistent.localhost/migrate", json={}).status_code == 404


def test_create_site_builds_correct_command_and_redacts(client, registered, bench_dir):
    b = registered["id"]
    body = {"site_name": "new.localhost", "db_type": "mariadb", "db_root_password": "ROOTPW1", "admin_password": "ADMINPW1",
            "install_apps": ["erpnext"], "set_default": True}
    op = client.post(f"/api/benches/{b}/sites", json=body).json()
    done = wait_done(client, op["id"])
    assert done["status"] == "completed"
    out = logs(client, op["id"])
    assert "ADMINPW1" not in out and "ROOTPW1" not in out and "ADMINPW1" not in str(done) and "ROOTPW1" not in str(done)
    # real argv reached the fake bench: the fake echoes secrets, which must have been redacted
    assert "ARGS: new-site new.localhost --db-type mariadb --db-root-password •" in out
    assert "--install-app erpnext --set-default" in out


def test_create_site_rejects_bad_input(client, registered):
    b = registered["id"]
    base = {"admin_password": "x"}
    assert client.post(f"/api/benches/{b}/sites", json={**base, "site_name": "bad name"}).status_code == 422
    assert client.post(f"/api/benches/{b}/sites", json={**base, "site_name": "one.localhost"}).status_code == 409
    assert client.post(f"/api/benches/{b}/sites", json={**base, "site_name": "x.localhost", "install_apps": ["nothere"]}).status_code == 422
    assert client.post(f"/api/benches/{b}/sites", json={**base, "site_name": "x.localhost", "db_type": "oracle"}).status_code == 422
    assert client.post(f"/api/benches/{b}/sites", json={"site_name": "x.localhost"}).status_code == 422


def test_failed_operation_has_hint_and_is_recorded(client, registered, bench_dir):
    (bench_dir / "FAIL").write_text("")
    op = client.post(f"/api/benches/{registered['id']}/sites/one.localhost/migrate", json={}).json()
    done = wait_done(client, op["id"])
    assert done["status"] == "failed" and done["exit_code"] == 3 and "credentials" in done["hint"]
    assert any(o["id"] == op["id"] for o in client.get("/api/operations?status=failed").json())


def test_restore_requires_confirmation(client, registered):
    b, base = registered["id"], "/api/benches/%d/sites/one.localhost" % registered["id"]
    body = {"backup_id": "20260101_120000", "confirm_site_name": "wrong", "confirm_overwrite": True}
    assert client.post(base + "/restore", json=body).status_code == 422
    body.update(confirm_site_name="one.localhost", confirm_overwrite=False)
    assert client.post(base + "/restore", json=body).status_code == 422
    body.update(confirm_overwrite=True, backup_id="19990101_000000")
    assert client.post(base + "/restore", json=body).status_code == 404


def test_restore_runs_safety_backup_then_restore(client, registered):
    base = "/api/benches/%d/sites/one.localhost" % registered["id"]
    prev = client.get(base + "/backups/20260101_120000/preview").json()
    assert prev["problems"] == []
    op = client.post(base + "/restore", json={"backup_id": "20260101_120000", "confirm_site_name": "one.localhost",
                                              "confirm_overwrite": True, "backup_first": True, "db_root_password": "RPW"}).json()
    assert op["steps_total"] == 2
    done = wait_done(client, op["id"])
    out = logs(client, op["id"])
    assert done["status"] == "completed" and "RPW" not in out
    assert out.index("ARGS: --site one.localhost backup") < out.index("ARGS: --site one.localhost restore")


def test_restore_rejects_corrupt_backup(client, registered, bench_dir):
    f = bench_dir / "sites/one.localhost/private/backups/20260101_120000-one_localhost-database.sql.gz"
    f.write_bytes(b"not gzip")
    base = "/api/benches/%d/sites/one.localhost" % registered["id"]
    prev = client.get(base + "/backups/20260101_120000/preview").json()
    assert prev["problems"]
    r = client.post(base + "/restore", json={"backup_id": "20260101_120000", "confirm_site_name": "one.localhost", "confirm_overwrite": True})
    assert r.status_code == 400 and "validation failed" in r.json()["detail"]


def test_delete_site_requires_exact_name_and_root_password(client, registered, bench_dir):
    base = "/api/benches/%d/sites/one.localhost/delete" % registered["id"]
    assert client.post(base, json={"confirm_site_name": "one"}).status_code == 422
    assert client.post(base, json={"confirm_site_name": "one.localhost"}).status_code == 422  # root password needed
    op = client.post(base, json={"confirm_site_name": "one.localhost", "db_root_password": "ZZZ9"}).json()
    done = wait_done(client, op["id"])
    out = logs(client, op["id"])
    assert "drop-site one.localhost --db-root-password •" in out and "ZZZ9" not in out
    assert (bench_dir / "apps").exists()  # never touches the bench itself


def test_get_app_conflict_and_validation(client, registered):
    b = registered["id"]
    assert client.post(f"/api/benches/{b}/apps/get", json={"source": "--evil"}).status_code == 422
    assert client.post(f"/api/benches/{b}/apps/get", json={"source": "erpnext"}).status_code == 409  # already present


def test_install_app_checks(client, registered):
    b = registered["id"]
    assert client.post(f"/api/benches/{b}/apps/install", json={"site": "one.localhost", "app": "ghost"}).status_code == 404
    r = client.post(f"/api/benches/{b}/apps/install", json={"site": "one.localhost", "app": "erpnext"})
    assert r.status_code == 409 and "already installed" in r.json()["detail"]  # per fake `list-apps`


def test_uninstall_requires_confirmation(client, registered):
    b = registered["id"]
    body = {"site": "one.localhost", "app": "erpnext", "confirm_app_name": "nope"}
    assert client.post(f"/api/benches/{b}/apps/uninstall", json=body).status_code == 422
    assert client.post(f"/api/benches/{b}/apps/uninstall", json={**body, "app": "frappe", "confirm_app_name": "frappe"}).status_code == 422
    ok = client.post(f"/api/benches/{b}/apps/uninstall", json={**body, "confirm_app_name": "erpnext"}).json()
    assert wait_done(client, ok["id"])["status"] == "completed"
    assert "uninstall-app erpnext --yes" in logs(client, ok["id"])


def test_dev_server_lifecycle_and_no_orphans(client, registered, bench_dir):
    b = registered["id"]
    assert client.get(f"/api/benches/{b}/dev-server").json()["running"] is False
    op = client.post(f"/api/benches/{b}/dev-server/start").json()
    for _ in range(100):
        st = client.get(f"/api/benches/{b}/dev-server").json()
        if st["running"] and (bench_dir / "CHILD_PID").exists():
            break
        time.sleep(0.05)
    assert st["running"] and st["operation_id"] == op["id"]
    child = int((bench_dir / "CHILD_PID").read_text())
    assert psutil.pid_exists(child)
    assert client.post(f"/api/benches/{b}/dev-server/start").status_code == 409
    assert client.post(f"/api/benches/{b}/dev-server/stop").status_code == 200
    done = wait_done(client, op["id"])
    assert done["status"] == "completed"
    time.sleep(0.3)
    assert client.get(f"/api/benches/{b}/dev-server").json()["running"] is False
    assert not psutil.pid_exists(child) or psutil.Process(child).status() == psutil.STATUS_ZOMBIE
    types = [o["type"] for o in client.get("/api/operations").json()]
    assert "dev_server_stop" in types and "dev_server_start" in types
    assert client.post(f"/api/benches/{b}/dev-server/stop").status_code == 409


def test_dev_server_refuses_busy_port(client, registered):
    import socket
    s = socket.socket(); s.bind(("127.0.0.1", 18999)); s.listen(1)
    try:
        r = client.post(f"/api/benches/{registered['id']}/dev-server/start")
        assert r.status_code == 409 and "18999" in r.json()["detail"]
    finally:
        s.close()


def test_bench_create_plan_and_registers(client, tmp_path, monkeypatch):
    """`bench init` is faked: we only verify argv construction + auto registration + capability gating."""
    fake_dir = tmp_path / "bin"; fake_dir.mkdir()
    bench_dir = make_bench(tmp_path / "template")
    fake = fake_dir / "bench"
    # `init` creates a bench by copying the template layout
    fake.write_text(f"""#!{__import__('sys').executable}
import sys, shutil, os
a = sys.argv[1:]
if a[:2] == ['init', '--help']:
    print("Usage: bench init [OPTIONS] PATH\\n\\nOptions:\\n  --version, --frappe-branch TEXT\\n  --python TEXT\\n  --skip-assets\\n  --verbose\\n  --help"); sys.exit(0)
print('INIT ARGS', a, flush=True)
shutil.copytree({str(bench_dir)!r}, os.path.join(os.getcwd(), a[-1]), symlinks=True)
""")
    fake.chmod(0o755)
    monkeypatch.setenv("PATH", f"{fake_dir}:{__import__('os').environ['PATH']}")
    parent = tmp_path / "dev"; parent.mkdir()
    caps = client.get("/api/benches/create-capabilities").json()
    assert caps["available"] and "--frappe-branch" in caps["flags"]
    bad = client.post("/api/benches/create", json={"name": "../x", "parent_dir": str(parent)})
    assert bad.status_code == 422
    op = client.post("/api/benches/create", json={"name": "newbench", "parent_dir": str(parent), "frappe_branch": "version-16"}).json()
    done = wait_done(client, op["id"], 30)
    assert done["status"] == "completed", done
    assert "--frappe-branch', 'version-16'" in logs(client, op["id"])
    benches = client.get("/api/benches").json()
    assert [b["name"] for b in benches] == ["newbench"]
    assert client.post("/api/benches/create", json={"name": "newbench", "parent_dir": str(parent)}).status_code == 409


def test_settings_validation_and_persistence(client, tmp_path):
    assert client.get("/api/settings").json()["settings"]["theme"] == "dark"
    assert client.put("/api/settings", json={"theme": "purple"}).status_code == 422
    assert client.put("/api/settings", json={"nope": 1}).status_code == 422
    assert client.put("/api/settings", json={"log_retention_days": "x"}).status_code == 422
    assert client.put("/api/settings", json={"preferred_dev_directory": "/no/such/dir"}).status_code == 422
    ok = client.put("/api/settings", json={"theme": "light", "preferred_dev_directory": str(tmp_path)}).json()
    assert ok["settings"]["theme"] == "light"
    assert client.get("/api/settings").json()["settings"]["preferred_dev_directory"] == str(tmp_path)


def test_websocket_streams_logs(client, registered, bench_dir):
    op = client.post(f"/api/benches/{registered['id']}/sites/one.localhost/clear-cache").json()
    with client.websocket_connect(f"/ws/operations/{op['id']}?token={TOKEN}") as ws:
        msgs = []
        while True:
            m = ws.receive_json()
            msgs.append(m)
            if m["type"] == "status" and m["operation"]["status"] in ("completed", "failed"):
                break
    assert any(m["type"] == "log" and "ARGS: --site one.localhost clear-cache" in m["line"] for m in msgs)


def test_websocket_requires_token(client):
    import pytest
    from starlette.websockets import WebSocketDisconnect
    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect("/ws/events?token=bad") as ws:
            ws.receive_json()
