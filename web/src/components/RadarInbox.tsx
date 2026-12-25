import { useEffect, useMemo, useState } from 'react';
import { Button, Image, Input } from 'antd';
import { CheckCircleOutlined, CloudUploadOutlined, DesktopOutlined, ReloadOutlined } from '@ant-design/icons';
import { v2Req, type InspirationItem } from '../v2';
import './RadarInbox.css';

type Bucket = 'unprocessed' | 'retry' | 'processed';
const BASE = '/api/v2/inspirations/unprocessed?triage_status=all&limit=100';
const DONE: Record<string, string> = {
  draft_pending: '草稿待审', in_progress: '进行中', landed: '已落地',
  collected: '已收藏', dismissed: '已丢弃',
};
const bucketOf = (i: InspirationItem): Bucket =>
  i.triage_status !== 'unprocessed' ? 'processed' : i.needs_retry ? 'retry' : 'unprocessed';

/* 为什么这条会在这里：直接读真实字段，不猜 */
function reasonOf(i: InspirationItem): { title: string; detail: string } {
  if (i.triage_status !== 'unprocessed') {
    return { title: DONE[i.triage_status] || i.triage_status, detail: '这条已经处理过，不再占未处理队列。' };
  }
  if (i.needs_retry) {
    return { title: '上次处理失败，等待重试', detail: '后台蒸馏未成功完成，已放进重试队列；下方是原始素材与已知线索，可直接重新交给本地或云端处理。' };
  }
  return { title: '新到素材，尚未处理', detail: '飞书收来的原始消息，还没做蒸馏与判断。看下方原文后给它一个原因，交给本地 CLI 或云端派发。' };
}

function kindOf(kind: string) {
  if (['image', 'file', 'image_followup'].includes(kind)) return '图片';
  if (['video', 'video_followup'].includes(kind)) return '视频';
  if (kind === 'post') return '富文本';
  if (kind === 'radar') return '雷达证据';
  return '文字';
}

export default function InboxPanel() {
  const [items, setItems] = useState<InspirationItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [bucket, setBucket] = useState<Bucket>('unprocessed');
  const [selected, setSelected] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(true);
  const [moreBusy, setMoreBusy] = useState(false);
  const [handoff, setHandoff] = useState<{ target: 'local' | 'cloud'; reason: string } | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const load = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const r: { items: InspirationItem[]; next_cursor: string | null } = await v2Req(BASE);
      setItems(r.items || []);
      setCursor(r.next_cursor);
      setError('');
    } catch (e) { setError(e instanceof Error ? e.message : '加载失败'); }
    finally { setLoading(false); }
  };
  useEffect(() => {
    document.title = '创业雷达 · GitHub Project Manager';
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

  const counts = useMemo(() => ({
    unprocessed: items.filter(i => bucketOf(i) === 'unprocessed').length,
    retry: items.filter(i => bucketOf(i) === 'retry').length,
    processed: items.filter(i => bucketOf(i) === 'processed').length,
  }), [items]);
  const rows = useMemo(() => items.filter(i => bucketOf(i) === bucket), [items, bucket]);
  const cur = items.find(i => i.id === selected) || null;
  const why = cur ? reasonOf(cur) : null;

  const run = async (target: 'local' | 'cloud') => {
    if (!cur || busy) return;
    setBusy(target); setError('');
    const note = reason.trim();
    try {
      if (target === 'local') {
        await v2Req('/api/video', { method: 'POST', body: { action: 'inboxCheck', reason: note, item_id: cur.id } });
      } else {
        await v2Req('/api/task-pools', { method: 'POST', body: { action: 'send', reason: note, item_id: cur.id } });
      }
      setHandoff({ target, reason: note });
    } catch (e) { setError(e instanceof Error ? e.message : '派发失败'); }
    finally { setBusy(''); }
  };

  return (
    <>
      <main className="ri">
        {error && <div className="ri-error">{error}</div>}
        <div className="ri-split">
          <div className="ri-list">
            <div className="ri-filters">
              {([['unprocessed', '未处理'], ['retry', '待重试'], ['processed', '已处理']] as const).map(([k, label]) => (
                <button key={k} type="button" className={'ri-bucket' + (bucket === k ? ' is-active' : '')}
                  aria-pressed={bucket === k} onClick={() => { setBucket(k); setSelected(null); setHandoff(null); }}>
                  {label} <b>{counts[k]}</b>
                </button>
              ))}
              <button type="button" className="ri-refresh" onClick={() => void load()} aria-label="刷新">
                <ReloadOutlined spin={loading} />
              </button>
            </div>
            {rows.map(i => (
              <button key={i.id} type="button" className={'ri-row' + (selected === i.id ? ' is-selected' : '')}
                onClick={() => { setSelected(i.id); setReason(''); setHandoff(null); setError(''); }}>
                <span className="ri-row-top">
                  <b>{kindOf(i.kind)}</b>
                  <time>{new Date(i.source_created_at).toLocaleString('zh-CN', { hour12: false })}</time>
                </span>
                <span className="ri-row-text">{i.summary || i.title || '（无文字内容）'}</span>
                {i.module_title && <span className="ri-row-mod">已归类：{i.module_title}</span>}
              </button>
            ))}
            {!rows.length && <p className="ri-empty">{loading ? '读取中…' : '这一类没有消息'}</p>}
            {cursor && <button type="button" className="ri-more" disabled={moreBusy} onClick={() => void more()}>
              {moreBusy ? '加载中…' : '加载更多（已显示 ' + items.length + ' 条）'}
            </button>}
          </div>

          <section className="ri-detail">
            {!cur ? <p className="ri-empty">点左边一条，看它为什么在这、然后给它原因</p> : <>
              <div className="ri-why">
                <span className="ri-why-label">为什么在这里</span>
                <b>{why?.title}</b>
                <p>{why?.detail}</p>
              </div>

              <div className="ri-content">
                {(cur.title || cur.summary) && <h3>{cur.title || cur.summary}</h3>}
                {cur.detail && cur.detail !== cur.title && cur.detail !== cur.summary && <pre>{cur.detail}</pre>}
                {!!cur.attachment_urls?.length && <div className="ri-imgs">
                  <Image.PreviewGroup>{cur.attachment_urls.map(u => <Image key={u} width={140} height={140} src={u} alt="附件图片" />)}</Image.PreviewGroup>
                </div>}
                {cur.urls?.map((u, idx) => <a key={idx} className="ri-url" href={u} target="_blank" rel="noreferrer">{u}</a>)}
              </div>

              <div className="ri-act">
                <label htmlFor="ri-reason">给它一个原因（可选）</label>
                <Input id="ri-reason" value={reason} onChange={e => setReason(e.target.value)}
                  placeholder="例如：本地再蒸馏一次 / 这个先不跟 / 让云端查成交证据" maxLength={200} />
                <div className="ri-btns">
                  <Button icon={<DesktopOutlined />} loading={busy === 'local'} disabled={!!busy}
                    onClick={() => void run('local')}>本地 CLI 处理</Button>
                  <Button type="primary" icon={<CloudUploadOutlined />} loading={busy === 'cloud'} disabled={!!busy}
                    onClick={() => void run('cloud')}>云端派发</Button>
                </div>
                {handoff && <div className="ri-ok">
                  <CheckCircleOutlined /> 已交给{handoff.target === 'local' ? '本地 CLI' : '云端派发'}
                  {handoff.reason ? ` · 原因：${handoff.reason}` : ''}
                </div>}
              </div>
            </>}
          </section>
        </div>
      </main>
    </>
  );
}
