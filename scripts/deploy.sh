#!/usr/bin/env bash
# 一键上线：构建前端 → 全量同步到云服务器 → 重启服务 → 验证
# 用法: bash scripts/deploy.sh
set -euo pipefail
cd "$(dirname "$0")/.."

REMOTE="ubuntu@110.42.226.78"
SSH="ssh -o BatchMode=yes -o ConnectTimeout=8"

echo "== 1/4 构建 React 前端"
if [ -f web/package.json ]; then
  (cd web && npm run build) 2>&1 | tail -2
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
code=$($SSH "$REMOTE" 'cd ~/repo-board && node' <<'NODE'
const fs = require('node:fs');
const https = require('node:https');
const path = require('node:path');
const file = path.join(require('node:os').homedir(), '.repo-board', 'settings.json');
let cfg;
try { cfg = JSON.parse(fs.readFileSync(file, 'utf8')); }
catch { console.error('部署验证无法读取工作台配置'); process.exit(1); }
const auth = cfg.accessPass ? (cfg.gateUser || 'board') + ':' + cfg.accessPass : undefined;
const expected = fs.readFileSync('web/dist/index.html');
const req = https.get('https://gpm.quads.ltd/', {auth, timeout:10000}, res => {
  const chunks = [];
  res.on('data', chunk => chunks.push(chunk));
  res.on('end', () => {
    if (res.statusCode === 200 && !Buffer.concat(chunks).equals(expected)) {
      console.error('首页与本次构建不一致');
      process.exitCode = 1;
    }
    console.log(res.statusCode);
  });
});
req.on('timeout', () => req.destroy());
req.on('error', () => { console.error('线上首页请求失败'); process.exitCode = 1; });
NODE
)
echo "https://gpm.quads.ltd -> $code"
[ "$code" = "200" ] && echo "部署完成 ✓" || { echo "警告:线上验证异常"; exit 1; }
