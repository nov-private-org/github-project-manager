#!/bin/bash
# 启动仓库看板（数据实时来自 GitHub；登录走 Device Flow，token 与模型 key 存 ~/.repo-board）
cd "$(dirname "$0")"
PORT="${PORT:-8935}"
export PORT
# macOS Homebrew 的 libpq 是 keg-only，psql/pg_dump 默认不在 PATH，
# 不补上会导致 dbstore 启动时 spawnSync psql ENOENT；Linux 无这些目录会自动跳过
for _pgbin in /opt/homebrew/opt/libpq/bin /usr/local/opt/libpq/bin; do
  [ -d "$_pgbin" ] && PATH="$_pgbin:$PATH"
done
export PATH
# 飞书收件箱 sqlite 与图片附件在 Mac 本地（competitor-flow），core-api 默认是云端
# /home/ubuntu 路径；不指向本地会导致收件同步跳过、/inbox-attachment 图片全部 404
if [ -z "${GPM_INBOX_DB:-}" ] && [ -f "$HOME/.local/share/competitor-flow/inbox/inbox.sqlite3" ]; then
  export GPM_INBOX_DB="$HOME/.local/share/competitor-flow/inbox/inbox.sqlite3"
fi
# 维护到本地统一数据库（云端 Postgres，经 SSH 隧道，不暴露数据库端口）
CLOUD_HOST="${GPM_CLOUD_HOST:-ubuntu@110.42.226.78}"
TUNNEL_PORT="${GPM_DB_PORT:-5433}"
if ! timeout 2 psql "postgres://gpm@127.0.0.1:$TUNNEL_PORT/gpm" -tAc 'SELECT 1' >/dev/null 2>&1; then
  lsof -ti tcp:$TUNNEL_PORT | xargs kill 2>/dev/null
  # 隧道断了自动重连，避免数据库连接中断把服务拖垮
  (while true; do
     ssh -o BatchMode=yes -o ExitOnForwardFailure=yes -o ServerAliveInterval=30 -o ServerAliveCountMax=3 \
         -N -L "$TUNNEL_PORT:127.0.0.1:5432" "$CLOUD_HOST" 2>/dev/null
     sleep 3
   done) >/dev/null 2>&1 &
  for i in $(seq 1 40); do
    timeout 2 psql "postgres://gpm@127.0.0.1:$TUNNEL_PORT/gpm" -tAc 'SELECT 1' >/dev/null 2>&1 && break
    sleep 0.25
  done
fi
mkdir -p ~/.repo-board
cat > ~/.repo-board/db-conn.json <<EOF
{"url":"postgres://gpm@127.0.0.1:$TUNNEL_PORT/gpm"}
EOF
chmod 600 ~/.repo-board/db-conn.json
lsof -ti tcp:$PORT | xargs kill 2>/dev/null
sleep 0.5
# GitHub 分流：api.github.com 直连（快且稳），github.com 等走本地代理（直连不通）；国内 LLM API 全部直连（走代理慢且易被掐）
nohup env NODE_USE_ENV_PROXY=1 no_proxy="api.github.com,open.bigmodel.cn,api-inference.modelscope.cn,qianfan.baidubce.com,api.siliconflow.cn,${no_proxy}" NO_PROXY="api.github.com,open.bigmodel.cn,api-inference.modelscope.cn,qianfan.baidubce.com,api.siliconflow.cn,${NO_PROXY}" node server.js >> server.log 2>&1 &
sleep 1
echo "看板已启动: http://127.0.0.1:$PORT"
