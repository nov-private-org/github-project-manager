#!/usr/bin/env python3
"""为云端飞书收件队列补图，并为本机同步的条目补齐 base64 缩略图。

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
import tempfile
import time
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


def cached_image(name):
    for path in QUEUE_DB.parent.glob(name + ".*"):
        if (path.suffix.lower() in (".jpg", ".jpeg", ".webp", ".png")
                and path.is_file() and not path.is_symlink() and path.stat().st_size):
            return path
    return None


def fetch_image(key, mid):
    name = hashlib.sha256(key.encode()).hexdigest()[:24]
    existing = cached_image(name)
    if existing:
        return existing
    # 两个入口共用失败记录，避免每 20 秒重复请求不可用的资源。
    failed = QUEUE_DB.parent / (".image-retry-" + name)
    if failed.exists():
        stat = failed.stat()
        if stat.st_size >= 3 or time.time() - stat.st_mtime < 300:
            return None
    try:
        image = download_image(key, mid, name)
    except (OSError, ValueError, RuntimeError, subprocess.TimeoutExpired, Image.DecompressionBombError) as exc:
        with failed.open("ab") as marker:
            marker.write(b"1")
        raise RuntimeError("飞书图片暂未补齐") from exc
    failed.unlink(missing_ok=True)
    return image


def download_image(key, mid, name):
    with tempfile.TemporaryDirectory(dir=QUEUE_DB.parent) as folder:
        r = subprocess.run(
            [str(LARK), "im", "+messages-resources-download", "--as", "user",
             "--type", "image", "--message-id", mid, "--file-key", key, "--output", name],
            cwd=folder, capture_output=True, timeout=45,
        )
        files = list(Path(folder).glob(name + "*"))
        if r.returncode or len(files) != 1 or not files[0].is_file() or files[0].is_symlink():
            raise RuntimeError("飞书图片下载未完成")
        with Image.open(files[0]) as image:
            suffix = {"JPEG": ".jpg", "PNG": ".png", "WEBP": ".webp"}.get(image.format)
            if not suffix:
                raise RuntimeError("图片类型不支持")
            image.verify()
        with Image.open(files[0]) as image:
            image.load()
        files[0].chmod(0o600)
        return files[0].replace(QUEUE_DB.parent / (name + suffix))


def fill_queue_image(db, now):
    """Mac 快照可能停更。云端每轮只补近一天内的一张缺图。"""
    rows = db.execute(
        "SELECT id, payload FROM queue WHERE id GLOB 'om_*' AND created BETWEEN ? AND ? "
        "AND json_extract(payload,'$.type') IN ('image','post') ORDER BY created DESC",
        ((now - 86400) * 1000, now * 1000),
    )
    for mid, payload in rows:
        for key in json.loads(payload).get("resources") or []:
            if not isinstance(key, str) or not key.startswith("img_"):
                continue
            name = hashlib.sha256(key.encode()).hexdigest()[:24]
            if cached_image(name):
                continue
            try:
                if fetch_image(key, mid):
                    return
            except RuntimeError:
                print("飞书图片暂未补齐", file=sys.stderr)
                return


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
    db = sqlite3.connect(QUEUE_DB.as_uri() + "?mode=ro", uri=True)
    fill_queue_image(db, int(time.time()))
    peer = load_peer()
    recent = peer.get("inbox", {}).get("recent", [])
    targets = [r for r in recent if r.get("kind") == "图片" and not r.get("thumbs")]
    if not targets:
        print("本机快照无待补缩略图")
        return 0
    filled = 0
    for r in targets:
        try:
            key, mid = lookup(db, r["at"])
            if not key:
                print(f"跳过 {r['at']}: 未找到 image_key", file=sys.stderr)
                continue
            image = fetch_image(key, mid)
            if not image:
                continue
            b64 = to_thumb(image)
            if not b64 or not b64.startswith("/9j/"):
                print(f"跳过 {r['at']}: 缩略图超限或格式不符", file=sys.stderr)
                continue
            r["thumbs"] = [b64]
            filled += 1
        except Exception as e:
            print(f"图片处理失败 {type(e).__name__}", file=sys.stderr)
    if filled:
        save_peer(peer)
    print(f"已补 {filled}/{len(targets)} 张图片")
    return 0


if __name__ == "__main__":
    main()
