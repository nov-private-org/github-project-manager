import { useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { App, Button, Empty, Input, Popover, Select, Skeleton, Tooltip } from 'antd';
import {
  ArrowLeftOutlined,
  ArrowUpOutlined,
  EnvironmentOutlined,
  FileTextOutlined,
  ReloadOutlined,
  SearchOutlined,
  StarFilled,
  StarOutlined,
} from '@ant-design/icons';
import { markPicks, newPicks, previousPicks } from './arrivals';
import {
  cities,
  compare,
  currentListing,
  directions,
  evidence,
  rankReason,
  filterJobs,
  mixEmployers,
  type Board,
  type Listing,
  type Version,
} from './hubModel';

const favorites = 'gpm.jobs.saved';
function readSaved(): string[] {
  try {
    const ids = JSON.parse(localStorage.getItem(favorites) || '[]');
    return Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : [];
  } catch {
    return [];
  }
}
const time = (ms: number) =>
  new Date(ms).toLocaleString('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Shanghai',
  });
type Props = {
  board?: Board;
  active: boolean;
  busy: boolean;
  checking: string;
  checkJob: (job: Listing) => void;
  error: boolean;
  onRefresh: () => void;
  versions: Version[];
  apply: (job: Listing) => ReactNode;
  tailor: (job: Listing) => void;
  has: (id: string) => boolean;
  detailId: string | null;
  open: (id: string) => void;
  close: () => void;
};

function Choices({
  label,
  choices,
  value,
  change,
}: {
  label: string;
  choices: string[];
  value: string;
  change: (s: string) => void;
}) {
  return (
    <div className="jh-choices" role="group" aria-label={label}>
      <span>{label}</span>
      {['', ...choices].map((item) => (
        <button key={item} aria-pressed={value === item} onClick={() => change(item)}>
          {item || '全部'}
        </button>
      ))}
    </div>
  );
}

export default function BoardView({
  board,
  active,
  busy,
  checking,
  checkJob,
  error,
  onRefresh,
  versions,
  apply,
  tailor,
  has,
  detailId,
  open,
  close,
}: Props) {
  const { message } = App.useApp();
  const [city, setCity] = useState('');
  const [role, setRole] = useState('');
  const [company, setCompany] = useState('');
  const [query, search] = useState('');
  const [latest, order] = useState(false);
  const [onlySaved, toggle] = useState(false);
  const [all, setAll] = useState(false);
  const [prior] = useState(previousPicks);
  const picks = useMemo(() => board?.jobs.filter((j) => !j.review).map((j) => j.id) || [], [board]);
  const arrivals = useMemo(() => newPicks(picks, prior), [picks, prior]);
  useEffect(() => {
    if (active && board?.at && !board.refreshing && !board.due && !error && !busy) markPicks(picks);
  }, [active, board, busy, error, picks]);
  const [hideApplied, hide] = useState(false);
  const [saved, save] = useState(readSaved);
  const [selection, select] = useState('');
  const [limit, setLimit] = useState(40);
  const deferred = useDeferredValue(query);
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const detail = useRef<HTMLElement>(null);
  const previousDetail = useRef<string | null>(null);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(t);
  }, []);
  const visible = useMemo(
    () =>
      filterJobs(
        (board?.jobs || []).filter((j) => currentListing(j, now)),
        city,
        role,
        company,
        deferred,
      ),
    [board, city, role, company, deferred, now],
  );
  const eligible = visible.filter(
    (j) => (!onlySaved || saved.includes(j.id)) && (!hideApplied || !has(j.id)),
  );
  const recent = eligible.filter((j) => !rankReason(j, now));
  const relevant = all ? eligible : recent;
  const rows = latest
    ? [...relevant].sort((a, b) => b.start.localeCompare(a.start))
    : mixEmployers(relevant).sort((a, b) => Number(arrivals.has(b.id)) - Number(arrivals.has(a.id)));
  const id = detailId || selection;
  const selected =
    rows.find((j) => j.id === id) ||
    (detailId ? board?.jobs.find((j) => j.id === detailId && currentListing(j, now)) : rows[0]);
  function resetList() {
    list.current?.scrollTo(0, 0);
    setLimit(40);
    select('');
  }
  useEffect(() => {
    detail.current?.scrollTo(0, 0);
    if (detailId) detail.current?.focus({ preventScroll: true });
    if (!detailId && previousDetail.current)
      root.current?.querySelector<HTMLElement>('.jh-current .jh-row-main')?.focus({ preventScroll: true });
    previousDetail.current = detailId;
  }, [detailId, selected?.id]);
  const retry = board?.retryAt || 0;
  const sources = board?.companies || [];
  const wait = retry > now && !error;
  const coverage = board?.coverage || [];
  const total = coverage.filter((s) => s.total != null);
  const checkingList = coverage
    .filter((s) => s.verifying)
    .map((s) => s.name + ' ' + s.verifying!.checked + '/' + s.verifying!.total);
  const confirmed = board?.jobs.filter((j) => currentListing(j, now) && !rankReason(j, now)).length || 0;
  const sourceInfo = (
    <div className="jh-sources">
      <b>优先看</b>
      <p>
        近 14 天发布或更新，6 小时内回查官网，岗位编号、名称和城市一致。已知首发或连续收录满 30 天移出优先看。
      </p>
      <p>公司没有公布首发日时，只能从首次收录起观察。无法判断 HR 是否回复。</p>
      <b>官网采集范围</b>
      {total.map((s) => (
        <p key={s.name}>
          {s.name}　{s.scanned} / {s.total} 个编号 · {s.pages} 页
          {s.overlap ? ' · 重复 ' + s.overlap + ' 条，可能漏岗' : ''}
          {s.failed ? ' · 未读全' : s.pending ? ' · 更新中' : ''}
        </p>
      ))}
      <p>
        编号数含官网其他城市和职位。另查{' '}
        {coverage.filter((s) => s.total == null && s.pages > 0 && !s.failed).length}{' '}
        个公司招聘页，未覆盖全网。
      </p>
      <p>本次未覆盖百度、小米、字节跳动等官网。</p>
    </div>
  );
  function star(job: Listing) {
    const next = saved.includes(job.id) ? saved.filter((i) => i !== job.id) : [...saved, job.id];
    try {
      localStorage.setItem(favorites, JSON.stringify(next));
      save(next);
    } catch {
      message.error('收藏失败，请检查本机存储空间');
    }
  }
  function reset() {
    resetList();
    search('');
    setCity('');
    setRole('');
    setCompany('');
    hide(false);
    toggle(false);
  }
  const viewed = useRef('');
  function pick(j: Listing) {
    viewed.current = j.id;
    select(j.id);
    checkJob(j);
    if (window.matchMedia('(max-width: 800px)').matches) open(j.id);
  }
  const job = selected;
  const reason = job ? rankReason(job, now) : '';
  const proof =
    job?.proof === 'status'
      ? '官网标记招聘中'
      : job?.proof === 'id'
      ? '官网按编号查到相同岗位'
      : '官网列表与详情一致';
  const canCheck = !!job?.postId && (!job.detailAt || now - job.detailAt >= 300000);
  useEffect(() => {
    if (!active || !job || !canCheck || busy || viewed.current === job.id) return;
    if (!detailId && window.matchMedia('(max-width: 800px)').matches) return;
    const timer = window.setTimeout(() => {
      if (document.visibilityState !== 'visible' || viewed.current === job.id) return;
      viewed.current = job.id;
      checkJob(job);
    }, 650);
    return () => window.clearTimeout(timer);
  }, [active, job, canCheck, busy, detailId, checkJob]);
  const loading = (!board || (busy && !all && !confirmed) || (busy && !board?.at)) && !error;

  const ready = !!versions[0].updated && !!evidence(versions[0].doc);
  const cv = versions.find((v) => v.id === job?.id);
  const match = job && ready ? compare(cv?.doc || versions[0].doc, job) : null;
  return (
    <div ref={root} className={'jh-board' + (detailId ? ' jh-detail-open' : '')}>
      <div className="jh-filters">
        <div className="jh-toolbar">
          <Input
            allowClear
            value={query}
            placeholder="搜岗位、公司或技术栈，如 React、Go"
            aria-label="搜索岗位"
            prefix={<SearchOutlined />}
            onChange={(e) => {
              resetList();
              search(e.target.value);
            }}
          />
          <Select
            value={company}
            aria-label="公司"
            onChange={(s) => {
              resetList();
              setCompany(s);
            }}
            options={['', ...sources].map((value) => ({ value, label: value || '全部公司' }))}
          />
          <Popover trigger="click" content={sourceInfo} placement="bottomRight">
            <button className="jh-scope">
              {coverage.length ? coverage.filter((s) => s.pages && !s.failed).length + ' 家官网' : '采集范围'}{' '}
              · 筛选依据
            </button>
          </Popover>
          <button
            className="jh-order"
            onClick={() => {
              resetList();
              order(!latest);
            }}
            aria-label="切换岗位顺序"
            aria-pressed={latest}
          >
            {latest ? '最新优先' : '公司交替'} ⇅
          </button>
          <Tooltip title={wait ? '已使用官网缓存，' + time(retry) + ' 后可再更新' : '获取官网最新列表'}>
            <Button loading={busy} disabled={wait} onClick={onRefresh} icon={<ReloadOutlined />}>
              {busy ? '更新中' : '更新岗位'}
            </Button>
          </Tooltip>
        </div>
        <Choices
          label="城市"
          value={city}
          choices={cities}
          change={(s) => {
            resetList();
            setCity(s);
          }}
        />
        <Choices
          label="方向"
          value={role}
          choices={directions}
          change={(s) => {
            resetList();
            setRole(s);
          }}
        />
      </div>
      {(error || !!board?.failed.length) && (
        <div role="alert" className="jh-alert">
          {error ? '更新失败，请检查连接。' : board?.failed.join('、') + ' 的部分岗位未能更新。'} 仅保留 24
          小时内的记录。
          {wait ? (
            <span> {time(retry)} 后可重试</span>
          ) : (
            <Button size="small" loading={busy} onClick={onRefresh}>
              重试
            </Button>
          )}
        </div>
      )}
      <div className="jh-columns">
        <section className="jh-results" aria-label="岗位列表">
          <div className="jh-count">
            <div className="jh-switch" aria-label="岗位范围" role="group" aria-live="polite">
              <button
                aria-pressed={!all}
                onClick={() => {
                  resetList();
                  setAll(false);
                }}
              >
                优先看 <b>{recent.length}</b>
              </button>
              <button
                aria-pressed={all}
                onClick={() => {
                  resetList();
                  setAll(true);
                }}
              >
                全部线索 <b>{eligible.length}</b>
              </button>
            </div>
            <button
              aria-pressed={onlySaved}
              onClick={() => {
                resetList();
                toggle(!onlySaved);
                if (!onlySaved) setAll(true);
              }}
            >
              {onlySaved ? <StarFilled /> : <StarOutlined />} 只看收藏
            </button>
            <button
              aria-pressed={hideApplied}
              onClick={() => {
                resetList();
                hide(!hideApplied);
              }}
            >
              隐藏已投
            </button>
          </div>
          <div className="jh-list" ref={list}>
            {loading ? (
              <div className="jh-skeleton">
                <p role="status">
                  {checkingList.length ? '核对岗位详情 · ' + checkingList.join('，') : '正在读取公司官网…'}
                </p>
                <Skeleton active title={false} paragraph={{ rows: 8 }} />
              </div>
            ) : !rows.length ? (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description={
                  error && !board
                    ? '暂时无法加载岗位'
                    : eligible.length
                    ? '暂无符合优先条件的岗位'
                    : onlySaved
                    ? '没有符合条件的收藏'
                    : board?.failed.length && !board?.jobs.length
                    ? '来源暂时不可用'
                    : '暂无匹配的开发岗'
                }
              >
                {eligible.length ? (
                  <Button onClick={() => setAll(true)}>查看其余 {eligible.length} 条线索</Button>
                ) : (
                  <Button onClick={reset}>清除筛选</Button>
                )}
              </Empty>
            ) : (
              rows.slice(0, limit).map((j) => (
                <div key={j.id} className={'jh-row' + (j.id === selected?.id ? ' jh-current' : '')}>
                  <button
                    className="jh-row-main"
                    onClick={() => pick(j)}
                    aria-pressed={j.id === selected?.id}
                  >
                    <strong>{j.title}</strong>
                    <span>
                      {j.company} <i /> {j.city}
                      <small className={rankReason(j, now) ? 'jh-uncertain' : ''}>
                        {rankReason(j, now) ||
                          (arrivals.has(j.id) ? '新入选 · ' : '') +
                            j.start.slice(5) +
                            (j.dateType ? ' 发布' : ' 更新')}
                      </small>
                      {has(j.id) ? (
                        <em>已投</em>
                      ) : versions.some((v) => v.id === j.id) ? (
                        <em>已备简历</em>
                      ) : null}
                    </span>
                  </button>
                  <button
                    className="jh-star"
                    aria-pressed={saved.includes(j.id)}
                    aria-label={(saved.includes(j.id) ? '取消收藏 ' : '收藏 ') + j.title}
                    onClick={() => star(j)}
                  >
                    {saved.includes(j.id) ? <StarFilled /> : <StarOutlined />}
                  </button>
                </div>
              ))
            )}
            {limit < rows.length && (
              <Button block type="text" onClick={() => setLimit(limit + 40)}>
                再看 {Math.min(40, rows.length - limit)} 个岗位
              </Button>
            )}
          </div>
        </section>
        <article ref={detail} tabIndex={-1} className="jh-detail" aria-label="岗位详情">
          {detailId && (
            <Button className="jh-close" type="text" onClick={close} icon={<ArrowLeftOutlined />}>
              返回岗位
            </Button>
          )}
          {job ? (
            <div className="jh-sheet">
              <div className="jh-company">
                <div className="jh-mark" aria-hidden>
                  {job.company.slice(0, 1)}
                </div>
                <div>
                  <b>{job.company}</b>
                  <p>
                    <EnvironmentOutlined /> {job.city} {job.work}
                  </p>
                </div>
                <button
                  className="jh-star"
                  aria-pressed={saved.includes(job.id)}
                  aria-label="收藏当前岗位"
                  onClick={() => star(job)}
                >
                  {saved.includes(job.id) ? <StarFilled /> : <StarOutlined />}
                </button>
              </div>
              <h1>{job.title}</h1>
              <div className="jh-tags">
                {job.roles.map((r) => (
                  <span key={r}>{r}</span>
                ))}
              </div>
              <div className={'jh-proof' + (reason ? ' jh-review' : '')}>
                <div>
                  <b>{checking === job.id ? '正在核验官网详情…' : reason || proof}</b>
                  <p>
                    {job.firstPosted ? job.firstPosted + ' 首发 · ' : ''}
                    {job.start ? job.start + (job.dateType ? ' 发布 · ' : ' 更新 · ') : ''}
                    {job.check === 'matched' && job.detailAt
                      ? time(job.detailAt) + ' 官网复核'
                      : time(job.checkedAt) + ' 读取列表'}
                  </p>
                </div>
                {canCheck && (
                  <Button
                    type="text"
                    size="small"
                    onClick={() => checkJob(job)}
                    loading={checking === job.id}
                  >
                    再核验
                  </Button>
                )}
              </div>
              <div className="jh-actions">
                <Button type="primary" icon={<FileTextOutlined />} onClick={() => tailor(job)}>
                  {cv ? '编辑岗位简历' : '为此岗位改简历'}
                </Button>
                <Button href={job.url} target="_blank" rel="noreferrer">
                  {reason ? '查看官网' : '去官网投递'} <ArrowUpOutlined rotate={45} />
                </Button>
                {apply(job)}
              </div>
              {!job.direct && <p className="jh-tip">官网的岗位在同一页，打开后查找「{job.title}」。</p>}
              {job.focus && <p className="jh-focus">{job.focus}</p>}
              <dl>
                {job.team && (
                  <>
                    <dt>团队</dt>
                    <dd>{job.team}</dd>
                  </>
                )}
                {job.experience && (
                  <>
                    <dt>经验</dt>
                    <dd>{job.experience}</dd>
                  </>
                )}
                {job.skills.length > 0 && (
                  <>
                    <dt>技术词</dt>
                    <dd>{job.skills.join('、')}</dd>
                  </>
                )}
                {job.topics.length > 0 && (
                  <>
                    <dt>业务方向</dt>
                    <dd>{job.topics.join('、')}</dd>
                  </>
                )}
                <dt>来源</dt>
                <dd>
                  <a target="_blank" rel="noreferrer" href={job.url}>
                    {job.sourceName} ↗
                  </a>
                </dd>
              </dl>
              {match ? (
                <div className="jh-match">
                  <b>{cv ? '岗位简历' : '基础简历'}对照</b>
                  <p>已写到　{match.hits.join('、') || '暂无相同关键词'}</p>
                  {match.missing.length > 0 && <p>未写到　{match.missing.join('、')}</p>}
                </div>
              ) : (
                <div className="jh-match">
                  <b>简历工坊</b>
                  <p>填一次基础简历，按岗位生成副本。只重排已有经历，原稿保留。</p>
                </div>
              )}
              <p className="jh-tip">投递以官网为准。无法确认招聘方是否正在处理简历。</p>
            </div>
          ) : !loading ? (
            <Empty description={detailId ? '该岗位不在当前官网列表中' : '选择一个岗位查看详情'} />
          ) : (
            <Skeleton active />
          )}
        </article>
      </div>
      {board?.at ? (
        <div className="jh-foot">
          {busy
            ? checkingList.length
              ? '正在核验 · ' + checkingList.join('，')
              : '正在读取官网职位…'
            : '最近读取 ' + time(board.at) + ' · 优先看近 14 天发布或更新、官网复核一致的岗位'}
          {wait && !busy ? ' · ' + time(retry) + ' 后可更新' : ''}
        </div>
      ) : null}
    </div>
  );
}
