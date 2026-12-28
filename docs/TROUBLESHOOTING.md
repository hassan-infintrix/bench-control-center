# Troubleshooting
- **"The local backend did not start"** – run `scripts/dev-backend.sh` to see the error; in a packaged build run the `bcc-backend` binary from a terminal.
- **Operation failed** – open it in Operations: the log, exit code and a suggested fix are shown. Failed DB credentials, unreachable MariaDB, missing branch, Git auth, and busy ports are recognised.
- **Dev server won't start: port in use** – another process (maybe another bench) holds `webserver_port`; the app only stops processes it started.
- **Bench CLI not found** – `pipx install frappe-bench`.
- **Keychain unavailable** – root passwords can't be remembered; enter them per action.
- **Linux build fails on webkit2gtk-4.1** – install Tauri's prerequisites (see README).
