"""Map well-known failure output to actionable troubleshooting guidance."""
from __future__ import annotations

import re

_RULES: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"Service \w+ is not running|without the services running", re.I),
     "Bench's Redis services are not running. Start the development server for this bench (Benches → Start server) and retry."),
    (re.compile(r"Access denied for user|1045 \(28000\)", re.I),
     "The database rejected the credentials. Check the database root username/password you entered."),
    (re.compile(r"Can't connect to (local )?MySQL|Connection refused.*3306|2002 \(HY000\)|could not connect to server", re.I),
     "The database server is not reachable. Start MariaDB/PostgreSQL (e.g. `sudo systemctl start mariadb`) and retry."),
    (re.compile(r"Authentication failed|could not read Username|terminal prompts disabled", re.I),
     "Git authentication failed. Configure an SSH key or a Git credential helper for this host; the app never asks for or stores Git passwords."),
    (re.compile(r"Remote branch .* not found|couldn't find remote ref|invalid reference|Remote branch", re.I),
     "The branch/tag does not exist in the repository. Use 'Verify' on the Get App form to list the available branches."),
    (re.compile(r"Repository not found|repository .* not found|does not appear to be a git repository", re.I),
     "The repository URL is wrong or private. Check the URL and your Git access."),
    (re.compile(r"Could not resolve host|Temporary failure in name resolution|Network is unreachable|Failed to connect", re.I),
     "Network problem: check your internet connection and retry."),
    (re.compile(r"already exists", re.I),
     "The target already exists. Choose a different name or remove the existing one first."),
    (re.compile(r"No module named ['\"]?([\w.]+)", re.I),
     "A Python dependency is missing from the bench environment. Run `bench setup requirements` in the bench, then retry."),
    (re.compile(r"Address already in use|port .* in use", re.I),
     "A required port is already in use. Stop whatever holds it (another bench server?) and retry."),
    (re.compile(r"No such file or directory: .*node|yarn: command not found|node: command not found", re.I),
     "Node.js/Yarn is missing or not on PATH. Install Node (>=18) and Yarn."),
    (re.compile(r"MissingCSRFTokenError|site .* does not exist|Site .* does not exist", re.I),
     "The site does not exist in this bench. Refresh discovery and check the site name."),
    (re.compile(r"python.*(requires|not supported)|Requires-Python|requires a different Python", re.I),
     "The Python interpreter is not supported by this Frappe version. Pick a compatible interpreter (Frappe v16 declares requires-python >=3.14)."),
    (re.compile(r"Permission denied", re.I),
     "Permission denied. Check ownership/permissions of the bench directory."),
]


def hint_for(output_tail: str) -> str | None:
    for rx, msg in _RULES:
        if rx.search(output_tail):
            return msg
    return None
