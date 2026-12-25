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

function bucketOf(i: InspirationItem): Exclude<Filter, 'all'> {
  if (i.triage_status !== 'unprocessed') return 'processed';
  return i.needs_retry ? 'retry' : 'unprocessed';
}
function statusOf(i: InspirationItem) {
  if (i.needs_retry && i.triage_status === 'unprocessed') return { label: '待重试', color: 'warning' };
  const key = i.triage_status === 'unprocessed' && i.module_id ? 'grouped' : i.triage_status;
  return STATUS_LABEL[key] || { label: i.triage_status || '未处理', color: 'default' };
}

export default function InboxCheck({ hideCheckButton, active = true }: { hideCheckButton?: boolean; active?: boolean }) {
  const [items, setItems] = useState<InspirationItem[]>([]);
  const [filter, setFilter] = useState<Filter>('all');
  const [limit, setLimit] = useState(60);
  const [loading, setLoading] = useState(true);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    let alive = true;
    async function load() {
      try {
        const all: InspirationItem[] = [];
        let cursor: string | null = null;
        for (let p = 0; p < 10; p++) {
          const r: { items: InspirationItem[]; next_cursor: string | null } = await v2Req(
            '/api/v2/inspirations/unprocessed?triage_status=all&limit=100' + (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''),
            { cache: true },
          );
          all.push(...(r.items || []));
          cursor = r.next_cursor;
          if (!cursor) break;
        }
        // 30/60s 轮询数据未变时不重建数组，避免整列表重渲染
        const sig = JSON.stringify(all.map(i => [i.id, i.triage_status, i.needs_retry, i.module_id, i.module_title]));
        if (alive) setItems(prev => prev.length === all.length && JSON.stringify(prev.map(i => [i.id, i.triage_status, i.needs_retry, i.module_id, i.module_title])) === sig ? prev : all);
      } catch { /* 保留上次结果 */ }
      finally { if (alive) setLoading(false); }
    }
    if (active) void load();
    const timer = setInterval(() => {
      if (active && document.visibilityState === 'visible') void load();
    }, 60000);
    return () => { alive = false; clearInterval(timer); };
  }, [active]);

  const counts = {
    all: items.length,
    unprocessed: items.filter(i => bucketOf(i) === 'unprocessed').length,
    retry: items.filter(i => bucketOf(i) === 'retry').length,
    processed: items.filter(i => bucketOf(i) === 'processed').length,
  };
  const rows = filter === 'all' ? items : items.filter(i => bucketOf(i) === filter);
  const shown = rows.slice(0, limit);

  async function checkNow() {
    setChecking(true);
    try { await v2Req('/api/video', { method: 'POST', body: { action: 'inboxCheck' } }); }
    catch { /* 忽略 */ }
    finally { setChecking(false); }
  }

  return (
    <section className="fi">
      <div className="fi-tabs">
        {([['all', '全部'], ['unprocessed', '未处理'], ['retry', '待重试'], ['processed', '已处理']] as const).map(([key, label]) => (
          <button key={key} aria-pressed={filter === key} onClick={() => { setFilter(key); setLimit(60); }}>{label} {counts[key]}</button>
        ))}
        {!hideCheckButton && <Button size="small" className="fi-check-btn" icon={<SyncOutlined />} loading={checking} onClick={() => void checkNow()}>立即检查</Button>}
      </div>
      <div className="fi-card">
        <Image.PreviewGroup>
          {shown.map(i => {
            const st = statusOf(i);
            return (
              <article key={i.id}>
                <div className="fi-info">
                  <b>{i.kind === 'image' || i.kind === 'file' || i.kind === 'image_followup' ? '图片' : i.kind === 'video' || i.kind === 'video_followup' ? '视频' : i.kind === 'post' ? '富文本' : '文字'}</b>
                  <time>{new Date(i.source_created_at).toLocaleString('zh-CN', { hour12: false })}</time>
                  <Tag color={st.color}>{st.label}</Tag>
                  {i.module_id && <a href={'/ideas?module=' + encodeURIComponent(i.module_id)} style={{ fontSize: 12 }} title={i.module_title || '查看所属模块'}>模块：{i.module_title ? i.module_title.slice(0, 18) : i.module_id.slice(0, 8)} →</a>}
                </div>
                {(i.summary || i.title) && <p>{i.summary || i.title}</p>}
                {!!i.attachment_urls?.length && <div className="fi-photos">{i.attachment_urls.map(u =>
                  <Image key={u} width={108} height={108} alt="消息图片" src={u} />)}</div>}
                {i.urls?.map((url, j) => <a className="fi-url" key={j} href={url} target="_blank" rel="noreferrer">{url}</a>)}
              </article>
            );
          })}
          {!rows.length && <p className="fi-empty">{loading ? '正在读取收件箱…' : '当前筛选下没有消息'}</p>}
          {shown.length < rows.length && <button type="button" className="fi-more" onClick={() => setLimit(n => n + 60)}>显示更多（剩余 {rows.length - shown.length} 条）</button>}
        </Image.PreviewGroup>
      </div>
    </section>
  );
}
