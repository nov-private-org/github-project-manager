#!/bin/bash
# 发布构建：DMG（macOS）+ ZIP（Windows）+ DEB（Linux，附 tar.gz）
# 三平台同一形态：内嵌便携 Node，双击启动本地服务并自动开浏览器，零系统依赖
set -e
cd "$(dirname "$0")/.."
VER=0.0.1
OUT=build-release
CACHE=$OUT/.nodecache
mkdir -p "$CACHE"

echo "== 构建前端 =="
(cd web && npx vite build >/dev/null 2>&1) || { echo "vite build 失败"; exit 1; }

echo "== 解析最新 Node v22 =="
NV=$(curl -fsSL https://nodejs.org/dist/latest-v22.x/SHASUMS256.txt | head -1 | sed -E 's/.*node-(v[0-9.]+)-.*/\1/')
echo "node $NV"
dl() { [ -f "$CACHE/$1" ] || { echo "下载 $1"; curl -fSL "https://nodejs.org/dist/$NV/$1" -o "$CACHE/$1"; }; }
dl "node-$NV-win-x64.zip"
dl "node-$NV-linux-x64.tar.xz"
dl "node-$NV-darwin-arm64.tar.gz"

# 共用 payload：运行时文件（不含源码/仓库杂物）
payload() { # $1=dest
  rm -rf "$1"; mkdir -p "$1"
  cp server.js index.html package.json "$1/" 2>/dev/null || cp server.js index.html "$1/"
  cp -R cloud "$1/"
  rm -rf "$1/cloud/.wrangler"  # wrangler 构建缓存，含坏符号链接
  mkdir -p "$1/web"; cp -R web/dist "$1/web/"
}

NOTE='仓库看板 v'$VER'
首次使用两步配置（都在页面里完成）：
1. GitHub OAuth App Client ID——github.com/settings/developers 建 OAuth App（勾 Enable Device Flow），把 Client ID 贴进登录页
2. 模型 API Key（可选）——AI 助手/想法管线要用模型时，点模型旁边的 ⚙️ 配置；本地 CLI（豆包等）装了就直接免费用
数据全部存在本机 ~/.repo-board/，卸载删包即可，无残留。'

########## Windows ZIP ##########
echo "== Windows ZIP =="
WSTAGE=$OUT/win/repo-board
payload "$WSTAGE"
unzip -q -o "$CACHE/node-$NV-win-x64.zip" "node-$NV-win-x64/node.exe" -d "$OUT/win"
mv "$OUT/win/node-$NV-win-x64/node.exe" "$WSTAGE/node.exe"
rm -rf "$OUT/win/node-$NV-win-x64"
cat > "$WSTAGE/start-repo-board.bat" <<'BAT'
@echo off
cd /d "%~dp0"
start "" /min "%~dp0node.exe" "%~dp0server.js"
timeout /t 2 /nobreak >nul
start "" http://127.0.0.1:8935
BAT
echo "$NOTE" > "$WSTAGE/README.txt"
rm -f "$OUT/repo-board-${VER}-x86_64-pc-windows-msvc.zip"
(cd "$OUT/win" && zip -q -r "../repo-board-${VER}-x86_64-pc-windows-msvc.zip" "repo-board")
echo "  ✓ repo-board-${VER}-x86_64-pc-windows-msvc.zip"

########## Linux DEB + tar.gz ##########
echo "== Linux DEB =="
LSTAGE=$OUT/linux/payload
payload "$LSTAGE"
tar -xJf "$CACHE/node-$NV-linux-x64.tar.xz" -C "$OUT/linux" "node-$NV-linux-x64/bin/node"
mv "$OUT/linux/node-$NV-linux-x64/bin/node" "$LSTAGE/node"
chmod +x "$LSTAGE/node"
rm -rf "$OUT/linux/node-$NV-linux-x64"

# tar.gz 便携版（免 sudo）
TARSTAGE=$OUT/linux-tar/repo-board
rm -rf "$OUT/linux-tar"; mkdir -p "$OUT/linux-tar"; cp -R "$LSTAGE" "$TARSTAGE"
cat > "$TARSTAGE/start-repo-board.sh" <<'SH'
#!/bin/sh
cd "$(dirname "$0")"
if curl -s -o /dev/null --max-time 1 http://127.0.0.1:8935; then xdg-open http://127.0.0.1:8935 2>/dev/null; exit 0; fi
nohup ./node server.js >/dev/null 2>&1 &
sleep 2
xdg-open http://127.0.0.1:8935 2>/dev/null &
SH
chmod +x "$TARSTAGE/start-repo-board.sh"
echo "$NOTE" > "$TARSTAGE/README.txt"
(cd "$OUT/linux-tar" && tar -czf "../repo-board-${VER}-x86_64-unknown-linux-gnu.tar.gz" "repo-board")
echo "  ✓ repo-board-${VER}-x86_64-unknown-linux-gnu.tar.gz"

# DEB：/opt/repo-board + /usr/bin/repo-board + desktop 入口
DROOT=$PWD/$OUT/debroot
rm -rf "$DROOT"; mkdir -p "$DROOT/opt" "$DROOT/usr/bin" "$DROOT/usr/share/applications" "$DROOT/control"
cp -R "$LSTAGE" "$DROOT/opt/repo-board"
cat > "$DROOT/usr/bin/repo-board" <<'SH'
#!/bin/sh
cd /opt/repo-board
if curl -s -o /dev/null --max-time 1 http://127.0.0.1:8935; then xdg-open http://127.0.0.1:8935 2>/dev/null; exit 0; fi
nohup ./node server.js >/dev/null 2>&1 &
sleep 2
xdg-open http://127.0.0.1:8935 2>/dev/null &
SH
chmod +x "$DROOT/usr/bin/repo-board"
cat > "$DROOT/usr/share/applications/repo-board.desktop" <<'DSK'
[Desktop Entry]
Name=仓库看板
Comment=GitHub repo board (local server)
Exec=/usr/bin/repo-board
Type=Application
Icon=applications-development
Categories=Development;
DSK
cat > "$DROOT/control/control" <<EOF
Package: repo-board
Version: $VER
Architecture: amd64
Maintainer: cloud-prg
Section: devel
Priority: optional
Description: GitHub 仓库看板——双击启动的本地仓库管理面板（内嵌 Node.js，零依赖）
EOF
echo "2.0" > "$DROOT/debian-binary"
(cd "$DROOT/control" && tar -czf "$DROOT/control.tar.gz" control)
(cd "$DROOT" && tar -czf data.tar.gz opt usr)
(cd "$DROOT" && ar rc "repo-board_${VER}_amd64.deb" debian-binary control.tar.gz data.tar.gz)
mv "$DROOT/repo-board_${VER}_amd64.deb" "$OUT/"
echo "  ✓ repo-board_${VER}_amd64.deb"

########## macOS DMG（内嵌 node 后走既有脚本） ##########
echo "== macOS DMG =="
mkdir -p "$CACHE/darwin"
tar -xzf "$CACHE/node-$NV-darwin-arm64.tar.gz" -C "$CACHE/darwin" "node-$NV-darwin-arm64/bin/node" 2>/dev/null || true
export EMBED_NODE="$PWD/$CACHE/darwin/node-$NV-darwin-arm64/bin/node"
bash scripts/build-dmg.sh >/dev/null
cp "build-dmg/仓库看板.dmg" "$OUT/repo-board-${VER}-aarch64-apple-darwin.dmg"
echo "  ✓ repo-board-${VER}-aarch64-apple-darwin.dmg"

echo "== sha256 校验文件 =="
for f in "$OUT"/repo-board-*.dmg "$OUT"/repo-board-*.zip "$OUT"/repo-board-*.tar.gz "$OUT"/repo-board_*.deb; do
  (cd "$OUT" && echo "$(shasum -a 256 "$(basename "$f")" | cut -d' ' -f1)  $(basename "$f")" > "$(basename "$f").sha256")
done
echo "  ✓ .sha256 × 4"

echo ""
echo "== 产物清单 =="
ls -lh "$OUT"/*.zip "$OUT"/*.deb "$OUT"/*.dmg "$OUT"/*.tar.gz 2>/dev/null | awk '{print $NF, $5}'
