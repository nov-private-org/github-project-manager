import { useEffect, useMemo, useRef, useState } from 'react';
import { Input, Button } from 'antd';
import { SearchOutlined, ThunderboltOutlined } from '@ant-design/icons';
import { v2Req } from '../v2';
import { places, readBoard, type Entry } from './regions';
import { find, type Remote, type Spot } from './find';
import Globe from './Globe';
import './finder.css';

function Streets({ spot }: { spot: Spot }) {
  const [x, y] = spot.point;
  const bounds = [x - 0.013, y - 0.009, x + 0.013, y + 0.009].join(',');
  return (
    <div className="geo-street">
      <iframe
        title={spot.title + '街道图'}
        referrerPolicy="origin"
        src={
          'https://www.openstreetmap.org/export/embed.html?bbox=' + bounds + '&layer=mapnik&marker=' + y + ',' + x
        }
      />
      <a href={'https://www.openstreetmap.org/#map=15/' + y + '/' + x} target="_blank" rel="noreferrer">
        在 OpenStreetMap 查看道路和地名 ↗
      </a>
    </div>
  );
}
export default function Finder() {
  const [input, edit] = useState('');
  const [query, run] = useState('');
  const [board, save] = useState<Entry[]>();
  const [partial, warn] = useState(false);
  const [remote, merge] = useState<Remote>();
  const [pending, busy] = useState(false);
  const [error, fail] = useState('');
  const [kind, filter] = useState('全部');
  const [chosen, chooseRow] = useState('');
  const [focus, setFocus] = useState<Spot>();
  const [zoom, scale] = useState(1);
  const [street, streets] = useState(false);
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
  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    const timer = setTimeout(() => run(input.trim()), 220);
    return () => clearTimeout(timer);
  }, [input]);
  function reset() {
    chooseRow('');
    setFocus(undefined);
    streets(false);
    scale(1);
    show(30);
  }
  function change(q: string) {
    if (!q.trim()) {
      run('');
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
  async function submit(ai: boolean) {
    const q = input.trim();
    if (!q || pending) return;
    run(q);
    reset();
    filter('全部');
    busy(true);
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
  const list = useMemo(() => find(query, board || [], remote), [query, board, remote]);
  const options = ['全部', ...new Set(list.map((r) => r.kind))];
  const rows = useMemo(
    () => (kind === '全部' || !list.some((r) => r.kind === kind) ? list : list.filter((r) => r.kind === kind)),
    [kind, list],
  );
  const spots = useMemo(
    () => Array.from(new Map(rows.flatMap((r) => r.spots.map((p) => [p.key, p] as const))).values()),
    [rows],
  );
  const selected = focus || spots[0];
  const colors = useMemo(() => Object.fromEntries(spots.map((p) => [p.country, '#829fc8'])), [spots]);
  const row = rows.find((r) => r.key === chosen);
  function fly(s: Spot, key = '') {
    chooseRow(key);
    setFocus({ ...s });
    streets(false);
    scale(s.city ? 1.65 : 1.12);
    if (matchMedia('(max-width:900px)').matches)
      document.querySelector('.geo-map')?.scrollIntoView({ block: 'nearest' });
  }
  function country(id: string) {
    const p = places[id];
    if (p) fly({ title: p.name, info: p.en, key: id, country: id, point: p.center });
  }
  return (
    <section className={'geo-find' + (active ? ' geo-active' : '')} aria-label="搜索并定位">
      <div className="geo-left">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submit(false);
          }}
        >
          <Input
            prefix={<SearchOutlined />}
            aria-label="搜索城市、商品和任务"
            maxLength={200}
            allowClear
            value={input}
            placeholder="搜城市、商品、任务或灵感"
            onChange={(e) => change(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') change('');
            }}
          />
          <Button htmlType="submit" type="primary" disabled={!active || pending}>
            搜索
          </Button>
          <Button
            disabled={!active || pending}
            title="手动调用现有 AI 搜索，可能消耗模型额度"
            icon={<ThunderboltOutlined />}
            onClick={() => void submit(true)}
          >
            AI 搜索
          </Button>
        </form>
        {active && (
          <>
            <div className="geo-status" role="status">
              {pending
                ? '正在检索…'
                : rows.length + ' 条结果 · ' + spots.length + ' 个地点' + (!board ? ' · 正在查任务和灵感' : '')}
              <button type="button" onClick={() => change('')}>
                返回工作台
              </button>
            </div>
            {partial && <p>部分看板记录未加载</p>}
            {error && <p>{error}</p>}
            {remote?.intent && <p>AI 关键词　{remote.intent.keywords.join('、')}</p>}
            <div className="geo-kinds">
              {options.map((k) => (
                <button
                  type="button"
                  aria-pressed={kind === k}
                  key={k}
                  onClick={() => {
                    filter(k);
                    reset();
                  }}
                >
                  {k}
                </button>
              ))}
            </div>
            <div className="geo-list" key={kind + query}>
              {rows.slice(0, limit).map((r) => (
                <div
                  key={r.key}
                  className={
                    'geo-row' +
                    (r.key ===
                    (row?.key || rows.find((item) => item.spots.some((p) => p.key === selected?.key))?.key)
                      ? ' highlighted'
                      : '')
                  }
                >
                  <button type="button" disabled={!r.spots.length} onClick={() => fly(r.spots[0], r.key)}>
                    <strong>{r.title}</strong>
                    <small>
                      {r.kind} · {r.text}
                    </small>
                  </button>
                  <div>
                    {r.spots.length ? (
                      r.spots.map((p) => (
                        <button key={p.key} onClick={() => fly(p, r.key)}>
                          {p.title}
                        </button>
                      ))
                    ) : (
                      <small>未识别出具体地点</small>
                    )}
                    {r.url && <a href={r.url}>看原文 ↗</a>}
                  </div>
                </div>
              ))}
              {rows.length > limit && <Button onClick={() => show(limit + 30)}>加载更多</Button>}
              {!rows.length && !pending && board && <p>没有匹配结果。可试试“杭州”“东京”或“汽车进口”。</p>}
            </div>
          </>
        )}
      </div>
      {active && (
        <div className="geo-map">
          <div className="geo-caption">
            <div>
              <strong>{selected?.title || '全球'}</strong> {selected?.info}
            </div>
            {selected?.city && (
              <Button type="primary" onClick={() => streets(!street)}>
                {street ? '返回地球' : '查看街道'}
              </Button>
            )}
          </div>
          {street && selected?.city ? (
            <Streets spot={selected} />
          ) : (
            <>
              <Globe
                selected={selected?.country || ''}
                colors={colors}
                choose={country}
                focus={selected}
                marks={row?.spots || spots}
                onSpot={(s) => fly(s, chosen)}
                zoom={zoom}
              />
              <div className="geo-controls">
                <Button aria-label="缩小地球" disabled={zoom <= 1} onClick={() => scale(Math.max(1, zoom / 1.4))}>
                  −
                </Button>
                <Button
                  onClick={() => {
                    chooseRow('');
                    scale(1);
                    setFocus(selected ? { ...selected } : undefined);
                  }}
                >
                  全部地点
                </Button>
                <Button aria-label="放大地球" disabled={zoom >= 4} onClick={() => scale(Math.min(4, zoom * 1.4))}>
                  ＋
                </Button>
              </div>
            </>
          )}
          <small>
            {selected?.city
              ? '城市标记为中心参考点，非任务地址。街道图由 OpenStreetMap 提供。'
              : selected
                ? '仅定位到国家或地区。搜索城市可查看街道。'
                : '没有具体地点，暂不定位。'}{' '}
            地名来自文字匹配。
          </small>
        </div>
      )}
    </section>
  );
}
