import json
import tempfile
import unittest
from datetime import datetime
from pathlib import Path
from unittest.mock import patch

import briefing as b


class BriefingTest(unittest.TestCase):
    def test_author_and_noise(self):
        rows = [('Codex reset', 'https://x.com/Tibo/status/1'), ('RT @abc', 'https://x.com/Tibo/status/2'),
                ('AI', 'https://x.com/other/status/1'), ('AI', 'javascript:alert(1)')]
        xml = '<rss><channel>' + ''.join(
            f'<item><title>{title}</title><link>{url}</link><pubDate>Fri, 25 Dec 2026 22:49:48 GMT</pubDate></item>'
            for title, url in rows) + '</channel></rss>'
        posts = b.parse(xml, 'X', 'https://x.com/Tibo')
        self.assertEqual([r['title'] for r in posts], ['Codex reset'])

    def test_signal_requires_deadline_and_tibo(self):
        text = ('<section class="signal-bulletin" data-signal-url="https://x.com/thsottiaux/status/1">'
                'Codex reset expected <div class="signal-deadline"><time datetime="2026-12-27T00:00:00Z"></time></div></section>')
        self.assertEqual(b.forecast(text)['at'], 1798329600)
        row = dict(url=b.forecast(text)['url'], at=1798326000, title='reset')
        with patch.object(b, 'SOURCES', b.SOURCES[:1]), patch.object(b, 'fx', return_value={}), patch.object(b, 'quota', return_value=None), \
                patch.object(b, 'get', return_value=text.encode()) as get, patch.object(b, 'parse', return_value=[row]):
            data = b.collect({}, row['at'])
            get.side_effect = OSError()
            self.assertEqual(b.collect(data, row['at']+600)['signal']['checked'], row['at'])
        self.assertIsNone(b.forecast(text.replace('thsottiaux', 'random')))
        self.assertIsNone(b.forecast(text.replace('signal-deadline', 'date')))

    def test_stale_cache_and_deduplication(self):
        now = 1798329600
        row = dict(url='https://x.com/thsottiaux/status/1', at=now, title='reset')
        with patch.object(b, 'SOURCES', b.SOURCES[:1]), patch.object(b, 'fx', return_value={}), patch.object(b, 'quota', return_value=None), \
                patch.object(b, 'get', return_value=b'') as get, patch.object(b, 'parse', return_value=[row, row]):
            data = b.collect({}, now)
            get.side_effect = OSError()
            source = b.collect(data, now+600)['sources'][0]
            self.assertEqual(source['rows'], [row])
            self.assertEqual(source['checked'], now)
            self.assertFalse(b.collect(data, now+31*86400)['sources'][0]['rows'])

    def test_discovery_is_not_a_notification_source(self):
        self.assertFalse(set(b.AUTHORS) & set(b.DISCOVERY))
        rows = b.discovery_posts([dict(title='Merry Christmas', topics=[]),
                                  dict(title='GitHub notifications filtered', topics=[])])
        self.assertEqual(len(rows), 1)
        self.assertIn('去重', rows[0]['experiment'])
        self.assertTrue(all(s[1]=='发现' for s in b.SOURCES if s[0] in b.DISCOVERY.values()))

    def test_profile_retry_is_bounded_and_respects_throttling(self):
        with patch.object(b, 'fx', side_effect=[{'code': 404}, {'code': 500}]) as api:
            self.assertIsNone(b.timeline('poteto', 10))
            self.assertEqual(api.call_count, 2)
            self.assertIn('profile/id:2832427459/', api.call_args.args[0])
        with patch.object(b, 'fx', return_value={'code': 429}) as api:
            self.assertIsNone(b.timeline('poteto', 10))
            api.assert_called_once()

    def test_fx_author_filter_and_merge(self):
        now = 1798329600
        url = 'https://x.com/thsottiaux/status/123'
        post = dict(type='status', id='123', url=url, author=dict(screen_name='thsottiaux'),
                    text='Codex quota', created_timestamp=now)
        entries = [post, dict(post, replying_to={'status': '1'}), dict(post, reposted_by='other'),
                   dict(post, author={'screen_name': 'other'}), dict(post, url=url+'4'),
                   dict(post, created_timestamp=now-31*86400), None]
        with patch.object(b, 'fx', return_value={'results': entries}), patch.object(b, 'quota', return_value=None), \
                patch.object(b, 'SOURCES', b.SOURCES[:1]), patch.object(b, 'get', side_effect=OSError):
            self.assertEqual(len(b.timeline('thsottiaux', now)), 1)
            data = b.collect({}, now)
            self.assertEqual(b.collect(data, now)['sources'][0]['rows'],
                             [dict(title='Codex quota', url=url, at=now, topics=['AI'], actions=0)])

    def test_fx_rate_limit_backs_off_and_only_404_retries_by_id(self):
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            with patch.object(b, 'BASE', base), patch.object(b, 'subprocess') as sp, \
                    patch.object(b, 'time') as t:
                t.time.return_value = 1000
                sp.check_output.return_value = b'{"code":500}500'
                self.assertEqual(b.fx('profile/thsottiaux/statuses'), {'code': 500})
                self.assertEqual(sp.check_output.call_count, 1)
                # Inside the cooldown no HTTP request is made, and the timeline returns None.
                self.assertEqual(b.fx('profile/thsottiaux/statuses'), {'code': 429})
                self.assertIsNone(b.timeline('thsottiaux', 100))
                self.assertEqual(sp.check_output.call_count, 1)
                t.time.return_value = 1000+301
                sp.check_output.return_value = b'{"code":200,"results":[]}200'
                self.assertEqual(b.fx('profile/thsottiaux/statuses'), {'code': 200, 'results': []})
                self.assertEqual(sp.check_output.call_count, 2)
                self.assertFalse(b.fx_blocked())
        with patch.object(b, 'fx', side_effect=[{'code': 404}, {'code': 500}]) as api:
            self.assertIsNone(b.timeline('poteto', 10))
            self.assertEqual(api.call_count, 2)
            self.assertIn('profile/id:2832427459/', api.call_args.args[0])
        with patch.object(b, 'fx', return_value={'code': 500}) as api:
            self.assertIsNone(b.timeline('poteto', 10))
            api.assert_called_once()

    def test_fx_replies_are_captured_with_context(self):
        now = 1798329600
        url = 'https://x.com/thsottiaux/status/123'
        base = dict(type='status', id='123', author=dict(screen_name='thsottiaux'), created_timestamp=now)
        thread = dict(base, url=url, text='Update: resets again tomorrow', replying_to=dict(screen_name='thsottiaux', status='99'))
        other = dict(base, id='124', url='https://x.com/thsottiaux/status/124',
                     text='@someone @third Thanks, looking into it', replying_to=dict(screen_name='someone', status='5'))
        bare = dict(base, id='125', url='https://x.com/thsottiaux/status/125', text='@someone',
                    replying_to=dict(screen_name='someone', status='6'))
        fake = dict(base, id='126', url='https://x.com/thsottiaux/status/126', text='hi',
                    replying_to=dict(screen_name='someone'))
        repost = dict(thread, id='127', url='https://x.com/thsottiaux/status/127', reposted_by='other')
        with patch.object(b, 'fx', return_value={'results': [thread, other, bare, fake, repost]}):
            rows = {r['url']: r for r in b.timeline('thsottiaux', now)}
        self.assertEqual(set(rows), {url, 'https://x.com/thsottiaux/status/124'})
        self.assertEqual(rows[url]['title'], 'Update: resets again tomorrow')
        self.assertTrue(rows[url]['thread'])
        self.assertEqual(rows[url]['replyTo'], 'thsottiaux')
        self.assertEqual(rows['https://x.com/thsottiaux/status/124']['title'], 'Thanks, looking into it')
        self.assertFalse(rows['https://x.com/thsottiaux/status/124']['thread'])
        self.assertEqual(rows['https://x.com/thsottiaux/status/124']['replyTo'], 'someone')

    def test_fx_reply_translation_allowed(self):
        url = 'https://x.com/thsottiaux/status/123'
        post = dict(type='status', id='123', url=url, author=dict(screen_name='thsottiaux'),
                    replying_to=dict(screen_name='thsottiaux', status='99'),
                    translation=dict(text='明天会再重置', source_lang='en', target_lang='zh-cn'))
        row = dict(title='Resets again tomorrow', url=url, at=100)
        sources = [dict(kind='X', rows=[row])]
        with patch.object(b, 'fx', return_value={'status': post}):
            b.translate_posts(sources, {}, 100)
        self.assertEqual(row.get('zh'), '明天会再重置')

    def test_fx_translation_cache_and_fallback(self):
        url = 'https://x.com/thsottiaux/status/123'
        post = dict(type='status', id='123', url=url, author=dict(screen_name='thsottiaux'),
                    translation=dict(text='圣诞快乐', source_lang='en', target_lang='zh-cn'))
        row = dict(title='Merry Christmas', url=url, at=100)
        sources = [dict(kind='X', rows=[row, dict(title='中文 Codex', url=url+'1')])]
        with patch.object(b, 'fx', return_value={'status': post}) as api:
            b.translate_posts(sources, {}, 100)
            self.assertEqual(row['zh'], '圣诞快乐')
            self.assertEqual(row['title'], 'Merry Christmas')
            previous = json.loads(json.dumps(dict(sources=sources)))
            del row['zh']
            b.translate_posts(sources, previous, 200)
            self.assertEqual(row.pop('zh'), '圣诞快乐')
            api.assert_called_once_with('status/123?lang=zh-cn')
            api.return_value = {}
            b.translate_posts(sources, {}, 300)
            self.assertNotIn('zh', row)
            b.translate_posts(sources, dict(sources=sources), 400)
            self.assertEqual(api.call_count, 2)

    def test_verified_read_is_account_bound_and_omits_private_fields(self):
        now = 1798329600
        meter = dict(limitId='codex', planType='prolite', secondary=dict(
            usedPercent=15, windowDurationMins=10080, resetsAt=now+3600))
        data = dict(rateLimits=meter, accountId='first')
        with tempfile.TemporaryDirectory() as folder:
            read = lambda: b.codex_usage.verified(data, Path(folder), now)
            self.assertEqual(read(), dict(at=now, used=15, reset=now+3600, plan='Pro 100', verified=True))
            data['accountId'] = 'different'
            self.assertIsNone(read())
            data['accountId'] = 'first'
            meter['secondary']['windowDurationMins'] = 300
            self.assertIsNone(read())

    def test_only_weekly_numbers_leave_device(self):
        now = 1798329600
        with tempfile.TemporaryDirectory() as temp, patch.object(b, 'HOME', Path(temp)):
            folder = b.HOME / '.codex/sessions' / datetime.fromtimestamp(now).strftime('%Y/%m/%d')
            folder.mkdir(parents=True)
            event = dict(timestamp='2026-12-27T00:00:00Z', payload=dict(type='token_count', extra='private',
                         rate_limits=dict(limit_id='codex', secondary=dict(window_minutes=10080, used_percent=10, resets_at=now+3600))))
            (folder/'test.jsonl').write_text(json.dumps(event, separators=(',', ':')))
            self.assertEqual(b.quota(now), dict(at=now, used=10, reset=now+3600))
            event['payload']['rate_limits']['plan_type'] = 'prolite'
            (folder/'test.jsonl').write_text(json.dumps(event, separators=(',', ':')))
            self.assertEqual(b.quota(now)['plan'], 'Pro 100')
            self.assertIsNone(b.quota(now+3600))


if __name__ == '__main__':
    unittest.main()
