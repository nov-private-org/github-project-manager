/* ===== 待办看板：全仓 open issues/PRs 一览——在家审阅的主战场 ===== */
import { useEffect, useState } from 'react';
import { Button, Empty, Modal, Spin, Tag, Typography, Badge, Tooltip } from 'antd';
import { api } from '../api';

interface Item { number: number; title: string; updatedAt: string; url: string; isDraft?: boolean; author?: { login: string } }
interface RepoTodo { issues: { total: number; items: Item[] }; prs: { total: number; items: Item[] } }
interface TodoData { repos: Record<string, RepoTodo>; at: number }

function ago(iso: string) {
  const d = (Date.now() - new Date(iso).getTime()) / 864e5;
  if (d < 1) return '今天';
  if (d < 30) return Math.floor(d) + ' 天前';
  if (d < 365) return Math.floor(d / 30) + ' 个月前';
  return Math.floor(d / 365) + ' 年前';
}

function Line({ it, pr }: { it: Item; pr?: boolean }) {
  return (
    <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', padding: '3px 0', fontSize: 13 }}>
      <a href={it.url} target="_blank" rel="noreferrer" style={{ color: '#57606a', flexShrink: 0, fontVariantNumeric: 'tabular-nums' }}>
        {pr ? 'PR' : '#'}{it.number}
      </a>
      {pr && it.isDraft && <Tag color="default" style={{ fontSize: 10, lineHeight: '14px', padding: '0 4px' }}>草稿</Tag>}
      <a href={it.url} target="_blank" rel="noreferrer" style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: '#1f2329' }}>
        {it.title}
      </a>
      <Tooltip title={it.author?.login ? 'by ' + it.author.login : ''}>
        <span style={{ color: '#8f959e', fontSize: 11, flexShrink: 0 }}>{ago(it.updatedAt)}</span>
      </Tooltip>
    </div>
  );
}

export default function TodoModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [data, setData] = useState<TodoData | null>(null);
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(false);

  const load = async () => {
    setLoading(true); setErr('');
    try { setData(await api.todo() as TodoData); }
    catch (e) { setErr((e as Error).message); }
    setLoading(false);
  };
  useEffect(() => { if (open) load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [open]);

  const rows = data ? Object.entries(data.repos)
    .map(([repo, t]) => ({ repo, ...t, total: t.issues.total + t.prs.total }))
    .filter(r => r.total > 0)
    .sort((a, b) => b.total - a.total) : [];
  const sumI = rows.reduce((s, r) => s + r.issues.total, 0);
  const sumP = rows.reduce((s, r) => s + r.prs.total, 0);

  return (
    <Modal
      title={<span>📋 待办看板 {data && <Typography.Text type="secondary" style={{ fontSize: 12, fontWeight: 400, marginLeft: 8 }}>{sumI} issue · {sumP} PR 待处理</Typography.Text>}</span>}
      open={open} onCancel={onClose} width={640}
      footer={<Button onClick={load} loading={loading}>↻ 刷新</Button>}
    >
      {loading && !data && <div style={{ textAlign: 'center', padding: 40 }}><Spin tip="正在聚合全仓待办…" /></div>}
      {err && <Typography.Text type="danger">{err}</Typography.Text>}
      {data && !rows.length && !loading && (
        <Empty description={<span><b>全部清零</b>——所有仓库没有未处理的 issue 和 PR，去喝一杯</span>} style={{ padding: '30px 0' }} />
      )}
      <div style={{ maxHeight: '62vh', overflowY: 'auto' }}>
        {rows.map(r => (
          <div key={r.repo} style={{ marginBottom: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
              <a href={'https://github.com/' + r.repo + '/issues'} target="_blank" rel="noreferrer" style={{ fontWeight: 700, fontSize: 14 }}>
                {r.repo.split('/')[1]}
              </a>
              <Typography.Text type="secondary" style={{ fontSize: 11 }}>{r.repo.split('/')[0]}</Typography.Text>
              {r.issues.total > 0 && <Badge count={r.issues.total} color="#cf6a2e" overflowCount={99} />}
              {r.prs.total > 0 && <Tag color="purple" style={{ fontSize: 11 }}>{r.prs.total} PR</Tag>}
            </div>
            {r.issues.items.map(it => <Line key={'i' + it.number} it={it} />)}
            {r.issues.total > r.issues.items.length && (
              <a href={'https://github.com/' + r.repo + '/issues'} target="_blank" rel="noreferrer" style={{ fontSize: 12, color: '#8f959e' }}>
                …还有 {r.issues.total - r.issues.items.length} 个 issue →
              </a>
            )}
            {r.prs.items.map(it => <Line key={'p' + it.number} it={it} pr />)}
          </div>
        ))}
      </div>
    </Modal>
  );
}
