from __future__ import annotations

import gzip
import json
import os
import stat
import sys
import textwrap
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

TOKEN = "test-token"
H = {"Authorization": f"Bearer {TOKEN}"}

FAKE_BENCH = '''#!{py}
"""A fake `bench` CLI used only by tests. Echoes its argv (incl. secrets, to prove redaction) and obeys marker files."""
import os, sys, time, subprocess
args = sys.argv[1:]
HELP = {{
 "new-site": "Usage: bench new-site [OPTIONS] SITE\\n\\nOptions:\\n  --db-name TEXT\\n  --db-type [mariadb|postgres|sqlite]\\n                                  Optional\\n  --db-host TEXT\\n  --db-port INTEGER\\n  --db-root-username, --mariadb-root-username TEXT\\n  --db-root-password, --mariadb-root-password TEXT\\n  --admin-password TEXT\\n  --install-app TEXT\\n  --set-default\\n  --force\\n  --help  Show this message and exit.\\n",
 "get-app": "Usage: bench get-app [OPTIONS] GIT_URL\\n\\nOptions:\\n  --branch TEXT         branch to checkout\\n  --overwrite\\n  --skip-assets\\n  --help\\n",
 "init": "Usage: bench init [OPTIONS] PATH\\n\\nOptions:\\n  --version, --frappe-branch TEXT\\n  --python TEXT\\n  --skip-assets\\n  --verbose\\n  --help\\n",
 "restore": "Usage: bench restore [OPTIONS] SQL_FILE_PATH\\n\\nOptions:\\n  --db-root-password TEXT\\n  --db-root-username TEXT\\n  --with-public-files TEXT\\n  --with-private-files TEXT\\n  --force\\n  --help\\n",
 "drop-site": "Usage: bench drop-site [OPTIONS] SITE\\n\\nOptions:\\n  --db-root-password, --root-password TEXT\\n  --db-root-username, --root-login TEXT\\n  --no-backup\\n  --force\\n  --help\\n",
 "uninstall-app": "Usage: bench uninstall-app [OPTIONS] APP\\n\\nOptions:\\n  -y, --yes\\n  --dry-run\\n  --no-backup\\n  --force\\n  --help\\n",
}}
if args and args[0] in HELP and "--help" in args:
    print(HELP[args[0]]); sys.exit(0)
if args == ["--version"]:
    print("5.99.0"); sys.exit(0)
if "list-apps" in args:
    print("frappe 16.0.0 version-16\\nerpnext 16.0.0 version-16"); sys.exit(0)
print("ARGS:", " ".join(args), flush=True)
print("cwd:", os.getcwd(), flush=True)
cwd_marker = lambda n: os.path.exists(os.path.join(os.getcwd(), n))
if cwd_marker("FAIL"):
    print("Access denied for user 'root'@'localhost'", file=sys.stderr, flush=True); sys.exit(3)
if cwd_marker("SLOW") or args[:1] == ["start"]:
    child = subprocess.Popen(["sleep", "300"])
    open(os.path.join(os.getcwd(), "CHILD_PID"), "w").write(str(child.pid))
    print("started", flush=True)
    time.sleep(300)
sys.exit(0)
'''


def make_bench(root: Path, frappe_version: str = "16.1.0", sites=("one.localhost",), apps=("erpnext",)) -> Path:
    (root / "apps" / "frappe" / "frappe").mkdir(parents=True)
    (root / "apps" / "frappe" / "frappe" / "__init__.py").write_text(f'__version__ = "{frappe_version}"\n')
    (root / "apps" / "frappe" / "frappe" / "hooks.py").write_text('app_name = "frappe"\n')
    (root / "sites" / "assets").mkdir(parents=True)
    (root / "sites" / "apps.txt").write_text("frappe\n" + "".join(a + "\n" for a in apps))
    (root / "sites" / "common_site_config.json").write_text(json.dumps({"webserver_port": 18999, "db_password": "hunter2", "default_site": sites[0] if sites else None}))
    (root / "config").mkdir()
    (root / "logs").mkdir()
    (root / "Procfile").write_text("web: echo\n")
    env_bin = root / "env" / "bin"
    env_bin.mkdir(parents=True)
    (root / "env" / "pyvenv.cfg").write_text("home = /usr/bin\nversion = 3.14.0\n")
    (env_bin / "python").symlink_to(sys.executable)
    bench = env_bin / "bench"
    bench.write_text(FAKE_BENCH.format(py=sys.executable))
    bench.chmod(bench.stat().st_mode | stat.S_IXUSR)
    for a in apps:
        d = root / "apps" / a / a
        d.mkdir(parents=True)
        (d / "__init__.py").write_text('__version__ = "2.0.0"\n')
        (d / "hooks.py").write_text(f'app_name = "{a}"\nrequired_apps = ["frappe"]\n')
        (root / "apps" / a / "pyproject.toml").write_text('[tool.bench.frappe-dependencies]\nfrappe = ">=16.0.0,<17.0.0"\n')
    for s in sites:
        sd = root / "sites" / s
        (sd / "private" / "backups").mkdir(parents=True)
        (sd / "site_config.json").write_text(json.dumps({"db_name": "_abc", "db_password": "sekret", "db_type": "mariadb", "installed_apps": ["frappe", *apps]}))
        b = sd / "private" / "backups"
        with gzip.open(b / "20260101_120000-one_localhost-database.sql.gz", "wt") as f:
            f.write("-- MariaDB dump 10.19\nCREATE TABLE t (id int);\n")
        (b / "20260101_120000-one_localhost-site_config_backup.json").write_text(json.dumps({"db_type": "mariadb"}))
    return root


@pytest.fixture
def bench_dir(tmp_path) -> Path:
    return make_bench(tmp_path / "my-bench")


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("BCC_DATA_DIR", str(tmp_path / "data"))
    from app.core.config import RuntimeConfig
    from app.main import create_app
    from app.services import bench_service
    bench_service.invalidate()
    app = create_app(RuntimeConfig(token=TOKEN), db_url=f"sqlite:///{tmp_path/'t.db'}")
    with TestClient(app, headers=H) as c:
        yield c


@pytest.fixture
def registered(client, bench_dir):
    r = client.post("/api/benches/register", json={"path": str(bench_dir)})
    assert r.status_code == 200, r.text
    return r.json()
