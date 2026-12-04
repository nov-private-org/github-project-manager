#!/bin/bash
# 启动仓库看板（本地零存储，全部数据实时来自 gh → GitHub）
cd "$(dirname "$0")"
pkill -f "node.*repo-board.*server.js" 2>/dev/null
nohup node server.js > server.log 2>&1 &
sleep 1
echo "看板已启动: http://127.0.0.1:8935"
