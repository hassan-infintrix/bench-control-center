#!/usr/bin/env bash
# Freeze the FastAPI backend into an unpacked folder shipped as a Tauri resource (src-tauri/backend-dist/).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT/backend"
[ -d .venv ] || { uv venv --python 3.12 .venv; uv pip install --python .venv/bin/python -e . pytest pytest-asyncio httpx pyinstaller; }
TRIPLE="$(rustc -vV | sed -n 's/^host: //p')"
EXT=""; case "$TRIPLE" in *windows*) EXT=".exe";; esac
PY=.venv/bin/python; [ -x "$PY" ] || PY=.venv/Scripts/python.exe
$PY -m PyInstaller --noconfirm --clean --onedir --name bcc-backend \
  --collect-submodules uvicorn --collect-submodules websockets --collect-submodules keyring \
  --hidden-import sqlalchemy.dialects.sqlite --hidden-import psutil \
  --distpath "$ROOT/build/backend-dist" --workpath "$ROOT/build/backend-work" --specpath "$ROOT/build" \
  bcc_backend.py
# onedir (not onefile): no per-launch self-extraction, so the app starts fast. Shipped as a Tauri resource.
rm -rf "$ROOT/src-tauri/backend-dist"
cp -r "$ROOT/build/backend-dist/bcc-backend" "$ROOT/src-tauri/backend-dist"
echo "Backend written to src-tauri/backend-dist/ (entry: bcc-backend$EXT)"
