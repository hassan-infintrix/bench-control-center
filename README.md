# Bench Control Center

A desktop app (Tauri 2 + React + a bundled FastAPI/Python backend) that lets Frappe developers manage **local** benches,
sites, apps and Git repositories visually, using the real `bench` CLI underneath. No account, no cloud, no shared database.

![brand](docs/brand-board.png)

## Complete guide for Ubuntu (start here)

This guide assumes **no technical background**. Supported: **Ubuntu 22.04 LTS, 24.04 LTS** and newer (Ubuntu 20.04 is too old).
Whenever you see a grey command box, you copy it, paste it into a **Terminal** and press **Enter**.

> **How to open a Terminal:** press `Ctrl + Alt + T`. **To paste** in the Terminal use `Ctrl + Shift + V` (not `Ctrl + V`).
> When it asks for your **password**, type it and press Enter — nothing appears on screen while you type, that is normal.

### Step 1 — Download the app
1. Sign in to GitHub in your browser with an account that has access to this repository
   (`https://github.com/hassan-infintrix/bench-control-center`). If you see "404", ask the owner to invite you.
2. Click **Releases** (right side of the repository page) → open the latest release → under **Assets** download
   **`Bench.Control.Center_0.1.1_amd64.deb`**. (If you are told the release is a draft, ask the owner to publish it or to give you write access.)
   It is saved in your **Downloads** folder.

### Step 2 — Install it
Open a Terminal and run:
```bash
cd ~/Downloads
sudo apt install ./Bench.Control.Center_0.1.1_amd64.deb
```
Type your password, press `Y` if asked, and wait until it finishes. (Alternative: double-click the `.deb` file in *Files* and press **Install**.)

### Step 3 — Open it and pin it to the dock
1. Press the **Super** key (Windows key), type **Bench Control Center**, press Enter.
2. While it is open, **right-click its icon in the dock → Add to Favorites**. From now on one click starts everything — there is nothing else to run.

### Step 4 — First-time setup (inside the app)
The welcome screen has two parts.

**1 · Check your system.** The app looks for the tools Frappe needs. Each line shows a green tick ✓ when it is fine.

| If you see… | What to do |
|---|---|
| **Install** button (Bench CLI, Yarn, Python 3.14) | Press it. The app installs it for you, shows the progress, and re-checks. No password needed. |
| Commands in a box (Git, Node.js, MariaDB, Redis, Build tools) | These need your administrator password, so the app cannot do them silently. Press **Copy** next to the command, press **Open a terminal**, paste (`Ctrl+Shift+V`), press Enter. Do the commands of one item **in the order shown**. Come back to the app — the list refreshes by itself. |

Notes for the **MariaDB** item (the database Frappe uses): after the install command, run the next two commands too. The last one
contains `CHOOSE_A_PASSWORD` — replace it with a password you will remember (for example `MyDbPass123`; no spaces or quotes). **Write it
down:** the app asks for this "database root password" whenever you create or delete a site.

Required items must be green before you can build benches. *Recommended* items (MariaDB, Redis, Build tools, Python 3.14) are needed
for creating benches/sites and starting servers. If you only want to look at benches you already have, you may continue without them.

**2 · Find your benches.** Press **Scan**. The app lists the Frappe benches in your home folder — press **Register** next to the ones you want to manage.
No bench yet? Press **Create a new bench** (choose a name, folder and `version-16`) and watch it being built. Nothing is scanned until you press Scan, and nothing is uploaded anywhere.

### Step 5 — Everyday use
| I want to… | Go to… |
|---|---|
| See everything at a glance | **Overview** |
| Start / stop the development server, open the folder or a terminal | **Benches → your bench** |
| Create a site (step-by-step wizard) | **Sites → Create site** |
| Open a site in the browser, back it up, restore it, delete it | **Sites → click the site** |
| Download an app (e.g. `erpnext`, `hrms`) | **Apps → Get app** |
| Put an app on a site | **Apps → Install on site** (or from the site's page) |
| See what is running, read logs, cancel something | **Operations** |
| Search anything | `Ctrl + K` |

Good to know: **migrate, clear-cache and installing apps need the development server running** — start it first (Benches → *Start server*).
Dangerous actions (restore, delete site, uninstall app) always ask you to type the site/app name to confirm.

### Uninstall / update
```bash
sudo apt remove bench-control-center          # uninstall (your benches and sites are NOT touched)
sudo apt install ./Bench.Control.Center_NEW_VERSION_amd64.deb   # update: install the newer file the same way
```

### If something goes wrong (Ubuntu)
| Problem | Fix |
|---|---|
| `sudo apt install ./…deb` says *"Unable to locate"* or *"No such file"* | You are not in the Downloads folder or the file name differs. Run `cd ~/Downloads` and `ls` to see the exact name, then use it. |
| The window opens but says **"The local backend did not start"** | Close the app and open it again. Still failing? Run `bench-control-center` in a Terminal and send the text it prints to the owner. |
| A tool still shows red after you installed it | Press **Re-check**. For Node.js installed with *snap*, log out and back in once. |
| **Access denied for user 'root'** when creating a site | The database root password is wrong. If you never set one, run the `ALTER USER …` MariaDB command shown in the app (Step 4). |
| **Service redis_cache is not running** | Start the development server first (Benches → Start server). |
| **Port 8000 is already in use** | Another bench server is running. Stop it (or the other bench), then start again. |
| AppImage version won't start | `sudo apt install libfuse2t64` (Ubuntu 24.04) or `libfuse2` (22.04). The `.deb` is recommended. |
| Creating a bench fails with *"Python.h"/"mysql_config"/"pkg-config"* errors | Install the **Build tools** item (green tick in the system check). |
| Anything else | Open **Operations → the failed item**: it shows the exact output and a suggested fix. |

## Other systems

| System | File | How to install |
|---|---|---|
| Fedora / RHEL / openSUSE | `Bench.Control.Center-<version>-1.x86_64.rpm` | `sudo dnf install ./Bench.Control.Center-*.rpm` |
| Any Linux | `…_amd64.AppImage` | Allow executing (right-click → Properties) then double-click. |
| macOS (Apple Silicon M1–M4) | `…_aarch64.dmg` | Open the `.dmg`, drag the app to **Applications**. |
| macOS (Intel) | `…_x64.dmg` | Same. |
| Windows | `…_x64-setup.exe` or `…_x64_en-US.msi` | Run it. Frappe Bench itself needs WSL on Windows (see *Platforms*). |

The macOS and Windows installers are not code-signed yet. **macOS:** if it says the app can't be opened, right-click the app → **Open** → **Open**
(once), or System Settings → Privacy & Security → **Open Anyway**. **Windows:** SmartScreen → **More info** → **Run anyway**.
Your settings and history are stored locally (Linux: `~/.local/share/bench-control-center`). Nothing is uploaded anywhere.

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
