# Bench Control Center

A desktop app (Tauri 2 + React + a bundled FastAPI/Python backend) that lets Frappe developers manage **local** benches,
sites, apps and Git repositories visually, using the real `bench` CLI underneath. No account, no cloud, no shared database.

![brand](docs/brand-board.png)

## Install

Go to the repository's **Releases** page and download the file for your system from the latest release. (While a release is
still a draft or the repository is private, it is visible only to people with access to the repository.)

| System | File | How to install |
|---|---|---|
| Ubuntu / Debian | `Bench.Control.Center_<version>_amd64.deb` | Double-click it and press Install, or run `sudo apt install ./Bench.Control.Center_*_amd64.deb` (apt also fetches the WebKit/GTK libraries it needs). |
| Fedora / RHEL / openSUSE | `Bench.Control.Center-<version>-1.x86_64.rpm` | Open it with your software installer, or `sudo dnf install ./Bench.Control.Center-*.rpm`. |
| Any Linux | `Bench.Control.Center_<version>_amd64.AppImage` | Right-click → Properties → allow executing (or `chmod +x` it), then double-click. |
| macOS (Apple Silicon: M1/M2/M3/M4) | `…_aarch64.dmg` | Open the `.dmg`, drag the app to **Applications**. |
| macOS (Intel) | `…_x64.dmg` | Same as above. |
| Windows | `…_x64-setup.exe` or `…_x64_en-US.msi` | Run it and follow the installer. Frappe Bench itself needs WSL on Windows (see *Platforms*). |

The installers are not code-signed yet, so your OS may warn you the first time:
- **macOS:** if it says the app "can't be opened", right-click the app → **Open** → **Open** (once). Or System Settings → Privacy & Security → **Open Anyway**.
- **Windows:** SmartScreen → **More info** → **Run anyway**.
- **Linux:** no warning.

### First launch (everything happens inside the app)
1. Open **Bench Control Center** from your application menu (Linux: right-click its icon → *Add to Favorites* to pin it to the dock; macOS: drag it to the Dock).
2. **Check your system** — the app looks for Git, Python 3.14, the Bench CLI, Node.js, Yarn, MariaDB and Redis.
   - Items it can install without admin rights (Bench CLI, Yarn, Python 3.14) have an **Install** button with live progress.
   - Items that need admin rights (Git, Node.js, MariaDB, Redis) show the exact command for your package manager with a **Copy** button
     and an **Open a terminal** button. Paste, run it, come back — the list refreshes by itself.
3. **Find your benches** — the folder box is pre-filled with your home folder; press **Scan** and **Register** the benches you want
   (or use *Add a bench manually* / *Create a new bench*). Nothing is scanned until you press Scan.
4. You're in. Use **Overview**, **Benches**, **Sites**, **Apps**, **Repositories** and **Operations**; press `Ctrl/⌘ + K` to search.

Your settings and history are stored locally (Linux: `~/.local/share/bench-control-center`). Nothing is uploaded anywhere.

### Uninstall
Linux: `sudo apt remove bench-control-center` (or delete the AppImage). macOS: delete the app. Windows: *Apps & features*. Your benches are never touched.

Building from source on Linux: `scripts/build-backend.sh && npm install && npm run tauri build -- --bundles deb && scripts/install-local.sh`.

## Status
See [STATUS.md](STATUS.md) for the honest done / not done / unverified list. Short version: discovery, operations engine,
site/app/repo workflows and the UI are implemented and covered by automated tests (backend 80, frontend 18). Mutating
operations were also verified against a real disposable Frappe v16 bench (see STATUS).

## Platforms
- **Linux:** developed and tested here (Ubuntu 24.04). **macOS / Windows:** installers are built by CI but have not been tested on real machines.
  Frappe Bench itself is not supported natively on Windows; the app says so in About, and WSL benches are not managed from a native Windows process.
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
