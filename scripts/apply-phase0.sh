#!/usr/bin/env bash
# Phase 0 防爆笼子 + Nginx /api/v2 限流：在腾讯云服务器上以 root 执行（sudo bash scripts/apply-phase0.sh）。
# 只改 repo-board.service drop-in、/etc/nginx/conf.d/gpm-v2-limit.conf 与 gpm-quads 站点的 location /api/v2/，不碰任何无关服务。
set -euo pipefail

if [ "$(id -u)" -ne 0 ]; then echo "请用 sudo 运行 apply-phase0.sh" >&2; exit 1; fi

TS="$(date +%Y%m%d-%H%M%S)"
BK="/var/backups/gpm-phase0/${TS}"
mkdir -p "$BK"

UNIT="/etc/systemd/system/repo-board.service"
DROP_DIR="/etc/systemd/system/repo-board.service.d"
DROP_FILE="${DROP_DIR}/10-batch1-limits.conf"
NGX_SITE="/etc/nginx/sites-enabled/gpm-quads"
NGX_ZONE="/etc/nginx/conf.d/gpm-v2-limit.conf"

cp -a "$UNIT" "${BK}/repo-board.service"
[ -d "$DROP_DIR" ] && cp -a "$DROP_DIR" "${BK}/dropins"
cp -a "$NGX_SITE" "${BK}/gpm-quads"
[ -f "$NGX_ZONE" ] && cp -a "$NGX_ZONE" "${BK}/gpm-v2-limit.conf"
ln -sfn "$BK" /var/backups/gpm-phase0/latest

# 1. systemd drop-in（合并已有 NODE_OPTIONS）
EXISTING_NO="$(systemctl show repo-board -p Environment --value | tr ' ' '\n' | grep '^NODE_OPTIONS=' | head -1 | cut -d= -f2- || true)"
CLEAN_NO="$(printf '%s' "$EXISTING_NO" | sed -E 's/--max-old-space-size=[0-9]+//g; s/  +/ /g; s/^ //; s/ $//')"
MERGED_NO="${CLEAN_NO:+$CLEAN_NO }--max-old-space-size=384"

mkdir -p "$DROP_DIR"
cat > "$DROP_FILE" <<EOF
[Service]
MemoryMax=512M
CPUQuota=150%
OOMScoreAdjust=800
LimitNOFILE=4096
Restart=always
Environment="NODE_OPTIONS=${MERGED_NO}"
EOF

# 2. Nginx 限流 zone（http 上下文）与站点 location /api/v2/
cat > "$NGX_ZONE" <<'EOF'
# GPM /api/v2/ Agent 接口限流：20r/s，burst=40 nodelay
limit_req_zone $binary_remote_addr zone=gpm_v2_api:10m rate=20r/s;
EOF

python3 - <<'PY'
from pathlib import Path
p = Path('/etc/nginx/sites-enabled/gpm-quads')
s = p.read_text()
if 'location /api/v2/' not in s:
    loc = '''
    location /api/v2/ {
        limit_req zone=gpm_v2_api burst=40 nodelay;
        proxy_pass http://127.0.0.1:8935;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_buffering off;
        proxy_read_timeout 300s;
    }
'''
    marker = '    server_name gpm.quads.ltd;'
    pos = s.find(marker)
    if pos < 0:
        raise SystemExit('gpm-quads 中找不到 server_name')
    insert_at = pos + len(marker)
    s = s[:insert_at] + '\n' + loc.rstrip('\n') + s[insert_at:]
    # 第一个 server_name 是 443 SSL server（80 跳转块在其后）
    p.write_text(s)
PY

if ! nginx -t; then
  echo "nginx -t 失败，回滚 Nginx 配置，绝不 reload" >&2
  cp -a "${BK}/gpm-quads" "$NGX_SITE"
  rm -f "$NGX_ZONE"
  nginx -t
  exit 1
fi

systemctl daemon-reload
systemctl reload nginx
systemctl restart repo-board
sleep 2
systemctl is-active repo-board
nginx -t
echo "Phase 0 保护已生效，备份目录: $BK"
