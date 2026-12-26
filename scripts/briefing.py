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
AUTHORS = {'thsottiaux': 'Tibo', 'poteto': '土豆姐', 'Khazix0918': '数字生命卡兹克',
           'DarioAmodei': 'Dario Amodei', 'elonmusk': '马斯克'}
SOURCES = [(name, 'X', 'https://x.com/'+uid, HUB+'/twitter/user/'+uid)
           for uid, name in AUTHORS.items()] + [
    ('Linux DO', '社区', 'https://linux.do', 'https://linux.do/latest.rss'),
    ('V2EX', '社区', 'https://www.v2ex.com', 'https://www.v2ex.com/index.xml'),
    ('掘金', '前端', 'https://juejin.cn/frontend', HUB+'/juejin/category/frontend'),
    ('DEV', '前端', 'https://dev.to/t/frontend', 'https://dev.to/feed/tag/frontend'),
    ('Hugging Face', 'AI', 'https://huggingface.co/blog', 'https://huggingface.co/blog/feed.xml'),
    ('OpenAI', 'AI', 'https://openai.com/news/', 'https://openai.com/news/rss.xml'),
    ('Reddit', 'AI', 'https://www.reddit.com/r/LocalLLaMA/', 'https://www.reddit.com/r/LocalLLaMA/.rss'),
]
AI = re.compile(r'\bai\b|openai|claude|anthropic|codex|gpt|gemini|grok|llm|agent|deepseek|qwen|cursor|copilot|模型|智能体|推理|额度|重置|reset|token|人工智能|大语言|机器学习|算力|神经网络', re.I)
WEB = re.compile(r'前端|react|vue|vite|next\.js|typescript|javascript|浏览器|\bcss\b|html|svelte|webgpu', re.I)
NOISE = re.compile(r'^RT @|^@|抽奖|求邀请码|求邀请|出号|拼车|互关|giveaway|转发抽', re.I)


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
        if urlparse(url).scheme != 'https' or urlparse(url).hostname != urlparse(origin).hostname:
            continue
        if kind == 'X' and not re.fullmatch(re.escape(origin)+r'/status/\d+', url, re.I):
            continue
        try:
            at = stamp(item.findtext('pubDate') or item.findtext('published') or item.findtext('updated') or '')
        except (TypeError, ValueError):
            continue
        topics = [t for t, rx in [('AI', AI), ('前端', WEB)] if kind == t or rx.search(title)]
        if kind == '社区' and not topics:
            continue
        rows.append(dict(title=title[:280], url=url, at=at, topics=topics))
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


def collect(previous, now):
    cache = {s['name']: s for s in previous.get('sources', [])}

    def read(source):
        name, kind, origin, feed = source
        old = cache.get(name, {})
        rows = {r['url']: r for r in old.get('rows', []) if r['at'] >= now-30*86400}
        checked = old.get('checked', 0)
        if name != 'Tibo' and 0 < checked <= now < checked+600:
            return old
        try:
            fresh = parse(get(feed), kind, origin)
            if fresh or kind == '社区':
                checked = now
            rows.update({r['url']: r for r in fresh if now-30*86400 <= r['at'] <= now+300})
        except (ValueError, ET.ParseError, OSError, subprocess.SubprocessError):
            pass
        return dict(name=name, kind=kind, origin=origin, checked=checked,
                    rows=sorted(rows.values(), key=lambda r: -r['at'])[:30])

    with ThreadPoolExecutor(6) as pool:
        sources = list(pool.map(read, SOURCES))
    try:
        signal = forecast(get(TRACKER).decode())
        if signal:
            signal['checked'] = now
    except (ValueError, OSError, subprocess.SubprocessError):
        signal = previous.get('signal')
    if signal and (signal['at'] < now-86400 or not any(r['url'] == signal['url'] and
            re.search('reset', r['title'], re.I) for r in sources[0]['rows'])):
        signal = None
    return dict(at=now, sources=sources, signal=signal, quota=quota(now))


def main():
    os.umask(0o077)
    BASE.mkdir(parents=True, exist_ok=True)
    file = BASE / 'latest.json'
    data = collect(json.loads(file.read_text()) if file.exists() else {}, int(time.time()))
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
