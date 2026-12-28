#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
root="$HOME/.local/share/gpm-xhs"
mkdir -p "$root" "$HOME/.config/systemd/user"
command -v google-chrome >/dev/null
npm install --prefix "$root" --ignore-scripts --no-audit --no-fund playwright-core@1.56.1
cat > "$HOME/.config/systemd/user/gpm-xhs.service" <<UNIT
[Unit]
Description=GPM desktop Xiaohongshu publisher
After=graphical-session.target

[Service]
WorkingDirectory=$PWD
ExecStart="$(command -v node)" scripts/xhs-publisher.js
Restart=on-failure
RestartSec=30
UMask=0077

[Install]
WantedBy=default.target
UNIT
systemctl --user daemon-reload
systemctl --user enable gpm-xhs.service
systemctl --user restart gpm-xhs.service
