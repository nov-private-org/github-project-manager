import { useEffect, useState } from 'react';
import { Button, Image, Tag } from 'antd';
import { SyncOutlined } from '@ant-design/icons';
import { v2Req, type InspirationItem } from '../v2';

type Filter = 'all' | 'unprocessed' | 'retry' | 'processed';
const STATUS_LABEL: Record<string, { label: string; color: string }> = {
  unprocessed: { label: '未处理', color: 'default' },
  grouped: { label: '待从事', color: 'blue' },
  draft_pending: { label: '草稿待审', color: 'orange' },
  in_progress: { label: '进行中', color: 'processing' },
  landed: { label: '已落地', color: 'green' },
  collected: { label: '已收藏', color: 'cyan' },
  dismissed: { label: '已丢弃', color: 'default' },
};
const bucketOf = (i: InspirationItem): Exclude<Filter, 'all'> =>
  i.triage_status !== 'unprocessed' ? 'processed' : i.needs_retry ? 'retry' : 'unprocessed';
function statusOf(i: InspirationItem) {
  if (i.needs_retry && i.triage_status === 'unprocessed') return { label: '待重试', color: 'warning' };
  const key = i.triage_status === 'unprocessed' && i.module_id ? 'grouped' : i.triage_status;
  return STATUS_LABEL[key] || { label: i.triage_status || '未处理', color: 'default' };
}
const base = '/api/v2/inspirations/unprocessed?triage_status=all&limit=100';

export default function InboxCheck({ hideCheckButton }: { hideCheckButton?: boolean }) {
  const [items, setItems] = useState<InspirationItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [loading, setLoading] = useState(true);
  const [moreLoading, setMoreLoading] = useState(false);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const r: { items: InspirationItem[]; next_cursor: string | null } = await v2Req(base);
        if (alive) { setItems(r.items || []); setCursor(r.next_cursor); }
      } catch { /* 保留上次结果 */ }
      finally { if (alive) setLoading(false); }
    };
    void load();
    const timer = setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 60000);
    return () => { alive = false; clearInterval(timer); };
  }, []);

  const more = async () => {
    if (!cursor || moreLoading) return;
    setMoreLoading(true);
    try {
      const r: { items: InspirationItem[]; next_cursor: string | null } = await v2Req(base + '&cursor=' + encodeURIComponent(cursor));
      setItems(prev => [...prev, ...(r.items || []).filter(x => !prev.some(p => p.id === x.id))]);
      setCursor(r.next_cursor);
    } catch { /* 保留上次结果 */ }
    finally { setMoreLoading(false); }
  };

  const counts = {
    all: items.length,
    unprocessed: items.filter(i => bucketOf(i) === 'unprocessed').length,
    retry: items.filter(i => bucketOf(i) === 'retry').length,
    processed: items.filter(i => bucketOf(i) === 'processed').length,
  };
  const rows = filter === 'all' ? items : items.filter(i => bucketOf(i) === filter);

  const checkNow = async () => {
    setChecking(true);
    try { await v2Req('/api/video', { method: 'POST', body: { action: 'inboxCheck' } }); }
    catch { /* 忽略 */ }
    finally { setChecking(false); }
  };

  return (
    <section className="fi">
      <div className="fi-tabs">
        {([['all', '全部'], ['unprocessed', '未处理'], ['retry', '待重试'], ['processed', '已处理']] as const).map(([key, label]) => (
          <button key={key} aria-pressed={filter === key} onClick={() => setFilter(key)}>{label} {counts[key]}</button>
        ))}
        {!hideCheckButton && <Button size="small" className="fi-check-btn" icon={<SyncOutlined />} loading={checking} onClick={() => void checkNow()}>立即检查</Button>}
      </div>
      <div className="fi-card">
        <Image.PreviewGroup>
          {rows.map(i => {
            const st = statusOf(i);
            return (
              <article key={i.id}>
                <div className="fi-info">
                  <b>{i.kind === 'image' || i.kind === 'file' || i.kind === 'image_followup' ? '图片' : i.kind === 'video' || i.kind === 'video_followup' ? '视频' : i.kind === 'post' ? '富文本' : '文字'}</b>
                  <time>{new Date(i.source_created_at).toLocaleString('zh-CN', { hour12: false })}</time>
                  <Tag color={st.color}>{st.label}</Tag>
                  {i.module_id && <a href={'/radar?module=' + encodeURIComponent(i.module_id)} style={{ fontSize: 12 }} title={i.module_title || '查看所属模块'}>模块：{i.module_title ? i.module_title.slice(0, 18) : i.module_id.slice(0, 8)} →</a>}
                </div>
                {(i.summary || i.title) && <p>{i.summary || i.title}</p>}
                {!!i.attachment_urls?.length && <div className="fi-photos">{i.attachment_urls.map(u =>
                  <Image key={u} width={108} height={108} alt="消息图片" src={u} />)}</div>}
                {i.urls?.map((url, j) => <a className="fi-url" key={j} href={url} target="_blank" rel="noreferrer">{url}</a>)}
              </article>
            );
          })}
          {!rows.length && <p className="fi-empty">{loading ? '正在读取收件箱…' : '当前筛选下没有消息'}</p>}
          {cursor && <button type="button" className="fi-more" disabled={moreLoading} onClick={() => void more()}>{moreLoading ? '加载中…' : '加载更多'}</button>}
        </Image.PreviewGroup>
      </div>
    </section>
  );
}
