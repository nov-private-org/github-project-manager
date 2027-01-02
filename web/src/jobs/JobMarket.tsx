import { useState } from 'react';
import { Button, Segmented, Spin } from 'antd';
import { RightOutlined } from '@ant-design/icons';
import { currentListing, rankReason, type Board } from './hubModel';
import data from './market.json';
import './market.css';

const { domestic, overseas, archive } = data;
const number = (n: number) => n.toLocaleString('zh-CN');
const share = (count: number, total: number) => (100 * count / total).toFixed(2) + '%';
const employers: Record<string, string> = {
  美团: 'https://zhaopin.meituan.com/', 网易: 'https://hr.163.com/',
  蚂蚁集团: 'https://talent.antgroup.com/', 小红书: 'https://job.xiaohongshu.com/',
  携程: 'https://job.ctrip.com/',
};
const descriptions: Record<string, string> = {
  前端: '页面和组件开发，或 React、Vue 等框架搭配网页技术。',
  后端: '服务端和接口开发，或后端框架搭配数据库、分布式服务。只提 Java 不足以判断。',
  全栈: '明确要求全栈开发，或前后端技术组合同时出现。已计入全栈的岗位不再计入前端和后端。',
  'AI Agent': '智能体、Agentic、LangGraph 等线索，含开发和使用智能体的岗位。',
  'AI Native': '明确出现 AI Native 或 AI 原生，可能描述产品或工作方式。仅使用 AI 工具不计入。',
  '3D': '三维、图形渲染、Unity、虚幻引擎等线索，涵盖游戏、工业和视觉算法。',
};
const ownership = [
  ['民营', 100], ['国企', 15], ['外商独资', 8], ['中外合资', 3], ['港澳台', 5],
  ['事业单位', 2], ['其他或未识别', 47],
] as const;

function Bar({ n, total, max, second = false }: { n: number; total: number; max: number; second?: boolean }) {
  return <span className={'jm-bar' + (second ? ' jm-alt' : '')}>
    <span className="jm-track"><i style={{ width: share(n / total, max) }} /></span>
    <strong>{share(n, total)}</strong><span>{number(n)}</span>
  </span>;
}

function Companies() {
  return <div className="jm-grid">
    <section>
      <h2>企业性质</h2>
      <p>2027-01-01 · 智联招聘 180 条开发岗位，按平台标注统计</p>
      {ownership.map(([label, n]) => <div key={label} className="jm-static">
        <b>{label}</b><Bar n={n} total={180} max={1} />
      </div>)}
      <p>另查国聘 16 条、苹果中国 11 条。定向检索会放大这两类企业的比例，因此单列。</p>
    </section>
    <section>
      <h2>大厂与独角兽</h2>
      <p>BOSS 直聘 302 条、智联招聘 180 条、猎聘 57 条，合计 539 条。</p>
      {([['大厂', 11], ['独角兽', 15]] as const).map(([label, n]) =>
        <div key={label} className="jm-static"><b>{label}</b><Bar n={n} total={539} max={0.05} /></div>)}
      <p>横轴上限 5%。大厂按 15 家科技公司名称匹配，独角兽按
        <a href="https://www.hurun.net/zh-CN/Info/Detail?num=E9GMNPY37G4Q">胡润 2026 年榜单</a>匹配。两类可重叠，匿名雇主可能漏记。</p>
      <details><summary>样本来源与大厂名单</summary>
        <p>按可见雇主和标题合并。大厂包括华为、腾讯、阿里、百度、京东、美团、字节跳动、小米、网易、快手、滴滴、蚂蚁集团、拼多多、携程和小红书。</p>
        <div className="jm-links">
          <a href="https://www.zhipin.com/zhaopin/6e413e75bf17b95d0nB72N20Fg~~/">BOSS 直聘</a>
          <a href="https://www.zhaopin.com/zhaopin/6c931c987c6d4587aa04afa94b41ff7a/">智联招聘</a>
          <a href="https://www.liepin.com/s/86b7e17bb967477bcb31dd1d863be637/">猎聘</a>
          <a href="https://www.iguopin.com/job/detail?id=225031704685838947">国聘</a>
          <a href="https://jobs.apple.com/en-us/search?location=china-CHNC&amp;page=12">苹果中国</a>
        </div>
      </details>
    </section>
  </div>;
}

type Props = { board?: Board; error: boolean; busy: boolean; refresh: () => void; open: (id: string) => void };

export default function JobMarket({ board, error, busy, refresh, open }: Props) {
  const [view, setView] = useState('国内外对比');
  const [role, select] = useState('AI Agent');
  const [limit, setLimit] = useState(4);
  const history = view === '中文历史库';
  const groups = history ? [archive] : [domestic, overseas];
  const labels = history ? ['中文历史集'] : ['国内', '海外'];
  const max = Math.ceil(10 * Math.max(...groups.flatMap(g => g.roles.map(r => r.count / g.total)))) / 10;
  const now = Date.now();
  const related = board?.jobs.filter(j => currentListing(j, now) && !rankReason(j, now) &&
    (j.roles.includes(role) || (role === '3D' && /三维|3d|\bunity(?! catalog)|unreal|webgl|虚幻引擎/i.test(
      [j.title, j.focus, ...j.skills].join(' '))))) || [];
  return <div className="jm-market">
    <div className="jm-heading">
      <h1>统计对比</h1>
      <Segmented value={view} onChange={setView} options={['国内外对比', '中文历史库', '企业类型']} />
    </div>
    {view === '企业类型' ? <Companies /> : <>
      <div className="jm-grid">
        <section>
          <h2>{history ? '中文岗位描述中的开发方向' : '国内外开发岗方向占比'}</h2>
          <p>{history
            ? '2025 年公开的 ' + number(archive.scanned) + ' 条跨行业记录，去重并筛出 ' + number(archive.total) + ' 条开发岗。无可靠地点和在招日期。'
            : data.date + ' 官网快照 · 国内 ' + Object.keys(domestic.sources).length + ' 家企业，海外 ' + Object.keys(overseas.sources).length + ' 家企业。样本偏科技公司，不能外推全市场。'}</p>
          <div className="jm-legend">
            {groups.map((g, i) => <b key={i}>{labels[i]} {number(g.total)} 条</b>)}
            <span>占比 / 岗位数</span>
          </div>
          {groups[0].roles.map((r, index) =>
            <button className="jm-row" key={r.name} aria-pressed={role === r.name}
              onClick={() => { select(r.name); setLimit(4); }}>
              <b>{r.name}</b>
              <span>{groups.map((g, i) =>
                <Bar key={i} n={g.roles[index].count} total={g.total} max={max} second={i === 1} />)}</span>
            </button>)}
          <p>横轴 0–{Math.round(max * 100)}%。按标题、职责和技能联合识别，方向可重叠。未匹配六类的开发岗仍计入分母。</p>
        </section>
        <section aria-live="polite">
          <h2>{role} · 职责与技能</h2>
          <p>{descriptions[role]}</p>
          {groups.map((g, i) => {
            const match = g.roles.find(r => r.name === role)!;
            return <div className="jm-evidence" key={i}>
              <b>{labels[i]} · {number(match.count)} 条</b>
              <p>其中 {number(match.count - match.named)} 条标题没写明方向，正文提供了判断依据。</p>
              <div className="jm-skills">{Object.entries(match.skills).map(([skill, count]) =>
                <span key={skill}>{skill} <b>{number(count)}</b></span>)}</div>
            </div>;
          })}
          <p>数字为该方向正文提到技能的岗位数，含加分项。</p>
        </section>
      </div>
      <section>
        <div className="jm-heading">
          <h2>近期官网岗位 · {role}</h2>
          <Button onClick={refresh} loading={busy || board?.refreshing}>更新官网岗位</Button>
        </div>
        <p>来自「找岗位」中已核验的官网记录。更新岗位不会改变上方统计快照。</p>
        {error && <p role="alert">官网更新失败，请稍后重试。</p>}
        {!board && !error ? <Spin /> : related.length ? <>
          {related.slice(0, limit).map(j => <button className="jm-job" key={j.id} onClick={() => open(j.id)}>
            <b>{j.title}</b><span>{j.company} · {j.city}</span><RightOutlined />
          </button>)}
          {related.length > limit && <Button type="link" onClick={() => setLimit(limit + 10)}>再看 {Math.min(10, related.length - limit)} 条</Button>}
        </> : !error && <p>暂无通过核验的相关岗位。可以切换方向或更新官网岗位。</p>}
      </section>
      <section><details>
        <summary>数据来源与分类方法</summary>
        <p>先筛软件、算法等技术标题和正文编程证据，再按职责、技能组合和方向词匹配。过滤官网重复介绍，按雇主、标题与正文去重。筛选会遗漏泛称岗位，也可能把协作要求计入方向。</p>
        {groups.map((g, i) => <p key={i}>{labels[i]}读取 {number(g.scanned)} 条，保留 {number(g.unique)} 条不同的非空描述，开发岗 {number(g.total)} 条，其中 {number(g.covered)} 条命中至少一个方向。</p>)}
        {history ? <a href="https://huggingface.co/datasets/wangzihaogithub/job-educational-parser-dataset-08-0-0805">中文学历要求训练集 · 三个原始分区</a> : <>
          <p>另据 <a href="https://jobs.codemind.site/career-insights/market">CodeMind 全球统计</a>，2026-12-30 在招软件岗 108,483 条，其中后端 19,235 条、全栈 13,311 条、前端 2,784 条。该平台含中国，分类方式不同，未合并。</p>
          <p>国内取官网列表中指定内地城市和有职责要求的记录。海外取 Greenhouse 公开列表，排除地点缺失和明示中国等地点，按公司内部编号合并。跨地区职位可能误分。以下数字为各公司入样开发岗。</p>
          <div className="jm-links">{Object.entries({...domestic.sources, ...overseas.sources}).map(([name, n]) =>
            <a key={name} href={employers[name] || 'https://boards-api.greenhouse.io/v1/boards/' + name + '/jobs?content=true'}>{name} {n}</a>)}</div>
        </>}
      </details></section>
    </>}
  </div>;
}
