#!/usr/bin/env bash
# 一键上线：构建前端 → 全量同步到云服务器 → 重启服务 → 验证
# 用法: bash scripts/deploy.sh
set -euo pipefail
cd "$(dirname "$0")/.."

REMOTE="ubuntu@110.42.226.78"
SSH="ssh -o StrictHostKeyChecking=no -o ConnectTimeout=8"

echo "== 1/4 构建 React 前端"
if [ -f web/package.json ]; then
  (cd web && npx vite build) 2>&1 | tail -2
fi

echo "== 2/4 同步到云端"
rsync -az --delete \
  --exclude=.git \
  --exclude=node_modules \
  --exclude='*.log' \
  --exclude=nohup.out \
  ./ "$REMOTE:repo-board/"

echo "== 3/4 重启云端服务"
$SSH $REMOTE 'sudo systemctl restart repo-board && sleep 1.5 && sudo systemctl is-active repo-board'

echo "== 4/4 验证线上"
code=$(curl -s -m 10 -o /dev/null -w "%{http_code}" -u "who:qwerasdf" https://gpm.quads.ltd/)
echo "https://gpm.quads.ltd -> $code"
[ "$code" = "200" ] && echo "部署完成 ✓" || { echo "警告:线上验证异常"; exit 1; }
