/* ===== AI 抽屉：对话 / 建项目 / 模型 三页签 ===== */
import { useState } from 'react';
import { Button, Tabs } from 'antd';
import { useBoard } from '../store';
import ChatTab from './ChatTab';
import StudioTab from './StudioTab';
import ModelsTab from './ModelsTab';

export default function ChatPanel() {
  const { setAiOpen } = useBoard();
  const [tab, setTab] = useState('chat');

  return (
    <div style={{ width: 420, borderLeft: '1px solid #e4e7ed', background: '#fff', display: 'flex', flexDirection: 'column', flexShrink: 0 }}>
      <div style={{ display: 'flex', alignItems: 'center', borderBottom: '1px solid #e4e7ed', paddingRight: 8 }}>
        <Tabs
          activeKey={tab}
          onChange={setTab}
          style={{ flex: 1, paddingLeft: 8 }}
          items={[
            { key: 'chat', label: '对话' },
            { key: 'studio', label: '建项目' },
            { key: 'models', label: '模型' },
          ]}
        />
        <Button type="text" size="small" onClick={() => setAiOpen(false)} title="收起">✕</Button>
      </div>
      <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        {tab === 'chat' && <ChatTab />}
        {tab === 'studio' && <StudioTab />}
        {tab === 'models' && <ModelsTab />}
      </div>
    </div>
  );
}
