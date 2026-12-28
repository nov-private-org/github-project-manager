"""Collect public release notes or community leads without user credentials."""
import argparse
import html
import json
import os
import re
import subprocess
import time
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor

from briefing import BASE, DISCOVERY, discovery_posts, get, parse, timeline

COMMUNITY = [
    ('Linux DO 福利', '社区', 'https://linux.do', 'https://linux.do/c/welfare/36.rss'),
    ('V2EX 云计算', '社区', 'https://www.v2ex.com', 'https://www.v2ex.com/feed/cloud.xml'),
    ('V2EX 免费资源', '社区', 'https://www.v2ex.com', 'https://www.v2ex.com/feed/free.xml'),
]
RELEASES = [(name, kind, 'https://github.com/'+repo, 'https://github.com/'+repo+'/releases.atom')
            for name, kind, repo in [('vLLM 昇腾', 'AI', 'vllm-project/vllm-ascend'),
                                     ('React', '前端', 'facebook/react'), ('Node.js', '后端', 'nodejs/node'),
                                     ('Vite', '前端', 'vitejs/vite'), ('vLLM', 'AI', 'vllm-project/vllm')]]
TECH = re.compile(r'模型|提示词|算力|云主机|服务器|云计算|云服务|云厂商|云平台|阿里云|腾讯云|华为云|昇腾|芯片|显卡|开发者|推理|免费额度|\bai\b|gpu|npu|vps|claude|codex|gpt|deepseek|gemini|cursor|token|prompt|workbuddy', re.I)


def rows_for(data, name, kind, origin):
    if kind == '社区':
        return [r for r in parse(data, '专项', origin) if TECH.search(r['title'])]
    rows = parse(data, kind, origin)
    entries = ET.fromstring(data).findall('{*}entry')
    notes = {}
    for entry in entries:
        link = entry.find('{*}link')
        if link is None:
            continue
        text = html.unescape(re.sub('<[^>]*>', ' ', entry.findtext('{*}content') or ''))
        text = ' '.join(re.sub(r'https?://\S+', '', text).split())
        notes[link.get('href')] = text[:180]
    return [dict(r, title=f"{name} {r['title']} · {notes.get(r['url'], '')}".rstrip(' ·')[:320])
            for r in rows if r['url'].startswith(origin+'/releases/tag/')]


def collect(sources, previous, now):
    cache = {s['name']: s for s in previous.get('sources', [])}

    def read(source):
        name, kind, origin, url = source
        old = cache.get(name, {})
        rows = {r['url']: r for r in old.get('rows', []) if now-30*86400 <= r['at'] <= now+60}
        checked = old.get('checked', 0)
        if kind == '发现' and 0 < checked <= now < checked+3600:
            return old
        try:
            if kind == '发现':
                posts = timeline(origin.rsplit('/', 1)[-1], now)
                if posts is None:
                    raise ValueError('No timeline')
                fresh = discovery_posts(posts)
            else:
                fresh = rows_for(get(url), name, kind, origin)
            rows.update({r['url']: r for r in fresh if now-30*86400 <= r['at'] <= now+60})
            checked = now
        except (ValueError, OSError, ET.ParseError, subprocess.SubprocessError):
            pass
        return dict(name=name, kind=kind, origin=origin, checked=checked, feed=url,
                    rows=sorted(rows.values(), key=lambda r: -r['at'])[:30])
    with ThreadPoolExecutor(5) as pool:
        return dict(at=now, sources=list(pool.map(read, sources)))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--community', action='store_true')
    parser.add_argument('--publish', action='store_true')
    args = parser.parse_args()
    if args.publish and not args.community:
        parser.error('Only public desktop feeds may be published')
    os.umask(0o077)
    BASE.mkdir(parents=True, exist_ok=True)
    dest = BASE / ('community.json' if args.community else 'releases.json')
    previous = json.loads(dest.read_text()) if dest.exists() else {}
    discovery = [(name, '发现', 'https://x.com/'+uid, '') for uid, name in DISCOVERY.items()]
    result = collect(COMMUNITY+RELEASES if args.community else RELEASES+discovery, previous, int(time.time()))
    temp = dest.with_suffix('.tmp')
    temp.write_text(json.dumps(result, ensure_ascii=False))
    temp.replace(dest)
    if args.publish:
        subprocess.run(['ssh', '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes',
                        'ubuntu@110.42.226.78', 'set -e; umask 077; cd ~/.local/share/gpm-briefing; '
                        'cat > community.json.tmp && mv community.json.tmp community.json'],
                       input=dest.read_bytes(), check=True, timeout=45)


if __name__ == '__main__':
    main()
