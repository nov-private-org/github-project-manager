import {useState} from 'react';
import {Button,Drawer} from 'antd';
import {compareRegions,forecast,markets,proof,terms,asOf,type Market,type Offer} from './northAmerica';
import {facts,roles,previewRole} from './resumeSample';

export const dollar=(n:number,digits=0)=>'US$'+n.toLocaleString('zh-CN',{minimumFractionDigits:digits,maximumFractionDigits:digits});
const yuan=(n:number,digits=0)=>(n<0?'−':'')+'¥'+Math.abs(n).toFixed(digits);
const {hourCny,usdCny,monthlyHours,operations,usdCad}=terms;
const Source=({name,url}:{name:string;url:string})=><a href={url} target="_blank" rel="noreferrer">{name}</a>;

function Method(){
  return <>
    <h3>哪些能直接做</h3>
    <p>先查美国、加拿大有没有人付钱解决同一个问题。近一年至少要有两段可比记录，当地同用途付费人数、订单或收入同比或半年增幅至少 30%，且最近一段仍在增长。换成公司总营收、市场份额或注册量都不能通过。</p>
    <p>还要有新团队能复现的陌生首单，以及扣除各项成本后连续两期有结余。当前只排试单顺序，没有实测订单。</p>
    <section><h3>性价比怎么算</h3>
      <p>先按证据分层。美加都有人为同一用途付钱排最前，然后是两国都买过相关产品、仅一国有付费、没有当地付费证据。切换国家后只看该国。</p>
      <p>同层按前 90 天每小时能留下多少钱降序。先从 3 个月的可用时间扣掉准备和首次等买家决定的时间，再用剩余时间除以每单找客、开通和售后的总耗时，向下取整。扣手续费、退款准备和运行费后再除以 360 小时。尚未扣自己的工时，和 ¥{hourCny}/小时比较。</p>
      <p>按每月 {monthlyHours} 小时、其中 {operations} 小时维护、每月 30 天计算。接触一位符合条件的潜客用 {terms.leadMinutes} 分钟，含寻找、解释和跟进，未成交的时间也算。每单仅算一次 30 天使用权，无续费、广告或转介绍红利。</p>
    </section>
    <section><h3>首单、成本和上限都是情景</h3>
      <p>首单从现在开始准备到第一位独立买家实际支付软件费，含上架准备、找客与决策等待。排除熟人捧场、人工服务、全额退款。没有买家或收款审批未通过，时间可无限延后。支付与平台打款分开。</p>
      <p>月成本统一按 10 单。复用现有页面、设备和本地处理，不依赖限免额度。参照 Paddle 公开费率每单 5% 加 US$0.50，另留 3% 退款准备金。准备金只进收益测算。具体账户、税费、收款资格和最低收费未核，未开通收款。</p>
      <p>若用 Paddle，最低打款门槛是 US$100。首单收款与实际到账日期要分开记。</p>
      <p>按一美元折 ¥{usdCny} 或 CA${usdCad} 做情景换算，加元报价取整向下。美加各半是统一比较假设。月上限指首年准备完后每月都有人买、工时用满的产能，实际收入可能为零。</p>
      <div className="b20-sources">
        <Source name="平台费率" url="https://www.paddle.com/pricing"/>
        <Source name="打款条件" url="https://www.paddle.com/help/manage/get-paid/when-and-how-do-i-get-paid"/>
      </div>
    </section>
    <section><h3>证据读法</h3>
      <p>同用途指付费者提到对应任务，相关付费包括整套软件、机构采购和其他相邻功能。旁证仅有使用、报价、其他地区或无法定位的案例。商店地区和评论标记不能证明持卡地址。美国众议院及加拿大 BC 省议会的数字只代表相应采购样本。</p>
      <small>复核于 {asOf}。可在每行详情看原始出处和反例。原人民币记录独立保留在「更多」中。</small>
    </section>
  </>
}

function Regions({r}:{r:Offer}){
  const m=compareRegions(r);
  if(!r.domestic||!m)return null;
  return <section>
    <h3>国内还是海外</h3>
    <table className="na-costs" aria-label="同条件三地试价">
      <thead><tr><th>买家</th><th>试价</th><th>首单</th><th>每单留下</th></tr></thead>
      <tbody>{([['中国大陆','¥',m.cn],['美国','US$',m.us],['加拿大','CA$',m.ca]] as const).map(([label,sign,p])=>
        <tr key={label}><td>{label}</td><td>{sign}{p.price}</td><td>{p.first} 天</td><td>{yuan(p.net,2)}</td></tr>)}</tbody>
    </table>
    <p>按同一找客量和每小时 ¥{hourCny} 算，美国每单多花 {Math.round(m.us.minutes)} 分钟、加拿大多花 {Math.round(m.ca.minutes)} 分钟，价格优势就用完了。</p>
    <p>{r.domestic.note}</p>
    <small>三地统一用基准获客条件。国内准备 {r.domestic.prep} 小时，假设渠道费 1%。每单已扣渠道费、3% 退款准备及用量费，未扣固定费、税和人工。试价非历史成交价。</small>
  </section>
}

function Sample({r}:{r:Offer}){
  const [index,choose]=useState(0);
  const result=previewRole(index);
  const m=compareRegions(r)!;
  return <>
    <h3>同一份经历，换两个英文岗位</h3>
    <p>样例使用简历工坊的真实排序规则，关键词已人工确认。切换岗位看哪句话移到最前，原文不改。</p>
    <div className="na-tabs">{roles.map((role,i)=><button key={role.name} onClick={()=>choose(i)} aria-pressed={index===i}>{role.name}</button>)}</div>
    <p lang="en">{roles[index].jd}</p>
    <small>原来第一句</small><p lang="en">{facts[0]}</p>
    <small>按岗位重排后</small>
    <ol lang="en">{result.lines.map((s,i)=><li key={s}>{i===0?<b>{s}</b>:s}</li>)}</ol>
    <p>这段经历没写 <b>{result.missing.join('、')}</b>，需本人核实，不能补造。</p>
    <div className="b20-actions"><Button type="primary" href="#/app/resume">打开简历工坊</Button></div>
    <section>
      <h3>先看有没有人愿意用第二次</h3>
      <p>先找近期投了英文数据分析岗、面试少的求职者。请招聘同行介绍，买单的是使用者。只做内部演示时，用上面的虚构材料即可。</p>
      <p>对外测试须另行确认。先限半天、零投放，每个地区按同样时间找 5 个合适的人。每人独立完成第一份，等 7 天看是否主动做第二份。没凑齐就记实际人数，转介绍与自己找到的人分开。</p>
      <p>5 人里至少 2 人主动再用，且有 1 名非熟人实付并保留软件，才值得再试一批。只愿付代写费或没达到条件就停。面试反馈统一看投出后 14 天，时间不够的单列。</p>
    </section>
    <Regions r={r}/>
    <section>
      <h3>试用邀请草稿</h3>
      <p>你最近投了不少英文数据岗，却没收到多少面试邀请吗？试着用一份去掉个人信息的简历和两个岗位，把最相关的真实经历排在前面。用完愿意花 ¥{m.cn.price} 再用 30 天吗？不含代写。</p>
      <p lang="en">Applying for data analyst roles but getting few interviews? Try sorting the same experience for two job posts using a redacted résumé. No invented skills. Would you pay US${m.us.price} or CA${m.ca.price} for 30 days of self-service access?</p>
      <small>内部草稿，未发送、未上线收费。愿意支付的回答单独记录，只有实际软件款才算首单。</small>
    </section>
  </>
}

type Props={type:string;original?:string;r?:Offer;market:Market;stress:1|2;close:()=>void;sample:()=>void;name?:string};
function Details({r,market,stress,sample}:{r:Offer}&Pick<Props,'market'|'stress'|'sample'>){
  const f=forecast(r,market,stress);
  const normal=forecast(r,market);
  const slow=forecast(r,market,2);
  return <>
    <h3>{r.headline}<strong>{r.slug==='resume'?'仅试单':'先搁置'}</strong></h3>
    <p>{r.buyer}</p><p>{r.limit}</p>
    <div className="b20-actions">
      <Button type="primary" href={'#/app/'+r.slug}>试用产品</Button>
      {r.slug==='resume'&&<Button onClick={sample}>看英文样例</Button>}
    </div>
    <section>
      <h3>谁付过钱</h3>
      <p><b>美国 · {proof[r.us]}</b>　{r.usText}</p>
      <p><b>加拿大 · {proof[r.ca]}</b>　{r.caText}</p>
      <h3>增长依据</h3><p>{r.growth}</p>
      <p><b>为什么要谨慎</b>　{r.counter}</p>
      <div className="b20-sources">{r.sources.map(s=><Source {...s} key={s.url}/>)}</div>
    </section>
    <section>
      <h3>{markets[market]}试算 · {stress===2?'获客时间翻倍':'基准'}<strong>{dollar(f.hourly,2)}/小时</strong></h3>
      <p>{r.channel}</p>
      <p>假设 30 天试价 US${r.price} 或 CA${f.cad}。准备 {r.prep} 小时，找 {f.leads} 名合适的人出 1 单，找客 {f.acquire} 分钟，开通、复核和售后 {r.support} 分钟，买家考虑 {r.decision} 天。约第 {f.first} 天有人付款。</p>
      <p>月固定 {dollar(r.fixed)}，每单用量费 {dollar(r.api,2)}。不出单时只付固定成本。10 单时现金支出 {dollar(f.cashTen,2)}，加退款准备合计 {dollar(f.costTen,2)}。</p>
      <p>若每月做满 {f.capacity} 单，月收入上限 {dollar(f.income)}，同规模现金支出 {dollar(f.cashFull)}，扣掉退款准备和 {monthlyHours} 小时人工后余 {yuan(f.balance*usdCny)}。覆盖人工至少需 {f.breakEven} 单，按此转化要接触约 {f.breakEven*f.leads} 名合适买家。</p>
      <p>前 90 天最多 {f.units90} 单，扣现金支出和退款准备，每小时余 {yuan(f.hourly*usdCny,2)}，人工基准为 ¥{hourCny}。找客时间翻倍时，月产能从 {normal.capacity} 单变成 {slow.capacity} 单。</p>
      <small>一个人做满工时的估算，假设有人买，不预测订单。未计所得税，不含平台打款等待。</small>
    </section>
    <Regions r={r}/>
    <details><summary>完整算法与假设</summary><Method/></details>
  </>
}

export default function MarketDetail(props:Props){
  const {type,r,market,stress,name,close,sample,original}=props;
  return <Drawer open onClose={close} size="min(540px,100vw)"
    title={type==='method'?'怎么排性价比':type==='sample'?'简历工坊 · 试单样例':name+' · '+markets[market]}>
    <div className="b20-detail na-detail">
      {type==='method'?<Method/>:r&&<>
        {type==='sample'?<Sample r={r}/>:<Details r={r} market={market} stress={stress} sample={sample}/>}
        <section className="b20-sources"><a href={'#/runs?run='+r.slug}>执行监控</a>{original&&<Source name="看板原任务" url={original}/>}</section>
      </>}
    </div>
  </Drawer>
}
