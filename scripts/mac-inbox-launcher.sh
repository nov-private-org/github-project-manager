#!/bin/bash
# Managed Mac installation. Never fall back to an old embedded server.
set -eu
base=http://127.0.0.1:8935
ready() {
  curl -fsS --max-time 3 -H 'x-repo-board: 1' "$base/api/v2/owner/inbox-processing" 2>/dev/null | grep -q '"local":true'
}
if ! ready; then
  launchctl kickstart "gui/$(id -u)/local.gpm.backend" 2>/dev/null || true
  for _ in {1..12}; do
    sleep 1
    if ready; then break; fi
  done
  if ! ready; then
    osascript -e 'display alert "本机 GPM 暂不可用" message "请检查本机服务和数据库连接后重新打开。未启动旧版，也未切到云端。"'
    exit 1
  fi
fi
open "$base/radar#inbox"
