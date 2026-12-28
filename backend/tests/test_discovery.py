import json
from pathlib import Path

from app.discovery import bench_discovery as bd
from app.discovery.app_discovery import discover_apps
from app.discovery.site_discovery import discover_sites, list_backups, mask_config
from tests.conftest import make_bench


def test_not_a_bench_by_name(tmp_path):
    d = tmp_path / "frappe-bench"
    d.mkdir()
    ok, missing = bd.is_bench(d)
    assert not ok and missing
    assert bd.inspect_bench(d)["health"] == "error"


def test_inspect_valid_bench(bench_dir):
    info = bd.inspect_bench(bench_dir, with_git=False)
    assert info["valid"] and info["frappe_version"] == "16.1.0"
    assert info["python_version"] == "3.14.0"
    assert info["site_count"] == 1 and info["app_count"] == 2
    assert info["support"]["level"] == "ok"
    assert info["webserver_port"] == 18999
    levels = {c["id"]: c["level"] for c in info["checks"]}
    assert levels["bench"] == "ok" and levels["python"] == "ok" and levels["cli"] == "ok"


def test_old_version_is_warning_not_hidden(tmp_path):
    b = make_bench(tmp_path / "b15", frappe_version="15.9.0")
    info = bd.inspect_bench(b, with_git=False)
    assert info["valid"] and info["support"]["level"] == "warning" and info["health"] == "warning"


def test_missing_python_env_is_error(bench_dir):
    (bench_dir / "env" / "bin" / "python").unlink()
    checks = {c["id"]: c for c in bd.inspect_bench(bench_dir, with_git=False)["checks"]}
    assert checks["python"]["level"] == "error"


def test_scan_directory_bounded(tmp_path):
    make_bench(tmp_path / "ws" / "a")
    make_bench(tmp_path / "ws" / "deep" / "er" / "est" / "b")
    (tmp_path / "ws" / "node_modules").mkdir()
    found = bd.scan_directory(tmp_path / "ws", 2)
    assert [p.name for p in found] == ["a"]


def test_sites_exclude_assets_and_mask(bench_dir):
    sites = discover_sites(bench_dir, with_db_probe=False)
    assert [s["name"] for s in sites] == ["one.localhost"]
    assert sites[0]["installed_apps"] == ["frappe", "erpnext"]
    assert sites[0]["backup_count"] == 1
    masked = mask_config(json.loads((bench_dir / "sites/one.localhost/site_config.json").read_text()))
    assert masked["db_password"] == "••••••" and masked["db_name"] == "_abc"


def test_backup_grouping(bench_dir):
    g = list_backups(bench_dir / "sites" / "one.localhost")
    assert len(g) == 1 and g[0]["id"] == "20260101_120000" and g[0]["config"] and g[0]["database"].endswith(".sql.gz")


def test_app_discovery_compat(bench_dir):
    apps = {a["name"]: a for a in discover_apps(bench_dir, "16.1.0", with_git=False)}
    assert apps["erpnext"]["version"] == "2.0.0" and not apps["erpnext"]["compatibility"]
    bad = {a["name"]: a for a in discover_apps(bench_dir, "15.0.0", with_git=False)}
    assert any(c["level"] == "error" for c in bad["erpnext"]["compatibility"])


def test_git_inspection(tmp_path):
    import subprocess
    from app.discovery.git_info import inspect_repo, recent_commits, list_branches
    r = tmp_path / "repo"
    r.mkdir()
    run = lambda *a: subprocess.run(["git", "-C", str(r), *a], check=True, capture_output=True)
    run("init", "-q", "-b", "main")
    run("-c", "user.name=t", "-c", "user.email=t@t", "commit", "--allow-empty", "-m", "first")
    run("remote", "add", "origin", "https://user:pw@example.com/o/r.git")
    (r / "f").write_text("x")
    info = inspect_repo(r)
    assert info["branch"] == "main" and info["dirty"] and info["changed_files"] == 1
    assert info["remote_url"] == "https://example.com/o/r.git"  # credentials stripped
    assert recent_commits(r)["commits"][0]["subject"] == "first"
    assert list_branches(r)["branches"][0]["current"]
