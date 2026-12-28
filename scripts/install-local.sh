#!/usr/bin/env bash
# Per-user install (no root): unpack the built .deb into ~/.local/opt and add a launcher + icon so the app
# appears in the application menu and can be pinned to the dock. Re-run after each build to update.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DEB="$(ls -t "$ROOT"/src-tauri/target/release/bundle/deb/*.deb | head -1)"
DEST="$HOME/.local/opt/bench-control-center"
rm -rf "$DEST"; mkdir -p "$DEST" "$HOME/.local/share/applications" "$HOME/.local/share/icons/hicolor/256x256/apps"
dpkg -x "$DEB" "$DEST"
BIN="$DEST/usr/bin/bench-control-center"
cp "$ROOT/src-tauri/icons/128x128@2x.png" "$HOME/.local/share/icons/hicolor/256x256/apps/bench-control-center.png"
cat > "$HOME/.local/share/applications/bench-control-center.desktop" <<DESK
[Desktop Entry]
Type=Application
Name=Bench Control Center
Comment=Visual control panel for local Frappe benches
Exec=$BIN
Icon=bench-control-center
Terminal=false
Categories=Development;
StartupWMClass=bench-control-center
StartupNotify=true
DESK
update-desktop-database "$HOME/.local/share/applications" 2>/dev/null || true
gtk-update-icon-cache -q "$HOME/.local/share/icons/hicolor" 2>/dev/null || true
echo "Installed. Find 'Bench Control Center' in your app menu, then right-click its icon → Add to Favorites / Pin."
