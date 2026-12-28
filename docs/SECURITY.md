# Security notes
- Backend listens on 127.0.0.1 only, on an OS-assigned port; every request/WebSocket needs the per-launch token; Host header must be loopback; CORS limited to the app origins.
- No arbitrary-command endpoint. Inputs (site/app/branch/bench names, git URLs, paths) are validated; URLs starting with `-` are rejected; commands are argv lists.
- Commands only run against registered, still-valid benches; sites/apps must exist in them; restore files must live in the site's backups folder.
- Destructive actions require typed confirmation (site name / app name) server-side too.
- Secrets: redacted from logs, descriptions, errors and the DB. DB root password can be kept in the OS keychain (never SQLite). Admin passwords are never stored.
- Residual risk: Bench requires passwords on argv, visible in `ps` for the command's duration.
