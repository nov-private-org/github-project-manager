
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Image } from 'antd';
import { ReloadOutlined } from '@ant-design/icons';
import { v2Req, type InspirationItem } from '../v2';
import VideoSummaries from './VideoSummaries';
import './RadarInbox.css';
import { useProcessing, ConversionDetail } from './InboxProcessing';

type Bucket = 'unprocessed' | 'retry' | 'processed';
type Receipt = {
  source: 'mac' | 'cloud'; checkedAt: number; delayed: boolean;
  captured: number; received: number; latestId: string | null;
};
const clock = new Intl.DateTimeFormat('zh-CN', {
  month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
function receiptText(r: Receipt) {
  const last = (r.source === 'mac' ? '本机飞书' : '飞书') + '检查至 ' + clock.format(r.checkedAt);
  if (r.delayed) return last + ' · 已超过 15 分钟未更新';
  if (!r.captured) return last + ' · 近 24 小时未采集到新消息';
  const gap = r.captured - r.received;
  return last + ' · 近 24 小时入库 ' + r.received + '/' + r.captured + (gap > 0 ? `，还有 ${gap} 条待入库` : '');
}
const BASE = '/api/v2/inspirations/unprocessed?triage_status=all&limit=100';
const DONE: Record<string, string> = {
  draft_pending: '已转成待审任务', in_progress: '进行中', landed: '已落地',
  collected: '已收藏', dismissed: '已丢弃',
};
const bucketOf = (i: InspirationItem): Bucket =>
  i.triage_status !== 'unprocessed' ? 'processed' : i.needs_retry ? 'retry' : 'unprocessed';

/* 系统给原因，不让人填 */
function systemReason(i: InspirationItem): string {
  if (i.triage_status === 'draft_pending') return '这条消息已转成待审任务，可在「任务看板」查看。';
  if (i.triage_status !== 'unprocessed') return `${DONE[i.triage_status] || i.triage_status}，无需再处理。`;
  if (i.needs_retry) return '上次整理未完成，原消息已保留。';
  if (i.module_id) return `消息已归入点子「${i.module_title || '见创业雷达'}」，等点子王筛选。`;
  return '原消息已保存，待整理。';
}

export default function InboxPanel() {
  const {state, control} = useProcessing();
  const params = new URLSearchParams(location.search);
  const videoOnly = params.get('view') === 'videos';
  const endpoint = BASE + (videoOnly ? '&video_only=1' : '');
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [failed, setFailed] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const detail = useRef<HTMLElement>(null);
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
  const generation=useRef(0);
  const pages=useRef(1);
  const load = async (silent = false) => {
    const request=++generation.current;
    if (!silent) setLoading(true);
    try {
      const r: { items: InspirationItem[]; next_cursor: string | null; receipt?: Receipt | null } = await v2Req(endpoint + '&receipt=1');
      for(let page=1;page<pages.current && r.next_cursor;page++){
        const next=await v2Req<typeof r>(endpoint+'&cursor='+encodeURIComponent(r.next_cursor));
        r.items.push(...next.items);
        r.next_cursor=next.next_cursor;
      }
      if(request!==generation.current)return;
      setFailed(false);
      setReceipt(r.receipt ?? null);
      const target = !videoOnly && params.get('inspiration');
      if (target) {
        let item = r.items.find(i => i.id === target);
        if (!item) {
          try {
            const data = await v2Req<{ inspiration: InspirationItem }>('/api/v2/inspirations/' + encodeURIComponent(target));
            item = data.inspiration;
            r.items.unshift(item);
          } catch { setNotice('这条灵感无法打开。'); }
        }
        if (!silent && item) {
          setBucket(bucketOf(item));
          setSelected(item.id);
        }
      }
      if(request!==generation.current)return;
      setItems(r.items || []);
      if (videoOnly) setSelected(prev => {
        const id = prev || params.get('inspiration');
        return r.items.find(i => i.id === id)?.id || r.items[0]?.id || null;
      });
      setCursor(r.next_cursor);
    } catch { if(request===generation.current){ setFailed(true); setItems([]); setReceipt(null); setCursor(null); } }
    finally { setLoading(false); }
    if (!videoOnly) void loadStats();
  };
  useEffect(() => {
    void load();
    const timer = setInterval(() => { if (document.visibilityState === 'visible') void load(true); }, 15000);
    const focus=()=>void load(true);
    window.addEventListener('focus',focus);
    return () => { clearInterval(timer); window.removeEventListener('focus',focus); };
  }, []);

  const more = async () => {
    if (!cursor || moreBusy) return;
    const request=++generation.current;
    setMoreBusy(true);
    try {
      const r: { items: InspirationItem[]; next_cursor: string | null } = await v2Req(endpoint + '&cursor=' + encodeURIComponent(cursor));
      if(request!==generation.current)return;
      pages.current++;
      setItems(prev => [...prev, ...(r.items || []).filter(x => !prev.some(p => p.id === x.id))]);
      setCursor(r.next_cursor);
    } catch { /* 保留 */ }
    finally { setMoreBusy(false); }
  };

  const rows = useMemo(() => videoOnly ? items : items.filter(i => bucketOf(i) === bucket), [items, bucket, videoOnly]);
  const latest = items.find(i => i.id === receipt?.latestId);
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
    <div className="ri">
      <div className="ri-split">
        <div className="ri-list" ref={list}>
          <div className="ri-filters">
            {videoOnly ? <>
              <a className="ri-bucket" href="/radar#inbox">全部收件</a>
              <strong className="ri-bucket is-active">视频总结 <b>{items.length}{cursor ? '+' : ''}</b></strong>
            </> : ([['unprocessed', '未处理'], ['retry', '待重试'], ['processed', '已处理']] as const).map(([k, label]) => (
              <button key={k} type="button" className={'ri-bucket' + (bucket === k ? ' is-active' : '')}
                aria-pressed={bucket === k} onClick={() => { setBucket(k); setSelected(null); setNotice(''); }}>
                {label} <b>{buckets[k]}</b>
              </button>
            ))}
            <button type="button" className="ri-refresh" onClick={() => void load()} aria-label="刷新">
              <ReloadOutlined spin={loading} />
            </button>
          </div>
          {control}
          <div className="ri-scope" title="按飞书收件队列与 GPM 中的原消息逐条核对。只统计绑定群中本人的有效消息，附件处理进度另计。">
            <div role="status" aria-atomic="true" className={failed || !receipt || receipt.delayed || receipt.received < receipt.captured ? 'ri-warn' : ''}>
              {failed ? '收件箱刷新失败，暂时无法核对' : receipt ? receiptText(receipt) : loading ? '正在读取收件记录…' : '暂时无法确认飞书检查时间'}
            </div>
            {latest && <button className="ri-latest" type="button" onClick={() => {
              setBucket(bucketOf(latest)); setSelected(latest.id); setNotice('');
              list.current?.scrollTo({ top: 0 }); detail.current?.scrollTo({ top: 0 });
            }}>查看最新消息 {clock.format(new Date(latest.source_created_at))} · {DONE[latest.triage_status] || (latest.needs_retry ? '待重试' : '未处理')}</button>}
            {videoOnly
              ? <a href="/video#usage">查看转写和回填进度 →</a>
              : <div>已加载 {items.length} 条{total !== null && items.length < total ? ` / 共 ${total} 条` : ''}　<a href="/radar?view=videos#inbox">视频总结 →</a></div>}
          </div>
          {rows.map(i => (
            <button key={i.id} type="button" className={'ri-row' + (selected === i.id ? ' is-selected' : '')}
              onClick={() => { setSelected(i.id); setNotice(''); detail.current?.scrollTo({ top: 0 }); }}>
              <span className="ri-row-top">
                <b>{i.needs_retry && i.triage_status === 'unprocessed' ? '待重试' : DONE[i.triage_status] || (i.module_id ? '已归点子' : '未处理')}</b>
                <time>{new Date(i.source_created_at).toLocaleString('zh-CN', { hour12: false })}</time>
              </span>
              <span className="ri-row-text">{(videoOnly && i.video_summaries?.find(n => n.videoId)?.summary.split('\n')[0]) || i.summary || i.title || '（无文字内容）'}</span>
            </button>
          ))}
          {!rows.length && <p className="ri-empty">{loading ? '读取中…' : '这一类没有消息'}</p>}
          {cursor && <button type="button" className="ri-more" disabled={moreBusy} onClick={() => void more()}>
            {moreBusy ? '加载中…' : `加载更多（已显示 ${items.length}${total !== null ? ' / ' + total : ''} 条）`}
          </button>}
        </div>
        <section className="ri-detail" ref={detail}>
          {!cur ? <p className="ri-empty">点左边一条，看系统给出的原因</p> : <>
            <VideoSummaries notes={cur.video_summaries} />
            <div className="ri-why">
              <span className="ri-why-label">系统给出的原因</span>
              <b>{bucketOf(cur) === 'retry' ? '待重试' : DONE[cur.triage_status] || '未处理'}</b>
              <p>{systemReason(cur)}</p>
            </div>
            <ConversionDetail key={cur.id} item={cur} state={state} refresh={()=>void load(true)} />
            <div className="ri-content">
              {cur.title && <h3>{cur.title}</h3>}
              {(cur.kind === 'file' || cur.kind === 'media') && <p>消息已入库，原件可在飞书群里查看。</p>}
              {cur.kind === 'image' && !cur.attachment_urls?.length && <p>图片消息已入库，预览暂时不可用。</p>}
              {!!cur.attachment_urls?.length && <div className="ri-imgs"><Image.PreviewGroup>
                {cur.attachment_urls.map((url, i) => <Image key={url} src={url} width={144} height={120}
                  style={{ objectFit: 'contain' }} alt={`飞书消息图片 ${i + 1}`} />)}
              </Image.PreviewGroup></div>}
              {cur.urls?.map((u, idx) => <a key={idx} className="ri-url" href={u} target="_blank" rel="noreferrer">{u}</a>)}
            </div>
            <div className="ri-act">
              {cur.triage_status === 'draft_pending' && <Button type="primary" onClick={() => { location.hash = '#quests'; }}>去任务看板决定做不做</Button>}
              {state?.enabled && bucketOf(cur) === 'retry' && <Button loading={busy} onClick={() => void retryNow()}>让内置岗位立即重试</Button>}
              {notice && <div className="ri-ok">{notice}</div>}
            </div>
          </>}
        </section>
      </div>
    </div>
  );
}
