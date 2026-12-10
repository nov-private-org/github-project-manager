/* ===== 建项目页：描述→生成(job轮询)→文件预览→推送GitHub/删除 ===== */
import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Checkbox, Input, Select, Space, Tag, Typography, App } from 'antd';
import { api } from '../api';
import { useBoard } from '../store';

interface Step { tool?: string; text?: string; state?: string; msg?: string; name?: string }
interface Proj { name: string; dir?: string; description?: string; files?: { path: string; size: number }[]; model?: string; pushed?: string }

export default function StudioTab() {
  const { message } = App.useApp();
  const [prompt, setPrompt] = useState('');
  const [name, setName] = useState('');
  const [modelSel, setModelSel] = useState<string>();
  const [modelOpts, setModelOpts] = useState<{ value: string; label: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ type: 'info' | 'success' | 'error'; text: string } | null>(null);
  const [steps, setSteps] = useState<Step[]>([]);
  const [projects, setProjects] = useState<Proj[]>([]);
  const [sel, setSel] = useState<Proj | null>(null);
  const [fileContent, setFileContent] = useState<{ path: string; content: string } | null>(null);
  const [pushOwner, setPushOwner] = useState('');
  const [pushRepo, setPushRepo] = useState('');
  const [pushPriv, setPushPriv] = useState(true);
  const [pushMsg, setPushMsg] = useState('');
  const [pushing, setPushing] = useState(false);
  const stop = useRef(false);

  useEffect(() => {
    api.models().then(d => {
      const opts: { value: string; label: string }[] = [];
      for (const p of (d.providers || []) as { id: string; name: string; hasKey?: boolean; enabled?: boolean; free?: boolean; freeModels?: string[] }[]) {
        if (!p.hasKey || !p.enabled || !p.free) continue;
        for (const m of p.freeModels || []) opts.push({ value: `${p.id}|${m}`, label: `${p.name} · ${m}` });
      }
      setModelOpts(opts);
      if (opts.length) setModelSel(opts[0].value);
    }).catch(() => {});
    loadProjects();
    return () => { stop.current = true; };
  }, []);

  const loadProjects = async () => {
    try {
      const d = await api.projects() as { projects: Proj[] };
      setProjects(d.projects || []);
    } catch { /* 静默 */ }
  };

  const trackJob = async (job: string) => {
    for (;;) {
      if (stop.current) return { lost: true };
      await new Promise(x => setTimeout(x, 900));
      let s: Record<string, unknown>;
      try { s = await api.genStatus(job) as unknown as Record<string, unknown>; } catch { continue; }
      if (s.error === '任务不存在或已过期') return { lost: true };
      if (Array.isArray(s.events)) setSteps(s.events as Step[]);
      if (s.finished) return s;
    }
  };

  const gen = async () => {
    if (!prompt.trim() || busy) return;
    setBusy(true);
    setMsg({ type: 'info', text: '已提交，正在生成…' });
    setSteps([]);
    try {
      const [providerId, model] = (modelSel || '|').split('|');
      const r = await api.generate(prompt.trim(), name.trim(), providerId || undefined, model || undefined);
      const s = await trackJob(r.job) as { lost?: boolean; error?: string; result?: { name: string; files: number; model: string } };
      if (s.lost) {
        setMsg({ type: 'error', text: '任务状态丢失（服务可能重启过）。项目有可能已生成完，看下方列表' });
        await loadProjects();
      } else if (s.error) {
        setMsg({ type: 'error', text: s.error });
      } else if (s.result) {
        setMsg({ type: 'success', text: `✓ 已生成 ${s.result.name}（${s.result.files} 个文件，${s.result.model}）` });
        setPrompt('');
        setName('');
        await loadProjects();
        const hit = (await api.projects() as { projects: Proj[] }).projects.find(x => x.name === s.result!.name);
        if (hit) selectProj(hit);
      }
    } catch (e) {
      setMsg({ type: 'error', text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const selectProj = (p: Proj) => {
    setSel(p);
    setFileContent(null);
    setPushRepo(p.name);
  };

  const viewFile = async (path: string) => {
    if (!sel) return;
    try {
      const d = await api.projectFile(sel.name, path);
      setFileContent({ path, content: d.content });
    } catch (e) { message.error((e as Error).message); }
  };

  const push = async () => {
    if (!sel || pushing) return;
    setPushing(true);
    try {
      const r = await api.pushProject({ name: sel.name, owner: pushOwner.trim() || undefined, repoName: pushRepo.trim() || sel.name, private: pushPriv, commitMessage: pushMsg.trim() || undefined });
      const jobId = (r as { job?: string }).job;
      if (jobId) {
        /* 推送也是 job：复用 generate 轮询端点形状（同构） */
        for (;;) {
          await new Promise(x => setTimeout(x, 900));
          const s = await api.genStatus(jobId) as { finished?: boolean; error?: string; result?: { url?: string } };
          if (Array.isArray((s as { events?: unknown[] }).events)) setSteps((s as { events: Step[] }).events);
          if (s.finished) {
            if (s.error) setMsg({ type: 'error', text: '推送失败：' + s.error });
            else {
              setMsg({ type: 'success', text: '✓ 已推送到 GitHub' + (s.result?.url ? '：' + s.result.url : '') });
              await loadProjects();
              useBoardReload();
            }
            break;
          }
        }
      } else {
        setMsg({ type: 'success', text: '✓ 已推送' });
        await loadProjects();
      }
    } catch (e) {
      setMsg({ type: 'error', text: '推送失败：' + (e as Error).message });
    } finally {
      setPushing(false);
    }
  };

  const useBoardReload = () => { useBoard.getState().loadRepos(); };

  const delProj = () => {
    if (!sel) return;
    if (!window.confirm(`删除本地项目「${sel.name}」？（不影响已推送的 GitHub 仓库）`)) return;
    api.deleteProject(sel.name).then(() => {
      setSel(null);
      loadProjects();
      message.success('已删除');
    }).catch(e => message.error((e as Error).message));
  };

  return (
    <div style={{ flex: 1, overflowY: 'auto', padding: 12 }}>
      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
        描述需求 → 模型生成项目到本地（<b>推送前必须你确认</b>）。模型只产出文件内容，不执行任何命令。
      </Typography.Text>
      <Input.TextArea
        rows={3}
        style={{ marginTop: 8 }}
        placeholder="比如：做一个番茄钟 PWA，纯前端，带开始/暂停/重置"
        value={prompt}
        onChange={e => setPrompt(e.target.value)}
      />
      <Space.Compact style={{ width: '100%', marginTop: 6 }}>
        <Input placeholder="项目名（可选，英文/数字/-）" value={name} onChange={e => setName(e.target.value)} />
        <Select style={{ width: 190 }} value={modelSel} onChange={setModelSel} options={modelOpts} />
      </Space.Compact>
      <Button type="primary" block style={{ marginTop: 8 }} loading={busy} onClick={gen}>生成到本地</Button>
      {msg && <Alert style={{ marginTop: 8 }} type={msg.type === 'info' ? 'info' : msg.type} message={msg.text} showIcon />}
      {steps.length > 0 && (
        <div style={{ marginTop: 8, fontSize: 11, background: '#f7f9fc', borderRadius: 8, padding: 8, maxHeight: 150, overflow: 'auto' }}>
          {steps.map((s, i) => (
            <div key={i} style={{ color: s.state === 'fail' ? '#cf222e' : s.state === 'ok' ? '#1a7f37' : '#8f959e' }}>
              {s.state === 'ok' ? '✓' : s.state === 'fail' ? '✗' : '▸'} {s.text || s.msg || s.name || JSON.stringify(s).slice(0, 80)}
            </div>
          ))}
        </div>
      )}

      {projects.length > 0 && (
        <div style={{ marginTop: 14 }}>
          <Typography.Text strong style={{ fontSize: 13 }}>本地项目</Typography.Text>
          {projects.map(p => (
            <div
              key={p.name}
              onClick={() => selectProj(p)}
              style={{
                padding: '7px 10px', borderRadius: 8, cursor: 'pointer', marginTop: 4, fontSize: 13,
                border: sel?.name === p.name ? '1px solid #3370ff' : '1px solid #e4e7ed',
                background: sel?.name === p.name ? '#eff4ff' : '#fff',
              }}
            >
              <b>{p.name}</b>
              {p.pushed && <Tag color="green" style={{ marginLeft: 6, fontSize: 10 }}>已推送</Tag>}
              <span style={{ color: '#8f959e', fontSize: 11, marginLeft: 8 }}>{(p.files || []).length} 文件</span>
              <div style={{ color: '#8f959e', fontSize: 11 }}>{p.description}</div>
            </div>
          ))}
        </div>
      )}

      {sel && (
        <div style={{ marginTop: 12, borderTop: '1px solid #e4e7ed', paddingTop: 10 }}>
          <b>{sel.name}</b> <span style={{ color: '#8f959e', fontSize: 12 }}>{sel.description}</span>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 6 }}>
            {(sel.files || []).map(f => (
              <Tag key={f.path} style={{ cursor: 'pointer' }} color={fileContent?.path === f.path ? 'blue' : 'default'} onClick={() => viewFile(f.path)}>{f.path}</Tag>
            ))}
          </div>
          {fileContent && (
            <pre style={{ marginTop: 6, background: '#f7f9fc', borderRadius: 8, padding: 8, fontSize: 11, maxHeight: 200, overflow: 'auto' }}>
              {fileContent.content}
            </pre>
          )}
          <Space.Compact style={{ width: '100%', marginTop: 8 }}>
            <Input placeholder="账号/组织（默认你）" value={pushOwner} onChange={e => setPushOwner(e.target.value)} style={{ width: '45%' }} />
            <Input placeholder="GitHub 仓库名" value={pushRepo} onChange={e => setPushRepo(e.target.value)} />
          </Space.Compact>
          <div style={{ marginTop: 6, display: 'flex', alignItems: 'center', gap: 8 }}>
            <Checkbox checked={pushPriv} onChange={e => setPushPriv(e.target.checked)}>私有</Checkbox>
            <Input size="small" placeholder="commit message" value={pushMsg} onChange={e => setPushMsg(e.target.value)} />
          </div>
          <Space style={{ marginTop: 8 }}>
            <Button type="primary" loading={pushing} onClick={push}>确认推送到 GitHub</Button>
            <Button danger onClick={delProj}>删除本地项目</Button>
          </Space>
        </div>
      )}
    </div>
  );
}
