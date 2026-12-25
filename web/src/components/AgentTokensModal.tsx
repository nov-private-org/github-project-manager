import { useCallback, useEffect, useState } from 'react';
import { App, Alert, Button, Card, Checkbox, Input, Modal, Popconfirm, Select, Space, Table, Tag } from 'antd';
import { CopyOutlined, PlusOutlined, FileTextOutlined } from '@ant-design/icons';
import { v2Req } from '../v2';
import { buildAgentPrompt } from './agentPrompt';

type TokenRow = {
  id: string; name: string; scopes: string[]; expires_at?: string | null; last_used_at?: string | null;
  created_at: string; status: string;
};

const ALL_SCOPES = [
  { value: 'inspiration:read', label: 'inspiration:read（读灵感）' },
  { value: 'quest:read', label: 'quest:read（读任务）' },
  { value: 'quest:write', label: 'quest:write（拆解草稿）' },
  { value: 'quest:execute', label: 'quest:execute（领取/执行）' },
  { value: 'radar:read', label: 'radar:read（仅雷达回查）' },
  { value: 'radar:write', label: 'radar:write（仅候选入箱）' },
];
const PRESETS = [
  { key: 'triage', label: '拆解 Agent', scopes: ['inspiration:read', 'quest:read', 'quest:write'] },
  { key: 'exec', label: '执行 Agent', scopes: ['quest:read', 'quest:execute'] },
  { key: 'radar', label: '创业雷达 Agent（仅雷达）', scopes: ['radar:read','radar:write'] },
  { key: 'mixed', label: '拆解 + 创业雷达（同一 Token）', scopes: ['inspiration:read','quest:read','quest:write','radar:read','radar:write'] },
  { key: 'custom', label: '自定义 scopes', scopes: [] },
];

export default function AgentTokensModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { message } = App.useApp();
  const [tokens, setTokens] = useState<TokenRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [preset, setPreset] = useState('triage');
  const [scopes, setScopes] = useState<string[]>(PRESETS[0].scopes);
  const [days, setDays] = useState(30);
  const [createdToken, setCreatedToken] = useState('');
  const [createdScopes, setCreatedScopes] = useState<string[]>([]);
  const [createOpen, setCreateOpen] = useState(false);
  const [histPrompt, setHistPrompt] = useState<{ name: string; text: string } | null>(null);

  const baseUrl = location.origin.replace(/\/+$/, '');
  const createdPrompt = createdToken ? buildAgentPrompt({ baseUrl, token: createdToken, scopes: createdScopes }) : '';

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      message.success(`已复制${label}`);
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        message.success(`已复制${label}`);
      } catch { message.warning('浏览器拒绝自动复制，请在文本框中手动全选复制'); }
    }
  };

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const d = await v2Req<{ tokens: TokenRow[] }>('/api/v2/tokens');
      setTokens(d.tokens || []);
    } catch (e) {
      message.error(e instanceof Error ? e.message : '加载 Token 失败');
    } finally { setLoading(false); }
  }, [message]);

  useEffect(() => {
    if (open) void load();
    else setCreatedToken('');
  }, [open, load]);

  const onPreset = (key: string) => {
    setPreset(key);
    const p = PRESETS.find(x => x.key === key);
    if (p && key !== 'custom') setScopes(p.scopes);
  };

  const create = async () => {
    if (!name.trim()) { message.warning('请填写 Token 名称（建议写 Agent 用途，便于看板显示领取人）'); return; }
    if (!scopes.length) { message.warning('请至少勾选一个 scope'); return; }
    setCreating(true);
    try {
      const d = await v2Req<{ token: string; token_record?: { scopes?: string[] } }>('/api/v2/tokens', {
        method: 'POST', body: { name: name.trim(), scopes, expiresDays: days },
      });
      setCreatedToken(d.token);
      setCreatedScopes(d.token_record?.scopes || [...scopes]);
      setName('');
      await load();
    } catch (e) {
      message.error(e instanceof Error ? e.message : '创建失败');
    } finally { setCreating(false); }
  };

  const revoke = async (id: string) => {
    try {
      await v2Req('/api/v2/tokens/revoke', { method: 'POST', body: { id } });
      message.success('Token 已吊销');
      await load();
    } catch (e) { message.error(e instanceof Error ? e.message : '吊销失败'); }
  };

  const showHistoricalPrompt = (r: TokenRow) => {
    setHistPrompt({
      name: r.name,
      text: buildAgentPrompt({ baseUrl, token: '你的Token', scopes: r.scopes || [] }),
    });
  };

  const columns = [
    { title: '名称', dataIndex: 'name', render: (v: string) => <b>{v}</b> },
    { title: 'Scopes', dataIndex: 'scopes', render: (s: string[]) => <>{s.map(x => <Tag key={x} style={{ marginBottom: 2 }}>{x}</Tag>)}</> },
    { title: '最近调用', dataIndex: 'last_used_at', render: (v?: string) => v ? new Date(v).toLocaleString('zh-CN') : '从未调用' },
    { title: '有效期至', dataIndex: 'expires_at', render: (v?: string) => v ? new Date(v).toLocaleDateString('zh-CN') : '永不过期' },
    { title: '状态', dataIndex: 'status', render: (s: string) => <Tag color={s === 'active' ? 'green' : s === 'revoked' ? 'red' : 'default'}>{s === 'active' ? '有效' : s === 'revoked' ? '已吊销' : '已过期'}</Tag> },
    {
      title: '操作', width: 160, render: (_: unknown, r: TokenRow) => (
        <Space size={4}>
          <Button size="small" type="link" icon={<FileTextOutlined />} onClick={() => showHistoricalPrompt(r)}>提示词</Button>
          {r.status === 'active' && (
            <Popconfirm title="吊销后使用该 Token 的 Agent 将立即无法访问？" okText="吊销" cancelText="取消" onConfirm={() => void revoke(r.id)}>
              <Button size="small" danger type="link">吊销</Button>
            </Popconfirm>
          )}
        </Space>
      ),
    },
  ];

  return (
    <>
      <Modal
        title="Agent Token 管理"
        open={open}
        onCancel={onClose}
        footer={null}
        width={900}
      >
        <p style={{ color: '#4e5969', marginTop: 0 }}>外部拆解/执行/雷达 Agent 使用 Bearer Token 调用 <code>/api/v2/</code>。Token 明文只在创建时展示一次，库内仅保存哈希。接入提示词会引导 Agent 自动拉取 <code>/api/v2/agent/instructions</code> 背景手册（按 Token 权限动态裁剪），以后只需说“跑蒸馏/跑雷达”。</p>
        <div style={{ marginBottom: 12, textAlign: 'right' }}>
          <Button type="primary" icon={<PlusOutlined />} onClick={() => { setCreatedToken(''); setCreateOpen(true); }}>新建 Token</Button>
        </div>
        <Table rowKey="id" size="small" loading={loading} dataSource={tokens} columns={columns} pagination={{ pageSize: 10 }} />
      </Modal>

      <Modal
        title="新建 Agent Token"
        open={createOpen}
        onCancel={() => { setCreateOpen(false); setCreatedToken(''); }}
        width={createdToken ? 760 : 560}
        footer={createdToken
          ? <Button onClick={() => { setCreateOpen(false); setCreatedToken(''); }}>我已妥善保存，关闭</Button>
          : undefined}
        okText="生成 Token"
        cancelText="取消"
        onOk={() => void create()}
        confirmLoading={creating}
      >
        {createdToken ? (
          <div>
            <Alert type="success" showIcon message="Token 已生成，请立即复制保存（关闭后不再显示明文）" style={{ marginBottom: 12 }} />
            <div style={{ marginBottom: 12 }}><b>本 Token 实际授权：</b><Space size={[4,4]} wrap>{createdScopes.map(s => <Tag key={s}>{s}</Tag>)}</Space></div>
            <Space.Compact style={{ width: '100%', marginBottom: 16 }}>
              <Input value={createdToken} readOnly onFocus={e => e.currentTarget.select()} style={{ fontFamily: 'monospace' }} />
              <Button icon={<CopyOutlined />} onClick={() => void copyText(createdToken, '完整 Token')}>一键复制 Token</Button>
            </Space.Compact>

            <Card
              size="small"
              title="接入提示词（首次发给 Agent，之后自动加载 GPM 背景手册）"
              extra={<Button type="primary" icon={<CopyOutlined />} onClick={() => void copyText(createdPrompt, '接入提示词')}>一键复制提示词</Button>}
            >
              <Input.TextArea
                value={createdPrompt}
                readOnly
                onFocus={e => e.currentTarget.select()}
                autoSize={false}
                style={{ height: 200, overflowY: 'auto', fontFamily: 'monospace', fontSize: 12, lineHeight: 1.5 }}
              />
            </Card>
          </div>
        ) : (
          <div style={{ display: 'grid', gap: 14 }}>
            <div>
              <div style={{ marginBottom: 6 }}>名称（任务领取后会显示在 claimed_by）</div>
              <Input placeholder="例如：拆解 Agent / Mac-执行 Agent" value={name} onChange={e => setName(e.target.value)} maxLength={80} />
            </div>
            <div>
              <div style={{ marginBottom: 6 }}>权限模板</div>
              <Select value={preset} onChange={onPreset} options={PRESETS.map(p => ({ value: p.key, label: p.label }))} style={{ width: '100%' }} />
            </div>
            <div>
              <div style={{ marginBottom: 6 }}>权限（已选 {scopes.length} 项）</div>
              <Alert type="info" message="只需一个 Token：可同时勾选日常和雷达权限；只授予勾选项，候选仍需人工审核。旧 Token 不会自动扩权。" style={{marginBottom:8}} />
              <Checkbox.Group value={scopes} onChange={v => { setScopes(v as string[]); setPreset('custom'); }} options={ALL_SCOPES} style={{ display: 'grid', gap: 6 }} />
            </div>
            <div>
              <div style={{ marginBottom: 6 }}>有效期</div>
              <Select value={days} onChange={setDays} options={[7, 30, 90, 365].map(d => ({ value: d, label: `${d} 天` }))} style={{ width: 180 }} />
            </div>
          </div>
        )}
      </Modal>

      <Modal
        title={histPrompt ? `接入提示词 · ${histPrompt.name}` : '接入提示词'}
        open={!!histPrompt}
        onCancel={() => setHistPrompt(null)}
        width={760}
        footer={[
          <Button key="close" onClick={() => setHistPrompt(null)}>关闭</Button>,
          <Button key="copy" type="primary" icon={<CopyOutlined />} onClick={() => histPrompt && void copyText(histPrompt.text, '接入提示词')}>一键复制提示词</Button>,
        ]}
      >
        <Alert
          type="info"
          showIcon
          message="为安全起见明文 Token 只在创建时可见；创建新 Token 可直接获得已填好 Token 的提示词"
          style={{ marginBottom: 12 }}
        />
        <Input.TextArea
          value={histPrompt?.text || ''}
          readOnly
          onFocus={e => e.currentTarget.select()}
          autoSize={false}
          style={{ height: 220, overflowY: 'auto', fontFamily: 'monospace', fontSize: 12, lineHeight: 1.5 }}
        />
      </Modal>
    </>
  );
}
