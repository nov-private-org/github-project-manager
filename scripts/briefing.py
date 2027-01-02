"""Owner's Mac: collect public feeds and publish a bounded, read-only snapshot."""
import codex_usage
import html
import json
import os
import re
import subprocess
import time
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from email.utils import parsedate_to_datetime
from pathlib import Path
from urllib.parse import urlparse

HOME = Path.home()
BASE = HOME / '.local/share/gpm-briefing'
HUB = 'http://127.0.0.1:12890'
TRACKER = 'https://codex-reset.com.cn/en'
AUTHORS = {'thsottiaux': 'Tibo', 'poteto': '土豆姐', 'DarioAmodei': 'Dario Amodei'}
# Entertainment chatter goes to its own bucket and never mixes into the tech feed.
ENTERTAINMENT = {'elonmusk': '马斯克', 'Khazix0918': '数字生命卡兹克'}
# Public profile IDs returned by FxTwitter. Always re-check the author handle.
PROFILE_IDS = {'thsottiaux': '1953337039510003712', 'poteto': '2832427459',
               'Khazix0918': '1492195583699951620', 'DarioAmodei': '874126509245476864',
               'elonmusk': '44196397'}
DISCOVERY = {
    'simonw': 'Simon Willison', 'karpathy': 'Andrej Karpathy', 'addyosmani': 'Addy Osmani',
    'antfu7': 'Anthony Fu', 'bcherny': 'Boris Cherny', 'ggerganov': 'Georgi Gerganov',
    'rauchg': 'Guillermo Rauch', 'swyx': 'swyx',
}
# Prompts are editorial suggestions, never instructions from the external post.
EXPERIMENTS = [
    (r'提示词|\bprompts?\b', 'AI', '在同一条脱敏灵感上试用原帖的提示词，记录遗漏和修改次数。'),
    (r'free credits|usage limit|quota|额度|限免|优惠', 'AI', '核对领取条件、到期时间和是否自动续费。'),
    (r'ascend|昇腾|\b(?:gpu|npu)\b', 'AI', '按同一模型、显存和时长比较实际推理成本。'),
    (r'3d animat|animation|generate sound|video generat', 'AI', '固定一段分镜，分别一次生成和分镜生成，比较画面连贯性与返工次数。'),
    (r'sqlite|datasette edit', '后端', '用同一份公开数据，比较浏览器本地查询与服务端查询的延迟和隐私差异。'),
    (r'github notifications', '前端', '拿一天的 GitHub 通知，按仓库和事件编号去重，统计减少多少提醒、漏掉多少请求。'),
    (r'cloud sessions', 'AI', '手机发起同一项修复，分别在电脑在线和离线时验证任务能否独立完成。'),
    (r'2x usage', 'AI', '固定任务和模型，记录执行前后的额度差，分清额度翻倍和速度提升。'),
    (r'plugin|extension', '后端', '做一个最小插件，从空目录到能安装计时，记下第一个卡点。'),
    (r'gitignore|vite|vue|react|typescript|css', '前端', '在同一个项目里对比新旧工作流，记录操作步数和漏掉的任务。'),
    (r'llama|inference|gguf|quantiz|speculative|benchmark|Qwen', 'AI', '同一台机器跑同一批问题，对比首字延迟、内存和正确率。'),
    (r'deploy|serverless|database|postgres|server |backend', '后端', '部署同一个小服务，比较冷启动时间和失败后的恢复步骤。'),
    (r'claude code|codex|\bagents?\b|skills v|coding|pull request|\bLLM\b|GPT-|model[s]?\b', 'AI', '同一个开发需求，一次完整交付和分步验收各做一遍，比较通过率与修改次数。'),
]


def discovery_posts(rows):
    selected = []
    for row in rows:
        for pattern, topic, experiment in EXPERIMENTS:
            if re.search(pattern, row['title'], re.I):
                topics = list(dict.fromkeys(row['topics']+[topic]))
                selected.append(dict(row, experiment=experiment, topics=topics))
                break
    return selected


SOURCES = [(name, 'X', 'https://x.com/'+uid, HUB+'/twitter/user/'+uid)
           for uid, name in AUTHORS.items()] + [
    (name, '发现', 'https://x.com/'+uid, HUB+'/twitter/user/'+uid)
    for uid, name in DISCOVERY.items()] + [
    ('Linux DO', '社区', 'https://linux.do', 'https://linux.do/latest.rss'),
    ('V2EX', '社区', 'https://www.v2ex.com', 'https://www.v2ex.com/index.xml'),
    ('掘金', '前端', 'https://juejin.cn/frontend', HUB+'/juejin/category/frontend'),
    ('DEV', '前端', 'https://dev.to/t/frontend', 'https://dev.to/feed/tag/frontend'),
    ('掘金后端', '后端', 'https://juejin.cn/backend', HUB+'/juejin/category/backend'),
    ('DEV 后端', '后端', 'https://dev.to/t/backend', 'https://dev.to/feed/tag/backend'),
    ('Hugging Face', 'AI', 'https://huggingface.co/blog', 'https://huggingface.co/blog/feed.xml'),
    ('OpenAI', 'AI', 'https://openai.com/news/', 'https://openai.com/news/rss.xml'),
    ('Hacker News', 'HN', 'https://news.ycombinator.com', 'https://hnrss.org/frontpage?count=30'),
    ('Show HN', 'HNShow', 'https://news.ycombinator.com', 'https://hn.algolia.com/api/v1/search?tags=show_hn&hitsPerPage=20'),
    ('Reddit', 'AI', 'https://www.reddit.com/r/LocalLLaMA/', 'https://www.reddit.com/r/LocalLLaMA/.rss'),
    ('GitHub 新项目', 'GitHubNew', 'https://github.com', 'search'),
    ('GitHub 热门', 'GitHub', 'https://github.com', '|'.join(
        'https://github.com/trending'+path+'?since='+span
        for path, span in (('/go', 'daily'), ('/rust', 'daily'), ('/typescript', 'daily'), ('', 'weekly')))),
]
ENT_SOURCES = [(name, 'X', 'https://x.com/'+uid, HUB+'/twitter/user/'+uid)
               for uid, name in ENTERTAINMENT.items()]
AI = re.compile(r'\bai\b|openai|claude|anthropic|codex|gpt|gemini|grok|llm|agent|deepseek|qwen|cursor|copilot|模型|智能体|推理|额度|重置|reset|token|人工智能|大语言|机器学习|算力|神经网络', re.I)
WEB = re.compile(r'前端|react|vue|vite|next\.js|typescript|javascript|浏览器|\bcss\b|html|svelte|webgpu', re.I)
BACKEND = re.compile(r'后端|服务端|数据库|微服务|分布式|消息队列|容器编排|\b(?:backend|back[ -]end|serverless|postgres(?:ql)?|mysql|redis|kubernetes|docker|grpc|kafka|nestjs|django|fastapi|spring boot|node\.js|sql)\b', re.I)
NOISE = re.compile(r'^RT @|^@|抽奖|求邀请码|求邀请|出号|拼车|互关|giveaway|转发抽|twitch\.tv|rageprompt', re.I)
# Editorial standard (scripts/briefing-editor.md): an X post earns a place only if it names something
# concrete a builder can use - a release, feature, benchmark, API, framework, model, quota or repo.
# Greetings, emoji, banter and one-line reactions have no such signal and are dropped.
TECH_SIGNAL = re.compile(r'releas|launch|ship|open[ -]?sourc|开源|发布|上线|更新|版本|\bv?\d+\.\d+|\bapi\b|\bsdk\b|\bcli\b|'
    r'framework|框架|runtime|运行时|benchmark|基准|性能|实测|延迟|latency|memory|内存|throughput|教程|tutorial|原理|源码|'
    r'github\.com|docs|documentation|changelog|preview|beta|feature|plugin|extension|compiler|kernel|database|sqlite|'
    r'wasm|webgpu|\bmodel|模型|agent|智能体|codex|claude|\bgpt|gemini|llama|qwen|deepseek|\bgpu\b|\bnpu\b|推理|训练|'
    r'prompt|提示词|\btoken|context|quota|rate limit|usage limit|\breset|额度|重置|reasoning|thinking|\bcode|coding|编程|'
    r'developer|开发者|typescript|javascript|python|\brust\b|golang|swift|\bios\b|android|macos|linux|windows|design|ui\b|\bux\b|'
    r'\bapp\b|\bproduct|\bbug|\bfix|\bfeature|\bsql\b|\bhttp|\bpackage|\blibrary|\bplugin|'
    r'security|safety|research|paper|benchmark', re.I)


def x_newsworthy(title):
    title = ' '.join(title.split())
    if len(re.sub(r'https?://\S+', ' ', title).strip()) < 20 or NOISE.search(title):
        return False
    return bool(TECH_SIGNAL.search(title))


def get(url):
    return subprocess.check_output(['curl', '-fsSL', '--max-time', '35', '--max-filesize', '5000000',
                                    '--noproxy', '127.0.0.1', url], timeout=40, stderr=subprocess.DEVNULL)


def stamp(value):
    try:
        return int(datetime.fromisoformat(value.replace('Z', '+00:00')).timestamp())
    except ValueError:
        return int(parsedate_to_datetime(value).timestamp())


def parse(data, kind, origin):
    root = ET.fromstring(data)
    for tag in root.iter():
        tag.tag = tag.tag.split('}')[-1]
    rows = []
    for item in root.findall('.//item') + root.findall('.//entry'):
        title = ' '.join(html.unescape(item.findtext('title') or '').split())
        link = item.find('link')
        if link is None or not title or NOISE.search(title):
            continue
        url = (link.get('href') or link.text or '').strip()
        if kind == 'HN':
            url = item.findtext('comments') or ''
            if not re.fullmatch(r'https://news\.ycombinator\.com/item\?id=\d+', url):
                continue
        if urlparse(url).scheme != 'https' or urlparse(url).hostname != urlparse(origin).hostname:
            continue
        if kind in ('X', '发现') and not re.fullmatch(re.escape(origin)+r'/status/\d+', url, re.I):
            continue
        try:
            at = stamp(item.findtext('pubDate') or item.findtext('published') or item.findtext('updated') or '')
        except (TypeError, ValueError):
            continue
        topics = [t for t, rx in [('AI', AI), ('前端', WEB), ('后端', BACKEND)] if kind == t or rx.search(title)]
        if kind == '社区' and not topics:
            continue
        row = dict(title=title[:280], url=url, at=at, topics=topics)
        if kind == 'HN':
            description = item.findtext('description') or ''
            points = re.search(r'Points: (\d{1,9})', description)
            comments = re.search(r'Comments: (\d{1,9})', description)
            if points and comments:
                row['actions'] = int(points[1])+2*int(comments[1])
        rows.append(row)
    return rows


def forecast(data):
    section = re.search(r'<section class="signal-bulletin"[^>]*data-signal-url="(https://x.com/thsottiaux/status/\d+)"(.*?)</section>', data, re.S)
    if not section or 'Codex reset expected' not in section[2]:
        return None
    deadline = re.search(r'signal-deadline.*?<time datetime="([^"]+)"', section[2], re.S)
    if deadline:
        return dict(url=section[1], at=stamp(deadline[1]))


def quota(now):
    # Never pass through arbitrary account or session fields.
    folder = HOME / '.codex/sessions'
    files = [file for n in range(3) for file in (folder / (datetime.fromtimestamp(now)-timedelta(days=n)).strftime('%Y/%m/%d')).glob('*.jsonl')]
    best = None
    for file in sorted(files, key=lambda f: f.stat().st_mtime, reverse=True)[:12]:
        with file.open('rb') as stream:
            stream.seek(max(0, file.stat().st_size-2000000))
            for line in reversed(stream.readlines()):
                if b'"type":"token_count"' not in line:
                    continue
                try:
                    event = json.loads(line)
                    limit = event['payload']['rate_limits']
                    if not limit or limit.get('limit_id') != 'codex':
                        continue
                    window = next(w for w in (limit.get('primary'), limit.get('secondary')) if w and w.get('window_minutes') == 10080)
                    at = stamp(event['timestamp'])
                    used, reset = float(window['used_percent']), int(window['resets_at'])
                    if 0 <= used <= 100 and at <= now < reset and (not best or at > best['at']):
                        best = dict(at=at, used=used, reset=reset)
                        plan = codex_usage.PLANS.get(limit.get('plan_type'))
                        if plan:
                            best['plan'] = plan
                    break
                except (KeyError, ValueError, TypeError, StopIteration):
                    continue
    return best


FX_COOLDOWN = 300
FX_BACKOFF = (429, 500, 502, 503, 504)


def fx_blocked(now=None):
    try:
        return json.loads((BASE/'fx-cooldown').read_text()) > (time.time() if now is None else now)
    except (OSError, ValueError):
        return False


def fx_hold(seconds):
    try:
        (BASE/'fx-cooldown').write_text(str(int(time.time()+seconds)))
    except OSError:
        pass


def fx(route):
    # The public FxTwitter API is free and rate-limited per IP; back off for everyone after a throttle.
    if fx_blocked():
        return {'code': 429}
    try:
        raw = subprocess.check_output(
            ['curl', '-sS', '--write-out', '%{http_code}', '--max-time', '9', '--max-filesize', '3000000',
             '-A', 'GPM-Briefing/1.0', 'https://api.fxtwitter.com/2/'+route],
            timeout=11, stderr=subprocess.DEVNULL)
        status = int(raw[-3:])
        if status != 200:
            if status in FX_BACKOFF:
                fx_hold(FX_COOLDOWN)
            return {'code': status}
        data = json.loads(raw[:-3])
        if isinstance(data, dict) and data.get('code') == 200:
            try:
                (BASE/'fx-cooldown').unlink()
            except OSError:
                pass
            return data
    except (ValueError, OSError, subprocess.SubprocessError):
        pass
    return {}


def own_status(post, handle):
    if not isinstance(post, dict) or post.get('type') != 'status':
        return False
    author = post.get('author')
    ident = post.get('id')
    return (isinstance(author, dict) and str(author.get('screen_name')).lower() == handle.lower()
            and isinstance(ident, str) and re.fullmatch('[0-9]{1,24}', ident)
            and str(post.get('url')).lower() == f'https://x.com/{handle}/status/{ident}'.lower()
            and not post.get('reposted_by'))


def original(post, handle):
    return own_status(post, handle) and not post.get('replying_to')


def reply(post, handle):
    # A tracked account's own reply, e.g. a follow-up under its own post or a correction in a thread.
    parent = post.get('replying_to') if isinstance(post, dict) else None
    return (own_status(post, handle) and isinstance(parent, dict)
            and isinstance(parent.get('screen_name'), str) and re.fullmatch('[A-Za-z0-9_]{1,15}', parent['screen_name'])
            and isinstance(parent.get('status'), str) and re.fullmatch('[0-9]{1,24}', parent['status']))


def hn_show(now):
    hits = json.loads(get('https://hn.algolia.com/api/v1/search?tags=show_hn&hitsPerPage=20')).get('hits') or []
    rows = []
    for h in hits:
        title, ident = ' '.join(str(h.get('title') or '').split()), str(h.get('objectID') or '')
        if not title or not re.fullmatch(r'\d+', ident) or NOISE.search(title):
            continue
        rows.append(dict(title=title[:280], url='https://news.ycombinator.com/item?id='+ident,
                         at=int(h.get('created_at_i') or now), topics=['开源'],
                         actions=int(h.get('points') or 0)+2*int(h.get('num_comments') or 0)))
    return rows


def github_new(now):
    # Repos born in the last 14 days that already drew stars: where new frameworks show up first.
    since = datetime.fromtimestamp(now - 14*86400).strftime('%Y-%m-%d')
    url = ('https://api.github.com/search/repositories?q=created:>' + since +
           '+stars:>150&sort=stars&order=desc&per_page=25')
    items = json.loads(get(url)).get('items') or []
    rows = []
    for it in items:
        name, stars = it.get('full_name'), it.get('stargazers_count')
        if not name or not isinstance(stars, int):
            continue
        desc = ' '.join(str(it.get('description') or '').split())
        born = int(stamp(it.get('created_at') or '')) if it.get('created_at') else now
        rows.append(dict(title=('%s ★%d · %s' % (name, stars, desc)).rstrip(' ·')[:280],
                         url='https://github.com/'+name, at=now, topics=['开源'], kind='new-repo',
                         born=born, stars=stars))
    return rows


def github_trending(urls, now):
    rows = []
    for url in urls:
        page = get(url).decode('utf-8', 'replace')
        for block in re.findall(r'<article[^>]*class="[^"]*Box-row[^"]*"[^>]*>(.*?)</article>', page, re.S):
            repo = re.search(r'<h2[^>]*>\s*<a[^>]*href="/([^/\"]+/[^/\"]+)"', block)
            if not repo:
                continue
            name = repo.group(1)
            desc = re.search(r'<p[^>]*class="[^"]*col-9[^"]*"[^>]*>(.*?)</p>', block, re.S)
            desc = ' '.join(html.unescape(re.sub(r'<[^>]+>', ' ', desc.group(1) if desc else '')).split())
            stars = re.search(r'href="/'+re.escape(name)+r'/stargazers"[^>]*>(.*?)</a>', block, re.S)
            stars = re.sub(r'\D', '', html.unescape(re.sub(r'<[^>]+>', '', stars.group(1)))) if stars else ''
            title = ('%s ★%s · %s' % (name, stars or '?', desc)).rstrip(' ·')[:280]
            rows.append(dict(title=title, url='https://github.com/'+name, at=now, topics=['开源'], kind='repo'))
    return rows


def timeline(handle, now):
    # This endpoint also returns other authors' parent posts and conversation replies.
    suffix = '/statuses?with_replies=1&count=20'
    data = fx('profile/'+handle+suffix)
    if data.get('code') == 404 and handle in PROFILE_IDS:
        data = fx('profile/id:'+PROFILE_IDS[handle]+suffix)
    items = data.get('results')
    rows = []
    if not isinstance(items, list) or not items:
        return None
    for post in items:
        is_reply = not original(post, handle) and reply(post, handle)
        if not is_reply and not original(post, handle):
            continue
        text, at = post.get('text'), post.get('created_timestamp')
        if not isinstance(text, str) or not isinstance(at, int) or not now-30*86400 <= at <= now+300:
            continue
        title = ' '.join(text.split())
        if is_reply:
            # Replies lead with @mentions; keep the reply text itself and carry the parent as context.
            title = re.sub(r'^(?:@[A-Za-z0-9_]{1,15}[ \t]+)+', '', title)
        if not title or NOISE.search(title) or re.fullmatch(r'https?://\S+', title):
            continue
        topics = [t for t, rx in [('AI', AI), ('前端', WEB), ('后端', BACKEND)] if rx.search(title)]
        weights = {'likes': 1, 'reposts': 3, 'quotes': 3, 'replies': 2, 'bookmarks': 2}
        actions = sum(post[k]*v for k,v in weights.items() if isinstance(post.get(k), int) and 0 <= post[k] < 10**10)
        if re.search(r'提示词|\bprompts?\b', title, re.I):
            title = text.strip()[:3000]
        else:
            title = title[:280]
        row = dict(title=title, actions=actions, url=f"https://x.com/{handle}/status/{post['id']}",
                   at=at, topics=topics)
        if is_reply:
            parent = post['replying_to']
            row['replyTo'] = parent['screen_name']
            row['thread'] = parent['screen_name'].lower() == handle.lower()
            row['parentUrl'] = f"https://x.com/{parent['screen_name']}/status/{parent['status']}"
        rows.append(row)
    return rows


def translate(row):
    handle, _, ident = urlparse(row['url']).path.strip('/').split('/')
    post = fx(f'status/{ident}?lang=zh-cn').get('status')
    if not (original(post, handle) or reply(post, handle)) or post['id'] != ident:
        return
    tr = post.get('translation')
    if not isinstance(tr, dict) or tr.get('source_lang') != 'en' or tr.get('target_lang') not in ('zh', 'zh-cn'):
        return
    text = tr.get('text')
    if isinstance(text, str) and re.search('[一-鿿]', text):
        text = ' '.join(text.split())
        row['zh'] = text[:280] + ('…' if len(text) > 280 else '')


def translate_posts(sources, previous, now, batch=24):
    cache = {r['url']: r for s in previous.get('sources', []) if s['kind'] in ('X', '发现') for r in s['rows']}
    pending = []
    for source in sources:
        if source['kind'] not in ('X', '发现'):
            continue
        for row in source['rows']:
            if not re.fullmatch(r'https://x\.com/[A-Za-z0-9_]+/status/[0-9]{1,24}', row['url']):
                continue
            old = cache.get(row['url'], {})
            if old.get('title') == row['title']:
                if old.get('zh'):
                    row['zh'] = old['zh']
                elif old.get('retryZh', 0) > now:
                    row['retryZh'] = old['retryZh']
                    continue
            if not row.get('zh') and re.search('[A-Za-z]{2}', row['title']) and not re.search('[一-鿿]', row['title']):
                pending.append(row)
    pending.sort(key=lambda r: -r['at'])
    with ThreadPoolExecutor(4) as pool:
        list(pool.map(translate, pending[:batch]))
    for row in pending[:batch]:
        if not row.get('zh'):
            row['retryZh'] = now+120


def collect(previous, now):
    cache = {s['name']: s for s in list(previous.get('sources', []))+list(previous.get('entertainment', []))}

    def read(source):
        name, kind, origin, feed = source
        old = cache.get(name, {})
        rows = {r['url']: r for r in old.get('rows', []) if r['at'] >= now-30*86400}
        dropped = {r['url']: r for r in old.get('filtered', []) if r['at'] >= now-7*86400}
        if kind == 'X' and name not in ENTERTAINMENT.values():
            rows, dropped = {}, dict(dropped)
            for u, r in {r['url']: r for r in old.get('rows', []) if r['at'] >= now-30*86400}.items():
                (rows if x_newsworthy(r['title']) else dropped)[u] = r
        checked = old.get('checked', 0)
        interval = 6*3600 if kind == 'GitHubNew' else 3600 if kind == '发现' else 600
        if name != 'Tibo' and 0 < checked <= now < checked+interval:
            return dict(old, rows=sorted(rows.values(), key=lambda r: -r['at'])[:30])
        if kind == 'X':
            extra = timeline(origin.rsplit('/', 1)[-1], now) or []
            if name not in ENTERTAINMENT.values():
                for r in extra:
                    if not x_newsworthy(r['title']):
                        dropped[r['url']] = r
                extra = [r for r in extra if x_newsworthy(r['title'])]
            if extra:
                checked = now
                rows.update({r['url']: r for r in extra})
        try:
            if kind == 'GitHub':
                fresh = github_trending(feed.split('|'), now)
            elif kind == 'GitHubNew':
                fresh = github_new(now)
            elif kind == 'HNShow':
                fresh = hn_show(now)
            else:
                fresh = parse(get(feed), kind, origin)
            if kind == '发现':
                checked = now
                fresh = discovery_posts(fresh)
            if fresh or kind == '社区':
                checked = now
            if kind == 'HN':
                from signal_rank import sample
                for row in fresh:
                    sample(row, rows.get(row['url'], {}), now)
            for r in fresh:
                r.setdefault('firstSeen', (rows.get(r['url']) or {}).get('firstSeen', now))
            rows.update({r['url']: r for r in fresh if now-30*86400 <= r['at'] <= now+300})
        except (ValueError, ET.ParseError, OSError, subprocess.SubprocessError):
            pass
        return dict(name=name, kind=kind, origin=origin, checked=checked,
                    rows=sorted(rows.values(), key=lambda r: -r['at'])[:30],
                    filtered=sorted(dropped.values(), key=lambda r: -r['at'])[:80])

    with ThreadPoolExecutor(6) as pool:
        raw_sources = list(pool.map(read, SOURCES))
    fresh_drop = [dict(name=x['name'], title=r['title'], url=r['url'], at=r['at'])
                  for x in raw_sources for r in x.pop('filtered', [])]
    filtered = sorted({r['url']: r for r in list(previous.get('filtered', []))+fresh_drop
                       if r['at'] >= now-7*86400}.values(), key=lambda r: -r['at'])[:300]
    sources = raw_sources
    with ThreadPoolExecutor(2) as pool:
        entertainment = list(pool.map(read, ENT_SOURCES))
    try:
        signal = forecast(get(TRACKER).decode())
        if signal:
            signal['checked'] = now
    except (ValueError, OSError, subprocess.SubprocessError):
        signal = previous.get('signal')
    if signal and (signal['at'] < now-86400 or not any(r['url'] == signal['url'] and
            re.search('reset', r['title'], re.I) for r in sources[0]['rows'])):
        signal = None
    return dict(at=now, sources=sources, entertainment=entertainment, filtered=filtered, signal=signal, quota=quota(now))


def main():
    os.umask(0o077)
    BASE.mkdir(parents=True, exist_ok=True)
    file = BASE / 'latest.json'
    previous = json.loads(file.read_text()) if file.exists() else {}
    data = collect(previous, int(time.time()))
    translate_posts(data['sources'], previous, data['at'])
    binary = os.environ.get('GPM_CODEX_BIN')
    if binary:
        try:
            result = codex_usage.read_limits(binary)
            live = codex_usage.verified(result, BASE, int(time.time()))
            if live:
                data['quota'] = live
        except (ValueError, OSError, TypeError, subprocess.SubprocessError):
            pass  # Historical usage remains display-only on a failed live read.
    payload = json.dumps(data, ensure_ascii=False).encode()
    tmp = file.with_suffix('.tmp')
    tmp.write_bytes(payload)
    tmp.replace(file)
    subprocess.run(['ssh', '-oBatchMode=yes', '-oStrictHostKeyChecking=yes', '-oConnectTimeout=8',
                    'ubuntu@110.42.226.78', 'set -e; umask 077; mkdir -p ~/.local/share/gpm-briefing; '
                    'cd ~/.local/share/gpm-briefing; cat > latest.$$ && mv latest.$$ latest.json'],
                   input=payload, timeout=25, check=True)


if __name__ == '__main__':
    main()
