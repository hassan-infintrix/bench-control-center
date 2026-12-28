import pytest

from app.services import setup_service as ss
from app.services.errors import NotFound


def test_check_reports_missing_with_fixes(monkeypatch):
    present = {"python3": "/usr/bin/python3", "npm": "/usr/bin/npm", "apt-get": "/usr/bin/apt-get"}
    monkeypatch.setattr(ss, "which", lambda n: present.get(n))
    monkeypatch.setattr(ss, "python_candidates", lambda: [{"path": "/usr/bin/python3", "version": "3.12.1"}])
    monkeypatch.setattr(ss, "_port_open", lambda p: False)
    r = ss.check()
    items = {i["id"]: i for i in r["items"]}
    assert not r["ready"] and r["package_manager"] == "apt"
    assert items["git"]["status"] == "missing" and items["git"]["fix"]["kind"] == "manual" and "apt install -y git" in items["git"]["fix"]["commands"][0]
    assert items["bench"]["fix"]["kind"] == "auto" and items["yarn"]["fix"]["kind"] == "auto"
    assert items["python"]["status"] == "warning" and items["python"]["fix"]["kind"] == "auto"  # needs 3.14, uv can fetch it
    assert items["mariadb"]["fix"]["kind"] == "manual" and not items["mariadb"]["required"]
    assert any("ALTER USER" in c for c in items["mariadb"]["fix"]["commands"])  # Ubuntu root needs a password for Frappe
    assert "snap install node" in items["node"]["fix"]["commands"][0]  # apt's nodejs is too old on 22.04
    assert items["build"]["status"] == "warning" and "libmariadb-dev" in items["build"]["fix"]["commands"][0]


def test_recipes_are_fixed_argv_lists(monkeypatch):
    monkeypatch.setattr(ss, "which", lambda n: {"python3": "/usr/bin/python3"}.get(n))
    steps = ss.recipe("bench")
    assert steps[0].argv[1:3] == ["-m", "venv"] and steps[1].argv[-1] == "frappe-bench" and steps[2].argv[0] == "ln"
    assert all(s.deferred_cwd for s in steps[1:])
    monkeypatch.setattr(ss, "which", lambda n: {"pipx": "/usr/bin/pipx"}.get(n))
    assert ss.recipe("bench")[0].argv == ["/usr/bin/pipx", "install", "frappe-bench"]
    with pytest.raises(NotFound):
        ss.recipe("git;rm -rf /")


def test_setup_routes(client):
    r = client.get("/api/setup/check")
    assert r.status_code == 200 and {"items", "ready", "home"} <= set(r.json())
    assert client.post("/api/setup/install/nonsense").status_code in (404, 409)
