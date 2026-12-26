import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import x_watch


class WatchTest(unittest.TestCase):
    def test_minute_merge_fallback_and_reuse(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(x_watch, 'timeline') as fetch:
            root = Path(tmp)
            row = dict(topics=[], title='中文测试', at=999, url='https://x.com/poteto/status/123')
            fetch.side_effect = lambda handle, now: [row, row] if handle == 'poteto' else None
            x_watch.refresh(root, 1000)
            self.assertEqual(fetch.call_count, 5)
            fetch.side_effect = None
            fetch.return_value = None
            x_watch.refresh(root, 1060)
            sources = json.loads((root/'x-watch.json').read_text())['sources']
            self.assertEqual([s['rows'] for s in sources if s['rows']], [[row]])
            self.assertEqual(max(s['fxAt'] for s in sources), 1000)
            self.assertEqual(fetch.call_count, 10)
