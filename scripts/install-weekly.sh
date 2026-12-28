#!/bin/bash
# Owner's Linux desktop only. The cloud already has its primary feed.
set -euo pipefail
cd "$(dirname "$0")"
dir="$HOME/.config/systemd/user"
mkdir -p "$dir"
cat >"$dir/gpm-weekly.service" <<UNIT
[Service]
Type=oneshot
WorkingDirectory=$PWD
ExecStart=/usr/bin/python3 -B pull-weekly.py
UNIT
cat >"$dir/gpm-weekly.timer" <<'UNIT'
[Timer]
OnStartupSec=5
OnUnitActiveSec=60
AccuracySec=2
[Install]
WantedBy=timers.target
UNIT
systemctl --user daemon-reload
systemctl --user enable --now gpm-weekly.timer
systemctl --user start gpm-weekly.service
