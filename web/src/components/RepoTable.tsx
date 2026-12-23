/* ===== 仓库表格：选择/排序/行内编辑描述/标记/分支摘要 + 批量操作条 ===== */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Table, Typography, App, Spin } from 'antd';
import { CloseOutlined, BranchesOutlined } from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import { useBoard, repoVisible, MARK_SET } from '../store';
import { api } from '../api';
import type { Repo, Mark } from '../types';
import { MARKS } from '../types';
import SelectionBar from './SelectionBar';
import RepoInspector from './RepoInspector';

function BranchSum({ full }: { full: string }) {
  const branches = useBoard(s => s.branches[full]);
  const loadBranches = useBoard(s => s.loadBranches);
  if (!branches) return <span style={{ color: '#8a909c', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 6 }}><Spin size="small" />读取分支…</span>;
  if (!Array.isArray(branches)) return <button type="button" className="br-retry" onClick={() => loadBranches([full])}>分支加载失败 · 点击重试</button>;
  if (!branches.length) return <span style={{ color: '#8a909c', fontSize: 12 }}>空仓库</span>;
  const brs = branches.map(b => ({
    name: b.name,
    date: b.target?.committedDate || '',
    all: b.target?.all?.totalCount || 0,
    recent: b.target?.recent?.totalCount || 0,
  }));
  const latest = brs.slice().sort((a, b) => b.date.localeCompare(a.date))[0];
  const freq = brs.slice().sort((a, b) => b.recent - a.recent || b.all - a.all)[0];
  const freqNote = freq.recent > 0 ? `近3月 ${freq.recent} 次` : `累计 ${freq.all} 次`;
  const short = (n: string) => n.length > 18 ? n.slice(0, 17) + '…' : n;
  return (
    <div className="br-lines" title={`共 ${brs.length} 个分支`}>
      <div className="br-line"><span className="br-k">最新</span><span className="br-name" title={latest.name}><BranchesOutlined style={{ marginRight: 4, color: '#8a909c' }} />{short(latest.name)}</span><span className="br-meta">{latest.date.slice(0, 10)}</span></div>
      <div className="br-line"><span className="br-k">活跃</span><span className="br-name" title={freq.name}>{short(freq.name)}</span><span className="br-meta">{freqNote}</span></div>
    </div>
  );
}

export default function RepoTable() {
  const { message } = App.useApp();
  const {
    repos, branches, loadBranches, selection, setSelection,
    filter, setFilter, search, circleFilter, sortKey, sortAsc, setSort, markOf, tagsOf, circlesOf,
    loadingRepos,
  } = useBoard();
  const [descSaving, setDescSaving] = useState('');
  const [descEditing, setDescEditing] = useState('');
  const [activeFull, setActiveFull] = useState<string | null>(null);
  const autoPicked = useRef(false);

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

  /* App Shell 默认打开第一行的详情面板，关闭后不因筛选自动重开 */
  useEffect(() => {
    if (!autoPicked.current && visible.length) {
      autoPicked.current = true;
      if (window.innerWidth >= 1180) setActiveFull(visible[0].full_name);
    }
  }, [visible]);

  const kpis = useMemo(() => {
    const privCount = repos.filter(r => r.private).length;
    const coreCount = repos.filter(r => markOf(r.full_name) === 'core').length;
    const watchCount = repos.filter(r => markOf(r.full_name) === 'watching').length;
    const unmarkedCount = repos.filter(r => !r.fork && !markOf(r.full_name)).length;
    const archCount = repos.filter(r => r.archived).length;
    return [
      { key: 'all', label: '全部仓库', value: repos.length, sub: '全部可见仓库' },
      { key: 'unmarked', label: '未梳理', value: unmarkedCount, sub: '还没设标记' },
      { key: 'core', label: '核心项目', value: coreCount, sub: '重点投入' },
      { key: 'watching', label: '观望中', value: watchCount, sub: '待验证方向' },
      { key: 'priv', label: '私有仓库', value: privCount, sub: `${archCount} 个已归档` },
    ];
  }, [repos, markOf]);

  const activeRepo = repos.find(r => r.full_name === activeFull) || null;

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
      title: '仓库 / 圈子 / 标签',
      key: 'name',
      width: 290,
      sorter: true,
      sortOrder: sortKey === 'name' ? (sortAsc ? 'ascend' : 'descend') : null,
      render: (_, r) => (
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <a className="rb-repo-link" href={'https://github.com/' + r.full_name} target="_blank" rel="noreferrer">{r.name}</a>
            <span className="rb-pill">{r.private ? '私有' : '公开'}</span>
            {r.owner && r.owner !== useBoard.getState().login && <span className="rb-pill" title={r.owner}>{r.owner}</span>}
            {r.fork && <span className="rb-pill">fork</span>}
            {r.archived && <span className="rb-pill">已归档</span>}
          </div>
          <div style={{ marginTop: 5, display: 'flex', flexWrap: 'wrap', gap: 4, alignItems: 'center' }}>
            {circlesOf(r.full_name).map(n => <span key={'c:' + n} className="rb-pill rb-circle">{n}</span>)}
            {tagsOf(r.full_name).map(t => (
              <span key={'t:' + t} className="rb-tag-mini" title={t}>
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{t}</span>
                <CloseOutlined role="button" aria-label={'移除标签 ' + t} onClick={(e) => { e.stopPropagation(); removeTag(r, t); }} />
              </span>
            ))}
            <button type="button" className="rb-add-tag" onClick={() => addTag(r)}>+ 标签</button>
          </div>
        </div>
      ),
    },
    {
      title: '用途说明（点击编辑，写回 GitHub）',
      key: 'desc',
      render: (_, r) => (
        <Typography.Paragraph
          className="rb-desc"
          style={{ margin: 0, fontSize: 12.5, color: r.description ? '#4e5969' : '#a0a6b1' }}
          ellipsis={{ rows: 2, expandable: true, symbol: '展开' }}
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
      width: 184,
      render: (_, r) => {
        const m = markOf(r.full_name);
        return (
          <div className="mark-group" role="group" aria-label={'标记 ' + r.name}>
            {MARKS.map(([k, cn]) => (
              <button
                type="button"
                key={k}
                className={'mark-pill m-' + k}
                aria-pressed={m === k}
                title={m === k ? '再次点击取消标记' : '标记为' + cn}
                onClick={() => setMark(r, k)}
              >
                {cn}
              </button>
            ))}
          </div>
        );
      },
    },
    {
      title: '最近 push',
      key: 'push',
      width: 108,
      sorter: true,
      sortOrder: sortKey === 'push' ? (sortAsc ? 'ascend' : 'descend') : null,
      render: (_, r) => {
        const recent = r.pushed_at >= new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
        return <span className="rb-push-date">{recent && <i className="rb-push-recent" aria-label="近30天活跃" />}{(r.pushed_at || '').slice(0, 10)}</span>;
      },
    },
    {
      title: '开发分支',
      key: 'br',
      width: 214,
      render: (_, r) => <BranchSum full={r.full_name} />,
    },
  ];

  return (
    <div className="rb-board-shell">
      <div className="rb-board-main">
        <div className="rb-kpi-strip" aria-label="仓库状态指标">
          {kpis.map(k => (
            <button type="button" key={k.key} className="rb-kpi" aria-pressed={filter === k.key} onClick={() => setFilter(k.key)}>
              <span className="rb-kpi-lbl">{k.label}</span>
              <span className="rb-kpi-val">{loadingRepos && !repos.length ? '—' : k.value}</span>
              <span className="rb-kpi-sub">{k.sub}</span>
            </button>
          ))}
        </div>
        <SelectionBar />
        <div className="rb-table-wrap" role="region" aria-label="仓库列表" tabIndex={0} style={{ flex: 1, overflow: 'auto', background: '#fff' }}>
        <Table<Repo>
          rowClassName={r => r.full_name === activeFull ? 'rb-row-current' : ''}
          rowKey="full_name"
          size="small"
          scroll={{ x: 1000 }}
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
              if ((e.target as HTMLElement).closest('a,button,input,.ant-typography,.rb-tag-mini,.ant-checkbox-wrapper')) return;
              setActiveFull(r.full_name);
            },
          })}
          locale={{ emptyText: '没有匹配的仓库' }}
        />
        </div>
      </div>
      {activeRepo && <RepoInspector repo={activeRepo} onClose={() => setActiveFull(null)} />}
    </div>
  );
}
