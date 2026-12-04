#!/bin/bash
# 启动仓库看板（数据实时来自 GitHub；登录走 Device Flow，token 与模型 key 存 ~/.repo-board）
cd "$(dirname "$0")"
PORT="${PORT:-8935}"
export PORT
lsof -ti tcp:$PORT | xargs kill 2>/dev/null
sleep 0.5
nohup node server.js > server.log 2>&1 &
sleep 1
echo "看板已启动: http://127.0.0.1:$PORT"
