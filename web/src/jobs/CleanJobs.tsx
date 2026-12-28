import { useEffect, useState, useRef } from 'react';
import { Button, Input, Segmented, Empty } from 'antd';
import { FileTextOutlined, StarOutlined, StarFilled, ArrowUpOutlined } from '@ant-design/icons';
import snapshot from './snapshot.json';
import { recommend, visible, type Job } from './rules';
import { readResume } from './resume';
import './jobs.css';
const jobs: Job[] = snapshot.map((j) => ({ ...j, source: 'official' }));
function dateCN(now: number) {
  return new Date(now + 8 * 3600000).toISOString().slice(0, 10);
}
export default function CleanJobs() {
  const [query, search] = useState(''),
    [submitted, submit] = useState(''),
    [paste, setPaste] = useState(false);
  const [error, fail] = useState(''),
    [reading, busy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const [savedOnly, filter] = useState(false);
  const [saved, save] = useState<string[]>(() => {
    try {
      const s = JSON.parse(localStorage.getItem('gpm.jobs.saved') || '[]');
      return Array.isArray(s) ? s : [];
    } catch {
      return [];
    }
  });

  const [now, tick] = useState(Date.now);
  const [editor, edit] = useState(false),
    [name, rename] = useState(''),
    [role, apply] = useState(''),
    [resume, write] = useState(''),
    [style, design] = useState('简约');
  useEffect(() => {
    const old = document.title;
    document.title = '纯净招聘 · GPM 内部试用';
    const timer = setInterval(() => tick(Date.now()), 30000);
    return () => {
      document.title = old;
      clearInterval(timer);
    };
  }, []);
  function bookmark(id: string) {
    const s = saved.includes(id) ? saved.filter((k) => k !== id) : [...saved, id];
    save(s);
    try {
      localStorage.setItem('gpm.jobs.saved', JSON.stringify(s));
    } catch {
      /* session only */
    }
  }
  const active = !!(submitted || resume.trim() || savedOnly);
  const result = recommend(
    jobs.filter((j) => visible(j, j.source, dateCN(now), now) && (!savedOnly || saved.includes(j.id))),
    submitted,
    resume,
  );
  const overlap = result.profile
    .map((skill) => ({ skill, count: result.rows.filter((r) => r.hits.includes(skill)).length }))
    .sort((a, b) => b.count - a.count);
  function run() {
    submit(query.trim());
    filter(false);
    setPaste(false);
    fail('');
  }
  async function load(file: File) {
    busy(true);
    fail('');
    try {
      const text = await readResume(file);
      if (!text || text.length > 80000) throw Error('请粘贴简历里的核心经历。');
      rename('');
      apply('');
      write(text);
      run();
    } catch (e) {
      fail(e instanceof Error && !(e instanceof RangeError) ? e.message : '文件无法读取，请粘贴正文。');
    } finally {
      busy(false);
    }
  }
  return (
    <div className="cj">
      <header>
        <a href="/" aria-label="回工作台">
          ← 工作台
        </a>
        <strong>纯净招聘</strong>
        {!editor && saved.length > 0 && (
          <Button type="text" onClick={() => filter(!savedOnly)}>
            {savedOnly ? '全部' : '收藏 ' + saved.length}
          </Button>
        )}
        <Button type="primary" onClick={() => edit(!editor)}>
          {editor ? '返回找工作' : '免费做简历'}
        </Button>
      </header>
      {editor ? (
        <main className="cj-editor">
          <section>
            <h1>把经历写清楚。</h1>
            <p>内容只在当前页面处理，刷新后清空。可打印为 PDF。</p>
            <Input aria-label="姓名" placeholder="姓名" value={name} onChange={(e) => rename(e.target.value)} />
            <Input
              aria-label="意向职位"
              placeholder="意向职位"
              value={role}
              onChange={(e) => apply(e.target.value)}
            />
            <Input.TextArea
              aria-label="简历正文"
              placeholder="粘贴简历，或写下项目、技能和成果。请勿填写身份证号。"
              rows={10}
              value={resume}
              onChange={(e) => write(e.target.value)}
            />
            <Segmented options={['简约', '书信']} value={style} onChange={design} />
            <div className="cj-actions">
              <Button type="primary" disabled={!resume.trim()} onClick={() => window.print()}>
                打印 / 保存 PDF
              </Button>
              <Button
                disabled={!resume.trim()}
                onClick={() => {
                  run();
                  edit(false);
                }}
              >
                按简历找岗位
              </Button>
            </div>
          </section>
          <article className={'cj-paper ' + (style === '书信' ? 'letter' : '')}>
            <h1>{name || '姓名'}</h1>
            <h2>{role || '意向职位'}</h2>
            <div>{resume || '在这里实时预览你的简历。'}</div>
          </article>
        </main>
      ) : (
        <main className={'cj-search' + (active ? ' has-results' : '')}>
          {!active && <h1>你想找什么样的工作？</h1>}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              run();
            }}
          >
            <Input.TextArea
              aria-label="工作要求"
              value={query}
              onChange={(e) => search(e.target.value)}
              autoSize={{ minRows: 2, maxRows: 5 }}
              maxLength={600}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  run();
                }
              }}
              placeholder="比如，想在广州做 Java 后端，能在家办公，不要猎头。"
            />
            {paste && (
              <Input.TextArea
                aria-label="粘贴简历"
                autoFocus
                rows={6}
                maxLength={80000}
                value={resume}
                onChange={(e) => write(e.target.value)}
                placeholder="粘贴简历或项目经历，自动提取技能，只在本页处理。"
              />
            )}
            {resume.trim() && !paste && (
              <div className="cj-file">
                <FileTextOutlined /> 简历已读取{' '}
                <Button type="link" onClick={() => setPaste(true)}>
                  查看
                </Button>
                <Button
                  type="text"
                  onClick={() => {
                    write('');
                    fail('');
                  }}
                >
                  移除
                </Button>
              </div>
            )}
            <input
              hidden
              type="file"
              ref={input}
              accept=".docx,.txt,.md"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void load(f);
                e.target.value = '';
              }}
            />
            <div className="cj-tools">
              <Button loading={reading} onClick={() => input.current?.click()} icon={<FileTextOutlined />}>
                上传简历
              </Button>
              <Button type="text" onClick={() => setPaste(!paste)}>
                {paste ? '收起' : '粘贴简历'}
              </Button>
              <Button type="primary" htmlType="submit" disabled={reading || (!query.trim() && !resume.trim())}>
                找工作
              </Button>
            </div>
          </form>
          {error && <p role="alert">{error}</p>}
          {!active && (
            <p className="cj-hint">
              也可以只给简历，直接按经历找工作。支持 DOCX、TXT、MD，PDF 请粘贴正文。
              <br />
              简历只在当前页面处理，不会自动投递。
            </p>
          )}
          {active && (
            <section aria-label="匹配结果">
              <div className="cj-total">
                <b aria-live="polite">
                  {savedOnly ? '收藏中 · ' : ''}
                  {result.rows.length} 个{result.missing.length ? '待核实岗位' : '匹配岗位'}
                </b>
                <Button
                  type="text"
                  onClick={() => {
                    filter(false);
                    search('');
                    submit('');
                    write('');
                    rename('');
                    apply('');
                    setPaste(false);
                    fail('');
                  }}
                >
                  重新找
                </Button>
              </div>
              {result.criteria.length > 0 && <p>已按 {result.criteria.join('、')} 筛选</p>}
              {overlap.length > 0 && (
                <div className="cj-overlap">
                  <b>简历里的技能与方向</b>
                  <p>数字表示有多少条结果提及这一项，重合项多的排在前面。</p>
                  {overlap.slice(0, 5).map(({ skill, count }) => (
                    <div key={skill}>
                      <span>{skill}</span>
                      <meter min="0" max={Math.max(result.rows.length, 1)} value={count} aria-label={skill} />
                      <span>{count} 岗</span>
                    </div>
                  ))}
                </div>
              )}
              {result.missing.length > 0 && (
                <p className="cj-warning">缺少{result.missing.join('、')}信息，暂时无法核对这部分要求。</p>
              )}
              {!result.rows.length && (
                <Empty
                  description={
                    resume.trim() && !result.profile.length
                      ? '没识别到可匹配的经历，请补充岗位方向或技术名称。'
                      : '当前岗位库没有匹配项。可以修改要求或移除简历。'
                  }
                />
              )}
              {result.rows.map(({ job: j, hits, reasons }) => (
                <article key={j.id} className="cj-post">
                  <div>
                    <span>
                      {j.city}　·　渣打银行　·　{j.work.includes('Hybrid') ? '混合办公' : '办公室办公'}
                    </span>
                    <Button
                      type="text"
                      aria-label={'收藏 ' + j.id}
                      aria-pressed={saved.includes(j.id)}
                      onClick={() => bookmark(j.id)}
                      icon={saved.includes(j.id) ? <StarFilled /> : <StarOutlined />}
                    />
                  </div>
                  <h2>
                    <a target="_blank" rel="noreferrer" href={j.url}>
                      {j.title} ↗
                    </a>
                  </h2>
                  {hits.length > 0 && (
                    <p>
                      与简历重合　<strong>{hits.join(' · ')}</strong>
                    </p>
                  )}
                  {reasons.length > 0 && <p>符合要求　{reasons.join(' · ')}</p>}
                  <div className="cj-actions">
                    <a href={j.url} target="_blank" rel="noreferrer">
                      去官网投递 ↗
                    </a>
                    <Button
                      onClick={() => {
                        apply(j.title);
                        edit(true);
                        window.scrollTo(0, 0);
                      }}
                    >
                      为此岗位做简历
                    </Button>
                    <span>{j.end} 截止</span>
                  </div>
                </article>
              ))}
              {result.rows.length > 4 && (
                <Button icon={<ArrowUpOutlined />} onClick={() => window.scrollTo(0, 0)}>
                  回到顶部
                </Button>
              )}
            </section>
          )}
        </main>
      )}
    </div>
  );
}
