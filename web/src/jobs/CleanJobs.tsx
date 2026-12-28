import { useEffect, useState } from 'react';
import { Button, Input, Segmented, Slider, Switch, Empty } from 'antd';
import { SearchOutlined, StarOutlined, StarFilled, ArrowUpOutlined } from '@ant-design/icons';
import snapshot from './snapshot.json';
import { matches, matchingSkills, visible, type Job } from './rules';
import './jobs.css';
const jobs: Job[] = snapshot.map((j) => ({ ...j, source: 'official' }));
const channels = [
  { label: '官网岗位', value: 'official' },
  { label: '活跃直聘', value: 'direct' },
  { label: '猎头专区', value: 'headhunter' },
];
function dateCN(now: number) {
  return new Date(now + 8 * 3600000).toISOString().slice(0, 10);
}
export default function CleanJobs() {
  const [query, search] = useState(''),
    [city, pick] = useState('全部'),
    [channel, switchTo] = useState('official');
  const [band, rank] = useState([4, 8]),
    [hybrid, toggle] = useState(false),
    [savedOnly, filter] = useState(false);
  const [saved, save] = useState<string[]>(() => {
    try {
      const s = JSON.parse(localStorage.getItem('gpm.jobs.saved') || '[]');
      return Array.isArray(s) ? s : [];
    } catch {
      return [];
    }
  });
  const [expanded, expand] = useState(false);
  const [now, tick] = useState(Date.now);
  const [editor, edit] = useState(false),
    [name, rename] = useState(''),
    [role, apply] = useState(''),
    [resume, write] = useState(''),
    [style, design] = useState('简约');
  useEffect(() => {
    const old = document.title;
    document.title = '纯净直聘 · GPM 内部试用';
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
  function reset() {
    search('');
    pick('全部');
    rank([4, 8]);
    toggle(false);
    filter(false);
  }
  const rows = jobs
    .filter(
      (j) =>
        visible(j, channel, dateCN(now), now) &&
        matches(j, query) &&
        (city === '全部' || city === j.city) &&
        (!hybrid || j.work.includes('Hybrid')) &&
        j.band >= band[0] &&
        j.band <= band[1] &&
        (!savedOnly || saved.includes(j.id)),
    )
    .map((j) => ({ ...j, skillsHit: matchingSkills(j, resume) }))
    .sort((a, b) => b.skillsHit.length - a.skillsHit.length || a.end.localeCompare(b.end));
  const link = 'https://www.v2ex.com/t/1268181#reply0';
  return (
    <div className="cj">
      <header>
        <a href="/" aria-label="回工作台">
          ← 工作台
        </a>
        <strong>纯净直聘</strong>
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
              <Button onClick={() => edit(false)}>按技能找岗位</Button>
            </div>
          </section>
          <article className={'cj-paper ' + (style === '书信' ? 'letter' : '')}>
            <h1>{name || '姓名'}</h1>
            <h2>{role || '意向职位'}</h2>
            <div>{resume || '在这里实时预览你的简历。'}</div>
          </article>
        </main>
      ) : (
        <>
          <section className="cj-cover">
            <div>
              <small>求职手册　/　内部试用</small>
              <h1>
                想去哪里上班<span>？</span>
              </h1>
              <Input
                allowClear
                size="large"
                aria-label="搜索岗位"
                prefix={<SearchOutlined />}
                value={query}
                onChange={(e) => search(e.target.value)}
                placeholder="试试「广州 Java」或「天津 风控」"
              />
            </div>
            <svg viewBox="0 0 330 170" aria-hidden="true">
              <circle cx="214" cy="85" r="72" fill="#ffbf69" />
              <path
                d="M7 147Q125 118 96 87C58 56 66 170 182 92"
                stroke="#263852"
                strokeWidth="2.4"
                strokeDasharray="6 6"
                fill="none"
              />
              <path
                d="M114 65L307 18 214 133 179 88Z"
                fill="#fffdf8"
                stroke="#253451"
                strokeWidth="3"
                strokeLinejoin="round"
              />
              <path
                d="M179 88L307 18 187 101 166 124Z"
                fill="#667fbc"
                stroke="#253451"
                strokeWidth="3"
                strokeLinejoin="round"
              />
              <path d="M166 124L193 109 187 101Z" fill="#253451" />
            </svg>
          </section>
          <main className="cj-layout">
            <aside className={expanded ? 'expanded' : ''}>
              <div>
                <b className="cj-filter-title">筛选条件</b>
                <Button className="cj-more" aria-expanded={expanded} onClick={() => expand(!expanded)}>
                  {expanded ? '收起筛选' : '更多筛选'} · B{band[0]}–{band[1]}
                  {hybrid ? ' 混合' : ''}
                  {savedOnly ? ' 收藏' : ''}
                </Button>
                <Button type="link" onClick={reset}>
                  清空
                </Button>
              </div>
              <label className="cj-filter-title">工作城市</label>
              <Segmented block value={city} onChange={pick} options={['全部', '广州', '天津']} />
              <div>
                <label>渣打职级</label>
                <b>
                  Band {band[0]} – {band[1]}
                </b>
              </div>
              <Slider
                range
                min={4}
                max={8}
                value={band}
                onChange={rank}
                marks={{ 4: '4 高', 5: '5', 6: '6', 7: '7', 8: '8 低' }}
              />
              <div>
                <label>只看混合办公</label>
                <Switch aria-label="只看混合办公" checked={hybrid} onChange={toggle} />
              </div>
              <div>
                <label>只看收藏</label>
                <Switch aria-label="只看收藏" checked={savedOnly} onChange={filter} />
              </div>
              <p>
                来源为
                <a href={link} target="_blank" rel="noreferrer">
                  渣打内推帖 ↗
                </a>
                ，12 月 28 日核对官网。78 条中 77 条有详情，覆盖广州和天津。
              </p>
            </aside>
            <section>
              <Segmented options={channels} value={channel} onChange={switchTo} />
              <div className="cj-total">
                <b aria-live="polite">{rows.length} 个岗位</b>
                <span>{resume.trim() ? '按简历关键词命中数排序' : '按截止日排序'}</span>
              </div>
              <p>
                {channel === 'official'
                  ? '2026-12-28 官网快照 · 无 HR 活跃数据，投递前请核对原页。'
                  : channel === 'direct'
                    ? '只显示已验证的企业直招，HR 连续 14 天无活动即隐藏。'
                    : '猎头需明确标注身份，与企业直招分开显示。'}
              </p>
              {!rows.length && (
                <Empty
                  description={
                    channel !== 'official' ? '暂未接入已核验的发布者' : '没有符合条件且未过截止日的岗位'
                  }
                >
                  <Button
                    onClick={() => {
                      reset();
                      switchTo('official');
                    }}
                  >
                    查看全部官网岗位
                  </Button>
                </Empty>
              )}
              {rows.map((j) => (
                <article className="cj-post" key={j.id}>
                  <div>
                    <span>
                      {j.city}　·　渣打银行　/　Band {j.band}
                    </span>
                    <Button
                      type="text"
                      aria-label={'收藏 ' + j.id}
                      aria-pressed={saved.includes(j.id)}
                      onClick={() => bookmark(j.id)}
                      icon={saved.includes(j.id) ? <StarFilled style={{ color: '#ac5607' }} /> : <StarOutlined />}
                    />
                  </div>
                  <h2>
                    <a target="_blank" rel="noreferrer" href={j.url}>
                      {j.title} ↗
                    </a>
                  </h2>
                  <p>
                    {j.work.includes('Hybrid') ? '混合办公' : '办公室办公'}　·　{j.end} 截止　·　#{j.id}
                  </p>
                  {j.skills.length > 0 && (
                    <div className="cj-skills" aria-label="职位描述提及的词">
                      {j.skills.map((k) => (
                        <span key={k} data-hit={j.skillsHit.includes(k)}>
                          {k}
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="cj-actions">
                    <a href={j.url} target="_blank" rel="noreferrer">
                      查看官网职位 ↗
                    </a>
                    <Button
                      onClick={() => {
                        apply(j.title);
                        edit(true);
                        window.scrollTo(0, 0);
                      }}
                    >
                      用此职位做简历
                    </Button>
                  </div>
                </article>
              ))}
              <Button icon={<ArrowUpOutlined />} onClick={() => window.scrollTo(0, 0)}>
                回到顶部
              </Button>
            </section>
          </main>
        </>
      )}
    </div>
  );
}
