"""飞书补图回归。所有图片均为内存样本，飞书和账本均不联网。"""
import contextlib
import importlib.util
import io
import json
from pathlib import Path
import sqlite3
import subprocess
import tempfile
import time
import unittest
from unittest.mock import patch

from PIL import Image

spec = importlib.util.spec_from_file_location(
    "thumbs", Path(__file__).resolve().parents[1] / "scripts/fill-inbox-thumbs.py")
thumbs = importlib.util.module_from_spec(spec)
spec.loader.exec_module(thumbs)


class FillQueueTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        thumbs.QUEUE_DB = self.root / "inbox.sqlite3"
        self.db = sqlite3.connect(thumbs.QUEUE_DB)
        self.addCleanup(self.db.close)
        self.db.execute("CREATE TABLE queue(id TEXT, created INTEGER, payload TEXT)")
        self.now = int(time.time())

    def add(self, mid, keys, kind="image", age=5):
        body = json.dumps({"type": kind, "resources": keys})
        self.db.execute("INSERT INTO queue VALUES(?,?,?)", (mid, (self.now - age) * 1000, body))
        self.db.commit()

    @staticmethod
    def download(args, cwd, **kwargs):
        dest = Path(cwd) / args[args.index("--output") + 1]
        Image.new("RGB", (4, 4)).save(dest, format="PNG")
        return subprocess.CompletedProcess(args, 0)

    def test_cloud_without_peer(self):
        self.add("om_current", ["img_new"])
        with patch.object(thumbs, "load_peer", return_value={}), \
                patch.object(thumbs, "save_peer") as save, \
                patch.object(subprocess, "run", side_effect=self.download) as call:
            thumbs.main()
            thumbs.main()
            call.assert_called_once()
            save.assert_not_called()
        image, = self.root.glob("*.png")
        self.assertEqual(len(image.stem), 24)
        self.assertEqual(image.stat().st_mode & 0o777, 0o600)
        with Image.open(image) as im:
            im.verify()

    def test_one_missing_per_round(self):
        self.add("om_post", ["file_skip", "img_first", "img_second"], "post")
        self.add("om_old", ["img_old"], age=86402)
        self.add("om_video", ["img_cover"], "media")
        self.add("video-derived", ["img_derivative"])
        with patch.object(subprocess, "run", side_effect=self.download) as call:
            for expected in [1, 2, 2]:
                thumbs.fill_queue_image(self.db, self.now)
                self.assertEqual(call.call_count, expected)
            self.assertTrue(all("om_post" in c.args[0] for c in call.call_args_list))

    def test_bad_image_is_never_published_and_retries_stop(self):
        self.add("om_wrong", ["img_wrong"])
        def truncated(args, cwd, **kwargs):
            (Path(cwd) / (args[-1] + ".png")).write_bytes(b"bad")
            return subprocess.CompletedProcess(args, 0)
        with patch.object(subprocess, "run", side_effect=truncated) as call, \
                contextlib.redirect_stderr(io.StringIO()):
            thumbs.fill_queue_image(self.db, self.now)
            thumbs.fill_queue_image(self.db, self.now)
            self.assertEqual(call.call_count, 1)
            with patch.object(thumbs.time, "time", return_value=self.now + 600):
                for _ in range(5):
                    thumbs.fill_queue_image(self.db, self.now)
            self.assertEqual(call.call_count, 3)
        self.assertFalse(list(self.root.glob("*.png")))


if __name__ == "__main__":
    unittest.main()
