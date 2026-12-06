/* ===== 圈子栏：chips 筛选/新建/删除/拉取/云同步状态 ===== */
import { useState } from 'react';
import { Button, Input, Modal, Tag, App } from 'antd';
import { useBoard } from '../store';
import { api } from '../api';

export default function CircleBar() {
  const { message, modal } = App.useApp();
  const { circlesData, circleFilter, setCircleFilter, loadCircles, selection } = useBoard();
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
    <div style={{ background: '#fff', borderBottom: '1px solid #e4e7ed', padding: '5px 16px', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', fontSize: 12 }}>
      <span style={{ color: '#8f959e' }}>圈子</span>
      <Tag
        style={{ cursor: 'pointer', ...(circleFilter === null ? { background: '#1f2329', color: '#fff' } : {}) }}
        onClick={() => setCircleFilter(null)}
      >
        全部
      </Tag>
      {circles.map(c => (
        <Tag
          key={c.name}
          color={circleFilter === c.name ? 'blue' : 'default'}
          style={{ cursor: 'pointer' }}
          onClick={() => setCircleFilter(circleFilter === c.name ? null : c.name)}
        >
          {c.name} {c.repos.length}
        </Tag>
      ))}
      <Tag style={{ cursor: 'pointer', borderStyle: 'dashed' }} onClick={newCircle}>+ 新建圈子</Tag>
      <Button
        size="small"
        type="text"
        loading={syncing}
        style={{ fontSize: 11, color: syncColor }}
        title="圈子云端同步状态"
        onClick={forceSync}
      >
        ☁️ {sync?.state === 'ok' ? '已同步' : sync?.state === 'syncing' ? '同步中' : sync?.err ? '同步失败·' + String(sync.err).slice(0, 30) : '同步'}
      </Button>
      {circleFilter && (
        <>
          <Button size="small" type="primary" ghost disabled>⬇ 拉取该圈子（表格里勾选后用批量克隆）</Button>
          <Button size="small" danger onClick={delCircle}>删除圈子</Button>
        </>
      )}
    </div>
  );
}
