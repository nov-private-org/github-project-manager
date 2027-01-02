"""Cloud minute feed. Keep the desktop quota and community snapshot untouched."""
import json
import os
import time
from concurrent.futures import ThreadPoolExecutor

from signal_rank import hot, sample
from briefing import AUTHORS, BASE, timeline, translate_posts


def read(path):
    try:
        return json.loads(path.read_text())
    except (OSError, ValueError):
        return {}


def refresh(base, now):
    target = base / 'x-watch.json'
    previous = read(target)
    desktop = read(base / 'latest.json')
    old = {s['origin']: s for s in previous.get('sources', [])}
    mac = {s['origin']: s for s in desktop.get('sources', []) if s['kind'] == 'X'}

    def author(handle):
        origin = 'https://x.com/'+handle
        cache, fallback = old.get(origin, {}), mac.get(origin, {})
        rows = {}
        fresh = timeline(handle, now)
        for post in fallback.get('rows', []) + cache.get('rows', []) + (fresh or []):
            if now-30*86400 <= post['at'] <= now+60 and post['url'].startswith(origin+'/status/'):
                rows[post['url']] = post
        prior = {r['url']: r for r in cache.get('rows', [])}
        for post in fresh or []:
            sample(post, prior.get(post['url'], {}), now)
        checked = now if fresh is not None else max(cache.get('checked', 0), fallback.get('checked', 0))
        return dict(name=AUTHORS[handle], kind='X', origin=origin, checked=checked,
                    fxAt=now if fresh is not None else cache.get('fxAt', 0),
                    rows=sorted(rows.values(), key=lambda p: -p['at'])[:30])

    with ThreadPoolExecutor(5) as pool:
        sources = list(pool.map(author, AUTHORS))
    translate_posts(sources, {'sources': list(mac.values()) + list(old.values())}, now, batch=8)
    community = [s for s in desktop.get('sources', []) if s['kind'] != 'X']
    data = dict(at=now, sources=sources, hot=hot(sources+community, now))
    tmp = target.with_suffix('.tmp')
    tmp.write_text(json.dumps(data, ensure_ascii=False))
    tmp.replace(target)
    return any(s.get('fxAt') == now for s in sources)


if __name__ == '__main__':
    os.umask(0o077)
    BASE.mkdir(parents=True, exist_ok=True)
    if not refresh(BASE, int(time.time())):
        raise SystemExit(1)
