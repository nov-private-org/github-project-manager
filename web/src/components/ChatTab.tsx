/* ===== 对话页：消息流/斜杠技能唤起/动作按钮状态机/执行步骤折叠/模型选择 ===== */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Input, Select, Tag } from 'antd';
import { api } from '../api';
import { useBoard } from '../store';
import type { Skill } from '../types';

interface Act { type: string; repo: string; label?: string; state: 'idle' | 'confirm' | 'running' | 'done' | 'fail'; resultMsg?: string }
interface Step { tool: string; args?: unknown; result?: unknown }
interface Msg {
  role: 'user' | 'assistant';
  content: string;
  err?: boolean;
  steps?: Step[];
  actions?: Act[];
  via?: string;
  skill?: string;
}

/* 子序列模糊匹配（/qh 能命中 /清仓顾问） */
function subseq(needle: string, hay: string): boolean {
  let i = 0;
  for (const ch of hay) if (ch === needle[i]) i++;
  return i >= needle.length;
}

export default function ChatTab() {
  const [hist, setHist] = useState<Msg[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [waitSec, setWaitSec] = useState(0);
  const [skills, setSkills] = useState<Skill[]>([]);
  const [activeSkill, setActiveSkill] = useState<Skill | null>(null);
  const [slashOpen, setSlashOpen] = useState(false);
  const [slashIdx, setSlashIdx] = useState(0);
  const [modelOpts, setModelOpts] = useState<{ value: string; label: string }[]>([]);
  const [modelSel, setModelSel] = useState<string>();
  const logRef = useRef<HTMLDivElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    api.skills().then(d => setSkills(d.skills || [])).catch(() => {});
    api.models().then(d => {
      const opts: { value: string; label: string }[] = [];
      for (const p of (d.providers || []) as { id: string; name: string; hasKey?: boolean; enabled?: boolean; free?: boolean; freeModels?: string[] }[]) {
        if (!p.hasKey || !p.enabled || !p.free) continue;
        for (const m of p.freeModels || []) opts.push({ value: `${p.id}|${m}`, label: `${p.name} · ${m}` });
      }
      setModelOpts(opts);
      if (opts.length) setModelSel(opts[0].value);
    }).catch(() => {});
  }, []);

  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight });
  }, [hist, busy]);

  /* 斜杠唤起：输入框内容以 / 开头时过滤技能 */
  const slashQuery = useMemo(() => {
    if (!text.startsWith('/')) return null;
    const sp = text.indexOf(' ');
    return sp < 0 ? text.slice(1) : text.slice(1, sp);
  }, [text]);

  const slashHits = useMemo(() => {
    if (slashQuery === null || activeSkill) return [];
    if (!slashQuery) return skills.slice(0, 8);
    const q = slashQuery.toLowerCase();
    return skills.filter(s => subseq(q, s.name.toLowerCase()) || s.name.toLowerCase().includes(q)).slice(0, 8);
  }, [slashQuery, skills, activeSkill]);

  useEffect(() => { setSlashOpen(slashHits.length > 0); setSlashIdx(0); }, [slashHits.length]);

  const pickSkill = (s: Skill) => {
    setActiveSkill(s);
    setText('');
    setSlashOpen(false);
    taRef.current?.focus();
  };

  const send = async () => {
    const t = text.trim();
    if (!t || busy) return;
    const skillSnap = activeSkill;
    const newHist: Msg[] = [...hist, { role: 'user', content: t }];
    setHist(newHist);
    setText('');
    setBusy(true);
    setWaitSec(0);
    const t0 = Date.now();
    const tick = setInterval(() => setWaitSec(Math.round((Date.now() - t0) / 1000)), 1000);
    try {
      const msgs: { role: 'system' | 'assistant' | 'user'; content: string }[] = newHist.map(m => ({ role: m.role, content: m.content }));
      if (skillSnap) {
        msgs.unshift({ role: 'system', content: `用户通过斜杠命令调用了技能【/${skillSnap.name}】。你必须严格按以下技能说明执行任务，技能说明优先级高于一般闲聊：\n\n${skillSnap.content}` });
      }
      const [providerId, model] = (modelSel || '|').split('|');
      const r = await api.chat(msgs, providerId || undefined, model || undefined) as {
        reply: string; steps?: Step[]; actions?: Omit<Act, 'state'>[]; provider?: string; model?: string;
      };
      if (skillSnap) setActiveSkill(null);
      setHist([...newHist, {
        role: 'assistant',
        content: r.reply,
        steps: r.steps,
        actions: (r.actions || []).map(a => ({ ...a, state: 'idle' as const })),
        via: r.provider ? `${r.provider}/${r.model}` : '',
        skill: skillSnap?.name,
      }]);
      if (r.steps?.length) {
        useBoard.getState().loadCircles();
        useBoard.getState().loadRepos();
      }
    } catch (e) {
      setHist([...newHist, { role: 'assistant', content: '请求失败：' + (e as Error).message, err: true }]);
    } finally {
      clearInterval(tick);
      setBusy(false);
    }
  };

  const clickAction = async (mi: number, ai: number) => {
    const m = hist[mi];
    if (!m.actions) return;
    const a = m.actions[ai];
    if (a.state === 'running' || a.state === 'done') return;
    if (a.type === 'delete_repo' && a.state === 'idle') {
      setHist(hist.map((x, i) => i === mi ? { ...x, actions: x.actions!.map((y, j) => j === ai ? { ...y, state: 'confirm' } : y) } : x));
      return;
    }
    setHist(hist.map((x, i) => i === mi ? { ...x, actions: x.actions!.map((y, j) => j === ai ? { ...y, state: 'running' } : y) } : x));
    try {
      const r = await api.chatAction(a.type, a.repo);
      setHist(cur => cur.map((x, i) => i === mi ? { ...x, actions: x.actions!.map((y, j) => j === ai ? { ...y, state: 'done', resultMsg: (r as { msg?: string }).msg || '已完成' } : y) } : x));
      useBoard.getState().loadRepos();
    } catch (e) {
      setHist(cur => cur.map((x, i) => i === mi ? { ...x, actions: x.actions!.map((y, j) => j === ai ? { ...y, state: 'fail', resultMsg: (e as Error).message } : y) } : x));
    }
  };

  const cancelAction = (mi: number, ai: number) => {
    setHist(hist.map((x, i) => i === mi ? { ...x, actions: x.actions!.map((y, j) => j === ai ? { ...y, state: 'idle' } : y) } : x));
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (slashOpen && slashHits.length) {
      if (e.key === 'ArrowDown') { e.preventDefault(); setSlashIdx((slashIdx + 1) % slashHits.length); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); setSlashIdx((slashIdx - 1 + slashHits.length) % slashHits.length); return; }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pickSkill(slashHits[slashIdx]); return; }
      if (e.key === 'Escape') { setSlashOpen(false); return; }
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      send();
    }
  };

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
      <div style={{ padding: '6px 12px', fontSize: 11, color: '#8f959e', borderBottom: '1px solid #f0f0f0' }}>
        直接说人话：「把 pain-radar 加到副业A圈子」「xxx 是干嘛的」「删除 xxx」（会给你按钮，亲手点才执行）。输 <b>/</b> 唤起技能。
      </div>
      <div ref={logRef} style={{ flex: 1, overflowY: 'auto', padding: '10px 12px' }}>
        {hist.map((m, mi) => (
          <div key={mi} style={{ display: 'flex', justifyContent: m.role === 'user' ? 'flex-end' : 'flex-start', marginBottom: 12 }}>
            <div style={{ maxWidth: '88%' }}>
              <div style={{ fontSize: 11, color: '#8f959e', marginBottom: 3, textAlign: m.role === 'user' ? 'right' : 'left' }}>
                {m.role === 'user' ? '你' : 'AI'}
                {m.via && <span> · {m.via}</span>}
                {m.skill && <Tag color="purple" style={{ fontSize: 10, marginLeft: 4 }}>/{m.skill}</Tag>}
              </div>
              <div style={{
                background: m.role === 'user' ? '#3370ff' : m.err ? '#fef2f2' : '#f7f9fc',
                color: m.role === 'user' ? '#fff' : m.err ? '#cf222e' : '#1f2329',
                borderRadius: 10, padding: '8px 12px', fontSize: 13, lineHeight: 1.65, whiteSpace: 'pre-wrap', wordBreak: 'break-word',
                border: m.role === 'user' ? 'none' : '1px solid #e4e7ed',
              }}>
                {m.content}
              </div>
              {(m.actions || []).map((a, ai) => (
                <div key={ai} style={{ marginTop: 6 }}>
                  {a.state === 'done' && <span style={{ color: '#1a7f37', fontSize: 12 }}>✓ {a.resultMsg}</span>}
                  {a.state === 'fail' && (
                    <span style={{ fontSize: 12 }}>
                      <span style={{ color: '#cf222e' }}>✗ {a.resultMsg}</span>
                      <Button size="small" style={{ marginLeft: 6 }} onClick={() => clickAction(mi, ai)}>重试</Button>
                    </span>
                  )}
                  {a.state === 'running' && <Button size="small" disabled>执行中…</Button>}
                  {a.state === 'confirm' && (
                    <span style={{ fontSize: 12 }}>
                      <span style={{ color: '#cf222e', fontWeight: 600 }}>不可恢复！确认永久删除 {a.repo}？</span>
                      <Button size="small" danger style={{ marginLeft: 6 }} onClick={() => clickAction(mi, ai)}>确认删除</Button>
                      <Button size="small" style={{ marginLeft: 4 }} onClick={() => cancelAction(mi, ai)}>取消</Button>
                    </span>
                  )}
                  {a.state === 'idle' && (
                    <Button size="small" danger={a.type === 'delete_repo'} onClick={() => clickAction(mi, ai)}>
                      {a.label || ((a.type === 'delete_repo' ? '永久删除 ' : '归档 ') + a.repo)}
                    </Button>
                  )}
                </div>
              ))}
              {(m.steps || []).map((s, si) => (
                <details key={si} style={{ marginTop: 4, fontSize: 11 }}>
                  <summary style={{ color: '#8f959e', cursor: 'pointer' }}>执行了 {s.tool}</summary>
                  <pre style={{ background: '#f5f5f5', borderRadius: 6, padding: 6, fontSize: 10, maxHeight: 140, overflow: 'auto' }}>
                    {JSON.stringify(s.args)}{'\n\n'}{JSON.stringify(s.result, null, 1)?.slice(0, 3000)}
                  </pre>
                </details>
              ))}
            </div>
          </div>
        ))}
        {busy && <div style={{ fontSize: 12, color: '#bf8700', fontWeight: 600 }}>⏳ 思考中… {waitSec}s（要操作 GitHub/圈子时会多轮调用，耐心等）</div>}
      </div>
      <div style={{ borderTop: '1px solid #e4e7ed', padding: 10, position: 'relative' }}>
        {slashOpen && slashHits.length > 0 && (
          <div style={{ position: 'absolute', bottom: '100%', left: 10, right: 10, background: '#fff', border: '1px solid #e4e7ed', borderRadius: 10, boxShadow: '0 4px 16px rgba(0,0,0,.12)', marginBottom: 4, overflow: 'hidden', zIndex: 10 }}>
            {slashHits.map((s, i) => (
              <div
                key={s.id}
                onMouseDown={e => { e.preventDefault(); pickSkill(s); }}
                style={{ padding: '8px 12px', cursor: 'pointer', background: i === slashIdx ? '#eff4ff' : '#fff', fontSize: 13 }}
              >
                <b>{s.icon} /{s.name}</b>
                <span style={{ color: '#8f959e', fontSize: 11, marginLeft: 8 }}>{s.desc}</span>
              </div>
            ))}
          </div>
        )}
        {activeSkill && (
          <div style={{ marginBottom: 6 }}>
            <Tag color="purple" closable onClose={() => setActiveSkill(null)}>
              /{activeSkill.name} 已挂载 — 发送后自动释放
            </Tag>
          </div>
        )}
        <div style={{ display: 'flex', gap: 6, marginBottom: 6 }}>
          <Select
            size="small"
            style={{ flex: 1 }}
            value={modelSel}
            onChange={setModelSel}
            options={modelOpts}
            placeholder="没有可用模型（去「模型」页勾选免费额度）"
          />
          <Button size="small" type="text" onClick={() => setHist([])}>清空</Button>
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          <Input.TextArea
            ref={taRef as never}
            rows={2}
            placeholder="比如：把「副业A」圈子拉到 ~/github"
            value={text}
            onChange={e => setText(e.target.value)}
            onKeyDown={onKeyDown}
            style={{ flex: 1 }}
          />
          <Button type="primary" disabled={busy || !text.trim()} onClick={send}>发送</Button>
        </div>
      </div>
    </div>
  );
}
