/* ===== 克隆弹窗：目录选择/快捷路径/git pull 选项 + job 轮询进度 ===== */
import { useEffect, useRef, useState } from 'react';
import { Button, Checkbox, Input, Modal, Space, Typography } from 'antd';
import { api } from '../api';


export default function CloneModal({ open, onClose, repos }: { open: boolean; onClose: () => void; repos: string[] }) {
  const [dir, setDir] = useState('~/github');
  const [update, setUpdate] = useState(false);
  const [running, setRunning] = useState(false);
  const [lines, setLines] = useState<{ text: string; state: string }[]>([]);
  const stop = useRef(false);

  useEffect(() => { if (!open) { stop.current = true; setRunning(false); setLines([]); } }, [open]);

  const pick = async () => {
    try {
      const d = await api.pickDir();
      if (d.path) setDir(d.path);
    } catch { /* 用户取消 */ }
  };

  const exec = async () => {
    setRunning(true);
    stop.current = false;
    setLines([]);
    try {
      const r = await api.clone(repos, dir, update) as { job: string; dir?: string };
      if (r.dir) setDir(r.dir);
      const seen = new Set<string>();
      for (;;) {
        if (stop.current) return;
        await new Promise(x => setTimeout(x, 700));
        let s: Record<string, unknown>;
        try { s = await api.cloneStatus(r.job) as Record<string, unknown>; } catch { continue; }
        const results = (s.results || []) as { repo: string; ok: boolean; msg: string; skipped?: boolean }[];
        for (const it of results) {
          const key = it.repo + '|' + it.msg;
          if (seen.has(key)) continue;
          seen.add(key);
          setLines(ls => [...ls, { text: `${it.repo}：${it.msg}`, state: it.ok ? 'ok' : 'fail' }]);
        }
        if (s.finished) {
          const okN = results.filter(x => x.ok).length;
          const failN = results.length - okN;
          if (s.error) setLines(ls => [...ls, { text: '✗ ' + String(s.error), state: 'fail' }]);
          else setLines(ls => [...ls, { text: `✓ 全部结束：成功 ${okN} / ${String(s.total ?? results.length)}${failN ? `，失败 ${failN}` : ''}`, state: failN ? 'fail' : 'ok' }]);
          setRunning(false);
          return;
        }
      }
    } catch (e) {
      setLines(ls => [...ls, { text: '✗ ' + (e as Error).message, state: 'fail' }]);
      setRunning(false);
    }
  };

  return (
    <Modal title="⬇ 克隆到本地" open={open} onCancel={onClose} footer={null} width={520}>
      <Space direction="vertical" style={{ width: '100%' }}>
        <div>
          <Typography.Text>克隆到哪个文件夹：</Typography.Text>
          <Space.Compact style={{ width: '100%', marginTop: 6 }}>
            <Input value={dir} onChange={e => setDir(e.target.value)} placeholder="~/github" />
            <Button onClick={pick}>📂 选择文件夹…</Button>
          </Space.Compact>
          <div style={{ marginTop: 6, fontSize: 12, color: '#8f959e' }}>
            快捷：
            {['~/github', '~/Desktop', '~/Documents', '~/Downloads'].map(q => (
              <Typography.Link key={q} style={{ marginRight: 8 }} onClick={() => setDir(q)}>{q}</Typography.Link>
            ))}
          </div>
        </div>
        <Checkbox checked={update} onChange={e => setUpdate(e.target.checked)}>
          已存在的仓库顺便 <code>git pull</code> 更新
        </Checkbox>
        <div style={{ maxHeight: 100, overflow: 'auto', background: '#f5f5f5', borderRadius: 6, padding: 8, fontSize: 12 }}>
          {repos.map(r => <div key={r}>{r}</div>)}
        </div>
        <Button type="primary" block loading={running} onClick={exec}>开始克隆</Button>
        {lines.length > 0 && (
          <div style={{ maxHeight: 160, overflow: 'auto', fontSize: 12, fontFamily: 'ui-monospace,monospace' }}>
            {lines.map((l, i) => (
              <div key={i} style={{ color: l.state === 'ok' ? '#1a7f37' : l.state === 'fail' ? '#cf222e' : '#8f959e' }}>{l.text}</div>
            ))}
          </div>
        )}
      </Space>
    </Modal>
  );
}
