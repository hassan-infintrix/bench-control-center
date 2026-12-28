#!/usr/bin/env bash
# Start the backend for browser-based development on a fixed dev port/token (NOT used by the packaged app).
set -euo pipefail
cd "$(dirname "$0")/../backend"
export BCC_DATA_DIR="${BCC_DATA_DIR:-$HOME/.local/share/bench-control-center-dev}"
exec .venv/bin/python -W ignore -m app --port "${BCC_PORT:-8765}" --token "${BCC_TOKEN:-devtoken}"
