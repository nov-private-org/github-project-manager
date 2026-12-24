#!/usr/bin/env bash
# GPM 第一批一键回滚脚本（在本地 Mac/Linux 运行，或上传到服务器后用 ON_SERVER=1 bash scripts/rollback-batch1.sh）。
# 用法：
#   bash scripts/rollback-batch1.sh                          # 自动使用部署前最新代码备份
#   BACKUP=/home/ubuntu/backups/xxx.tar.gz bash scripts/rollback-batch1.sh
# 动作：撤掉新 drop-in、daemon-reload、恢复原代码目录与 web/dist、reload nginx 恢复原站点配置、重启 repo-board 并健康验证。
set -euo pipefail

REMOTE="${ROLLBACK_REMOTE:-ubuntu@110.42.226.78}"
BACKUP="${BACKUP:-}"

run_remote() {
  ssh -o BatchMode=yes -o ConnectTimeout=10 "$REMOTE" "sudo bash -s" <<EOF
set -euo pipefail
TS="\$(date +%Y%m%d-%H%M%S)"

# 1. 撤掉本批 drop-in 并重新加载 systemd
rm -f /etc/systemd/system/repo-board.service.d/10-batch1-limits.conf
systemctl daemon-reload

# 2. 恢复原 git commit 代码（部署前全量目录快照，含当时的 web/dist）
BK_TAR="${BACKUP}"
if [ -z "\$BK_TAR" ]; then
  BK_TAR="\$(ls -1t /home/ubuntu/backups/repo-board-pre-batch1-*.tar.gz 2>/dev/null | head -1 || true)"
fi
if [ -n "\$BK_TAR" ] && [ -f "\$BK_TAR" ]; then
  TMP_EXTRACT="/home/ubuntu/.rollback-extract-\${TS}"
  mkdir -p "\$TMP_EXTRACT"
  tar -xzf "\$BK_TAR" -C "\$TMP_EXTRACT"
  # 若 tar 包根目录带 repo-board/ 前缀则向内对齐
  SRC_DIR="\$TMP_EXTRACT"
  if [ -d "\$TMP_EXTRACT/repo-board" ] && [ ! -f "\$TMP_EXTRACT/server.js" ]; then SRC_DIR="\$TMP_EXTRACT/repo-board"; fi
  rsync -a --delete --exclude=node_modules --exclude=server.log --exclude='*.log' "\$SRC_DIR/" /home/ubuntu/repo-board/
  rm -rf "\$TMP_EXTRACT"
  chown -R ubuntu:ubuntu /home/ubuntu/repo-board
  echo "已恢复代码备份: \$BK_TAR"
else
  echo "错误：未找到部署前代码备份包，未继续覆盖代码（请指定 BACKUP=路径）" >&2
  exit 2
fi

# 若恢复的版本含 core-api 依赖则确保 pg 可用，否则无需
if [ -f /home/ubuntu/repo-board/core-api/package.json ]; then
  (cd /home/ubuntu/repo-board/core-api && sudo -u ubuntu npm ci --omit=dev --no-audit --no-fund >/dev/null 2>&1 || true)
fi

# 3. 恢复 Nginx 站点配置并去掉本批限流 zone（nginx -t 失败立即回退，不影响线上）
if [ -L /var/backups/gpm-phase0/latest ] || [ -d /var/backups/gpm-phase0/latest ]; then
  cp -a /var/backups/gpm-phase0/latest/gpm-quads /etc/nginx/sites-enabled/gpm-quads
fi
rm -f /etc/nginx/conf.d/gpm-v2-limit.conf
if nginx -t; then
  systemctl reload nginx
else
  echo "Nginx 回滚配置 nginx -t 未通过，保留 drop-in 移除但仅重启旧代码前告警" >&2
fi

# 4. 重启 repo-board 并验证健康
systemctl restart repo-board
sleep 3
systemctl is-active repo-board
systemctl show repo-board -p MemoryMax -p CPUQuota -p OOMScoreAdjust
curl -fsS -o /dev/null -w "local /api/version HTTP %{http_code}\n" -H 'x-repo-board: 1' http://127.0.0.1:8935/api/version
systemctl is-active feishu-inbox.timer
echo "回滚完成 ✓"
EOF
}

run_remote
