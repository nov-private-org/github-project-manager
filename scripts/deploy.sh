#!/usr/bin/env bash
# 一键上线：构建前端（支持沙箱绕过）→ 全量同步到云服务器 → 安装 core-api 隔离依赖 → 重启并验证
# 用法: bash scripts/deploy.sh
# 可选环境变量：SKIP_WEB_BUILD=1（复用本地已构建好的 web/dist）、SKIP_PHASE0=1（不重复跑 Phase 0 保护脚本）
set -euo pipefail
cd "$(dirname "$0")/.."

REMOTE="ubuntu@110.42.226.78"
SSH="ssh -o BatchMode=yes -o ConnectTimeout=8"

echo "== 1/5 构建 React 前端"
if [ "${SKIP_WEB_BUILD:-0}" != "1" ] && [ -f web/package.json ]; then
  if ! (cd web && npm run build); then
    echo "npm run build 失败，尝试 Vite JS API 沙箱兼容构建（copyPublicDir:false, emptyOutDir:false）"
    (cd web && node --input-type=module -e "
import { build } from 'vite';
import fs from 'node:fs';
import path from 'node:path';
await build({ build: { copyPublicDir: false, emptyOutDir: false } });
fs.mkdirSync('dist', { recursive: true });
if (fs.existsSync('public')) for (const f of fs.readdirSync('public')) {
  const s = path.join('public', f);
  if (fs.statSync(s).isFile()) fs.copyFileSync(s, path.join('dist', f));
}
")
  fi
fi
[ -f web/dist/index.html ] || { echo "缺少 web/dist/index.html" >&2; exit 1; }

if grep -q 'gpm-ui-pick' web/dist/index.html || grep -rlF --include='*.js' 'data-ui-source' web/dist/assets >/dev/null; then
  echo "本地元素定位构建不能部署，请重新构建生产版" >&2
  exit 1
fi

# Test the exact production build, including releases that skip the build step.
node scripts/resume-e2e.cjs

echo "== 2/5 部署前备份远端代码目录与关键配置（供一键回滚）"
BACKUP_NAME="${BACKUP_PREFIX:-repo-board-pre-batch1}-$(date +%Y%m%d-%H%M%S).tar.gz"
[[ "$BACKUP_NAME" =~ ^[a-zA-Z0-9._-]+$ ]] || { echo "备份名称无效" >&2; exit 1; }
$SSH "$REMOTE" "umask 077; mkdir -p ~/backups && tar -czf ~/backups/${BACKUP_NAME}.partial --exclude='repo-board/build-dmg' --exclude='repo-board/build-release' --exclude='repo-board/web/node_modules' --exclude='repo-board/core-api/node_modules' --exclude='repo-board/server.log' -C ~ repo-board && mv ~/backups/${BACKUP_NAME}.partial ~/backups/${BACKUP_NAME} && echo '$BACKUP_NAME' > ~/backups/latest-pre-batch1.txt"
echo "远端回滚备份: ~/backups/${BACKUP_NAME}"

echo "== 3/5 同步代码到云端"
# Publish immutable chunks first. Open tabs can still import older chunks after index.html changes.
$SSH "$REMOTE" 'mkdir -p ~/repo-board/web/dist/assets'
rsync -azc web/dist/assets/ "$REMOTE:repo-board/web/dist/assets/"
rsync -azc --delete --exclude='/web/dist/assets/' --exclude='/.commandcode/' --exclude='/web/.playwright-cli/' \
  --exclude='/build-dmg/' --exclude='/build-release/' \
  --exclude=.git \
  --exclude=node_modules \
  --exclude='*.log' \
  --exclude=nohup.out \
  --exclude='随身笔记.md' \
  --exclude='.DS_Store' \
  ./ "$REMOTE:repo-board/"

echo "== 4/5 安装 core-api 独立依赖（pg 纯 JS，不进根目录 package.json）并执行迁移"
$SSH "$REMOTE" 'cd ~/repo-board/core-api && npm ci --omit=dev --no-audit --no-fund && node -e "require(\"pg\"); console.log(\"remote pg ok\")" && cd ~/repo-board && node -e "require(\"./core-api/db\").migrate(require(\"./core-api/db\").createPool()).then(()=>{console.log(\"migrations ok\");process.exit(0);}).catch(e=>{console.error(e.message);process.exit(1);});"'

if [ "${SKIP_PHASE0:-0}" != "1" ]; then
  $SSH "$REMOTE" 'sudo bash -s' < scripts/apply-phase0.sh
else
  $SSH "$REMOTE" 'sudo systemctl restart repo-board && sleep 1.5 && sudo systemctl is-active repo-board'
fi

echo "== 5/5 验证线上"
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

if [[ "${BACKUP_PREFIX:-repo-board-pre-batch1}" == repo-board-pre-batch1 ]]; then
  $SSH "$REMOTE" "bash -s -- '$BACKUP_NAME'" < scripts/rotate-deploy-backups.sh
fi
