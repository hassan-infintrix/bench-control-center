import pytest

from app.core.security import (ValidationFailure, app_name_from_source, ensure_within, redact_text, sanitize_argv,
                               validate_app_name, validate_bench_name, validate_branch, validate_directory_arg,
                               validate_git_source, validate_site_name)


@pytest.mark.parametrize("name", ["site1.localhost", "my-site.example.com", "a"])
def test_site_ok(name):
    assert validate_site_name(name) == name


@pytest.mark.parametrize("name", ["", "../x", "a b", "-rf", "a;rm -rf /", "a/b", "x..y", ".hidden", "a\nb"])
def test_site_rejected(name):
    with pytest.raises(ValidationFailure):
        validate_site_name(name)


@pytest.mark.parametrize("url", ["https://github.com/frappe/erpnext", "https://github.com/frappe/erpnext.git",
                                 "git@github.com:frappe/hrms.git", "ssh://git@host.example/x/y.git", "erpnext"])
def test_git_ok(url):
    assert validate_git_source(url) == url


@pytest.mark.parametrize("url", ["", "--upload-pack=evil", "-x", "https://a b", "file:///etc/passwd", "ftp://x/y",
                                 "https://x/y\n--evil", "Rm -rf", "ext::sh -c id"])
def test_git_rejected(url):
    with pytest.raises(ValidationFailure):
        validate_git_source(url)


def test_branch_and_names():
    assert validate_branch("version-16") == "version-16"
    for bad in ("--x", "a..b", "a b", "", "x.lock", "-b"):
        with pytest.raises(ValidationFailure):
            validate_branch(bad)
    assert validate_app_name("my_app") == "my_app"
    with pytest.raises(ValidationFailure):
        validate_app_name("My-App")
    with pytest.raises(ValidationFailure):
        validate_bench_name("../x")


def test_app_name_from_source():
    assert app_name_from_source("https://github.com/frappe/erpnext.git") == "erpnext"
    assert app_name_from_source("git@github.com:o/hrms.git") == "hrms"
    assert app_name_from_source("erpnext") == "erpnext"


def test_ensure_within(tmp_path):
    (tmp_path / "a").mkdir()
    assert ensure_within(tmp_path, tmp_path / "a")
    with pytest.raises(ValidationFailure):
        ensure_within(tmp_path / "a", tmp_path)
    (tmp_path / "link").symlink_to("/etc")
    with pytest.raises(ValidationFailure):
        ensure_within(tmp_path, tmp_path / "link")


def test_directory_arg(tmp_path):
    assert validate_directory_arg(str(tmp_path)) == tmp_path.resolve()
    for bad in ("relative/path", "/", "/definitely/not/here", "", "/tmp/a\x00b"):
        with pytest.raises(ValidationFailure):
            validate_directory_arg(bad)


def test_redaction():
    argv = ["bench", "new-site", "x", "--admin-password", "s3cret", "--db-root-password", "rootpw", "--install-app", "erpnext"]
    d = sanitize_argv(argv, ["s3cret", "rootpw"])
    assert "s3cret" not in d and "rootpw" not in d and "--install-app erpnext" in d
    assert "s3cret" not in sanitize_argv(["x", "--admin-password=s3cret"])
    assert "pw123" not in redact_text("clone https://user:pw123@github.com/x/y.git")
    assert "abc" not in redact_text("db_password = abc")
    assert "tkn123" not in redact_text("token: tkn123")
    assert redact_text("plain line") == "plain line"


def test_short_secret_does_not_mangle_flags():
    d = sanitize_argv(["bench", "new-site", "x", "--db-root-password", "root", "--db-root-username", "root"], ["root"])
    assert "--db-root-password" in d and "--db-root-username" in d
    assert " root" not in d.replace("new-site", "")  # values masked
    assert redact_text("user root logged in; --db-root-password", ["root"]) == "user •••••• logged in; --db-root-password"
