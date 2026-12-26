#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
base="$HOME/.local/share/gpm-briefing"
label=local.gpm.briefing
plist="$HOME/Library/LaunchAgents/$label.plist"
mkdir -p "$base" "$HOME/Library/LaunchAgents"
install -m 700 briefing.py codex_usage.py signal_rank.py "$base/"
# RSSHub only listens on loopback. Use the Mac's existing HTTP proxy when configured.
proxy=()
if [ -n "${BRIEFING_PROXY_PORT:-}" ]; then
  [[ "$BRIEFING_PROXY_PORT" =~ ^[0-9]+$ ]]
  proxy=(-e "PROXY_URI=http://host.docker.internal:$BRIEFING_PROXY_PORT")
fi
if docker container inspect gpm-rsshub >/dev/null 2>&1; then
  docker start gpm-rsshub >/dev/null
else
  docker run -d --name gpm-rsshub --restart unless-stopped --memory 900m \
    -p 127.0.0.1:12890:1200 -e DISABLE_TELEMETRY=true -e CACHE_EXPIRE=600 \
    ${proxy[@]+"${proxy[@]}"} \
    diygod/rsshub@sha256:8d5cfdc37a884e959c424b63b7c3e74828318a1f39fa55c736581c714792ffff
fi
python3 - "$plist" "$label" "$base" "${BRIEFING_PROXY_PORT:-}" "$(command -v codex)" <<'PY'
import plistlib, sys
file, label, base, port, codex = sys.argv[1:]
env = {'https_proxy': 'http://127.0.0.1:'+port} if port else {}
if codex:
    env['GPM_CODEX_BIN'] = codex
with open(file, 'wb') as out:
    plistlib.dump(dict(Label=label, ProgramArguments=[sys.executable, '-B', base+'/briefing.py'],
                       EnvironmentVariables=env, StartInterval=300, RunAtLoad=True), out)
PY
domain="gui/$(id -u)"
launchctl bootout "$domain/$label" 2>/dev/null || true
launchctl bootstrap "$domain" "$plist"
