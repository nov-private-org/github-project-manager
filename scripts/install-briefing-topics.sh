#!/bin/bash
# Run on the cloud host for releases and discovery. On the owner's Linux desktop
# use --community to send only the fixed public feed snapshot over SSH.
set -euo pipefail
cd "$(dirname "$0")"
args=''
case "${1:-}" in
  --community) args='--community --publish'; name=gpm-briefing-community ;;
  '') name=gpm-briefing-releases ;;
  *) exit 2 ;;
esac
dir="$HOME/.config/systemd/user"
mkdir -p "$dir"
cat >"$dir/$name.service" <<EOF
[Unit]
Description=GPM public briefing feeds
[Service]
Type=oneshot
WorkingDirectory=$PWD
ExecStart=/usr/bin/python3 -B briefing_topics.py $args
TimeoutStartSec=160
UMask=0077
EOF
cat >"$dir/$name.timer" <<EOF
[Unit]
Description=Refresh GPM public briefing feeds every ten minutes
[Timer]
OnActiveSec=10s
OnUnitActiveSec=10min
AccuracySec=15s
[Install]
WantedBy=timers.target
EOF
systemctl --user daemon-reload
systemctl --user enable --now "$name.timer"
