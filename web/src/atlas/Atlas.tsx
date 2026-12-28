import { useEffect, useMemo, useState } from 'react';
import { Select } from 'antd';
import { GlobalOutlined, ArrowUpOutlined, ArrowDownOutlined, FlagOutlined, BulbOutlined } from '@ant-design/icons';
import Globe from './Globe';
import { readBoard, places, areas, type Entry } from './regions';
import trade from './trade.json';
import './atlas.css';

const flows = { M: '买什么', X: '卖什么', tasks: '我的任务', ideas: '我的灵感' };
const icons = [ArrowDownOutlined, ArrowUpOutlined, FlagOutlined, BulbOutlined];
type Mode = keyof typeof flows;
const labels = [
  '食品及活畜',
  '饮料与烟草',
  '非食用原料（不含燃料）',
  '矿物燃料及相关产品',
  '动植物油脂',
  '化学品',
  '按材料分类的制成品',
  '机械和运输设备',
  '杂项制成品',
  '其他未分类交易',
];
const palette = [
  '#8adc68',
  '#d8a869',
  '#58dbba',
  '#ff9856',
  '#ffdf69',
  '#fb87cd',
  '#b89afe',
  '#5198ff',
  '#6ddafc',
  '#adbad4',
];
const dataset: Record<string, { id: number; M?: Record<string, number>; X?: Record<string, number> }> = trade;
const money = (n: number) =>
  n >= 1e12
    ? (n / 1e12).toFixed(2) + ' 万亿'
    : n >= 1e8
      ? (n / 1e8).toLocaleString('zh-CN', { maximumFractionDigits: 1 }) + ' 亿'
      : (n / 10000).toLocaleString('zh-CN', { maximumFractionDigits: 1 }) + ' 万';
const name = (id: string) => places[id]?.name || id;
const all = Object.keys(places);
function stats(id: string, flow: 'M' | 'X') {
  const rows = Object.entries(dataset[id]?.[flow] || {}).sort((a, b) => b[1] - a[1]);
  return { rows, total: rows.reduce((sum, r) => sum + r[1], 0) };
}
export default function Atlas({ board = false }: { board?: boolean }) {
  const [mode, setMode] = useState<Mode>(board ? 'tasks' : 'M');
  const [id, select] = useState('CHN');
  const [retry, again] = useState(0);
  const [records, save] = useState<Entry[]>();
  const [error, fail] = useState(false);
  const flow = mode === 'M' || mode === 'X' ? mode : null;
  useEffect(() => {
    if (flow) return;
    const ctrl = new AbortController();
    readBoard(ctrl.signal, mode === 'tasks')
      .then((res) => {
        if (!ctrl.signal.aborted) save(res);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) fail(true);
      });
    return () => ctrl.abort();
  }, [flow, mode, retry]);
  const [direct, onlyDirect] = useState(true);
  const groups = useMemo(() => {
    const map: Record<string, Entry[]> = {};
    for (const r of records || []) {
      const ids = Object.keys(direct && r.primary ? r.primary : r.hits);
      for (const code of ids.length ? ids : ['未标地区']) (map[code] ??= []).push(r);
    }
    return map;
  }, [records, direct]);
  const [compare, show] = useState(false);
  const [category, filter] = useState('');
  const amounts = useMemo(
    () =>
      Object.fromEntries(
        Object.keys(dataset).map((k) => [
          k,
          flow ? (category ? dataset[k][flow]?.[category] : stats(k, flow).total) : undefined,
        ]),
      ),
    [category, flow],
  );
  const ranking = useMemo(
    () =>
      flow
        ? Object.keys(dataset)
            .filter((k) => amounts[k] != null)
            .sort((a, b) => amounts[b]! - amounts[a]!)
        : Object.keys(groups).sort(
            (a, b) =>
              Number(b in places) - Number(a in places) ||
              Number(a === '未标地区') - Number(b === '未标地区') ||
              groups[b].length - groups[a].length,
          ),
    [flow, groups, amounts],
  );
  const colors = useMemo(
    () =>
      Object.fromEntries(
        ranking.map((k) => [
          k,
          flow
            ? category
              ? ['#abc6e1', '#719fdf', '#4d84d9', '#3158aa', '#26367c'][
                  Math.min(4, Math.floor(5 * Math.sqrt(amounts[k]! / (amounts[ranking[0]] || 1))))
                ]
              : '#829fc8'
            : groups[k].length > 5
              ? '#2e438c'
              : groups[k].length > 1
                ? '#b586ff'
                : '#509dff',
        ]),
      ),
    [ranking, flow, groups, amounts, category],
  );
  const { rows, total } = stats(id, flow || 'M');
  const [expand, more] = useState(false);
  function choose(k: string) {
    if (flow && !dataset[k]?.[flow]) {
      show(false);
      filter('');
    }
    select(k);
    more(false);
  }
  function change(m: Mode) {
    if (mode === m) return;

    show(false);
    filter('');
    setMode(m);
    save(undefined);
    fail(false);
    more(false);
    if (!places[id]) select('CHN');
  }
  const options = [...new Set([...ranking, ...all, ...(!flow ? [...Object.keys(areas), '未标地区'] : [])])].map(
    (k) => ({ value: k, label: name(k), search: [k, name(k), places[k]?.en].join(' ') }),
  );
  const entries = groups[id] || [];
  const top = rows[0];
  const share = total ? (100 * top[1]) / total : 0;
  const verb = mode === 'M' ? '进口' : '出口';
  const noun = mode === 'tasks' ? '任务' : '灵感';
  const located = (records || []).filter((r) =>
    Object.keys(direct && r.primary ? r.primary : r.hits).some((k) => places[k]),
  ).length;
  const examples = [
    '谷物、肉类和水果',
    '酒类和烟草',
    '木材、棉花和金属矿石',
    '原油、天然气和煤',
    '植物油和动物油脂',
    '药品、化肥和塑料原料',
    '钢材、纸张和纺织品',
    '芯片、电脑和汽车',
    '服装、家具和鞋类',
    '',
  ];

  return (
    <section className="atlas" aria-label="全球市场">
      <div className="at-heading">
        <h2>
          <GlobalOutlined /> 全球市场
        </h2>
        <div className="at-tabs">
          {(Object.keys(flows) as Mode[]).map((m, i) => {
            const Icon = icons[i];
            return (
              <button key={m} type="button" aria-pressed={mode === m} onClick={() => change(m)}>
                <Icon />
                {flows[m]}
              </button>
            );
          })}
        </div>
        <Select
          aria-label="搜索国家或地区"
          value={id}
          showSearch={{ optionFilterProp: 'search' }}
          options={options}
          onChange={choose}
          popupMatchSelectWidth={245}
        />
      </div>
      <div className={'at-body' + (compare ? ' comparing' : '')}>
        <Globe selected={id} choose={choose} colors={colors} />
        <article className="at-detail" key={mode + id}>
          {flow ? (
            total > 0 ? (
              <>
                <div className="at-kicker">
                  <strong className="at-country">{name(id)}</strong>2024 年{verb}额最高的品类
                </div>
                <h3>{labels[+top[0]]}</h3>
                <p className="at-answer" style={{'--share':share+'%'} as React.CSSProperties}>
                  <strong>{share.toFixed(1)}%</strong><span>商品{verb}额占比</span>
                </p>
                {examples[+top[0]] && <p className="at-example">这类商品包括{examples[+top[0]]}等。</p>}
                <button
                  className="at-action"
                  type="button"
                  aria-expanded={compare}
                  onClick={() => {
                    show(!compare);
                    filter('');
                    more(false);
                  }}
                >
                  {compare ? '收起明细 ↑' : '看其他品类和全球排名 →'}
                </button>
                {compare && (
                  <div className="at-numbers">
                    <div className="at-total">
                      {money(total)} <small>· {flow === 'M' ? '进口' : '出口'}合计</small>
                    </div>
                    {rows.slice(0, expand ? 10 : 4).map(([k, v]) => (
                      <button
                        type="button"
                        aria-pressed={category === k}
                        className="at-bar"
                        key={k}
                        onClick={() => filter(category === k ? '' : k)}
                        title={v.toLocaleString('zh-CN') + ' 美元'}
                      >
                        <span>
                          <i style={{ background: palette[+k] }} />
                          {labels[+k]}
                          <b>
                            {money(v)}　{((100 * v) / total).toFixed(1)}%
                          </b>
                        </span>
                        <span>
                          <span style={{ width: (100 * v) / total + '%', background: palette[+k] }} />
                        </span>
                      </button>
                    ))}
                    <button type="button" className="at-toggle" onClick={() => more(!expand)}>
                      {expand ? '收起 ↑' : '查看已报 ' + rows.length + ' 类 ↓'}
                    </button>
                  </div>
                )}
              </>
            ) : (
              <p>
                本次未收录{name(id)}的{flow === 'M' ? '进口' : '出口'}数据。
              </p>
            )
          ) : error ? (
            <button
              type="button"
              onClick={() => {
                fail(false);
                again(retry + 1);
              }}
            >
              读取失败，重试
            </button>
          ) : !records ? (
            <p>正在读取看板…</p>
          ) : (
            <>
              <div className="at-kicker">
                {records.length} 条{noun}中，{located} 条提到了具体国家或地区
              </div>
              <h3>
                {name(id)} · {entries.length} 条{noun}
              </h3>
              <div className="at-places">
                {ranking.map((k) => (
                  <button type="button" aria-pressed={k === id} key={k} onClick={() => choose(k)}>
                    {name(k)} {groups[k].length}
                  </button>
                ))}
              </div>
              {mode === 'tasks' && (
                <label className="at-check">
                  <input type="checkbox" checked={!direct} onChange={(e) => onlyDirect(!e.target.checked)} />{' '}
                  也看参考材料和结果里提到的地方
                </label>
              )}
              <button
                type="button"
                className="at-toggle"
                onClick={() => {
                  save(undefined);
                  again(retry + 1);
                }}
              >
                刷新
              </button>
              <div className="at-entries">
                {entries.length
                  ? entries.map((r) => (
                      <a href={r.url} key={r.id}>
                        {r.title} ↗
                        <small>
                          {r.hits[id]
                            ? (r.task ? (r.primary?.[id] ? '任务正文 · ' : '材料提及 · ') : '灵感主题 · ') +
                              r.hits[id]
                            : '未识别到明确地区'}
                        </small>
                      </a>
                    ))
                  : '这里没有匹配的原文。点击上方地区查看。'}
              </div>
            </>
          )}
        </article>
        {compare && flow && (
          <aside>
            {flow && (
              <Select
                aria-label="按品类比较全球市场"
                value={category}
                onChange={filter}
                options={[
                  { value: '', label: '全部品类 · 点击分类比较' },
                  ...labels.map((label, i) => ({ value: String(i), label })),
                ]}
              />
            )}
            <h4>
              {flow ? (flow === 'M' ? '进口' : '出口') + '规模排名' : '涉及地区'}{' '}
              <small>{flow ? ranking.length + ' 个市场' : '明确地名优先'}</small>
            </h4>
            <div className="at-ranking" key={mode + category}>
              {ranking.map((k, i) => (
                <button type="button" key={k} aria-pressed={id === k} onClick={() => choose(k)}>
                  <small>{String(i + 1).padStart(2, '0')}</small>
                  <i style={{ background: colors[k] }} />
                  {name(k)}
                  <b>{flow ? money(amounts[k]!) : groups[k].length + ' 条'}</b>
                </button>
              ))}
            </div>
          </aside>
        )}
      </div>
      <footer>
        {flow ? (
          <>
            <span>{compare ? '排名按所选品类的金额计算' : '金色轮廓标出所选地区'} · 按已报货物金额计算</span>
            <a
              href={
                dataset[id]
                  ? 'https://comtradeapi.un.org/public/v1/preview/C/A/S4?period=2024&reporterCode=' +
                    dataset[id].id +
                    '&cmdCode=AG1&flowCode=' +
                    flow +
                    '&partnerCode=0'
                  : 'https://comtradeplus.un.org/'
              }
              target="_blank"
              rel="noreferrer"
            >
              数据来源 · 联合国商品贸易统计 ↗
            </a>
          </>
        ) : (
          <>
            <span>点击标题查看原文</span>
            <span>同一条可涉及多地，提到地名不代表已开展业务。</span>
          </>
        )}
      </footer>
    </section>
  );
}
