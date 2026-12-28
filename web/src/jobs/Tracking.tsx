import { useState, type ReactNode } from 'react';
import { App, Button, Select } from 'antd';
import type { Job } from './rules';

const storageKey = 'gpm.jobs.manual.v1';
const steps = ['已投递', '收到回复', '面试中', '获得录用', '已结束'];
type Entry = { id: string; company?: string; title: string; source?: string; at: number; step: string };

function read(): Entry[] {
  try {
    const rows = JSON.parse(localStorage.getItem(storageKey) || '[]');
    return Array.isArray(rows)
      ? rows.filter((x) => typeof x?.id === 'string' && typeof x.title === 'string' && steps.includes(x.step))
      : [];
  } catch {
    return [];
  }
}
export function useTracking(action?: (id:string)=>ReactNode) {
  const [list, set] = useState<Entry[]>(read);
  const { message } = App.useApp();
  function update(next: Entry[]) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
      set(next);
    } catch {
      message.error('浏览器未能保存记录，请检查存储设置');
    }
  }
  return {
    list,
    has: (id: string) => list.some((item) => item.id === id),
    mark: (j: Job) =>
      update([
        { id: j.id, company: j.company, title: j.title, source: j.sourceName, at: Date.now(), step: steps[0] },
        ...list.filter((x) => x.id !== j.id),
      ]),
    history: (
      <section>
        <h2>外站投递</h2>
        <p>只保存在当前浏览器。打开链接不会自动记录，进度由你填写。</p>
        {list.map((t) => (
          <article className="cj-post" key={t.id}>
            <b>
              {t.company} · {t.title}
            </b>
            <p>
              {t.source && t.source + ' · '}
              {new Date(t.at).toLocaleDateString('zh-CN')} 手动记录
            </p>
            <div className="cj-actions">
              <Select
                aria-label={'更新进度 ' + t.title}
                value={t.step}
                options={steps.map((value) => ({ value }))}
                onChange={(step) => update(list.map((x) => (x.id === t.id ? { ...x, step } : x)))}
              />
              {action?.(t.id)}
              <Button type="text" onClick={() => update(list.filter((x) => x.id !== t.id))}>
                移除记录
              </Button>
            </div>
          </article>
        ))}
      </section>
    ),
  };
}
