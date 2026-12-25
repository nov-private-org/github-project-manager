import { useEffect, useMemo, useState } from 'react';
import { Button } from 'antd';
import { ReloadOutlined } from '@ant-design/icons';
import { v2Req, type InspirationItem } from '../v2';
import './RadarInbox.css';

type Bucket = 'unprocessed' | 'retry' | 'processed';
const BASE = '/api/v2/inspirations/unprocessed?triage_status=all&limit=100';
const DONE: Record<string, string> = {
  draft_pending: '已转成待审任务', in_progress: '进行中', landed: '已落地',
  collected: '已收藏', dismissed: '已丢弃',
};
const bucketOf = (i: InspirationItem): Bucket =>
  i.triage_status !== 'unprocessed' ? 'processed' : i.needs_retry ? 'retry' : 'unprocessed';

/* 系统给原因，不让人填 */
function systemReason(i: InspirationItem): string {
  if (i.triage_status === 'draft_pending') return '内置岗位已读完并转成待审任务，去「任务看板」决定做不做。';
  if (i.triage_status !== 'unprocessed') return `${DONE[i.triage_status] || i.triage_status}，无需再处理。`;
  if (i.needs_retry) return '后台蒸馏未成功（本地 CLI 用量上限或外链暂不可读）；自动整理会按时间连续想法把它归入模块并沉淀任务，无需你给原因或重试。';
  if (i.module_id) return `内置岗位已读完并归入点子「${i.module_title || '见创业雷达'}」，等点子王筛选。`;
  return '新到素材，等内置阅读岗位归入点子；无需人工逐条处理。';
}

export default function InboxPanel() {
  const [items, setItems] = useState<InspirationItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [total, setTotal] = useState<number | null>(null);
  const [buckets, setBuckets] = useState({ unprocessed: 0, retry: 0, processed: 0 });
  const [bucket, setBucket] = useState<Bucket>('unprocessed');
  const [selected, setSelected] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [moreBusy, setMoreBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');

  const loadStats = async () => {
    try {
      const s = await v2Req<{ raw: { total: number; pending: number; retry: number; processed: number } }>('/api/v2/stats');
      setTotal(s.raw.total);
      setBuckets({ unprocessed: s.raw.pending, retry: s.raw.retry, processed: s.raw.processed });
    } catch { /* 保留上次结果 */ }
  };
  const load = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const r: { items: InspirationItem[]; next_cursor: string | null } = await v2Req(BASE);
      setItems(r.items || []);
      setCursor(r.next_cursor);
    } catch { /* 保留上次结果 */ }
    finally { setLoading(false); }
    void loadStats();
  };
  useEffect(() => {
    void load();
    const timer = setInterval(() => { if (document.visibilityState === 'visible') void load(true); }, 60000);
    return () => clearInterval(timer);
  }, []);

  const more = async () => {
    if (!cursor || moreBusy) return;
    setMoreBusy(true);
    try {
      const r: { items: InspirationItem[]; next_cursor: string | null } = await v2Req(BASE + '&cursor=' + encodeURIComponent(cursor));
      setItems(prev => [...prev, ...(r.items || []).filter(x => !prev.some(p => p.id === x.id))]);
      setCursor(r.next_cursor);
    } catch { /* 保留 */ }
    finally { setMoreBusy(false); }
  };

  const rows = useMemo(() => items.filter(i => bucketOf(i) === bucket), [items, bucket]);
  const cur = items.find(i => i.id === selected) || null;

  const retryNow = async () => {
    if (busy) return;
    setBusy(true); setNotice('');
    try {
      await v2Req('/api/video', { method: 'POST', body: { action: 'inboxCheck' } });
      setNotice('已触发内置阅读岗位重试，稍后自动更新');
      void loadStats();
    } catch { setNotice('暂时无法触发，后台岗位会继续自动重试'); }
    finally { setBusy(false); }
  };

  return (
    <main className="ri">
      <div className="ri-split">
        <div className="ri-list">
          <div className="ri-filters">
            {([['unprocessed', '未处理'], ['retry', '待重试'], ['processed', '已处理']] as const).map(([k, label]) => (
              <button key={k} type="button" className={'ri-bucket' + (bucket === k ? ' is-active' : '')}
                aria-pressed={bucket === k} onClick={() => { setBucket(k); setSelected(null); setNotice(''); }}>
                {label} <b>{buckets[k]}</b>
              </button>
            ))}
            <button type="button" className="ri-refresh" onClick={() => void load()} aria-label="刷新">
              <ReloadOutlined spin={loading} />
            </button>
          </div>
          <div className="ri-scope">已加载 {items.length} 条{total !== null && items.length < total ? ` / 共 ${total} 条，点「加载更多」补齐` : ''} · 连续想法自动归类并沉淀任务，无需你逐条给原因</div>
          {rows.map(i => (
            <button key={i.id} type="button" className={'ri-row' + (selected === i.id ? ' is-selected' : '')}
              onClick={() => { setSelected(i.id); setNotice(''); }}>
              <span className="ri-row-top">
                <b>{i.needs_retry && i.triage_status === 'unprocessed' ? '待重试' : DONE[i.triage_status] || (i.module_id ? '已归点子' : '未处理')}</b>
                <time>{new Date(i.source_created_at).toLocaleString('zh-CN', { hour12: false })}</time>
              </span>
              <span className="ri-row-text">{i.summary || i.title || '（无文字内容）'}</span>
            </button>
          ))}
          {!rows.length && <p className="ri-empty">{loading ? '读取中…' : '这一类没有消息'}</p>}
          {cursor && <button type="button" className="ri-more" disabled={moreBusy} onClick={() => void more()}>
            {moreBusy ? '加载中…' : `加载更多（已显示 ${items.length}${total !== null ? ' / ' + total : ''} 条）`}
          </button>}
        </div>
        <section className="ri-detail">
          {!cur ? <p className="ri-empty">点左边一条，看系统给出的原因</p> : <>
            <div className="ri-why">
              <span className="ri-why-label">系统给出的原因</span>
              <b>{bucket === 'retry' ? '待重试' : DONE[cur.triage_status] || '未处理'}</b>
              <p>{systemReason(cur)}</p>
            </div>
            <div className="ri-content">
              {(cur.title || cur.summary) && <h3>{cur.title || cur.summary}</h3>}
              {cur.urls?.map((u, idx) => <a key={idx} className="ri-url" href={u} target="_blank" rel="noreferrer">{u}</a>)}
            </div>
            <div className="ri-act">
              {cur.triage_status === 'draft_pending' && <Button type="primary" onClick={() => { location.hash = '#quests'; }}>去任务看板决定做不做</Button>}
              {bucket === 'retry' && <Button loading={busy} onClick={() => void retryNow()}>让内置岗位立即重试</Button>}
              {notice && <div className="ri-ok">{notice}</div>}
            </div>
          </>}
        </section>
      </div>
    </main>
  );
}
