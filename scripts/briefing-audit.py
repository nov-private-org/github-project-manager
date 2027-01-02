"""Read-only audit of the briefing filter: what was kept, what was hidden, and what looks risky.

Usage:
  python3 -B briefing-audit.py              # current snapshot
  python3 -B briefing-audit.py --raw        # re-classify live timelines of tech X authors
  python3 -B briefing-audit.py --long 60    # only hidden posts longer than N chars (likely substantive)
"""
import argparse
import json
import os
import sys
import time
from pathlib import Path

BASE = Path.home()/'.local/share/gpm-briefing'
sys.path.insert(0, str(Path(__file__).resolve().parent))


def day(at):
    return time.strftime('%m-%d', time.localtime(at))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--raw', action='store_true')
    ap.add_argument('--long', type=int, default=0)
    ap.add_argument('--name', default='')
    args = ap.parse_args()
    if args.raw:
        import briefing as b
        now = int(time.time())
        for uid, name in b.AUTHORS.items():
            rows = (b.timeline(uid, now) or [])
            keep = [r for r in rows if b.x_newsworthy(r['title'])]
            drop = [r for r in rows if not b.x_newsworthy(r['title'])]
            print(f'\n## {name}  保留 {len(keep)} / 丢弃 {len(drop)}')
            for r in keep:
                print(f'  + {day(r["at"])} {r["title"][:80]}')
            for r in drop:
                print(f'  - {day(r["at"])} {r["title"][:80]}')
        return
    data = json.loads((BASE/'latest.json').read_text())
    rows = data.get('filtered', [])
    if args.name:
        rows = [r for r in rows if r['name'] == args.name]
    if args.long:
        rows = [r for r in rows if len(r['title']) >= args.long]
    print(f'snapshot {time.strftime("%m-%d %H:%M", time.localtime(data["at"]))}  隐藏 {len(rows)} 条')
    for r in rows:
        print(f'  - {r["name"]} {day(r["at"])} {r["title"][:90]}')
    print('\n保留的 X 帖子：')
    for s in data.get('sources', []):
        if s['kind'] in ('X', '发现'):
            print(f'  {s["name"]}: {len(s["rows"])} 条')
            for r in s['rows'][:8]:
                print(f'    + {day(r["at"])} {r["title"][:80]}')


if __name__ == '__main__':
    main()
