import unittest
from unittest.mock import patch
import briefing_topics as b


class TopicsTest(unittest.TestCase):
    def test_release_scope(self):
        xml = '<feed><entry><title>v2</title><link href="https://github.com/a/b/releases/tag/v2"/><updated>2026-12-01T00:00:00Z</updated><content>new features</content></entry></feed>'
        rows = b.rows_for(xml, 'Vite', '前端', 'https://github.com/a/b')
        self.assertIn('new features', rows[0]['title'])
        self.assertEqual(b.rows_for(xml, 'Vite', '前端', 'https://github.com/a/c'), [])

    def test_unrelated_perks_and_failure(self):
        xml = '<rss><item><title>饮品优惠</title><link>https://linux.do/t/1</link><pubDate>2026-12-01T00:00:00Z</pubDate></item></rss>'
        self.assertFalse(b.rows_for(xml, '福利', '社区', 'https://linux.do'))
        with patch.object(b, 'get', return_value=xml.replace('饮品','算力')):
            old = b.collect(b.COMMUNITY[:1], {}, 1796083201)
        with patch.object(b, 'get', side_effect=OSError()):
            new = b.collect(b.COMMUNITY[:1], old, 1796083212)
        self.assertEqual(old['sources'], new['sources'])
        self.assertEqual(len(new['sources'][0]['rows']), 1)
