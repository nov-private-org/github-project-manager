/* ===== 批量操作条：克隆/圈子/标记/标签/仓库操作菜单 ===== */
import { useState } from 'react';
import { Button, Dropdown, Input, Modal, Select, Space, App, Progress } from 'antd';
import { useBoard, MARK_SET } from '../store';
import { api } from '../api';
import CloneModal from './CloneModal';

export default function SelectionBar() {
  const { message, modal } = App.useApp();
  const { selection, setSelection, circlesData, setBatchMsg, batchMsg, repos, loadCircles } = useBoard();
  const [cloneOpen, setCloneOpen] = useState(false);
  const [circle, setCircle] = useState<string>();
  const [tag, setTag] = useState('');
  const [busy, setBusy] = useState('');

  if (!selection.length) return null;

  const runBatch = async (label: string, fn: (repo: string) => Promise<boolean>) => {
    setBusy(label);
    let ok = 0, fail = 0;
    for (const repo of selection) {
      setBatchMsg(`${label} ${ok + fail + 1}/${selection.length}`);
      try { if (await fn(repo)) ok++; else fail++; } catch { fail++; }
    }
    setBatchMsg(`✓ ${label}完成：${ok} 成功${fail ? `，${fail} 失败` : ''}`);
    setBusy('');
    setTimeout(() => setBatchMsg(''), 6000);
  };

  const circleOp = async (op: 'add' | 'remove') => {
    if (!circle) { message.warning('先选圈子'); return; }
    try {
      const d = await api.circleRepos(circle, selection, op);
      useBoard.setState({ circlesData: d });
      message.success(`已${op === 'add' ? '加入' : '移出'}圈子「${circle}」`);
    } catch (e) { message.error((e as Error).message); }
  };

  const batchMark = async (key: string) => {
    await runBatch('标记中', async repo => {
      const r = useBoard.getState().repos.find(x => x.full_name === repo);
      if (!r) return false;
      const cur = (r.topics || []).filter(t => !MARK_SET.has(t));
      const topics = [...cur, key];
      try {
        await api.setTopics(repo, topics);
        useBoard.setState({ repos: useBoard.getState().repos.map(x => x.full_name === repo ? { ...x, topics } : x) });
        return true;
      } catch { return false; }
    });
  };

  const batchTag = async () => {
    const t = tag.trim().toLowerCase().replace(/\s+/g, '-');
    if (!/^[a-z0-9][a-z0-9-]{0,49}$/.test(t)) { message.warning('标签只能用小写字母/数字/连字符'); return; }
    await runBatch('加标签中', async repo => {
      const r = useBoard.getState().repos.find(x => x.full_name === repo);
      if (!r) return false;
      const topics = [...new Set([...(r.topics || []), t])];
      try {
        await api.setTopics(repo, topics);
        useBoard.setState({ repos: useBoard.getState().repos.map(x => x.full_name === repo ? { ...x, topics } : x) });
        return true;
      } catch { return false; }
    });
    setTag('');
  };

  const ops = async (kind: string) => {
    const n = selection.length;
    if (kind === 'priv' || kind === 'pub') {
      const toPriv = kind === 'priv';
      modal.confirm({
        title: toPriv ? '设为私有' : '设为公开',
        content: toPriv ? `把 ${n} 个仓库设为【私有】？私有后只有你和被授权的人能看到。` : `把 ${n} 个仓库设为【公开】？注意：公开后代码对全世界可见，包括历史提交！请确认没有密钥和隐私。`,
        okText: toPriv ? '设为私有' : '我确认，设为公开',
        okButtonProps: { danger: !toPriv },
        onOk: () => runBatch(toPriv ? '设为私有中' : '设为公开中', async repo => {
          try {
            await api.visibility(repo, toPriv);
            useBoard.setState({ repos: useBoard.getState().repos.map(x => x.full_name === repo ? { ...x, private: toPriv } : x) });
            return true;
          } catch { return false; }
        }),
      });
      return;
    }
    if (kind === 'arch' || kind === 'unarch') {
      const arch = kind === 'arch';
      modal.confirm({
        title: arch ? '批量归档' : '取消归档',
        content: `${arch ? '归档' : '取消归档'} ${n} 个仓库？归档可随时恢复。`,
        onOk: () => runBatch(arch ? '归档中' : '取消归档中', async repo => {
          try {
            await api.archive(repo, arch);
            useBoard.setState({ repos: useBoard.getState().repos.map(x => x.full_name === repo ? { ...x, archived: arch } : x) });
            return true;
          } catch { return false; }
        }),
      });
      return;
    }
    if (kind === 'rename') {
      if (n !== 1) { message.warning('重命名一次只能操作一个仓库'); return; }
      const repo = selection[0];
      const cur = repo.split('/')[1];
      let nn = cur;
      modal.confirm({
        title: '重命名仓库',
        content: (
          <div>
            <p>把「{cur}」重命名为：（GitHub 会自动做旧名跳转）</p>
            <Input defaultValue={cur} onChange={e => { nn = e.target.value; }} />
          </div>
        ),
        onOk: async () => {
          if (!nn.trim() || nn.trim() === cur) return;
          try {
            await api.rename(repo, nn.trim());
            message.success('已重命名');
            useBoard.getState().loadRepos();
          } catch (e) { message.error('重命名失败：' + (e as Error).message); }
        },
      });
      return;
    }
    if (kind === 'del') {
      let typed = '';
      modal.confirm({
        title: `⚠ 批量删除仓库（不可恢复！）`,
        width: 520,
        content: (
          <div>
            <p>以下 <b>{n}</b> 个仓库将被<b>永久删除</b>，代码、issues、wiki 全部丢失，<b>无法恢复</b>。如果只是不想看到，建议用「归档」。</p>
            <div style={{ maxHeight: 120, overflow: 'auto', background: '#f5f5f5', borderRadius: 6, padding: 8, fontSize: 12, marginBottom: 8 }}>
              {selection.map(r => <div key={r}>{r}</div>)}
            </div>
            <p>请输入 <b>确认删除</b> 四个字以继续：</p>
            <Input placeholder="确认删除" onChange={e => { typed = e.target.value; }} />
          </div>
        ),
        okText: '永久删除',
        okButtonProps: { danger: true },
        onOk: async close => {
          if (typed !== '确认删除') { message.warning('请输入「确认删除」四字'); return Promise.reject(); }
          await runBatch('删除中', async repo => {
            try { await api.deleteRepos([repo]); return true; } catch { return false; }
          });
          useBoard.getState().loadRepos();
          setSelection([]);
          return close;
        },
      });
    }
  };

  return (
    <div style={{ background: '#1f2329', color: '#fff', padding: '6px 14px', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 12 }}>
      <span>已选 <b>{selection.length}</b> 个</span>
      <Button size="small" type="primary" ghost onClick={() => setCloneOpen(true)}>⬇ 批量克隆到本地</Button>
      <Select
        size="small"
        style={{ width: 120 }}
        placeholder="选圈子"
        value={circle}
        onChange={setCircle}
        options={(circlesData?.circles || []).map(c => ({ value: c.name, label: c.name }))}
      />
      <Button size="small" ghost disabled={!!busy} onClick={() => circleOp('add')}>加入圈子</Button>
      <Button size="small" ghost disabled={!!busy} onClick={() => circleOp('remove')}>移出圈子</Button>
      {(['core', 'watching', 'parked', 'done'] as const).map(k => (
        <Button key={k} size="small" ghost disabled={!!busy} onClick={() => batchMark(k)}>
          标为{ { core: '核心', watching: '观望', parked: '弃置', done: '完结' }[k] }
        </Button>
      ))}
      <Input size="small" style={{ width: 130 }} placeholder="自定义标签(英文/拼音)" value={tag} onChange={e => setTag(e.target.value)} />
      <Button size="small" ghost disabled={!!busy} onClick={batchTag}>加标签</Button>
      <Dropdown
        menu={{
          items: [
            { key: 'priv', label: '🔒 设为私有' },
            { key: 'pub', label: '🌐 设为公开' },
            { key: 'rename', label: '✏️ 重命名（单选）' },
            { type: 'divider' },
            { key: 'arch', label: '📦 归档' },
            { key: 'unarch', label: '📤 取消归档' },
            { key: 'del', label: '🗑 删除仓库…', danger: true },
          ],
          onClick: ({ key }) => ops(key),
        }}
      >
        <Button size="small" ghost>⚙ 仓库操作 ▾</Button>
      </Dropdown>
      <Button size="small" type="text" style={{ color: '#aeb8c4' }} onClick={() => setSelection([])}>取消选择</Button>
      {batchMsg && <span style={{ color: '#ffa657' }}>{batchMsg}</span>}
      <CloneModal open={cloneOpen} onClose={() => setCloneOpen(false)} repos={selection} />
    </div>
  );
}
