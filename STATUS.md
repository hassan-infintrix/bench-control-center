# Status

## Implemented and automatically tested
- Backend (FastAPI, SQLite): environment detection, bench/site/app/git discovery, health checks, registration, create bench,
  create/migrate/backup/restore/delete site, clear cache, get/install/uninstall app, repo branches/commits/fetch, dev server
  start/stop, asset build, operations engine (queue, locks, cancel, logs, redaction, hints), settings, keyring wrapper.
- Per-launch token auth, Host/CORS restriction, loopback-only binding on an OS-assigned port, stdin-watch for parent death.
- Frontend: all 8 pages, command palette, onboarding, create-site wizard (7 steps), get/install/uninstall app, restore/delete
  confirmations, live log viewer, settings, light/dark theme.
- Tests: backend 76 (pytest, fake `bench` executable), frontend 15 (vitest).
- Discovery verified read-only against a real v16 bench (`~/alpine-bench`) and a v15 bench.
- PyInstaller backend (onedir, shipped as a Tauri resource) builds and runs; Tauri release build produced a .deb (69 MB).
- Verified on this machine: launching the installed binary starts the backend (~1.9 s to ready), and quitting the app stops it (no stray processes). Per-user install with menu icon: `scripts/install-local.sh`.
- Not exercised: clicking through the UI inside the Tauri window itself (UI was verified in the browser pane against the same backend).

## Verified against a real Frappe v16 bench (disposable, in /tmp, MariaDB site)
Run through the app's own backend API on 2026-12-28 with Frappe 16.68.0 / Python 3.14: `bench init` (+ auto-registration),
`new-site` (MariaDB), `migrate`, `backup --with-files`, `get-app` (frappe/payments; bad-branch rejected before running),
`install-app` (+ already-installed refusal, `list-apps` verification), `uninstall-app` (dry run and real), `restore`
(safety backup first, with files; wrong confirmation rejected), `clear-cache`, dev server start/stop (port answered, no
second start allowed, ports released), `drop-site` (database dropped, site archived; wrong name rejected).
No secrets appeared in logs or stored command text.
Bugs found and fixed by this run: short secrets (e.g. "root") mangled `--db-root-password` in stored commands; `migrate`
without Redis now gets a "start the dev server" hint.
Not verified: PostgreSQL / SQLite sites, `bench build` (assets skipped), Git private repos, macOS/Windows.

## Notes from real runs
- `migrate`, `clear-cache` and install need the bench's Redis: start the dev server first.
- `uninstall-app --dry-run` prints "Uninstalled App" but removes nothing (Frappe wording).
- Frappe v16 starts its own detached `flow serve` daemon; it is not part of the dev-server process tree, so this app does not stop it.

## Known limitations
- Passwords are passed to Bench as argv (Bench has no stdin/env alternative) → briefly visible in `ps`; never logged or stored.
- Updater not configured (needs signing keys + hosting); the setting is stored only.
- Native notifications not implemented (in-app toasts only). macOS/Windows untested. Windows native benches unsupported by Frappe.
- Restore compatibility checks are heuristic (dump header, db type, saved config); Frappe itself is the final judge.
- Production-mode benches (supervisor/systemd) are not managed; dev server = `bench start`.
