#!/usr/bin/env bash
# Run on the Linux image workstation only. SSH keys stay in the user's home.
set -euo pipefail
cd "$(dirname "$0")/.."
node scripts/draft-render.js --check
units="$HOME/.config/systemd/user"
mkdir -p "$units"
cat > "$units/gpm-draft-render.service" <<UNIT
[Unit]
Description=Render verified GPM illustrations with the local self-media studio
After=self-media-serve.service

[Service]
Type=oneshot
ExecStart="$(command -v node)" "$PWD/scripts/draft-render.js"
TimeoutStartSec=28min
UMask=0077
UNIT
cat > "$units/gpm-draft-render.timer" <<'UNIT'
[Unit]
Description=Check the verified GPM illustration queue

[Timer]
OnActiveSec=5s
OnUnitInactiveSec=60s
AccuracySec=5s

[Install]
WantedBy=timers.target
UNIT
systemctl --user daemon-reload
systemctl --user enable --now gpm-draft-render.timer
systemctl --user is-active gpm-draft-render.timer
