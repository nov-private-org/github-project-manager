#!/bin/bash
# 打包 macOS DMG：.app 内含完整项目（server.js+web/dist+cloud），启动器找到系统 node 拉起服务并开浏览器
set -e
cd "$(dirname "$0")/.."
APP_NAME="仓库看板"
BUILD=build-dmg
STAGE=$BUILD/$APP_NAME.app/Contents

echo "== 确保前端已构建 =="
[ -d web/dist ] || (cd web && npx vite build)

echo "== 清理并组装 .app =="
rm -rf "$BUILD"
mkdir -p "$STAGE/MacOS" "$STAGE/Resources/app"

# 运行时需要的文件（不要 node_modules / 源码 / git）
cp server.js index.html package.json "$STAGE/Resources/app/" 2>/dev/null || cp server.js index.html "$STAGE/Resources/app/"
cp -R cloud "$STAGE/Resources/app/"
mkdir -p "$STAGE/Resources/app/web"
cp -R web/dist "$STAGE/Resources/app/web/"

# 内嵌便携 Node（发布构建时注入，零系统依赖）
if [ -n "$EMBED_NODE" ] && [ -x "$EMBED_NODE" ]; then
  cp "$EMBED_NODE" "$STAGE/Resources/node" && echo "内嵌 Node ✓"
fi

# Info.plist
cat > "$STAGE/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>仓库看板</string>
  <key>CFBundleDisplayName</key><string>仓库看板</string>
  <key>CFBundleIdentifier</key><string>com.repo-board.app</string>
  <key>CFBundleVersion</key><string>1.0</string>
  <key>CFBundleExecutable</key><string>launcher</string>
  <key>CFBundleIconFile</key><string>icon</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>LSMinimumSystemVersion</key><string>12.0</string>
</dict>
</plist>
PLIST

# 启动器：找 node（.app 环境没有用户 PATH，遍历常见位置+ nvm 最新版）→ 已在跑就只开浏览器 → 否则拉起服务并开浏览器
cat > "$STAGE/MacOS/launcher" <<'LAUNCH'
#!/bin/bash
PORT=8935
URL="http://127.0.0.1:$PORT"
DIR="$(cd "$(dirname "$0")/../Resources/app" && pwd)"

NODE=""
if [ -x "$DIR/../node" ]; then NODE="$DIR/../node"; fi
if [ -z "$NODE" ]; then
for c in /opt/homebrew/bin/node /usr/local/bin/node /usr/bin/node "$HOME"/.nvm/versions/node/*/bin/node; do
  [ -x "$c" ] && NODE="$c"
done
fi
[ -z "$NODE" ] && NODE="$(ls -1 "$HOME"/.nvm/versions/node/*/bin/node 2>/dev/null | sort -V | tail -1)"
if [ -z "$NODE" ]; then
  osascript -e 'display dialog "找不到 Node.js——请先到 nodejs.org 安装 LTS 版本" buttons {"好"} default button 1 with icon stop'
  exit 1
fi

# 端口已在服务：直接开页面退出（避免双开）
if lsof -ti:$PORT >/dev/null 2>&1; then
  open "$URL"
  exit 0
fi

( sleep 2; open "$URL" ) &
cd "$DIR"
exec "$NODE" server.js >/dev/null 2>&1
LAUNCH
chmod +x "$STAGE/MacOS/launcher"

echo "== 图标（📦 emoji 渲染） =="
mkdir -p "$BUILD/icon.iconset"
swift - "$BUILD/icon.iconset" <<'SWIFT' 2>/dev/null || echo "（emoji 图标渲染失败则用默认图标）"
import AppKit
let outDir = CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "icon.iconset"
let sizes: [(String,Int)] = [("16x16",16),("16x16@2x",32),("32x32",32),("32x32@2x",64),("128x128",128),("128x128@2x",256),("256x256",256),("256x256@2x",512),("512x512",512),("512x512@2x",1024)]
for (name,px) in sizes {
  let size = NSSize(width: px, height: px)
  let img = NSImage(size: size)
  img.lockFocus()
  let str = "\u{1F4E6}" as NSString
  let font = NSFont.systemFont(ofSize: CGFloat(px) * 0.78)
  let attrs: [NSAttributedString.Key: Any] = [.font: font]
  let ts = str.size(withAttributes: attrs)
  str.draw(at: NSPoint(x: (CGFloat(px)-ts.width)/2, y: (CGFloat(px)-ts.height)/2 + CGFloat(px)*0.02), withAttributes: attrs)
  img.unlockFocus()
  if let tiff = img.tiffRepresentation, let rep = NSBitmapImageRep(data: tiff), let png = rep.representation(using: .png, properties: [:]) {
    try? png.write(to: URL(fileURLWithPath: outDir + "/icon_\(name).png"))
  }
}
SWIFT
if ls "$BUILD/icon.iconset"/icon_*.png >/dev/null 2>&1; then
  iconutil -c icns "$BUILD/icon.iconset" -o "$STAGE/Resources/icon.icns" && echo "icon.icns ✓"
fi

echo "== ad-hoc 签名（减少 Gatekeeper 摩擦） =="
codesign --force --deep --sign - "$BUILD/$APP_NAME.app" 2>/dev/null && echo "签名 ✓" || echo "（签名跳过）"

echo "== 打 DMG =="
mkdir -p "$BUILD/dmgroot"
cp -R "$BUILD/$APP_NAME.app" "$BUILD/dmgroot/"
ln -s /Applications "$BUILD/dmgroot/Applications"
hdiutil create -volname "$APP_NAME" -srcfolder "$BUILD/dmgroot" -ov -format UDZO "$BUILD/$APP_NAME.dmg" >/dev/null
echo ""
echo "✓ 产物：$BUILD/$APP_NAME.dmg （$(du -h "$BUILD/$APP_NAME.dmg" | cut -f1 | tr -d ' ')）"
