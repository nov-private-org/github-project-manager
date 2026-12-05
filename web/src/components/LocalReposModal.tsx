/* ===== 本地仓库扫描：分类统计/批量更新/废纸篓/访达直达 ===== */
import { useEffect, useState } from 'react';
import { Button, Modal, Space, Table, Tag, App } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { api } from '../api';

interface LocalRepo {
  name: string;
  path: string;
  cls: 'mine' | 'fork' | 'others' | 'local';
  sizeKB: number;
  lastCommit: number;
  remote?: string;
  dirty?: number;
}
const CLS_CN: Record<string, string> = { mine: '自己的', fork: 'Fork', others: '他人的', local: '纯本地' };
const CLS_COLOR: Record<string, string> = { mine: 'blue', fork: 'gold', others: 'default', local: 'purple' };

function fmtSize(kb: number): string {
  if (!kb) return '-';
  if (kb > 1024 * 1024) return (kb / 1024 / 1024).toFixed(2) + ' GB';
  if (kb > 1024) return (kb / 1024).toFixed(1) + ' MB';
  return kb + ' KB';
}
function fmtTs(t: number): string {
  if (!t) return '-';
  const d = new Date(t * 1000);
  return d.toLocaleDateString('zh-CN');
}

export default function LocalReposModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { message, modal } = App.useApp();
  const [repos, setRepos] = useState<LocalRepo[]>([]);
  const [scanning, setScanning] = useState(false);
  const [sel, setSel] = useState<string[]>([]);
  const [pulling, setPulling] = useState(false);

  const load = async (refresh = false) => {
    setScanning(true);
    try {
      const d = await api.localRepos(refresh) as { scanning: boolean; repos: LocalRepo[] };
      setRepos((d.repos || []) as LocalRepo[]);
      if (d.scanning) setTimeout(() => load(), 2000);
      else setScanning(false);
    } catch (e) {
      message.error((e as Error).message);
      setScanning(false);
    }
  };
  useEffect(() => { if (open) load(); }, [open]);

  const totalKB = repos.reduce((a, r) => a + (r.sizeKB || 0), 0);
  const cnt = (c: string) => repos.filter(r => r.cls === c).length;

  const pullSel = async () => {
    const targets = sel.length ? sel : repos.map(r => r.path);
    setPulling(true);
    let ok = 0, fail = 0;
    for (const p of targets) {
      try { await api.localPull(p); ok++; } catch { fail++; }
    }
    message.success(`更新完成：${ok} 成功${fail ? `，${fail} 失败` : ''}`);
    setPulling(false);
    load(true);
  };

  const trashSel = () => {
    if (!sel.length) { message.warning('先勾选'); return; }
    modal.confirm({
      title: `把 ${sel.length} 个仓库移到废纸篓？`,
      content: 'macOS 废纸篓可恢复，但仓库里的未提交改动会一起进废纸篓。',
      okButtonProps: { danger: true },
      onOk: async () => {
        let ok = 0, fail = 0;
        for (const p of sel) {
          try { await api.localTrash(p); ok++; } catch { fail++; }
        }
        message.success(`已移入废纸篓 ${ok} 个${fail ? `，${fail} 失败` : ''}`);
        setSel([]);
        load(true);
      },
    });
  };

  const columns: ColumnsType<LocalRepo> = [
    {
      title: '仓库 / 路径', key: 'name',
      render: (_, r) => (
        <div>
          <b>{r.name}</b>
          {r.remote && <a href={'https://github.com/' + r.remote} target="_blank" rel="noreferrer" style={{ fontSize: 11, color: '#8f959e', marginLeft: 6 }}>{r.remote}</a>}
          <div style={{ fontSize: 11, color: '#8f959e', fontFamily: 'ui-monospace,monospace' }}>{r.path}</div>
        </div>
      ),
    },
    { title: '分类', key: 'cls', width: 90, render: (_, r) => <Tag color={CLS_COLOR[r.cls]}>{CLS_CN[r.cls] || r.cls}</Tag> },
    { title: '大小', key: 'size', width: 90, render: (_, r) => fmtSize(r.sizeKB), sorter: (a, b) => a.sizeKB - b.sizeKB },
    { title: '最后提交', key: 'ts', width: 100, render: (_, r) => fmtTs(r.lastCommit) },
    {
      title: '工作区', key: 'dirty', width: 110,
      render: (_, r) => r.dirty
        ? <span style={{ color: '#cf222e', fontSize: 12 }}>● {r.dirty} 处未提交</span>
        : <span style={{ color: '#1a7f37', fontSize: 12 }}>干净</span>,
    },
    {
      title: '操作', key: 'ops', width: 90,
      render: (_, r) => (
        <Button size="small" onClick={() => api.localReveal(r.path).catch(e => message.error((e as Error).message))}>访达</Button>
      ),
    },
  ];

  return (
    <Modal title="🖥 本地仓库扫描" open={open} onCancel={onClose} footer={null} width={980}
      styles={{ body: { maxHeight: '72vh', overflow: 'auto' } }}>
      <Space style={{ marginBottom: 10, flexWrap: 'wrap' }} size={8}>
        <Tag><b>{repos.length}</b> 个仓库</Tag>
        <Tag color="blue">自己的 {cnt('mine')}</Tag>
        <Tag color="gold">Fork {cnt('fork')}</Tag>
        <Tag>他人的 {cnt('others')}</Tag>
        <Tag color="purple">纯本地 {cnt('local')}</Tag>
        <Tag>总占用 {fmtSize(totalKB)}</Tag>
        <span style={{ flex: 1 }} />
        <Button size="small" type="primary" loading={pulling} onClick={pullSel}>⬇ 批量更新{sel.length ? ` (${sel.length})` : '（全部）'}</Button>
        <Button size="small" onClick={() => setSel(repos.map(r => r.path))}>全选</Button>
        <Button size="small" onClick={() => setSel([])}>清空</Button>
        <Button size="small" danger onClick={trashSel}>移到废纸篓{sel.length ? ` (${sel.length})` : ''}</Button>
        <Button size="small" onClick={() => load(true)} loading={scanning}>↻ 重新扫描</Button>
      </Space>
      <Table<LocalRepo>
        rowKey="path"
        size="small"
        columns={columns}
        dataSource={repos}
        pagination={false}
        loading={scanning && !repos.length}
        rowSelection={{ selectedRowKeys: sel, onChange: k => setSel(k as string[]) }}
        locale={{ emptyText: scanning ? '⏳ 正在扫描磁盘，第一次需要十几秒…' : '还没有扫描结果，点「重新扫描」' }}
      />
    </Modal>
  );
}
