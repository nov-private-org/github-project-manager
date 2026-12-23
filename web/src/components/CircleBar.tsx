/* ===== 圈子栏：chips 筛选/新建/删除/拉取/云同步状态 ===== */
import { useState } from 'react';
import { Button, Input, App } from 'antd';
import { useBoard } from '../store';
import { api } from '../api';

export default function CircleBar() {
  const { message, modal } = App.useApp();
  const { circlesData, circleFilter, setCircleFilter } = useBoard();
  const [syncing, setSyncing] = useState(false);

  const circles = circlesData?.circles || [];
  const sync = circlesData?.sync;
  const syncColor = sync?.state === 'ok' ? '#1a7f37' : sync?.state === 'syncing' ? '#9a6700' : '#8f959e';

  const newCircle = () => {
    let name = '';
    modal.confirm({
      title: '新建圈子',
      content: <Input placeholder="圈子名（比如：副业A、学习）" onChange={e => { name = e.target.value; }} />,
      onOk: async () => {
        const nm = name.trim();
        if (!nm) return Promise.reject();
        try {
          const d = await api.circleSave(nm);
          useBoard.setState({ circlesData: d });
          message.success('圈子已创建');
        } catch (e) { message.error((e as Error).message); return Promise.reject(); }
      },
    });
  };

  const delCircle = () => {
    if (!circleFilter) return;
    modal.confirm({
      title: `删除圈子「${circleFilter}」？`,
      content: '只删除圈子的归组，仓库本身不受影响。',
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          const d = await api.circleDelete(circleFilter);
          useBoard.setState({ circlesData: d, circleFilter: null });
          message.success('圈子已删除');
        } catch (e) { message.error((e as Error).message); }
      },
    });
  };

  const forceSync = async () => {
    setSyncing(true);
    try {
      const d = await api.circleSync();
      useBoard.setState({ circlesData: d });
      if (d.sync?.state === 'ok') message.success('已与云端同步');
      else message.warning('同步未完成：' + (d.sync?.err || '未知原因'));
    } catch (e) { message.error('同步失败：' + (e as Error).message); }
    setSyncing(false);
  };

  return (
    <div className="cb-bar" role="region" aria-label="圈子筛选">
      <span className="cb-label">圈子</span>
      <button type="button" className="cb-chip" aria-pressed={circleFilter === null} onClick={() => setCircleFilter(null)}>
        全部
      </button>
      {circles.map(c => (
        <button
          type="button"
          key={c.name}
          className="cb-chip"
          aria-pressed={circleFilter === c.name}
          onClick={() => setCircleFilter(circleFilter === c.name ? null : c.name)}
        >
          <span>{c.name}</span><span className="cb-count">{c.repos.length}</span>
        </button>
      ))}
      <button type="button" className="cb-chip cb-new" onClick={newCircle}>+ 新建圈子</button>
      <button type="button" className="cb-sync" title="点击重新同步圈子到云端" onClick={forceSync} disabled={syncing} style={{ border: 0, background: 'none', cursor: 'pointer' }}>
        <span className="cb-dot" style={{ color: syncColor }} />
        <span>{syncing || sync?.state === 'syncing' ? '正在同步…' : sync?.state === 'ok' ? '圈子已同步' : sync?.err ? '同步失败，点击重试' : '点击同步圈子'}</span>
      </button>
      {circleFilter && (
        <Button size="small" type="text" danger onClick={delCircle} style={{ fontSize: 12 }}>删除「{circleFilter}」</Button>
      )}
    </div>
  );
}
