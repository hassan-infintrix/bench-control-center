# Bench Control Center

A desktop app (Tauri 2 + React + a bundled FastAPI/Python backend) that lets Frappe developers manage **local** benches,
sites, apps and Git repositories visually, using the real `bench` CLI underneath. No account, no cloud, no shared database.

![brand](docs/brand-board.png)

## Install (no terminal needed)
1. Download the installer for your system from **Releases** (`.deb` / `.AppImage` / `.rpm` on Linux, `.dmg` on macOS, `.msi` / `.exe` on Windows).
2. Open it, then launch **Bench Control Center** from your app menu (right-click → pin to the dock).
3. On first launch the app checks for Git, Python, the Bench CLI, Node, Yarn, MariaDB and Redis. Anything it can install without
   admin rights (Bench CLI, Yarn, Python 3.14) is one click; for system packages it shows the exact command to copy.
   Then it finds your benches — all inside the app.

Linux from source (this repo): `scripts/build-backend.sh && npm install && npm run tauri build -- --bundles deb && scripts/install-local.sh`.

## Status
See [STATUS.md](STATUS.md) for the honest done / not done / unverified list. Short version: discovery, operations engine,
site/app/repo workflows and the UI are implemented and covered by automated tests (backend 76, frontend 15). Mutating
operations were also verified against a real disposable Frappe v16 bench (see STATUS).

## Supported platforms / Frappe versions
- Linux (developed and built here), macOS (code paths present, untested), Windows: Bench itself is not supported natively
  on Windows; the app says so in About. Benches inside WSL are not managed from a native Windows process.
- Frappe v16 is the target. v15 benches are discovered and shown with a "unsupported" qualifier; mutating actions are untested there.

## Development setup
Requirements: Node 20+, Python 3.11+ with [uv](https://docs.astral.sh/uv/), Rust (rustup), the `bench` CLI, and
Tauri's Linux prerequisites (`sudo apt install libwebkit2gtk-4.1-dev build-essential libssl-dev libayatana-appindicator3-dev librsvg2-dev libxdo-dev pkg-config`).

```bash
npm install
cd backend && uv venv --python 3.12 .venv && uv pip install --python .venv/bin/python -e . pytest pytest-asyncio httpx pyinstaller && cd ..
```

### Run in a browser (backend + Vite, no Tauri needed)
```bash
scripts/dev-backend.sh            # 127.0.0.1:8765, token "devtoken" (dev only)
npm run dev                       # then open http://localhost:1420/?port=8765&token=devtoken
```
### Run the desktop app
```bash
npm run tauri dev                 # spawns the backend from backend/.venv automatically
```
### Tests
```bash
cd backend && .venv/bin/python -m pytest      # backend
npm test                                      # frontend (vitest)
npm run build                                 # typecheck + production build
```
## Build installers
```bash
scripts/build-backend.sh          # PyInstaller → src-tauri/binaries/bcc-backend-<triple>
npm run tauri build               # .deb / .rpm / AppImage on Linux (msi/nsis/dmg on their platforms)
```
## How discovery works
A directory is a bench only if it has `apps/frappe/frappe/__init__.py`, `sites/`, and `sites/apps.txt` or
`common_site_config.json` — the name is irrelevant. Frappe version is read from source (never imported); Python version from
`env/pyvenv.cfg`; sites are directories in `sites/` with a `site_config.json`; apps are directories in `apps/` with `hooks.py`;
Git data via `git status --porcelain=v2`. Installed apps per site come from `site_config.json` and are verified on demand with
`bench --site X list-apps`. Scans only touch directories you choose, two levels deep.
## How operations run
Every action builds an argv list (no shell), validated, run in its own process group with stdin closed, output streamed over
WebSocket and persisted in SQLite, secrets redacted. One mutating operation per bench at a time (others queue). Cancel kills the
whole process tree. Dev servers (`bench start`) are tracked operations; only processes this app started can be stopped.
Flags are chosen by parsing `bench <cmd> --help`, never assumed. Details: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md),
[docs/OPERATIONS.md](docs/OPERATIONS.md), [docs/SECURITY.md](docs/SECURITY.md), [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md).
