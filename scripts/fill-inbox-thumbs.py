#!/usr/bin/env python3
"""为云端库中的飞书收件箱图片条目补齐 base64 缩略图。

云端 lark-cli 已登录飞书用户身份，可按 image_key 下载原图；
缩略图写入 blobs 里的 video-ledger-peer.json，供所有设备共用。
"""
import base64
import hashlib
import io
import json
import sqlite3
import subprocess
import sys
from pathlib import Path

from PIL import Image

HOME = Path.home()
DB_URL = "postgres://gpm@127.0.0.1:5432/gpm"
BLOB_KEY = "video-ledger-peer.json"
QUEUE_DB = HOME / ".local/share/competitor-flow/inbox/inbox.sqlite3"
LARK = HOME / ".local/feishu-cloud/lark-cli"
MAX_B64 = 190000  # video-inbox.js 过滤上限 200000，留余量


def psql(query):
    # 通过 stdin 传 SQL，避免 base64 内容超过 ARG_MAX
    r = subprocess.run(["psql", DB_URL, "-qAt"], input=query, capture_output=True, text=True)
    if r.returncode:
        raise RuntimeError(r.stderr.strip())
    return r.stdout.strip()


def load_peer():
    data = psql(f"SELECT content FROM blobs WHERE key='{BLOB_KEY}'")
    return json.loads(base64.b64decode(data))


def save_peer(peer):
    content = base64.b64encode(json.dumps(peer, ensure_ascii=False, separators=(",", ":")).encode()).decode()
    size = len(base64.b64decode(content))
    psql(f"UPDATE blobs SET content='{content}', size={size}, updated_at=now() WHERE key='{BLOB_KEY}'")


def lookup(db, at):
    row = db.execute(
        "SELECT id, payload FROM queue WHERE created BETWEEN ? AND ? "
        "AND json_extract(payload,'$.type')='image' ORDER BY abs(created-?) LIMIT 1",
        (at - 5, at + 5, at),
    ).fetchone()
    if not row:
        return None, None
    keys = json.loads(row[1]).get("resources") or []
    return (keys[0], row[0]) if keys else (None, None)


def fetch_image(key, mid):
    name = hashlib.sha256(key.encode()).hexdigest()[:24]
    found = sorted(QUEUE_DB.parent.glob(name + "*"))
    if len(found) == 1 and found[0].is_file():
        return found[0]
    r = subprocess.run(
        [str(LARK), "im", "+messages-resources-download", "--as", "user",
         "--type", "image", "--message-id", mid, "--file-key", key, "--output", name],
        cwd=QUEUE_DB.parent, capture_output=True, text=True, timeout=90,
    )
    found = sorted(QUEUE_DB.parent.glob(name + "*"))
    if r.returncode or len(found) != 1 or not found[0].is_file():
        raise RuntimeError(f"下载失败 {key}: {r.stdout[:200]} {r.stderr[:200]}")
    return found[0]


def to_thumb(path):
    with Image.open(path) as im:
        im = im.convert("RGB")
        for longest, quality in [(640, 80), (480, 70), (360, 60)]:
            im.thumbnail((longest, longest))
            buf = io.BytesIO()
            im.save(buf, "JPEG", quality=quality, optimize=True)
            b64 = base64.b64encode(buf.getvalue()).decode()
            if len(b64) <= MAX_B64:
                return b64
    return ""


def main():
    peer = load_peer()
    recent = peer.get("inbox", {}).get("recent", [])
    targets = [r for r in recent if r.get("kind") == "图片" and not r.get("thumbs")]
    if not targets:
        print("无待补图片")
        return 0
    db = sqlite3.connect(str(QUEUE_DB))
    filled = 0
    for r in targets:
        try:
            key, mid = lookup(db, r["at"])
            if not key:
                print(f"跳过 {r['at']}: 未找到 image_key", file=sys.stderr)
                continue
            b64 = to_thumb(fetch_image(key, mid))
            if not b64 or not b64.startswith("/9j/"):
                print(f"跳过 {r['at']}: 缩略图超限或格式不符", file=sys.stderr)
                continue
            r["thumbs"] = [b64]
            filled += 1
        except Exception as e:
            print(f"失败 {r['at']}: {e}", file=sys.stderr)
    if filled:
        save_peer(peer)
    print(f"已补 {filled}/{len(targets)} 张图片")
    return 0


if __name__ == "__main__":
    main()
