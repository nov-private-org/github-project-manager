/* ===== 仓库详情面板（App Shell Detail Panel）：查看与行内维护单个仓库 ===== */
import { useEffect, useState } from 'react';
import { Button, Input, Select, App } from 'antd';
import {
  CloseOutlined, ExportOutlined, StarOutlined, BranchesOutlined, ReloadOutlined, PlusOutlined,
} from '@ant-design/icons';
import { useBoard, MARK_SET } from '../store';
import { api } from '../api';
import type { Repo, Mark } from '../types';
import { MARKS } from '../types';

export default function RepoInspector({ repo: r, onClose }: { repo: Repo; onClose: () => void }) {
  const { message } = App.useApp();
  const { circlesData, branches, loadBranches, markOf, tagsOf, circlesOf, selection, toggleSelect, login } = useBoard();
  const [descEdit, setDescEdit] = useState(false);
  const [descDraft, setDescDraft] = useState('');
  const [saving, setSaving] = useState('');
  const [newTag, setNewTag] = useState('');
  const [busyTag, setBusyTag] = useState(false);
  const [busyCircle, setBusyCircle] = useState(false);

  useEffect(() => {
    setDescEdit(false);
    setNewTag('');
  }, [r.full_name]);

  useEffect(() => {
    if (!branches[r.full_name]) void loadBranches([r.full_name]);
  }, [r.full_name, branches, loadBranches]);

  const refreshReposPatch = (patch: Partial<Repo>) => {
    useBoard.setState({ repos: useBoard.getState().repos.map(x => x.full_name === r.full_name ? { ...x, ...patch } : x) });
  };

  const setMark = async (key: Mark) => {
    const cur = (r.topics || []).filter(t => !MARK_SET.has(t));
    const topics = markOf(r.full_name) === key ? cur : [...cur, key];
    setSaving('mark');
    try {
      await api.setTopics(r.full_name, topics);
      refreshReposPatch({ topics });
    } catch (e) { message.error('标记写入失败：' + (e as Error).message); }
    finally { setSaving(''); }
  };

  const saveTopics = async (topics: string[]) => {
    await api.setTopics(r.full_name, topics);
    refreshReposPatch({ topics });
  };

  const addTag = async () => {
    const tag = newTag.trim().toLowerCase().replace(/\s+/g, '-');
    if (!/^[a-z0-9][a-z0-9-]{0,49}$/.test(tag)) { message.warning('标签只能用小写字母/数字/连字符'); return; }
    setBusyTag(true);
    try {
      await saveTopics([...new Set([...(r.topics || []), tag])]);
      setNewTag('');
    } catch (e) { message.error('添加失败：' + (e as Error).message); }
    finally { setBusyTag(false); }
  };

  const removeTag = async (tag: string) => {
    setBusyTag(true);
    try { await saveTopics((r.topics || []).filter(t => t !== tag)); }
    catch (e) { message.error('移除失败：' + (e as Error).message); }
    finally { setBusyTag(false); }
  };

  const circleOp = async (name: string, op: 'add' | 'remove') => {
    setBusyCircle(true);
    try {
      const d = await api.circleRepos(name, [r.full_name], op);
      useBoard.setState({ circlesData: d });
      message.success(`已${op === 'add' ? '加入' : '移出'}圈子「${name}」`);
    } catch (e) { message.error((e as Error).message); }
    finally { setBusyCircle(false); }
  };

  const saveDesc = async () => {
    const v = descDraft.trim();
    if (v === (r.description || '')) { setDescEdit(false); return; }
    setSaving('desc');
    try {
      await api.setDescription(r.full_name, v);
      refreshReposPatch({ description: v });
      setDescEdit(false);
      message.success('描述已写回 GitHub');
    } catch (e) { message.error('保存失败：' + (e as Error).message); }
    finally { setSaving(''); }
  };

  const myCircles = circlesOf(r.full_name);
  const availableCircles = (circlesData?.circles || []).filter(c => !myCircles.includes(c.name));
  const myTags = tagsOf(r.full_name);
  const brInfo = branches[r.full_name];
  const brList = Array.isArray(brInfo)
    ? brInfo.slice().sort((a, b) => (b.target?.committedDate || '').localeCompare(a.target?.committedDate || '')).slice(0, 6)
    : [];
  const inBatch = selection.includes(r.full_name);

  return (
    <aside className="rb-inspector" aria-label={'仓库详情 ' + r.name}>
      <div className="rb-insp-head">
        <span className="rb-insp-title">仓库详情</span>
        <div style={{ display: 'flex', gap: 2 }}>
          <Button type="text" size="small" icon={<ExportOutlined />} href={'https://github.com/' + r.full_name} target="_blank" rel="noreferrer" aria-label="在 GitHub 打开" />
          <Button type="text" size="small" icon={<CloseOutlined />} onClick={onClose} aria-label="关闭详情面板" />
        </div>
      </div>
      <div className="rb-insp-body">
        <div className="rb-insp-repo">
          <h2>{r.name}</h2>
          <div className="rb-insp-fullname">{r.full_name}</div>
          <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginTop: 8 }}>
            <span className="rb-pill">{r.private ? '私有' : '公开'}</span>
            {r.owner && r.owner !== login && <span className="rb-pill">{r.owner}</span>}
            {r.fork && <span className="rb-pill">fork</span>}
            {r.archived && <span className="rb-pill">已归档</span>}
          </div>
        </div>

        <div className="rb-insp-meta">
          <div className="rb-meta-item"><small>语言</small><b>{r.language || '—'}</b></div>
          <div className="rb-meta-item"><small>Stars / Issue</small><b><StarOutlined style={{ fontSize: 11, color: '#d48806' }} /> {r.stargazers_count} · {r.open_issues_count}</b></div>
          <div className="rb-meta-item"><small>默认分支</small><b style={{ fontFamily: 'var(--rb-mono)', fontSize: 11.5 }}>{r.default_branch || '—'}</b></div>
          <div className="rb-meta-item"><small>最近 push</small><b style={{ fontVariantNumeric: 'tabular-nums' }}>{(r.pushed_at || '').slice(0, 10)}</b></div>
        </div>

        <div className="rb-insp-sec">
          <div className="rb-insp-lbl"><span>项目标记</span><span className="rb-insp-hint">再点取消</span></div>
          <div className="mark-group">
            {MARKS.map(([k, cn]) => (
              <button type="button" key={k} className={'mark-pill m-' + k} aria-pressed={markOf(r.full_name) === k}
                disabled={saving === 'mark'} onClick={() => setMark(k)}>{cn}</button>
            ))}
          </div>
        </div>

        <div className="rb-insp-sec">
          <div className="rb-insp-lbl"><span>所属圈子</span></div>
          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', alignItems: 'center' }}>
            {myCircles.map(n => (
              <Button key={n} size="small" type="default" disabled={busyCircle} onClick={() => circleOp(n, 'remove')}
                style={{ fontSize: 11.5, height: 24, padding: '0 8px', background: '#edf3ff', borderColor: '#d6e4ff', color: '#245bdb' }}
                title="点击移出该圈子">{n} ×</Button>
            ))}
            {availableCircles.length > 0 && (
              <Select
                size="small"
                placeholder={myCircles.length ? '+ 加入圈子' : '选择圈子加入'}
                style={{ minWidth: 112, fontSize: 12 }}
                value={undefined as string | undefined}
                disabled={busyCircle}
                onChange={(name: string) => circleOp(name, 'add')}
                options={availableCircles.map(c => ({ value: c.name, label: c.name }))}
              />
            )}
            {!availableCircles.length && !myCircles.length && <span className="rb-insp-hint">暂无圈子，可先新建</span>}
          </div>
        </div>

        <div className="rb-insp-sec">
          <div className="rb-insp-lbl"><span>自定义标签</span><span className="rb-insp-hint">{myTags.length}</span></div>
          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginBottom: 8 }}>
            {myTags.map(t => (
              <span key={t} className="rb-tag-mini" style={{ height: 22 }}>{t}
                <CloseOutlined role="button" aria-label={'删除标签 ' + t} onClick={() => removeTag(t)} />
              </span>
            ))}
            {!myTags.length && <span className="rb-insp-hint">还没有标签</span>}
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            <Input size="small" placeholder="英文/拼音，如 tool" value={newTag} disabled={busyTag}
              onChange={e => setNewTag(e.target.value)} onPressEnter={addTag} aria-label="新标签名" />
            <Button size="small" icon={<PlusOutlined />} loading={busyTag} disabled={!newTag.trim()} onClick={addTag} aria-label="添加标签" />
          </div>
        </div>

        <div className="rb-insp-sec">
          <div className="rb-insp-lbl">
            <span>用途说明（写回 GitHub）</span>
            {!descEdit && <button type="button" className="rb-link-btn" onClick={() => { setDescDraft(r.description || ''); setDescEdit(true); }}>编辑</button>}
          </div>
          {descEdit ? (
            <div>
              <Input.TextArea rows={3} value={descDraft} maxLength={350} onChange={e => setDescDraft(e.target.value)} autoFocus />
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6, marginTop: 8 }}>
                <Button size="small" onClick={() => setDescEdit(false)}>取消</Button>
                <Button size="small" type="primary" loading={saving === 'desc'} onClick={saveDesc}>保存</Button>
              </div>
            </div>
          ) : (
            <p className="rb-insp-desc">{r.description || '尚未填写用途，点击「编辑」补充。'}</p>
          )}
        </div>

        <div className="rb-insp-sec">
          <div className="rb-insp-lbl">
            <span><BranchesOutlined style={{ marginRight: 5 }} />开发分支</span>
            <button type="button" className="rb-link-btn" onClick={() => loadBranches([r.full_name])} aria-label="刷新分支"><ReloadOutlined style={{ fontSize: 11 }} /></button>
          </div>
          {!brInfo ? <div className="rb-insp-hint">正在读取分支…</div>
            : !Array.isArray(brInfo) ? <button type="button" className="rb-link-btn" onClick={() => loadBranches([r.full_name])}>加载失败，点击重试</button>
              : brList.length ? (
                <div className="rb-br-list">
                  {brList.map((b, i) => (
                    <div className="rb-br-row" key={b.name}>
                      <span className="rb-br-name" title={b.name}>{b.name}{i === 0 ? <em className="rb-br-tag">最新</em> : null}</span>
                      <span className="rb-br-date">{(b.target?.committedDate || '').slice(0, 10)}</span>
                    </div>
                  ))}
                  {Array.isArray(brInfo) && brInfo.length > 6 && <div className="rb-insp-hint" style={{ marginTop: 6 }}>其余 {brInfo.length - 6} 个分支请在 GitHub 查看</div>}
                </div>
              ) : <div className="rb-insp-hint">空仓库，暂无分支</div>}
        </div>

        <div className="rb-insp-foot">
          <Button block type={inBatch ? 'default' : 'primary'} ghost={inBatch} onClick={() => toggleSelect(r.full_name)}>
            {inBatch ? '移出批量选择' : '加入批量选择'}
          </Button>
        </div>
      </div>
    </aside>
  );
}
