import { useState } from 'react';
import { Alert, App, AutoComplete, Button, Form, Input, Modal, Space, Typography } from 'antd';
import { v2Req, type Quest } from '../v2';

export const canEdit = (q: Quest) => ['pending_approval', 'available', 'paused'].includes(q.status);
const local = ['127.0.0.1', 'localhost'].includes(location.hostname);
const prefixes = ['T0', 'T1', 'T2', 'T3', 'T4'].map(value => ({ value }));

export default function QuestEditor({ quest, remaining, onNext, onClose }: {
  quest: Quest; remaining: number; onNext: (saved: boolean) => void; onClose: () => void;
}) {
  const { message } = App.useApp();
  const [form] = Form.useForm();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const prefix = Form.useWatch('codex_prefix', form);
  const title = Form.useWatch('title', form);
  const blocked = quest.status === 'paused' ? '请先恢复任务' : quest.unmet_prereq_count ? '请先完成前置任务' : '';
  async function save(start: boolean) {
    const fields = await form.validateFields().catch(() => null);
    if (!fields) return;
    setBusy(true);
    setError('');
    try {
      const result = await v2Req<{ name?: string }>('/api/v2/quests/' + (start ? 'codex' : 'edit'), {
        method: 'POST', body: { ...fields, id: quest.id, updated_at: quest.updated_at },
      });
      message.success(start ? '已创建会话 · ' + result.name : '任务已保存');
      onNext(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : '操作失败');
    } finally { setBusy(false); }
  }
  const rules = [{ required: true, whitespace: true, message: '请填写此项' }];
  return <Modal open width={680} zIndex={1100} title={'编辑任务 · ' + quest.project + (remaining > 1 ? '（含本条还剩 ' + remaining + ' 条）' : '')}
    onCancel={onClose} closable={!busy} keyboard={!busy} maskClosable={false}
    footer={<Space wrap>
      {remaining > 1 && <Button disabled={busy} onClick={() => onNext(false)}>跳过</Button>}
      <Button disabled={busy} onClick={() => void save(false)}>仅保存</Button>
      {local && <Button type="primary" loading={busy} disabled={!!blocked} onClick={() => void save(true)}>
        {quest.status === 'pending_approval' ? '批准并启动本地 Codex' : '保存并启动本地 Codex'}
      </Button>}
    </Space>}>
    <Form form={form} layout="vertical" initialValues={{ ...quest, codex_prefix: quest.codex_prefix || 'T0' }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(100px, 24%) 1fr', gap: 12 }}>
        <Form.Item name="codex_prefix" label="会话前缀" rules={rules}>
          <AutoComplete options={prefixes} placeholder="可自定义"><Input maxLength={24} /></AutoComplete>
        </Form.Item>
        <Form.Item name="title" label="任务名" rules={rules}><Input maxLength={200} /></Form.Item>
      </div>
      <Form.Item name="instruction" label="你希望项目做成什么样？" rules={rules}>
        <Input.TextArea autoSize={{ minRows: 4, maxRows: 10 }} maxLength={20000} />
      </Form.Item>
      <Form.Item name="deliverable_desc" label="交付物" rules={rules}>
        <Input.TextArea autoSize={{ minRows: 2, maxRows: 5 }} maxLength={5000} />
      </Form.Item>
      <Form.Item name="acceptance" label="验收标准" rules={rules}>
        <Input.TextArea autoSize={{ minRows: 2, maxRows: 6 }} maxLength={20000} />
      </Form.Item>
    </Form>
    <Typography.Paragraph strong>蓝海工作流 / {prefix?.trim()} {title?.trim()}</Typography.Paragraph>
    {local ? <Typography.Text type="secondary">{blocked || '启动后将以上要求交给本机 Codex，逐个执行并回到看板等你验收。'}</Typography.Text>
      : <a href={'http://127.0.0.1:8935/radar?quest=' + encodeURIComponent(quest.id) + '#quests'}>保存后到本机看板启动 Codex</a>}
    {error && <Alert type="error" showIcon message={error} />}
  </Modal>;
}
