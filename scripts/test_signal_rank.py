import unittest
from signal_rank import rank, hot, sample


class RankingTests(unittest.TestCase):
    def test_exclusion_dedup_and_diversity(self):
        items = [dict(key='a', group='x', relevance=1), dict(key='b', group='x', relevance=.95),
                 dict(key='c', group='y', relevance=.9), dict(key='a', relevance=.8),
                 dict(relevance=1, support=1, exclude=True), dict(relevance=1, noise=1)]
        self.assertEqual([i['index'] for i in rank(items)], [0, 2, 1, 5])

    def test_velocity_and_expiry(self):
        row = dict(url='a', title='AI', topics=['AI'], at=100, actions=5)
        sample(row, {}, 100)
        self.assertNotIn('growth', row)
        row2 = dict(row, actions=15)
        sample(row2, row, 400)
        self.assertEqual(row2['growth'], 120)
        source = dict(name='X', kind='X', rows=[row2, dict(row, title='AI!', url='b')])
        self.assertEqual(hot([source], 400), ['a'])
        self.assertEqual(hot([source], 400000), [])

    def test_hacker_news(self):
        from briefing import parse
        xml = """<rss><item><title>Redis release</title><link>https://example.org</link>
        <comments>https://news.ycombinator.com/item?id=12</comments>
        <description>Points: 10 Comments: 4</description>
        <pubDate>Sat, 26 Dec 2026 05:10:08 +0000</pubDate></item></rss>"""
        row = parse(xml, 'HN', 'https://news.ycombinator.com')[0]
        self.assertEqual(row['actions'], 18)
        self.assertIn('后端', row['topics'])
