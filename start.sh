#!/bin/bash
# 启动仓库看板（本地零存储，全部数据实时来自 gh → GitHub）
cd "$(dirname "$0")"
# 释放 8935 端口上可能存活的旧实例（无论它从哪个目录启动）
fuser -k 8935/tcp 2>/dev/null
sleep 0.5
nohup node server.js > server.log 2>&1 &
sleep 1
echo "看板已启动: http://127.0.0.1:8935"
