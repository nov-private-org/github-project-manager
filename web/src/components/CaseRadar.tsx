import { useEffect, useState } from 'react';
import { Alert, Button, Card, Collapse, Empty, Input, Space, Tag, Typography, Modal } from 'antd';
import { v2Req } from '../v2';

type Source = { id: string; label: string; url: string; role: string; access: string; observed_at: string };
type Proof={seller:string;listing_key:string;variant:string;excerpt:string;locator:string};
type Claim = { subject: string; metric: string; value: number | null; currency: string | null; comparator: string; period: string; source_level: string; verified: string; source_id: string; note: string; evidence?:Proof };
type Market = {listing_status:string;listing_source_id:string|null;listing_note:string;listing_proof?:Proof|null;benchmark_excerpt?:string|null;benchmark_locator?:string|null;ai_excerpt?:string|null;ai_locator?:string|null;min_units_per_window:number|null;benchmark_source_id:string|null;benchmark_note:string;sales_windows:{claim_index:number;start:string;end:string}[];ai_risk:string;ai_rationale:string;ai_source_ids:string[];checks:Record<string,boolean>;eligible:boolean;evaluated_at:string};
type ResearchCase = { id: string; title: string; topic: string; use: string; reason: string; next_check: string; sources: Source[]; claims: Claim[]; market?: Market; created_at?: string; latest_observation_at?:string; observation_count?:number };
type Plan = { topic: string; queries: string[]; prompt: string };
type Listing = { items: ResearchCase[]; next_offset: number | null };
const useName: Record<string,string> = { pilot: '小试', explain: '科普', pass: '不跟' };
const roleName: Record<string,string> = { origin: '原始出处', corroboration: '交叉佐证', context: '背景' };
const accessName: Record<string,string> = { readable: '可读', indexed: '仅索引', unavailable: '不可读' };
const levelName: Record<string,string> = {self_report:'自报',platform:'平台数据',official:'官方声明',audited:'审计',interview:'采访',public_media:'媒体'};
const metricName: Record<string,string> = {arr:'年化经常性收入',mrr:'月经常性收入',pledged:'筹资额',annual_revenue:'年营收',profit:'利润',personal_income:'个人收入',contract_value:'合同额',funding:'融资额',unclear:'口径不明',revenue:'营收',sales:'销售额',gmv:'GMV',active_users:'活跃用户',downloads:'下载量',orders:'订单量',sales_units:'销量件数'};
const checkLabels:Record<string,string>={recent_on_sale:'近期在售',comparable_sales:'至少两期可比证据',high_sales:'超过类目基准',stable_sales:'销量稳定',low_ai_risk:'AI低替代风险（判断）'};
const riskLabels:Record<string,string>={low:'低',medium:'中',high:'高',unknown:'未知'};
const safeLink = (url:string) => { try { const parsed = new URL(url); return parsed.protocol === 'https:' && !parsed.username && !parsed.password ? parsed.href : undefined; } catch { return undefined; } };
const messageOf = (e:unknown) => e instanceof Error ? e.message : '请求失败';

export default function CaseRadar() {
  const [topic,setTopic]=useState('实体商品 / 服务 / 数字产品 / 智能设备');
  const [plan,setPlan]=useState<Plan>();
  const [rows,setRows]=useState<ResearchCase[]>([]);
  const [next,setNext]=useState<number|null>(null);
  const [json,setJson]=useState('');
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [busy,setBusy]=useState(false);
  const [history,setHistory]=useState<{original:ResearchCase;items:ResearchCase[];next_offset:number|null}|null>(null);
  const load = async (offset=0) => {
    const result=await v2Req<Listing>('/api/v2/research/cases?limit=50&offset='+offset,{cache:true});
    setRows(old=>offset?[...old,...result.items.filter(c=>!old.some(x=>x.id===c.id))]:result.items);setNext(result.next_offset);
  };
  const makePlan=async()=>{const p=await v2Req<Plan>('/api/v2/research/plan?topic='+encodeURIComponent(topic.trim()));setPlan(p)};
  useEffect(()=>{void load().catch(e=>setError(messageOf(e)))},[]);
  async function run(fn:()=>Promise<void>){setError('');setNotice('');setBusy(true);try{await fn()}catch(e){setError(messageOf(e))}finally{setBusy(false)}}
  const exportCase=(c:ResearchCase)=>{
    const {created_at: _created_at,latest_observation_at: _latest,observation_count: _count,...payload}=c;
    const u=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:'application/json'}));
    const a=document.createElement('a');a.href=u;a.download=c.id+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);
  };
  return <section id="case-radar">
    <h2>创业案例雷达 <Tag color="blue">公开来源 · 不自动扣额度</Tag></h2>
    <Typography.Paragraph>抖音、B站、小红书、闲鱼、淘宝，以及 X/Twitter、Product Hunt、Indie Hackers、Reddit、HN、IdeaBrowser、1dea.io、StartupIdeasDB、BigIdeasDB、Trend Seeker、TrustMRR 与公开销量榜 → 反查原帖/官方产品与独立支付来源，核实近期在售、两期真实销量与类目基准 → AI替代风险 → 48 小时验证。热度、累计销量、MRR、宣传收入不能代替连续实际订单；不限数字产品、实物或服务。</Typography.Paragraph>
    <Space.Compact style={{width:'100%',maxWidth:650}}>
      <Input value={topic} maxLength={160} aria-label="调研赛道" onChange={e=>{setTopic(e.target.value);setPlan(undefined)}} placeholder="赛道，例如宠物 SaaS / 视频转写"/>
      <Button type="primary" loading={busy} disabled={!topic.trim()} onClick={()=>void run(makePlan)}>生成调研任务</Button>
    </Space.Compact>
    {plan&&<Card size="small" style={{marginTop:12}} title="公开检索词与 Agent 执行约束" extra={<Button size="small" onClick={()=>void run(async()=>{await navigator.clipboard.writeText(plan.prompt);setNotice('已复制调研指令，交给有公开检索能力的 Agent。')})}>复制 Agent 指令</Button>}>
      <Space wrap>{plan.queries.map(q=><a key={q} href={'https://www.google.com/search?q='+encodeURIComponent(q)} target="_blank" rel="noreferrer">{q}</a>)}</Space>
      <details style={{marginTop:12,marginBottom:0}}><summary>查看完整执行指令与 JSON 样式</summary><Input.TextArea readOnly value={plan.prompt} autoSize={{minRows:5,maxRows:12}} aria-label="Agent 调研指令"/></details>
    </Card>}
    <Typography.Paragraph type="secondary" style={{marginTop:16}}>Agent 可通过已授权 Bearer API 回写；也可在此粘贴 JSON。系统保存来源和事实口径，不替代人工核验，不会直接建任务或批准任务。</Typography.Paragraph>
    <Input.TextArea value={json} onChange={e=>setJson(e.target.value)} rows={4} aria-label="调研案例 JSON" placeholder="粘贴案例 JSON 对象、数组或 {&quot;cases&quot;: [...]}"/>
    <Space wrap style={{margin:'10px 0'}}>
      <Button loading={busy} disabled={!json.trim()} onClick={()=>void run(async()=>{let body:unknown;try{body=JSON.parse(json)}catch{throw Error('JSON 格式不正确')};const r=await v2Req<{inserted:number;observations:number;duplicates:number}>('/api/v2/research/cases',{method:'POST',body});setNotice('新增 '+r.inserted+' 条，追加证据 '+r.observations+' 条，重复 '+r.duplicates+' 条（未覆盖）。');await load();setJson('')})}>导入案例</Button>
      <Button loading={busy} onClick={()=>void run(()=>load())}>刷新案例</Button>
      <Tag>已加载 {rows.length} 条</Tag>
    </Space>
    {error&&<Alert showIcon type="error" message={error}/>}
    {notice&&<Alert showIcon type="success" message={notice}/>}
    {!rows.length?<Empty description="尚未归档；先发现案例再提交证据"/>:<Collapse items={rows.map(c=>({key:c.id,label:<Space wrap><b>{c.title}</b><Tag color={c.use==='pilot'?'green':'default'}>{c.use==='pilot'&&!c.market?.eligible?'历史小试 · 待复核':useName[c.use]||c.use}</Tag><Tag>{c.topic}</Tag><Tag>{c.observation_count||1} 次证据记录</Tag></Space>,children:<div style={{overflowWrap:'anywhere'}}>
      <p>{c.reason}</p><p><b>下一步：</b>{c.next_check}</p>
      <h4>出处与核验状态</h4>{c.sources.map(s=><p key={s.id}><Tag>{roleName[s.role]}</Tag><Tag>{accessName[s.access]}</Tag><a href={safeLink(s.url)} target="_blank" rel="noreferrer">{s.label}</a>　<small>{s.observed_at}</small></p>)}
      <h4>数字口径（自报不等于已证实）</h4>{c.claims.map((m,i)=><Card key={i} size="small" style={{marginBottom:8}}><Space wrap><b>{m.subject} · {metricName[m.metric]||m.metric}</b><Tag color={m.verified==='verified'?'green':'orange'}>{m.verified==='verified'?'来源已标注 · 可复核':'待核验'}</Tag><Tag>{levelName[m.source_level]||m.source_level}</Tag></Space><p>{m.value===null?'未知':(m.comparator==='gt'?'> ':m.comparator==='approx'?'约 ':'')+m.value.toLocaleString()+' '+(m.currency||'')} · {m.period}</p><small>{m.note} · {c.sources.find(s=>s.id===m.source_id)?.label}</small>{m.evidence&&<p><small>{m.evidence.excerpt} · 定位：{m.evidence.locator}</small></p>}</Card>)}
      {c.market&&<Card title="在售与长期机会筛选" size="small" style={{marginBottom:8}}>
        <Space wrap>{Object.entries(c.market.checks).map(([k,v])=><Tag color={v?'green':'orange'} key={k}>{v?'✓':'待核'} {checkLabels[k]||k}</Tag>)}</Space>
        <p><b>{c.market.eligible?'资料满足筛选门槛，可复核小试':'证据不足，不作已验证机会'}</b> · {c.market.evaluated_at}</p>
        <p>在售依据：{c.market.listing_note} · {c.sources.find(s=>s.id===c.market?.listing_source_id)?.label||'未知'}</p>{c.market.listing_proof&&<p>卖家/SKU：{c.market.listing_proof.seller} / {c.market.listing_proof.listing_key} / {c.market.listing_proof.variant}<br/><small>{c.market.listing_proof.excerpt} · {c.market.listing_proof.locator}</small></p>}
        <p>类目基准：{c.market.min_units_per_window??'未知'} / 期 · {c.market.benchmark_note}</p>
        {c.market.sales_windows.map(w=><p key={w.claim_index}>{w.start}至{w.end} · {c.claims[w.claim_index]?.value??'未知'} · {c.sources.find(s=>s.id===c.claims[w.claim_index]?.source_id)?.label}</p>)}
        <p>AI替代风险：{riskLabels[c.market.ai_risk]}（6–12个月判断，非销量保证） · {c.market.ai_rationale}</p>
      </Card>}
      <Space wrap><Button onClick={()=>exportCase(c)}>下载当前案例 JSON</Button><Button loading={busy} onClick={()=>void run(async()=>{setHistory(await v2Req('/api/v2/research/cases/'+encodeURIComponent(c.id)+'/observations?limit=50&offset=0'))})}>证据历史</Button></Space>
    </div>}))}/>}
    {next!==null&&<Button loading={busy} style={{marginTop:12}} onClick={()=>void run(()=>load(next))}>加载更多</Button>}
    <Modal title="证据历史（原记录未覆盖）" open={!!history} onCancel={()=>setHistory(null)} footer={null} width={760}>
      {history&&[...history.items,history.original].map((c,i)=><Card key={i} size="small" title={c.created_at||'原记录'} style={{marginBottom:8}} extra={<Button size="small" onClick={()=>exportCase(c)}>下载 JSON</Button>}>
        <p>{c.title} · {useName[c.use]||c.use}</p>{c.sources.map(s=><p key={s.id}><a href={safeLink(s.url)} target="_blank" rel="noreferrer">{s.label}</a> · {s.observed_at}</p>)}
        {c.claims.map((m,j)=><p key={j}>{metricName[m.metric]||m.metric}：{m.value??'未知'} {m.currency||''} · {m.period}</p>)}
      </Card>)}
      {history?.next_offset!=null&&<Button loading={busy} onClick={()=>void run(async()=>{const next=await v2Req<NonNullable<typeof history>>('/api/v2/research/cases/'+encodeURIComponent(history.original.id)+'/observations?limit=50&offset='+history.next_offset);setHistory({...next,items:[...history.items,...next.items]})})}>加载较早记录</Button>}
    </Modal>
  </section>;
}
