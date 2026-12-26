"""Small offline reranker. Input features are bounded, not probabilities."""
import json
import math
import re
import sys


def bounded(value):
    return max(0, min(1, value))


def volume(value, scale):
    return bounded(math.log1p(max(0, value))/math.log1p(scale))


def rank(items):
    """Use independent utility first, then discount repeated sources."""
    pool = {}
    for index, item in enumerate(items):
        if item.get('exclude'):
            continue
        score = sum(weight * bounded(item.get(field, 0)) for field, weight in (
            ('relevance', 35), ('support', 25), ('breadth', 15),
            ('momentum', 15), ('freshness', 10), ('noise', -40)))
        key = item.get('key') or index
        if key not in pool or score > pool[key][0]:
            pool[key] = (score, index, item.get('group') or key)
    seen, result = {}, []
    while pool:
        def adjusted(key):
            score, _, group = pool[key]
            return score - abs(score)*0.55*(1-0.55**seen.get(group, 0))
        key = max(pool, key=adjusted)
        score = adjusted(key)
        _, index, group = pool.pop(key)
        seen[group] = seen.get(group, 0)+1
        result.append(dict(index=index, score=round(score, 1)))
    return result


def sample(row, previous, now):
    """Record actual changes over at least five minutes, not total / age."""
    if 'actions' not in row:
        return
    base = previous.get('sample') or [now, row['actions']]
    elapsed = now-base[0]
    if 300 <= elapsed <= 3600:
        row['growth'] = round(max(0, row['actions']-base[1])*3600/elapsed, 1)
    elif 0 <= elapsed < 300 and 'growth' in previous:
        row['growth'] = previous['growth']
    row['sample'] = base if 0 <= elapsed < 300 else [now, row['actions']]


def hot(sources, now):
    features, urls = [], []
    for source in sources:
        for row in source['rows']:
            age = (now-row['at'])/3600
            if not 0 <= age <= 72 or not (row['topics'] or source['kind'] in ('X','HN')):
                continue
            scale = 10000 if source['kind'] == 'X' else 500
            title = re.sub(r'https?://\S+|\W+', '', row['title'].casefold())
            features.append(dict(key=title or row['url'], group=source['name'],
                relevance=1 if row['topics'] else 0.55 if source['kind']=='HN' else 0.2,
                support=volume(row.get('actions', 0), scale),
                momentum=volume(row.get('growth', 0), scale/4),
                freshness=2**(-age/12), breadth=0))
            urls.append(row['url'])
    return [urls[x['index']] for x in rank(features)]


if __name__ == '__main__':
    json.dump(rank(json.load(sys.stdin)), sys.stdout)
