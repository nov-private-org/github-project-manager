import { useEffect, useState, useRef, useMemo } from 'react';
import { Button, Input, Segmented, Empty, App } from 'antd';
import { FileTextOutlined, StarOutlined, StarFilled, ArrowUpOutlined } from '@ant-design/icons';

import { recommend, visible, inRegion, type Job } from './rules';
import { readResume } from './resume';
import { v2Req } from '../v2';
import { Desk, Apply, mode, empty, type Data } from './Desk';
import { useTracking } from './Tracking';
import './jobs.css';
import GlobalHeader from '../components/GlobalHeader';
const filters: Record<string, (job: Job) => boolean> = {
  内推: (j) => !!j.referral,
  大厂: (j) => !!j.large,
  站内: (j) => j.source === 'internal',
  官网: (j) => j.source === 'official',
  国内: (j) => inRegion(j, '国内'),
  美国: (j) => inRegion(j, '美国'),
  全球远程: (j) => j.region === '全球',
  有薪资: (j) => !!j.pay,
  远程: (j) => j.work.includes('Remote'),
  混合办公: (j) => j.work.includes('Hybrid'),
  猎头: (j) => !!j.agency,
  已获商用授权: (j) => !!j.commercial,
};
function dateCN(now: number) {
  return new Date(now + 8 * 3600000).toISOString().slice(0, 10);
}
export default function CleanJobs() {
  const { message } = App.useApp();
  const [data, update] = useState<Data>(empty),
    [failed, warn] = useState(false),
    [waiting, wait] = useState(false);
  const [channels, choose] = useState<string[]>(() =>
      new URLSearchParams(window.location.search).get('scope') === 'licensed' ? ['已获商用授权'] : [],
    ),
    [view, open] = useState('找工作'),
    [target, setTarget] = useState<Job>(),
    [limit, more] = useState(20);
  const tracking = useTracking();
  const [checking, check] = useState('');
  const revision = useRef(0);
  const initialFetch = useRef(false);
  async function act(body: Record<string, unknown>) {
    const seq = ++revision.current;
    if (body.op === 'refresh') wait(true);
    if (body.op === 'verify') check(String(body.id));
    try {
      const d = await v2Req<Data>('/api/clean-jobs', { method: 'POST', body });
      if (seq === revision.current) {
        update(d);
        tick(Date.now());
        warn(false);
      }
      if (body.op === 'verify') {
        if (d.external.some((j) => j.id === body.id)) message.success('原站仍在展示此岗位');
        else message.info('原站已无法查到此岗位，已从列表移除');
      } else if (body.op !== 'refresh') message.success('已保存');
      else if (d.info.some((x) => x.failed && x.collect)) message.warning('部分来源未更新，保留有效缓存');
      else message.success('已读取最新可用结果，同一来源一小时内复用缓存');
      return true;
    } catch (e) {
      message.error(e instanceof Error ? e.message : '操作失败');
      return false;
    } finally {
      if (body.op === 'refresh') wait(false);
      if (body.op === 'verify') check('');
    }
  }
  useEffect(() => {
    let live = true;
    const seq = revision.current;
    v2Req<Data>('/api/clean-jobs')
      .then((d) => {
        if (live && revision.current === seq) {
          update(d);
          tick(Date.now());
        }
      })
      .catch(() => {
        if (live) warn(true);
      });
    return () => {
      live = false;
    };
  }, []);
  useEffect(() => {
    if (!data.partnerDue || initialFetch.current) return;
    initialFetch.current = true;
    wait(true);
    v2Req<Data>('/api/clean-jobs', { method: 'POST', body: { op: 'partners' } })
      .then((d) => {
        update((old) => ({ ...old, external: d.external, info: d.info, partnerDue: d.partnerDue, at: d.at }));
        tick(Date.now());
      })
      .catch(() => warn(true))
      .finally(() => wait(false));
  }, [data.partnerDue]);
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
  const active = !!(submitted || resume.trim() || savedOnly || channels.length);
  const jobs = useMemo(() => [...data.jobs, ...data.external], [data]);
  const result = useMemo(
    () =>
      recommend(
        jobs.filter(
          (j) =>
            visible(j, j.source, dateCN(now), now) &&
            channels.every((k) => filters[k](j)) &&
            (!savedOnly || saved.includes(j.id)),
        ),
        submitted,
        resume,
        now,
      ),
    [jobs, channels, savedOnly, saved, submitted, resume, now],
  );
  const overlap = result.profile
    .map((skill) => ({ skill, count: result.rows.filter((r) => r.hits.includes(skill)).length }))
    .sort((a, b) => b.count - a.count);
  function run() {
    more(20);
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
    <>
    <GlobalHeader current="jobs" />
    <div className="cj">
      <header>
        <a href="/" aria-label="回工作台">
          ← 工作台
        </a>
        <a href="/jobs">纯净招聘 · 五城岗位</a>
        {!editor && saved.length > 0 && (
          <Button
            type="text"
            onClick={() => {
              open('找工作');
              filter(!savedOnly);
            }}
          >
            {savedOnly ? '全部' : '收藏 ' + saved.length}
          </Button>
        )}
        <Button
          type="primary"
          onClick={() => {
            open('找工作');
            edit(!editor);
          }}
        >
          {editor ? '返回找工作' : '免费做简历'}
        </Button>
      </header>
      {!editor && (
        <nav>
          {['找工作', '我的投递', '招聘方'].map((k) => (
            <Button key={k} type="text" aria-pressed={view === k} onClick={() => open(k)}>
              {k}
            </Button>
          ))}
        </nav>
      )}
      {target && <Apply job={target} name={name} resume={resume} act={act} close={() => setTarget(undefined)} />}
      {view !== '找工作' ? (
        <Desk data={data} act={act} employer={view === '招聘方'}>
          {tracking.history}
        </Desk>
      ) : editor ? (
        <main className="cj-editor">
          <section>
            <h1>把经历写清楚。</h1>
            <p>预览只在当前页面处理，确认站内投递后才保存申请。</p>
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
          <div className="cj-choices">
            {Object.keys(filters).map((k) => (
              <Button
                key={k}
                size="small"
                aria-pressed={channels.includes(k)}
                onClick={() => {
                  more(20);
                  choose((old) =>
                    old.includes(k)
                      ? old.filter((x) => x !== k)
                      : [
                          ...old.filter(
                            (x) =>
                              ![
                                ['国内', '美国', '全球远程'],
                                ['猎头', '内推'],
                                ['官网', '站内'],
                                ['远程', '混合办公'],
                              ].some((g) => g.includes(k) && g.includes(x)),
                          ),
                          k,
                        ],
                  );
                }}
              >
                {k}
              </Button>
            ))}
            {!!channels.length && (
              <Button size="small" type="link" onClick={() => choose([])}>
                清除
              </Button>
            )}
          </div>
          <div className="cj-sources">
            <details>
              <summary>
                {failed
                  ? '来源读取失败'
                  : waiting
                    ? '更新岗位中，已有结果可用'
                    : data.info.length
                      ? '来源与时效' + (data.info.some((x) => x.failed) ? ' · 部分未更新' : '')
                      : '正在读取岗位'}
              </summary>
              {data.info.map((x) => (
                <p key={x.name}>
                  {x.terms ? (
                    <a href={x.terms} target="_blank" rel="noreferrer">
                      {x.name} 展示条款 ↗
                    </a>
                  ) : (
                    x.name
                  )}
                  {' · '}
                  {x.count} 条{x.at ? ' · ' + new Date(x.at).toLocaleString('zh-CN', { hour12: false }) : ''}
                  {x.failed ? ' · 读取失败' : !x.collect ? ' · 仅存档' : ''}
                </p>
              ))}
              <p>
                两家远程职位源每小时按需读取，超过 6 小时未更新自动隐藏。其余动态来源最多保留 72
                小时。国内和美国按来源标明的地区匹配，多地区职位可能同时出现。来源状态不代表 HR
                活跃。社区帖子按线索计，大厂依据名单或自报。无授权记录只供私人核对。
              </p>
            </details>
            {failed ? (
              <Button type="link" onClick={() => window.location.reload()}>
                重试
              </Button>
            ) : (
              data.info.some((x) => x.collect) && (
                <Button type="link" loading={waiting} onClick={() => act({ op: 'refresh' })}>
                  刷新岗位
                </Button>
              )
            )}
          </div>
          {error && <p role="alert">{error}</p>}
          {!active && (
            <p className="cj-hint">
              也可以只给简历，直接按经历找工作。支持 DOCX、TXT、MD，PDF 请粘贴正文。
              <br />
              匹配在浏览器完成。确认站内投递后才会保存申请。
            </p>
          )}
          {active && (
            <section aria-label="匹配结果">
              <div className="cj-total">
                <b aria-live="polite">
                  {savedOnly ? '收藏中 · ' : ''}
                  {result.rows.length} 条{result.missing.length ? '待核实结果' : '匹配结果'}
                </b>
                <Button
                  type="text"
                  onClick={() => {
                    choose([]);
                    more(20);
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
              {(waiting || (!data.info.length && !failed)) && !result.rows.length && (
                <p role="status">正在读取最新岗位…</p>
              )}
              {!waiting && data.info.length > 0 && !result.rows.length && (
                <Empty
                  description={
                    channels.includes('已获商用授权')
                      ? '当前条件下没有带有效商用授权凭据的岗位。'
                      : resume.trim() && !result.profile.length
                        ? '没识别到可匹配的经历，请补充岗位方向或技术名称。'
                        : '当前岗位库没有匹配项。可以修改要求或移除简历。'
                  }
                />
              )}
              {result.rows.slice(0, limit).map(({ job: j, hits, reasons }) => (
                <article key={j.id} className="cj-post">
                  <div>
                    <span>{[j.city, j.company, mode(j), j.pay].filter(Boolean).join(' · ')}</span>
                    <Button
                      type="text"
                      aria-label={'收藏 ' + j.id}
                      aria-pressed={saved.includes(j.id)}
                      onClick={() => bookmark(j.id)}
                      icon={saved.includes(j.id) ? <StarFilled /> : <StarOutlined />}
                    />
                  </div>
                  <div className="cj-meta">
                    {j.sourceName && (
                      <>
                        <a href={j.url} target="_blank" rel="noreferrer">
                          来源 · {j.sourceName} ↗
                        </a>
                        {' · '}
                      </>
                    )}
                    {[
                      j.source === 'internal'
                        ? '站内自报'
                        : j.source === 'official'
                          ? '官网'
                          : j.source === 'community'
                            ? '社区线索'
                            : j.multiRegion
                              ? '覆盖多个地区'
                              : j.region === '国内'
                                ? '仅列中国'
                                : j.region === '美国'
                                  ? '仅列美国'
                                  : '远程职位',
                      j.large && '大厂',
                      j.referral && '内推',
                      j.agency && '猎头',
                      j.feed === 'bank' && '历史快照',
                      j.source !== 'partner' && (j.commercial ? '商用展示已授权' : '仅供私人核查'),
                      j.source === 'partner' && j.start + (j.feed === 'jobicy' ? ' 发布' : ' 更新'),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </div>
                  <h2>
                    {j.url ? (
                      <a target="_blank" rel="noreferrer" href={j.url}>
                        {j.title} ↗
                      </a>
                    ) : (
                      j.title
                    )}
                  </h2>
                  {j.description && <p className="cj-copy">{j.description}</p>}
                  {j.location && <p>{j.location}</p>}
                  {!!j.notices?.length && (
                    <p className="cj-warning">原文提到{j.notices.join('、')}，投递前请核对。</p>
                  )}
                  {j.source === 'partner' && (
                    <div className="cj-check">
                      {j.checkedAt && (j.feed === 'jobicy' || now - j.checkedAt < 900000) ? (
                        <span>
                          原站可查 ·{' '}
                          {new Date(j.checkedAt).toLocaleTimeString('zh-CN', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}{' '}
                          核验
                        </span>
                      ) : (
                        <Button
                          type="link"
                          size="small"
                          loading={checking === j.id}
                          disabled={!!checking || waiting}
                          onClick={() => act({ op: 'verify', id: j.id })}
                        >
                          核验原站状态
                        </Button>
                      )}
                    </div>
                  )}
                  {hits.length > 0 && (
                    <p>
                      与简历重合　<strong>{hits.join(' · ')}</strong>
                    </p>
                  )}
                  {reasons.length > 0 && <p>符合要求　{reasons.join(' · ')}</p>}
                  <div className="cj-actions">
                    {j.source === 'internal' ? (
                      data.applications.some((a) => a.jobId === j.id) ? (
                        <Button onClick={() => open('我的投递')}>已投递 · 看进度</Button>
                      ) : (
                        <Button type="primary" onClick={() => setTarget(j)}>
                          站内投递
                        </Button>
                      )
                    ) : (
                      <a href={j.url} target="_blank" rel="noreferrer">
                        {j.sourceName
                          ? '去 ' + j.sourceName + ' 投递'
                          : j.source === 'community'
                            ? j.referral
                              ? '看内推原帖'
                              : '查看招聘原帖'
                            : '去官网投递'}{' '}
                        ↗
                      </a>
                    )}
                    {j.source !== 'internal' && j.source !== 'community' && (
                      <Button
                        type="text"
                        onClick={() => (tracking.has(j.id) ? open('我的投递') : tracking.mark(j))}
                      >
                        {tracking.has(j.id) ? '已记录 · 看进度' : '标记已投'}
                      </Button>
                    )}
                    {j.feed === 'bank' && (
                      <a target="_blank" rel="noreferrer" href="https://www.v2ex.com/t/1268181">
                        看内推原帖 ↗
                      </a>
                    )}
                    <Button
                      onClick={() => {
                        apply(j.title);
                        edit(true);
                        window.scrollTo(0, 0);
                      }}
                    >
                      为此岗位做简历
                    </Button>
                    <span>
                      {j.end
                        ? j.end + ' 截止'
                        : j.activeAt
                          ? '确认在招 ' + j.activeAt.slice(0, 10)
                          : j.start
                            ? j.start + ' 发布'
                            : ''}
                    </span>
                  </div>
                </article>
              ))}
              {result.rows.length > limit && <Button onClick={() => more(limit + 30)}>再看 30 条</Button>}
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
    </>
  );
}
