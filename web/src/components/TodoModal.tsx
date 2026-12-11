/* ===== 待办看板：全仓 open issues/PRs + 内联操作（看详情/回复/关闭/重开），不用跳 GitHub ===== */
import { useEffect, useState } from 'react';
import { Button, Drawer, Empty, Input, Modal, Popconfirm, Select, Spin, Tag, Typography, Badge, Tooltip, App } from 'antd';
import { api } from '../api';
import type { TodoDetail } from '../types';
import { useBoard } from '../store';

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

/* 极简 markdown：## 标题、列表、粗体、链接、代码——issue 规格文本够用 */
function MiniMd({ src }: { src: string }) {
  const lines = String(src || '').split('\n');
  const out: React.ReactNode[] = [];
  let list: string[] = [];
  const inline = (t: string, k: number) => {
    const clean = t.replace(/<\/?(sub|sup|br|details|summary|b|i|em|strong|p|div|span|section|h[1-6])[^>]*>/gi, '');
    const parts = clean.split(/(\*\*[^*]+\*\*|`[^`]+`|https?:\/\/[^\s)]+)/g).filter(Boolean);
    return parts.map((p, i) => {
      if (p.startsWith('**')) return <b key={k + '-' + i}>{p.slice(2, -2)}</b>;
      if (p.startsWith('`')) return <code key={k + '-' + i} style={{ background: '#f2f3f5', padding: '0 4px', borderRadius: 3, fontSize: 12 }}>{p.slice(1, -1)}</code>;
      if (p.startsWith('http')) return <a key={k + '-' + i} href={p} target="_blank" rel="noreferrer">{p}</a>;
      return p;
    });
  };
  const flush = (k: number) => {
    if (!list.length) return;
    out.push(<ul key={'ul' + k} style={{ margin: '4px 0 8px', paddingLeft: 20 }}>{list.map((x, i) => <li key={i}>{inline(x, i)}</li>)}</ul>);
    list = [];
  };
  lines.forEach((ln, i) => {
    const t = ln.trim();
    if (/^#{1,4}\s+/.test(t)) { flush(i); out.push(<div key={i} style={{ fontWeight: 700, margin: '10px 0 4px' }}>{t.replace(/^#+\s+/, '')}</div>); return; }
    if (/^[-*•]\s+/.test(t) || /^\d+[.、)]\s*/.test(t)) { list.push(t.replace(/^[-*•]\s+/, '').replace(/^\d+[.、)]\s*/, '')); return; }
    flush(i);
    if (t === '---' || t === '***') { out.push(<hr key={i} style={{ border: 'none', borderTop: '1px solid #eff0f1', margin: '8px 0' }} />); return; }
    if (t.startsWith('>')) { out.push(<div key={i} style={{ borderLeft: '3px solid #dee0e3', paddingLeft: 8, color: '#646a73', margin: '2px 0' }}>{inline(t.slice(1).trim(), i)}</div>); return; }
    if (t) out.push(<div key={i} style={{ margin: '2px 0' }}>{inline(t, i)}</div>);
  });
  flush(9999);
  return <div style={{ fontSize: 13, lineHeight: 1.7 }}>{out}</div>;
}

function Line({ it, pr, onOpen }: { it: Item; pr?: boolean; onOpen: () => void }) {
  return (
    <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', padding: '3px 0', fontSize: 13 }}>
      <a onClick={onOpen} style={{ color: '#57606a', flexShrink: 0, fontVariantNumeric: 'tabular-nums', cursor: 'pointer' }}>
        {pr ? 'PR' : '#'}{it.number}
      </a>
      {pr && it.isDraft && <Tag color="default" style={{ fontSize: 10, lineHeight: '14px', padding: '0 4px' }}>草稿</Tag>}
      <a onClick={onOpen} style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: '#1f2329', cursor: 'pointer' }}>
        {it.title}
      </a>
      <Tooltip title={it.author?.login ? 'by ' + it.author.login : ''}>
        <span style={{ color: '#8f959e', fontSize: 11, flexShrink: 0 }}>{ago(it.updatedAt)}</span>
      </Tooltip>
    </div>
  );
}

/* 详情抽屉：正文 + 评论流 + 回复 + 关闭/重开 */
function Detail({ repo, number, pr, onChanged }: { repo: string; number: number; pr: boolean; onChanged: () => void }) {
  const { message } = App.useApp();
  const [d, setD] = useState<TodoDetail | null>(null);
  const [err, setErr] = useState('');
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);

  const load = async () => {
    try { setD(await api.todoDetail(repo, number, pr)); setErr(''); }
    catch (e) { setErr((e as Error).message); }
  };
  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [repo, number, pr]);

  const send = async () => {
    const text = reply.trim();
    if (!text || busy) return;
    setBusy(true);
    try {
      await api.todoComment(repo, number, text);
      setReply('');
      await load();
      onChanged();
      message.success('已回复');
    } catch (e) { message.error('回复失败：' + (e as Error).message); }
    setBusy(false);
  };
  const repos = useBoard(st => st.repos);
  const [transferOpen, setTransferOpen] = useState(false);
  const [target, setTarget] = useState('');
  const doTransfer = async () => {
    if (!target) { message.warning('先选目标仓库'); return; }
    setBusy(true);
    try {
      const r = await api.todoTransfer(repo, number, target);
      message.success(r.removal === 'deleted' ? '已转移，原 issue 已删除' : '已转移，原 issue 已关闭并留指路评论');
      Modal.success({
        title: '转移完成',
        content: <span>新 issue：<a href={r.newUrl} target="_blank" rel="noreferrer">{r.newUrl}</a></span>,
      });
      setTransferOpen(false);
      onChanged();
    } catch (e) { message.error('转移失败：' + (e as Error).message); }
    setBusy(false);
  };

  const setState = async (state: 'open' | 'closed') => {
    setBusy(true);
    try {
      await api.todoState(repo, number, pr, state);
      await load();
      onChanged();
      message.success(state === 'closed' ? '已关闭' : '已重开');
    } catch (e) { message.error('操作失败：' + (e as Error).message); }
    setBusy(false);
  };

  if (err) return <Typography.Text type="danger">{err}</Typography.Text>;
  if (!d) return <div style={{ textAlign: 'center', padding: 40 }}><Spin /></div>;
  const open = d.state === 'OPEN';
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <Typography.Text strong style={{ fontSize: 15 }}>{pr ? 'PR' : '#'}{d.number} {d.title}</Typography.Text>
          <Tag color={open ? 'green' : 'default'}>{open ? '进行中' : '已关闭'}</Tag>
          {pr && d.isDraft && <Tag>草稿</Tag>}
        </div>
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          {repo} · {d.author?.login || '?'} 开于 {ago(d.createdAt)} · 更新于 {ago(d.updatedAt)} ·{' '}
          <a href={d.url} target="_blank" rel="noreferrer">去 GitHub ↗</a>
        </Typography.Text>
        {pr && (
          <div style={{ marginTop: 4, fontSize: 12, color: '#646a73' }}>
            <code>{d.headRefName}</code> → <code>{d.baseRefName}</code>
            <span style={{ marginLeft: 8, color: '#1a7f37' }}>+{d.additions}</span>
            <span style={{ marginLeft: 4, color: '#cf222e' }}>-{d.deletions}</span>
            <span style={{ marginLeft: 8 }}>{d.changedFiles} 文件</span>
          </div>
        )}
        {d.labels.nodes.length > 0 && (
          <div style={{ marginTop: 4 }}>{d.labels.nodes.map(l => <Tag key={l.name} style={{ fontSize: 11 }}>{l.name}</Tag>)}</div>
        )}
      </div>

      {d.body ? (
        <div style={{ background: '#f7f9fc', borderRadius: 8, padding: '10px 12px', maxHeight: '30vh', overflowY: 'auto' }}>
          <MiniMd src={d.body} />
        </div>
      ) : <Typography.Text type="secondary" style={{ fontSize: 12 }}>（没有正文）</Typography.Text>}

      {d.comments.nodes.length > 0 && (
        <div>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>💬 评论（{d.comments.totalCount}）</Typography.Text>
          <div style={{ marginTop: 6, maxHeight: '24vh', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
            {d.comments.nodes.map((c, i) => (
              <div key={i} style={{ border: '1px solid #eff0f1', borderRadius: 8, padding: '8px 10px' }}>
                <Typography.Text style={{ fontSize: 11, color: '#8f959e' }}>{c.author?.login || '?'} · {ago(c.createdAt)}</Typography.Text>
                <MiniMd src={c.body} />
              </div>
            ))}
          </div>
        </div>
      )}

      <div>
        <Input.TextArea
          value={reply} onChange={e => setReply(e.target.value)}
          placeholder={open ? '写回复…（Cmd/Ctrl+Enter 发送）' : '已关闭，仍可留言'}
          autoSize={{ minRows: 2, maxRows: 5 }}
          onKeyDown={e => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') send(); }}
        />
        <div style={{ display: 'flex', gap: 8, marginTop: 8, alignItems: 'center' }}>
          <Button type="primary" onClick={send} loading={busy} disabled={!reply.trim()}>回复</Button>
          <span style={{ flex: 1 }} />
          {open && !pr && (
            <>
              <Button onClick={() => { setTarget(''); setTransferOpen(true); }} loading={busy}>🔀 转移</Button>
              <Modal
                title="转移到另一个项目"
                open={transferOpen}
                onOk={doTransfer}
                onCancel={() => setTransferOpen(false)}
                okText="转移"
                cancelText="取消"
                confirmLoading={busy}
              >
                <div style={{ fontSize: 12, color: '#8f959e', marginBottom: 8 }}>在目标仓库重建此 issue（带溯源链接），原 issue 删除；删不掉则自动改为关闭+指路评论。</div>
                <Select
                  style={{ width: '100%' }}
                  placeholder="选目标仓库"
                  value={target || undefined}
                  onChange={v => setTarget(v)}
                  options={repos.filter(r => r.full_name !== repo).map(r => ({ value: r.full_name, label: r.full_name }))}
                  showSearch
                />
              </Modal>
            </>
          )}
          {open ? (
            <Popconfirm title={pr ? '关闭这个 PR？' : '关闭这个 issue？'} okText="关闭" cancelText="算了" onConfirm={() => setState('closed')}>
              <Button danger loading={busy}>关闭{pr ? ' PR' : ' issue'}</Button>
            </Popconfirm>
          ) : (
            <Button onClick={() => setState('open')} loading={busy}>重新打开</Button>
          )}
        </div>
      </div>
    </div>
  );
}

export default function TodoModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [data, setData] = useState<TodoData | null>(null);
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(false);
  const [detail, setDetail] = useState<{ repo: string; number: number; pr: boolean } | null>(null);

  const load = async (quiet = false) => {
    if (!quiet) setLoading(true);
    setErr('');
    try { setData(await api.todo() as unknown as TodoData); }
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
    <>
      <Modal
        title={<span>📋 待办看板 {data && <Typography.Text type="secondary" style={{ fontSize: 12, fontWeight: 400, marginLeft: 8 }}>{sumI} issue · {sumP} PR 待处理 · 点标题看详情/回复/关闭</Typography.Text>}</span>}
        open={open} onCancel={onClose} width={680}
        footer={<Button onClick={() => load()} loading={loading}>↻ 刷新</Button>}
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
              {r.issues.items.map(it => <Line key={'i' + it.number} it={it} onOpen={() => setDetail({ repo: r.repo, number: it.number, pr: false })} />)}
              {r.issues.total > r.issues.items.length && (
                <a href={'https://github.com/' + r.repo + '/issues'} target="_blank" rel="noreferrer" style={{ fontSize: 12, color: '#8f959e' }}>
                  …还有 {r.issues.total - r.issues.items.length} 个 issue →
                </a>
              )}
              {r.prs.items.map(it => <Line key={'p' + it.number} it={it} pr onOpen={() => setDetail({ repo: r.repo, number: it.number, pr: true })} />)}
            </div>
          ))}
        </div>
      </Modal>
      <Drawer
        title={detail ? `${detail.repo} · ${detail.pr ? 'PR' : 'issue'} #${detail.number}` : ''}
        open={!!detail} onClose={() => setDetail(null)} width={620}
      >
        {detail && <Detail repo={detail.repo} number={detail.number} pr={detail.pr} onChanged={() => load(true)} />}
      </Drawer>
    </>
  );
}
