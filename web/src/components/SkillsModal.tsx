/* ===== 技能面板：我的技能（增删改/下载） + 社区商店（搜索/预览/安装） ===== */
import { useEffect, useMemo, useState } from 'react';
import { Button, Empty, Input, Modal, Popconfirm, Space, Spin, Tabs, Tag, App } from 'antd';
import { api } from '../api';
import type { Skill, CommunitySkill } from '../types';

export default function SkillsModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { message } = App.useApp();
  const [data, setData] = useState<{ skills: Skill[] }>({ skills: [] });
  const [sel, setSel] = useState<Skill | null>(null);
  const [comm, setComm] = useState<CommunitySkill[] | null>(null);
  const [commLoading, setCommLoading] = useState(false);
  const [q, setQ] = useState('');
  const [preview, setPreview] = useState<number>(-1);
  const [isNew, setIsNew] = useState(false);

  const load = () => {
    api.skills().then(d => setData(d)).catch(e => message.error('技能加载失败：' + (e as Error).message));
  };
  useEffect(() => { if (open) load(); }, [open]);

  const save = async (next: { skills: Skill[] }, okMsg: string) => {
    try {
      const r = await api.saveSkills(next);
      if (!r || !Array.isArray(r.skills)) throw new Error('保存失败');
      setData(r);
      message.success(okMsg);
      return true;
    } catch (e) {
      message.error('保存失败：' + (e as Error).message);
      return false;
    }
  };

  const saveSel = async () => {
    if (!sel) return;
    const others = data.skills.filter(s => s.id !== sel.id);
    const ok = await save({ skills: [...others, sel] }, '✓ 已保存并同步云端');
    if (ok) setIsNew(false);
  };

  const delSkill = async (s: Skill) => {
    const ok = await save({ skills: data.skills.filter(x => x.id !== s.id) }, '已删除');
    if (ok && sel?.id === s.id) setSel(null);
  };

  const newSkill = () => {
    setSel({ id: 'sk-' + Date.now().toString(36), name: '新技能', icon: '🔧', desc: '', content: '' });
    setIsNew(true);
  };

  const download = (s: Skill) => {
    const md = `---\nname: ${s.name}\ndescription: ${s.desc}\n---\n\n${s.content}`;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([md], { type: 'text/markdown' }));
    a.download = s.name + '.md';
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const loadComm = async (force: boolean) => {
    setCommLoading(true);
    try {
      const d = await api.community(force);
      setComm(d.skills || []);
    } catch (e) {
      message.error('社区抓取失败：' + (e as Error).message);
      setComm([]);
    } finally {
      setCommLoading(false);
    }
  };

  const installComm = async (s: CommunitySkill) => {
    const entry: Skill = {
      id: 'cm-' + Date.now().toString(36),
      name: s.name.slice(0, 30),
      icon: s.official ? '🏅' : '📦',
      desc: s.desc,
      content: s.content,
      src: { repo: s.repo, path: s.path },
    };
    await save({ skills: [...data.skills, entry] }, `✓ 已装「${entry.name}」——聊天输 /${entry.name} 直接唤起`);
  };

  const commFiltered = useMemo(() => {
    if (!comm) return [];
    const qq = q.toLowerCase().trim();
    if (!qq) return comm;
    return comm.filter(s => (s.name + ' ' + s.desc + ' ' + s.repo).toLowerCase().includes(qq));
  }, [comm, q]);

  const installedSet = useMemo(() => new Set(data.skills.filter(s => s.src).map(s => s.src!.repo + ':' + s.src!.path)), [data]);

  const mine = (
    <div style={{ display: 'flex', height: 440, minHeight: 0 }}>
      <div style={{ width: 220, borderRight: '1px solid #f0f0f0', overflowY: 'auto', padding: 8 }}>
        {data.skills.map(s => (
          <div
            key={s.id}
            onClick={() => { setSel({ ...s }); setIsNew(false); }}
            style={{
              padding: '8px 10px', borderRadius: 8, cursor: 'pointer', marginBottom: 4,
              background: sel?.id === s.id ? '#eff4ff' : undefined,
              border: sel?.id === s.id ? '1px solid #3370ff' : '1px solid transparent',
            }}
          >
            <div style={{ fontSize: 13, fontWeight: 600 }}>
              {s.icon} {s.name}
              {s.builtin && <Tag color="green" style={{ fontSize: 10, marginLeft: 4 }}>预置</Tag>}
              {s.src && <Tag style={{ fontSize: 10, marginLeft: 4 }}>社区</Tag>}
            </div>
            <div style={{ fontSize: 11, color: '#8f959e', marginTop: 2, overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>{s.desc}</div>
          </div>
        ))}
        {!data.skills.length && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="还没有技能" />}
      </div>
      <div style={{ flex: 1, padding: 12, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
        {!sel && <div style={{ color: '#8f959e', margin: 'auto' }}>← 选一个技能查看/编辑，或新建</div>}
        {sel && (
          <>
            <Space style={{ marginBottom: 8 }}>
              <Input size="small" style={{ width: 60 }} value={sel.icon} onChange={e => setSel({ ...sel, icon: e.target.value })} placeholder="图标" />
              <Input size="small" style={{ width: 160 }} value={sel.name} onChange={e => setSel({ ...sel, name: e.target.value })} placeholder="技能名（/唤起用）" />
              <Input size="small" style={{ flex: 1, minWidth: 180 }} value={sel.desc} onChange={e => setSel({ ...sel, desc: e.target.value })} placeholder="一句话说明" />
            </Space>
            <Input.TextArea
              style={{ flex: 1, fontFamily: 'ui-monospace,monospace', fontSize: 12 }}
              value={sel.content}
              onChange={e => setSel({ ...sel, content: e.target.value })}
              placeholder="技能指令内容（会被注入 system 消息，强约束 AI 行为）"
            />
            <Space style={{ marginTop: 8 }}>
              <Button type="primary" onClick={saveSel}>{isNew ? '创建' : '保存'}</Button>
              <Button onClick={() => download(sel)}>下载 .md</Button>
              {!sel.builtin && (
                <Popconfirm title={`删除技能「${sel.name}」？`} onConfirm={() => delSkill(sel)}>
                  <Button danger>删除</Button>
                </Popconfirm>
              )}
            </Space>
          </>
        )}
      </div>
    </div>
  );

  const store = (
    <div style={{ height: 440, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
      <div style={{ padding: '0 0 8px', display: 'flex', gap: 8, alignItems: 'center' }}>
        <Input.Search placeholder="搜索社区技能…" value={q} onChange={e => setQ(e.target.value)} style={{ flex: 1 }} allowClear />
        <span style={{ fontSize: 11, color: '#8f959e', whiteSpace: 'nowrap' }}>{commFiltered.length} / {comm?.length || 0}</span>
        <Button size="small" onClick={() => loadComm(true)}>↻ 刷新货源</Button>
      </div>
      <div style={{ flex: 1, overflowY: 'auto' }}>
        {commLoading && <div style={{ textAlign: 'center', padding: 40 }}><Spin tip="正在从开源社区抓取技能包…" /></div>}
        {!commLoading && comm === null && (
          <div style={{ textAlign: 'center', padding: 40, color: '#8f959e' }}>
            <Button type="primary" onClick={() => loadComm(false)}>加载社区技能商店</Button>
          </div>
        )}
        {!commLoading && comm !== null && commFiltered.map((s, i) => {
          const has = installedSet.has(s.repo + ':' + s.path);
          const exp = preview === i;
          return (
            <div
              key={s.repo + s.path}
              onClick={() => setPreview(exp ? -1 : i)}
              style={{ border: '1px solid #e4e7ed', borderRadius: 10, padding: '10px 12px', marginBottom: 8, cursor: 'pointer' }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <b style={{ fontSize: 13 }}>{s.official ? '🏅' : '📦'} {s.name}</b>
                {s.official && <Tag color="gold" style={{ fontSize: 10 }}>官方</Tag>}
                <span style={{ marginLeft: 'auto' }} onClick={e => e.stopPropagation()}>
                  {has
                    ? <Button size="small" disabled>✓ 已装</Button>
                    : <Button size="small" type="primary" onClick={() => installComm(s)}>安装</Button>}
                </span>
              </div>
              <div style={{ fontSize: 12, color: '#646a73', marginTop: 3, overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>{s.desc}</div>
              <div style={{ fontSize: 10, color: '#8f959e', marginTop: 4 }}>{s.repo} · {s.path}</div>
              {exp && (
                <pre style={{ marginTop: 8, background: '#f7f9fc', borderRadius: 8, padding: 10, fontSize: 11, maxHeight: 200, overflow: 'auto', whiteSpace: 'pre-wrap' }}>
                  {s.content.slice(0, 1500)}{s.content.length > 1500 ? '\n\n…（安装后可见全文）' : ''}
                </pre>
              )}
            </div>
          );
        })}
        {!commLoading && comm !== null && !commFiltered.length && (
          <Empty description={comm.length ? '没有匹配的技能' : '货源为空——网络不通或 GitHub 限流，点「刷新货源」重试'} />
        )}
      </div>
    </div>
  );

  return (
    <Modal
      title="🎯 技能包"
      open={open}
      onCancel={onClose}
      footer={null}
      width={860}
      styles={{ body: { paddingTop: 8 } }}
    >
      <Tabs
        items={[
          { key: 'mine', label: '我的技能', children: mine },
          { key: 'store', label: '🛒 社区商店', children: store },
        ]}
        tabBarExtraContent={<Button size="small" type="primary" onClick={newSkill}>＋ 新建</Button>}
      />
    </Modal>
  );
}
