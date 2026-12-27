"""Private inbox transcription must not depend on public web trial endpoints."""
import sys
import types
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

with patch.dict(sys.modules, vt_bili=types.ModuleType("vt_bili")):
    import video_source as source


class OfflineTest(unittest.TestCase):
    def setUp(self):
        self.srv, self.jobs = Mock(), Mock()
        self.srv.transcribe_long.return_value = ("识别结果", [])
        self.srv.read_wav.return_value = [0.0]
        scope = patch.dict(sys.modules, server=self.srv, vt_jobs=self.jobs)
        scope.start()
        self.addCleanup(scope.stop)

    def test_transcribe_without_public_api(self):
        with patch("urllib.request.urlopen", side_effect=AssertionError("public api")):
            self.assertEqual(source.offline_audio({"url": "https://a.bilivideo.com/file"}), "识别结果")
        self.assertFalse(Path(self.jobs._download.call_args.args[1]).parent.exists())
        self.srv.transcribe_long.assert_called_once()

    def test_reject_unknown_cdn(self):
        self.srv.is_allowed_media_url.return_value = False
        with self.assertRaises(ValueError):
            source.offline_audio({"url": "https://example.org/audio"})
        self.jobs._download.assert_not_called()

    def test_silence_is_not_text(self):
        self.srv.transcribe_long.return_value = ("  ", [])
        self.assertEqual(source.offline_audio({"url": "https://a.bilivideo.com/file"}), "")


if __name__ == "__main__":
    unittest.main()
