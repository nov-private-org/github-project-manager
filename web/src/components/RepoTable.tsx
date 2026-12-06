/* ===== 仓库表格：选择/排序/行内编辑描述/标记/分支摘要 + 批量操作条 ===== */
import { useEffect, useMemo, useState } from 'react';
import { Table, Tag, Typography, Button, Tooltip, App } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useBoard, repoVisible, MARK_SET } from '../store';
import { api } from '../api';
import type { Repo, BranchNode, Mark } from '../types';
import { MARKS } from '../types';
import SelectionBar from './SelectionBar';

const MARK_COLOR: Record<string, string> = { core: '#1a7f37', watching: '#9a6700', parked: '#8b949e', done: '#0969da' };

function BranchSum({ full }: { full: string }) {
  const branches = useBoard(s => s.branches[full]);
  if (!branches) return <span style={{ color: '#bfbfbf' }}>…</span>;
  if (!Array.isArray(branches)) return <span style={{ color: '#cf222e', fontWeight: 700 }}>加载失败</span>;
  if (!branches.length) return <span style={{ color: '#8f959e' }}>空仓库</span>;
  const brs = branches.map(b => ({
    name: b.name,
    date: b.target?.committedDate || '',
    all: b.target?.all?.totalCount || 0,
    recent: b.target?.recent?.totalCount || 0,
  }));
  const latest = brs.slice().sort((a, b) => b.date.localeCompare(a.date))[0];
  const freq = brs.slice().sort((a, b) => b.recent - a.recent || b.all - a.all)[0];
  const freqNote = freq.recent > 0 ? `近3月${freq.recent}次` : `共${freq.all}次`;
  const short = (n: string) => n.length > 16 ? n.slice(0, 15) + '…' : n;
  return (
    <div style={{ fontSize: 12, lineHeight: 1.7 }}>
      <div><span style={{ color: '#8f959e' }}>最新</span> <b style={{ fontWeight: 600 }}>{short(latest.name)}</b> <span style={{ color: '#8f959e' }}>{latest.date.slice(0, 10)}</span></div>
      <div><span style={{ color: '#8f959e' }}>活跃</span> <b style={{ fontWeight: 600, color: '#3370ff' }}>{short(freq.name)}</b> <span style={{ color: '#8f959e' }}>{freqNote}</span></div>
      <div style={{ color: '#8f959e' }}>共{brs.length}分支</div>
    </div>
  );
}

export default function RepoTable() {
  const { message } = App.useApp();
  const {
    repos, branches, loadBranches, selection, setSelection, toggleSelect,
    filter, search, circleFilter, sortKey, sortAsc, setSort, markOf, tagsOf, circlesOf, setBatchMsg,
    loadingRepos,
  } = useBoard();
  const [descSaving, setDescSaving] = useState('');
  const [descEditing, setDescEditing] = useState('');

  const visible = useMemo(() => {
    const helpers = { filter, search, circleFilter, markOf, tagsOf, circlesOf };
    const rows = repos.filter(r => repoVisible(r, helpers));
    const sorted = rows.slice().sort((a, b) => {
      let c = 0;
      if (sortKey === 'name') c = a.full_name.localeCompare(b.full_name);
      else if (sortKey === 'push') c = (b.pushed_at || '').localeCompare(a.pushed_at || '');
      return sortAsc ? -c : c;
    });
    return sorted;
  }, [repos, filter, search, circleFilter, sortKey, sortAsc, markOf, tagsOf, circlesOf]);

  /* 分支信息按需批量加载 */
  useEffect(() => {
    const missing = visible.filter(r => !branches[r.full_name]).map(r => r.full_name).slice(0, 40);
    if (missing.length) loadBranches(missing);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible.length, repos.length]);

  const saveDesc = async (repo: string, desc: string) => {
    setDescSaving(repo);
    try {
      await api.setDescription(repo, desc);
      useBoard.setState({
        repos: useBoard.getState().repos.map(r => r.full_name === repo ? { ...r, description: desc } : r),
      });
      message.success('描述已写回 GitHub');
    } catch (e) {
      message.error('保存失败：' + (e as Error).message);
    } finally {
      setDescSaving('');
    }
  };

  const setMark = async (repo: Repo, key: Mark) => {
    const cur = (repo.topics || []).filter(t => !MARK_SET.has(t));
    const topics = markOf(repo.full_name) === key ? cur : [...cur, key];
    try {
      await api.setTopics(repo.full_name, topics);
      useBoard.setState({
        repos: useBoard.getState().repos.map(r => r.full_name === repo.full_name ? { ...r, topics } : r),
      });
    } catch (e) {
      message.error('标记写入失败：' + (e as Error).message);
    }
  };

  const addTag = (repo: Repo) => {
    const val = window.prompt('自定义标签（英文/拼音/连字符）：');
    if (!val) return;
    const tag = val.trim().toLowerCase().replace(/\s+/g, '-');
    if (!/^[a-z0-9][a-z0-9-]{0,49}$/.test(tag)) { message.warning('标签只能用小写字母/数字/连字符'); return; }
    const topics = [...new Set([...(repo.topics || []), tag])];
    api.setTopics(repo.full_name, topics)
      .then(() => {
        useBoard.setState({ repos: useBoard.getState().repos.map(r => r.full_name === repo.full_name ? { ...r, topics } : r) });
        message.success('标签已添加');
      })
      .catch(e => message.error('失败：' + (e as Error).message));
  };

  const removeTag = (repo: Repo, tag: string) => {
    const topics = (repo.topics || []).filter(t => t !== tag);
    api.setTopics(repo.full_name, topics)
      .then(() => useBoard.setState({ repos: useBoard.getState().repos.map(r => r.full_name === repo.full_name ? { ...r, topics } : r) }))
      .catch(e => message.error('失败：' + (e as Error).message));
  };

  const columns: ColumnsType<Repo> = [
    {
      title: '仓库 / 圈子',
      key: 'name',
      width: 240,
      sorter: true,
      sortOrder: sortKey === 'name' ? (sortAsc ? 'ascend' : 'descend') : null,
      render: (_, r) => (
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
            <a href={'https://github.com/' + r.full_name} target="_blank" rel="noreferrer" style={{ fontWeight: 600 }}>{r.name}</a>
            <Tag style={{ marginInlineEnd: 0 }} color={r.private ? 'gold' : 'green'}>{r.private ? '私' : '公'}</Tag>
            {r.owner && r.owner !== useBoard.getState().login && <Tag color="purple">{r.owner}</Tag>}
            {r.fork && <Tag>fork</Tag>}
            {r.archived && <Tag color="default">已归档</Tag>}
          </div>
          {circlesOf(r.full_name).length > 0 && (
            <div style={{ marginTop: 3 }}>
              {circlesOf(r.full_name).map(n => <Tag key={n} color="blue" style={{ fontSize: 11 }}>{n}</Tag>)}
            </div>
          )}
          <div style={{ marginTop: 3, display: 'flex', flexWrap: 'wrap', gap: 2, alignItems: 'center' }}>
            {tagsOf(r.full_name).map(t => (
              <Tag key={t} closable onClose={(e: React.MouseEvent) => { e.preventDefault(); removeTag(r, t); }} style={{ fontSize: 11 }}>{t}</Tag>
            ))}
            <Typography.Link style={{ fontSize: 11 }} onClick={() => addTag(r)}>+标签</Typography.Link>
          </div>
        </div>
      ),
    },
    {
      title: '用途 / description（点击编辑，保存即写回 GitHub）',
      key: 'desc',
      render: (_, r) => (
        <Typography.Paragraph
          style={{ margin: 0, fontSize: 13, color: r.description ? undefined : '#bfbfbf', maxWidth: 480 }}
          ellipsis={{ rows: 3, expandable: true, symbol: '展开' }}
          editable={descSaving === r.full_name ? false : {
            editing: descEditing === r.full_name,
            onStart: () => setDescEditing(r.full_name),
            onCancel: () => setDescEditing(''),
            onChange: (v: string) => { setDescEditing(''); if (v !== (r.description || '')) saveDesc(r.full_name, v); },
            triggerType: ['text'],
            tooltip: '点击编辑',
          }}
        >
          {r.description || '点击填写用途…'}
        </Typography.Paragraph>
      ),
    },
    {
      title: '标记',
      key: 'marks',
      width: 190,
      render: (_, r) => {
        const m = markOf(r.full_name);
        return (
          <div style={{ display: 'flex', gap: 3, flexWrap: 'wrap' }}>
            {MARKS.map(([k, cn]) => (
              <Button
                key={k}
                size="small"
                type={m === k ? 'primary' : 'default'}
                style={m === k ? { background: MARK_COLOR[k], borderColor: MARK_COLOR[k], fontSize: 11, height: 22, padding: '0 7px' } : { fontSize: 11, height: 22, padding: '0 7px' }}
                onClick={() => setMark(r, k)}
              >
                {cn}
              </Button>
            ))}
          </div>
        );
      },
    },
    {
      title: '最近push',
      key: 'push',
      width: 96,
      sorter: true,
      sortOrder: sortKey === 'push' ? (sortAsc ? 'ascend' : 'descend') : null,
      render: (_, r) => {
        const recent = r.pushed_at >= new Date(Date.now() - 90 * 864e5).toISOString().slice(0, 10);
        return <span style={{ fontSize: 12, color: recent ? '#1a7f37' : '#8f959e', fontWeight: recent ? 600 : 400 }}>{(r.pushed_at || '').slice(0, 10)}</span>;
      },
    },
    {
      title: '开发分支（最新/最活跃）',
      key: 'br',
      width: 200,
      render: (_, r) => <BranchSum full={r.full_name} />,
    },
  ];

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
      <SelectionBar />
      <div style={{ flex: 1, overflow: 'auto' }}>
        <Table<Repo>
          rowKey="full_name"
          size="small"
          columns={columns}
          dataSource={visible}
          loading={loadingRepos}
          pagination={false}
          sticky
          onChange={(_, _f, sorter) => {
            const s = Array.isArray(sorter) ? sorter[0] : sorter;
            if (s?.columnKey === 'name' || s?.columnKey === 'push') setSort(s.columnKey);
          }}
          rowSelection={{
            selectedRowKeys: selection,
            onChange: keys => setSelection(keys as string[]),
          }}
          onRow={r => ({
            onClick: e => {
              if ((e.target as HTMLElement).closest('a,button,input,.ant-typography,span.ant-tag')) return;
              toggleSelect(r.full_name);
            },
          })}
          locale={{ emptyText: '没有匹配的仓库' }}
        />
      </div>
    </div>
  );
}
