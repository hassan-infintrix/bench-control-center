from app.services.capabilities import parse_help

REAL = """Usage:  new-site [OPTIONS] SITE

Options:
  --db-name TEXT                  Database name
  --db-type [mariadb|postgres|sqlite]
                                  Optional "sqlite", "postgres" or "mariadb".
  --db-root-username, --mariadb-root-username TEXT
                                  Root username
  --admin-password TEXT           Administrator password for new site
  --install-app TEXT              Install app after installation
  --setup-db / --no-setup-db      Create user and database in
  --help                          Show this message and exit.
"""


def test_parse_help():
    c = parse_help(REAL)
    assert {"--db-name", "--db-type", "--db-root-username", "--mariadb-root-username", "--admin-password",
            "--install-app", "--setup-db", "--no-setup-db"} <= set(c["flags"])
    assert c["db_types"] == ["mariadb", "postgres", "sqlite"]
    assert "--nonexistent" not in c["flags"]


def test_parse_empty():
    assert parse_help("garbage")["ok"] is False
