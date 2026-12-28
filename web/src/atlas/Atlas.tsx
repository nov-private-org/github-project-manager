import { useEffect, useMemo, useState } from 'react';
import { Select } from 'antd';
import { GlobalOutlined, ArrowUpOutlined, ArrowDownOutlined, FlagOutlined, BulbOutlined } from '@ant-design/icons';
import Globe from './Globe';
import { readBoard, places, areas, type Entry } from './regions';
import trade from './trade.json';
import './atlas.css';

const flows = { M: '进口重点', X: '出口重点', tasks: '创业任务', ideas: '灵感主题' };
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
              ? ['#3e5286', '#426dbd', '#509eff', '#ab8eff', '#ffb34d'][
                  Math.min(4, Math.floor(5 * Math.sqrt(amounts[k]! / (amounts[ranking[0]] || 1))))
                ]
              : palette[Number(stats(k, flow).rows[0][0])]
            : groups[k].length > 5
              ? '#ff914e'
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
    select(k);
    more(false);
  }
  function change(m: Mode) {
    if (mode === m) return;
    if (!flow || !['M', 'X'].includes(m)) filter('');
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
      <div className="at-body">
        <Globe selected={id} choose={choose} colors={colors} />
        <article className="at-detail" key={mode + id}>
          <div className="at-kicker">{flow ? '2024 年  /  全球伙伴  /  美元' : '看板原文  /  地名匹配'}</div>
          <h3>
            {name(id)}{' '}
            <span>{flow ? flows[mode] : records ? entries.length + ' 条' + flows[mode] : flows[mode]}</span>
          </h3>
          {flow ? (
            total > 0 ? (
              <>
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
              </>
            ) : (
              <p>本次未收录该地区的{flow === 'M' ? '进口' : '出口'}数据。</p>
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
              {mode === 'tasks' && (
                <label className="at-check">
                  <input type="checkbox" checked={!direct} onChange={(e) => onlyDirect(!e.target.checked)} />{' '}
                  包含证据和结果里提及的地区
                </label>
              )}
              <p>
                共 {records.length} 条 · {ranking.filter((k) => places[k]).length} 个国家或地区 · 未标地区{' '}
                {groups['未标地区']?.length || 0} 条{' '}
                <button
                  className="at-toggle"
                  type="button"
                  onClick={() => {
                    save(undefined);
                    again(retry + 1);
                  }}
                >
                  刷新
                </button>
              </p>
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
                  : '此地区暂无匹配，可从地区列表中选择。'}
              </div>
            </>
          )}
        </article>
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
          <div className="at-ranking" key={mode+category}>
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
      </div>
      <footer>
        {flow ? (
          <>
            <span>
              {category ? '所选品类金额从深蓝到金色递增' : '颜色表示首要品类'} · 灰色未收录 · 份额按已报品类合计
            </span>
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
              UN Comtrade · SITC 4 ↗
            </a>
          </>
        ) : (
          <>
            <span>蓝 1 条 · 紫 2–5 条 · 橙 6 条以上 · 灰色无匹配</span>
            <span>一条可涉及多地，区域词单列。提及不代表已开展业务。</span>
          </>
        )}
      </footer>
    </section>
  );
}
