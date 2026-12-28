import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Input, Button } from 'antd';
import { SearchOutlined, ThunderboltOutlined } from '@ant-design/icons';
import { v2Req } from '../v2';
import { readBoard, type Entry } from './regions';
import { find, type Remote, type Spot } from './find';
const Globe = lazy(() => import('./Globe'));
import './finder.css';

export default function Finder() {
  const [input, edit] = useState('');
  const query = input.trim();
  const [board, save] = useState<Entry[]>();
  const [partial, warn] = useState(false);
  const [remote, merge] = useState<Remote>();
  const [pending, busy] = useState<false | 'keyword' | 'ai'>(false);
  const [error, fail] = useState('');
  const [kind, filter] = useState('全部');
  const [chosen, chooseRow] = useState('');
  const [focus, setFocus] = useState<Spot>();
  const [zoom, scale] = useState(1);
  const timer = useRef<number | undefined>(undefined);
  const [limit, show] = useState(30);
  const request = useRef<AbortController | null>(null);
  const active = !!input.trim();

  useEffect(() => {
    if (!active || board) return;
    const c = new AbortController();
    const signal = AbortSignal.any([c.signal, AbortSignal.timeout(30000)]);
    Promise.allSettled([readBoard(signal, true), readBoard(signal, false)]).then((parts) => {
      if (c.signal.aborted) return;
      warn(parts.some((p) => p.status === 'rejected'));
      save(parts.flatMap((p) => (p.status === 'fulfilled' ? p.value : [])));
    });
    return () => c.abort();
  }, [active, board]);
  useEffect(
    () => () => {
      window.clearTimeout(timer.current);
      request.current?.abort();
    },
    [],
  );
  function reset() {
    chooseRow('');
    setFocus(undefined);

    scale(1);
    show(30);
  }
  function change(q: string) {
    window.clearTimeout(timer.current);

    if (q.trim()) timer.current = window.setTimeout(() => void submit(false, q.trim()), 350);
    if (!q.trim()) {
      save(undefined);
      warn(false);
    }
    request.current?.abort();
    busy(false);
    merge(undefined);
    edit(q);
    fail('');
    filter('全部');
    reset();
  }
  async function submit(ai: boolean, q = input.trim()) {
    if (!q) return;
    window.clearTimeout(timer.current);
    request.current?.abort();
    if (ai) {
      reset();
      filter('全部');
    }
    busy(ai ? 'ai' : 'keyword');
    fail('');
    merge(undefined);
    const ctrl = new AbortController();
    request.current = ctrl;
    try {
      const r = await v2Req<Remote>('/api/search', {
        method: 'POST',
        body: { q, mode: ai ? 'ai' : 'keyword' },
        signal: AbortSignal.any([ctrl.signal, AbortSignal.timeout(60000)]),
      });
      if (!ctrl.signal.aborted) {
        merge(r);
        if (r.aiError) fail('AI 未返回结果，已使用关键词匹配。');
      }
    } catch {
      if (!ctrl.signal.aborted) fail('全局搜索未完成，保留本地结果。');
    } finally {
      if (!ctrl.signal.aborted) busy(false);
    }
  }
  const [locations, setLocations] = useState<typeof import('./locations')>();
  const matches = useMemo(() => find(query, board || [], remote), [query, board, remote]);
  const needsLocations = matches.some((r) => r.contexts.length > 0);
  useEffect(() => {
    if (needsLocations && !locations)
      void import('./locations').then(setLocations).catch(() => fail('地点信息加载失败，仍可打开原记录。'));
  }, [needsLocations, locations]);
  const list = useMemo(
    () =>
      matches.map((r) => ({
        ...r,
        spots: locations
          ? Array.from(new Map(r.contexts.flatMap(locations.locate).map((s) => [s.key, s])).values())
          : [],
      })),
    [matches, locations],
  );
  const options = ['全部', ...new Set(list.map((r) => r.kind))];
  const rows = useMemo(
    () => (kind === '全部' || !list.some((r) => r.kind === kind) ? list : list.filter((r) => r.kind === kind)),
    [kind, list],
  );
  const row = rows.find((r) => r.key === chosen && r.spots.some((p) => p.key === focus?.key));
  const colors = useMemo(() => Object.fromEntries((row?.spots || []).map((p) => [p.country, '#829fc8'])), [row]);
  function fly(s: Spot, key: string) {
    chooseRow(key);
    setFocus({ ...s });
    scale(1);
  }
  return (
    <section className={'work-find' + (active ? ' searching' : '')} aria-label="工作台搜索">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit(false);
        }}
      >
        <Input
          prefix={<SearchOutlined />}
          id="workspace-query"
          aria-label="搜索任务、雷达和灵感"
          placeholder="搜任务、创业雷达、灵感或点子"
          maxLength={200}
          allowClear
          value={input}
          onChange={(e) => change(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') change('');
          }}
        />
        <Button type="primary" htmlType="submit" disabled={!active}>
          搜索
        </Button>
        <Button
          onClick={() => void submit(true)}
          disabled={!active}
          loading={pending === 'ai'}
          icon={<ThunderboltOutlined />}
        >
          AI 搜索
        </Button>
      </form>
      {active && (
        <>
          <div className="work-sources">
            {options.map((k) => (
              <Button
                key={k}
                type="text"
                aria-pressed={kind === k}
                onClick={() => {
                  reset();
                  filter(k);
                }}
              >
                {k} {k === '全部' ? list.length : list.filter((r) => r.kind === k).length}
              </Button>
            ))}
          </div>
          <div role="status">
            {!board || pending || (!remote && !error)
              ? '正在搜索…'
              : !list.length
                ? '没有找到相关记录，试试缩短关键词。'
                : null}
            {partial && ' 部分看板记录未能读取。'} {error}
            {remote?.intent?.keywords?.length ? 'AI 扩展词　' + remote.intent.keywords.join('、') : null}
          </div>
          <div className={'work-results' + (row ? ' locating' : '')}>
            <div>
              {rows.slice(0, limit).map((r) => (
                <article key={r.key} aria-current={row === r}>
                  <a href={r.url}>
                    <small>{r.kind}</small>
                    <strong>{r.title} ↗</strong>
                  </a>
                  {r.text && <p>{r.text}</p>}
                  {r.spots.map((s) => (
                    <Button key={s.key} size="small" onClick={() => fly(s, r.key)}>
                      定位{s.title}
                    </Button>
                  ))}
                  {row === r && focus && (
                    <aside>
                      <div>
                        <strong>{focus.title}</strong> · 参考位置 <Button onClick={reset}>收起地球</Button>
                      </div>
                      <Suspense fallback={<p>正在定位…</p>}>
                        <Globe
                          selected={focus.country}
                          focus={focus}
                          marks={row.spots}
                          zoom={zoom}
                          colors={colors}
                          choose={(id) => {
                            const s = row.spots.find((p) => p.country === id);
                            if (s) fly(s, row.key);
                          }}
                          onSpot={(s) => fly(s, row.key)}
                        />
                      </Suspense>
                      <Button
                        aria-label="缩小地球"
                        disabled={zoom <= 1}
                        onClick={() => scale(Math.max(1, zoom / 1.4))}
                      >
                        −
                      </Button>
                      <Button
                        aria-label="放大地球"
                        disabled={zoom >= 5}
                        onClick={() => scale(Math.min(5, zoom * 1.4))}
                      >
                        ＋
                      </Button>
                    </aside>
                  )}
                </article>
              ))}
              {rows.length > limit && <Button onClick={() => show(limit + 30)}>加载更多</Button>}
            </div>
          </div>
        </>
      )}
    </section>
  );
}
