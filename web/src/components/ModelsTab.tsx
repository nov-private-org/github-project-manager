/* ===== 模型页：多供应商网关卡片（免费闸门/密钥/限额/测试） ===== */
import MagpiePanel from './MagpiePanel';
import { useEffect, useState } from 'react';
import { Alert, Button, Card, Checkbox, Input, Space, Tag, Typography, App } from 'antd';
import { api } from '../api';

interface Provider {
  id: string; name: string; baseUrl: string; models: string[];
  freeModels: string[]; defaultModel: string; enabled: boolean; free: boolean;
  dailyLimit: number; usedToday: number; autoOff: string; hasKey: boolean; keyHint: string; cli?: boolean;
}

export default function ModelsTab() {
  const { message } = App.useApp();
  const [providers, setProviders] = useState<Provider[]>([]);
  const [edits, setEdits] = useState<Record<string, Partial<Provider> & { apiKey?: string; freeModelsRaw?: string }>>({});
  const [testRes, setTestRes] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState('');

  const load = () => {
    api.models().then(d => setProviders((d.providers || []) as Provider[])).catch(e => message.error((e as Error).message));
  };
  useEffect(load, []);

  const edit = (id: string, patch: Partial<Provider> & { apiKey?: string }) => {
    setEdits(e => ({ ...e, [id]: { ...e[id], ...patch } }));
  };
  const val = <K extends keyof Provider>(p: Provider, k: K): Provider[K] => {
    const e = edits[p.id];
    return e && k in e ? (e[k] as Provider[K]) : p[k];
  };

  const save = async (p: Provider) => {
    setSaving(p.id);
    try {
      const e = edits[p.id] || {};
      await api.saveProvider({
        id: p.id,
        enabled: val(p, 'enabled'),
        free: val(p, 'free'),
        baseUrl: val(p, 'baseUrl'),
        defaultModel: val(p, 'defaultModel'),
        dailyLimit: val(p, 'dailyLimit'),
        freeModels: String(e.freeModelsRaw ?? (p.freeModels || []).join(', ')).split(',').map(s => s.trim()).filter(Boolean),
        ...(e.apiKey ? { apiKey: e.apiKey } : {}),
      });
      message.success('已保存');
      load();
    } catch (err) { message.error((err as Error).message); }
    setSaving('');
  };

  const test = async (p: Provider) => {
    setTestRes(r => ({ ...r, [p.id]: '测试中…' }));
    try {
      const model = val(p, 'defaultModel') || (p.freeModels || [])[0] || '';
      const d = await api.testModel(p.id, model) as { ok?: boolean; error?: string; latencyMs?: number; reply?: string };
      setTestRes(r => ({ ...r, [p.id]: d.error ? '✗ ' + d.error : `✓ 通了（${d.latencyMs}ms）` }));
    } catch (e) {
      setTestRes(r => ({ ...r, [p.id]: '✗ ' + (e as Error).message }));
    }
  };

  return (
    <div style={{ flex: 1, overflowY: 'auto', padding: 12 }}>
      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
        多模型网关。<b>默认不花钱</b>：只有勾了「只用免费额度」的供应商才会被调用。API Key 只写本机 <code>~/.repo-board/models.json</code>（0600），页面只显示末 4 位。
      </Typography.Text>
      <MagpiePanel />
      {providers.map(p => p.cli ? (
        <Card key={p.id} size="small" style={{ marginTop: 10, borderLeft: '3px solid #1a7f37' }}
          title={<div style={{ display: 'flex', alignItems: 'center', gap: 8 }}><b>{p.name}</b><Tag color="green">本地CLI·零成本</Tag><span style={{ marginLeft: 'auto', fontSize: 11, color: '#8f959e' }}>优先于云端 API</span></div>}
        >
          <div style={{ fontSize: 12, color: '#57606a' }}>
            本机命令行agent，走订阅额度、边际成本为零，<b>默认最先尝试</b>，失败才降级云端免费 API。
            可用模型 {p.models.length} 个，默认 <code>{p.defaultModel}</code>。
            速度偏慢（每次 20-90 秒冷启动）——嫌慢可在对话页手动选云端模型。配置跟随 CLI 自身，无需在此维护。
          </div>
        </Card>
      ) : (
        <Card key={p.id} size="small" style={{ marginTop: 10, opacity: val(p, 'enabled') ? 1 : 0.6 }}
          title={
            <div style={{ display: 'flex', alignItems: 'center' }}>
              <b>{p.name}</b>
              <Checkbox style={{ marginLeft: 'auto' }} checked={val(p, 'enabled')} onChange={e => edit(p.id, { enabled: e.target.checked })}>启用</Checkbox>
            </div>
          }
        >
          {p.autoOff && <Alert type="warning" message={p.autoOff} style={{ marginBottom: 8 }} showIcon />}
          <Checkbox checked={val(p, 'free')} onChange={e => edit(p.id, { free: e.target.checked })}>
            <b>只用免费额度</b>（不勾选就不会调用这个供应商）
          </Checkbox>
          <div style={{ display: 'grid', gap: 6, marginTop: 8 }}>
            <label style={{ fontSize: 12 }}>接口地址
              <Input size="small" value={val(p, 'baseUrl')} onChange={e => edit(p.id, { baseUrl: e.target.value })} />
            </label>
            <label style={{ fontSize: 12 }}>API Key {p.hasKey ? `（已配置，末 4 位 ${p.keyHint}，留空则不改）` : '（未配置）'}
              <Input.Password size="small" placeholder={p.hasKey ? '••••••••' : '粘贴 API Key'} onChange={e => edit(p.id, { apiKey: e.target.value })} />
            </label>
            <label style={{ fontSize: 12 }}>允许调用的免费模型（逗号分隔）
              <Input size="small" defaultValue={(p.freeModels || []).join(', ')} onChange={e => edit(p.id, { freeModelsRaw: e.target.value } as never)} />
            </label>
            <div style={{ fontSize: 11, color: '#8f959e' }}>平台已知模型（仅参考）：{(p.models || []).join(', ')}</div>
            <label style={{ fontSize: 12 }}>默认模型（留空则用上面第一个）
              <Input size="small" value={val(p, 'defaultModel')} onChange={e => edit(p.id, { defaultModel: e.target.value })} />
            </label>
            <label style={{ fontSize: 12 }}>每日调用上限（今日已用 {p.usedToday} 次，超限即拒绝调用）
              <Input size="small" type="number" value={val(p, 'dailyLimit')} onChange={e => edit(p.id, { dailyLimit: Number(e.target.value) })} />
            </label>
          </div>
          <Space style={{ marginTop: 8 }}>
            <Button size="small" type="primary" loading={saving === p.id} onClick={() => save(p)}>保存</Button>
            <Button size="small" onClick={() => test(p)}>测试</Button>
            <span style={{ fontSize: 12, color: testRes[p.id]?.startsWith('✓') ? '#1a7f37' : '#cf222e' }}>{testRes[p.id]}</span>
          </Space>
        </Card>
      ))}
    </div>
  );
}
