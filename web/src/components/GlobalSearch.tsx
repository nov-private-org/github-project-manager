import { useEffect, useState } from 'react';
import { Alert, Button, Empty, Input, Modal, Segmented, Spin, Tag } from 'antd';
import { AppstoreOutlined, BranchesOutlined, InboxOutlined, PlaySquareOutlined, SearchOutlined, ThunderboltOutlined } from '@ant-design/icons';
import { v2Req } from '../v2';
import './GlobalSearch.css';

type Hit = {
  id: string; title: string; summary?: string; preview?: string; description?: string;
  direction?: string; category?: string; full_name?: string; module_id?: string; score: number;
};
type Resp = {
  q: string; mode: 'ai' | 'keyword';
  intent: { direction: string; category: string; categories: string[]; keywords: string[]; note: string; provider: string; model: string } | null;
  categories: { label: string; count: number }[];
  results: { modules: Hit[]; inspirations: Hit[]; videos: Hit[]; repos: Hit[] };
  aiError?: string;
};

const SOURCES = [
  { key: 'modules', label: '灵感模块', Icon: AppstoreOutlined, href: (h: Hit) => `/radar?module=${encodeURIComponent(h.id)}` },
  { key: 'inspirations', label: '飞书灵感箱', Icon: InboxOutlined, href: (h: Hit) => h.module_id ? `/radar?module=${encodeURIComponent(h.module_id)}` : '/radar#inbox' },
  { key: 'videos', label: '视频归档', Icon: PlaySquareOutlined, href: (h: Hit) => `/video#archive/note/${encodeURIComponent(h.id)}` },
  { key: 'repos', label: '仓库', Icon: BranchesOutlined, href: () => '/?view=table' },
] as const;

function go(href: string) {
  history.pushState(null, '', href);
  window.dispatchEvent(new PopStateEvent('popstate'));
  window.scrollTo(0, 0);
}

export default function GlobalSearch({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [q, setQ] = useState('');
  const [mode, setMode] = useState<'ai' | 'keyword'>('ai');
  const [data, setData] = useState<Resp | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const submit = async (text = q, nextMode = mode) => {
    const query = text.trim();
    if (!query) return;
    setQ(query); setMode(nextMode); setLoading(true); setError('');
    try {
      const r = await v2Req<Resp>('/api/search', { method: 'POST', body: { q: query, mode: nextMode } });
      setData(r);
    } catch (e) { setError(e instanceof Error ? e.message : '搜索失败'); }
    finally { setLoading(false); }
  };

  const total = data ? SOURCES.reduce((n, s) => n + (data.results[s.key]?.length || 0), 0) : 0;

  return (
    <Modal open={open} onCancel={onClose} footer={null} width={860} title={null}
      styles={{ body: { padding: 0 } }} destroyOnHidden>
      <div className="gs">
        <div className="gs-head">
          <Input
            autoFocus size="large" allowClear value={q}
            prefix={<SearchOutlined style={{ color: '#8594ac' }} />}
            placeholder="输入你的想法，例如「帮人解决合租矛盾」或「AI 降噪工具」"
            onChange={e => setQ(e.target.value)}
            onPressEnter={() => void submit()}
            suffix={<Segmented size="small" value={mode} onChange={v => { const m = v as 'ai' | 'keyword'; setMode(m); if (data) void submit(q, m); }}
              options={[{ value: 'ai', label: <><ThunderboltOutlined /> AI 找方向</> }, { value: 'keyword', label: '关键词' }]} />}
          />
          <Button type="primary" loading={loading} onClick={() => void submit()}>{mode === 'ai' ? 'AI 搜索' : '搜索'}</Button>
        </div>
        {error && <Alert type="error" showIcon message={error} style={{ margin: '12px 16px 0' }} />}
        {loading && <div className="gs-wait"><Spin /> {mode === 'ai' ? '正在识别意图并检索灵感、视频与仓库…' : '正在检索…'}</div>}
        {!loading && data && (
          <div className="gs-body">
            {data.aiError && <Alert type="warning" showIcon message={'AI 识别未成功，已改用关键词检索：' + data.aiError} style={{ marginBottom: 12 }} />}
            {data.intent && (
              <div className="gs-intent">
                <div className="gs-intent-main">
                  <Tag color="geekblue">{data.intent.direction}</Tag>
                  <Tag color="blue">{data.intent.category}</Tag>
                  {!!data.intent.note && <span>{data.intent.note}</span>}
                </div>
                {!!data.intent.keywords.length && <div className="gs-chips">关键词：{data.intent.keywords.map(k => <Tag key={k}>{k}</Tag>)}</div>}
              </div>
            )}
            {!!data.categories.length && (
              <div className="gs-chips gs-cats">
                推荐分类：
                {data.categories.map(c => (
                  <button key={c.label} onClick={() => { go('/radar?category=' + encodeURIComponent(c.label) + '#modules'); onClose(); }}>
                    {c.label} <small>{c.count}</small>
                  </button>
                ))}
              </div>
            )}
            <div className="gs-count">共找到 {total} 条结果</div>
            {SOURCES.map(({ key, label, Icon, href }) => {
              const rows = data.results[key] || [];
              return (
                <section key={key} className="gs-group">
                  <h4><Icon /> {label} <small>{rows.length}</small></h4>
                  {!rows.length ? <div className="gs-empty">暂无匹配</div> : rows.map(h => (
                    <a key={h.id} className="gs-hit" href={href(h)} onClick={e => {
                      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                      e.preventDefault(); go(href(h)); onClose();
                    }}>
                      <div className="gs-hit-title">{h.title || h.full_name || h.id}</div>
                      {(h.direction || h.category) && <Tag color="geekblue">{h.direction} · {h.category}</Tag>}
                      {(h.summary || h.preview || h.description) && <div className="gs-hit-desc">{(h.summary || h.preview || h.description || '').slice(0, 140)}</div>}
                    </a>
                  ))}
                </section>
              );
            })}
            {!total && <Empty description="没有找到相关内容，换个说法试试" />}
          </div>
        )}
        {!loading && !data && <div className="gs-hint">
          <p>输入一句想法，AI 会判断它属于「做产品 / 做自媒体 / 了解世界」下的哪一类，并同时搜出对应的灵感模块、飞书原消息、视频归档和 GitHub 仓库。</p>
          <div className="gs-examples">
            {['帮人解决合租矛盾', '卖课还能不能做', 'AI 降噪工具', '直播提词器'].map(s => <button key={s} onClick={() => void submit(s)}>{s}</button>)}
          </div>
        </div>}
      </div>
    </Modal>
  );
}
