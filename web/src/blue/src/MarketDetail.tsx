import {useState} from 'react';
import {Button,Drawer} from 'antd';
import {markets,proof,terms,asOf,type Country,type Offer} from './northAmerica';
import {countries,defaults,effort,firstLabel,limits,money,monthlyWork,number,priceLabel,promo,
  type MarketRow,type Projection,type Traffic} from './inbound';
import landing from '../launch/resume.html?raw';

const Source=({name,url}:{name:string;url:string})=><a href={url} target="_blank" rel="noreferrer">{name}</a>;
const clips={
  us:new URL('../launch/first-line-en.mp4',import.meta.url).href,
  ca:new URL('../launch/first-line-en.mp4',import.meta.url).href,
  cn:new URL('../launch/first-line-zh.mp4',import.meta.url).href
};

function Method(){
  return <>
    <h3>按视频带来自助付款排序</h3>
    <p>只算用户看演示、进官网、独立试用后购买 30 天使用权。不派人私聊、找熟人、约演示、人工代做。不算续费、广告投放、免费额度或现有粉丝。</p>
    <p>先把需要另一方参与、关键功能缺失的组合放后。其余先看当地证据，依次为持续高增长且有同用途付款、同用途付款、相邻功能或整套购买、只有旁证或未查实。商店地区和自述不能证实持卡地址、最终结算或本品成交。</p>
    <p>同层按首 90 天每小时所得降序。扣掉运行费、交易费和退款准备，再除以准备、上线、剪片、维护和售后工时。与每小时 ¥{terms.hourCny} 比较，低于它就没赚回时间。三地对比取每款排序条件最好的地区，列内 # 是当地名次，金额是当地时薪。每地单独起步，不能相加。</p>
    <section>
      <h3>从播放到付款</h3>
      <p>默认每月 1,000 名官网新访客，5% 用自己材料试，试用者中 10% 付款。0.5% 是统一假设。ChartMogul 调查 200 款软件，统计注册后六个月内的付费，不能当作视频转化实测。点击率只用来反推需要多少播放，实际从到站人数算起。</p>
      <p>上线前每天可用 3.6 小时。准备、网站与支付配置 {effort.launch} 小时和首条视频占用天数向上取整。首单按付款概率达到一半时的访客数折成天，加上准备及考虑时间。假设访客独立均匀到达。尚未真实收款，没流量或无法开通收款时可能始终零单。</p>
      <p>月收入上限取当前流量能转化的整单量和 120 小时售后产能中较小的一项，再乘试价。90 天扣掉上线和考虑时间，再按整单算。回本月访客指在剩余销售天数中，覆盖全部 90 天现金、退款准备和工时所需的月均新访客，不是播放数。</p>
    </section>
    <section>
      <h3>哪些成本计入了</h3>
      <p>每月 {effort.clips} 条短片，每条剪辑及发布 {effort.hoursPerClip} 小时，维护 {effort.upkeep} 小时。复用设备和静态页面，大陆按 1% 通道费试算，美加参考 Paddle 每笔 5% 加 US$0.50，另留 3% 退款准备。现金成本不含人工及准备金。</p>
      <p>报价和工时为情景输入。US$1 统一折 ¥{terms.usdCny} 或 CA${terms.usdCad}，加元报价向下取整。额外域名、税费、平台审核等待、付费模型和真实退款尚未计量。支付资格、最低收费和提现需单独核实。</p>
      <div className="b20-sources">
        <Source name="转化调查" url="https://chartmogul.com/reports/saas-conversion-report/"/>
        <Source name="海外费率" url="https://www.paddle.com/pricing"/>
        <Source name="提现条件" url="https://www.paddle.com/help/manage/get-paid/when-and-how-do-i-get-paid"/>
      </div>
    </section>
    <section>
      <h3>投入条件</h3>
      <p>同一国家、细分用途和渠道的付费人数、订单或实收，近一年至少两段可比记录，同比或半年增幅至少 30%，最近一段继续增长。还要有人从零复现自助首单，并在两期覆盖全部工时和现金。首月少卖几天带来的增长不算。</p>
      <small>截至 {asOf}，没有一组通过全部条件。所有金额都是情景值。点产品可看原链接、替代品和宣发样例。</small>
    </section>
  </>
}

const fields={visits:'官网月新访客',trial:'访客试用率 %',paid:'试用后付款率 %',click:'播放到站率 %'};
function Assumptions({traffic,apply}:Pick<Props,'traffic'|'apply'>){
  const [values,set]=useState<Traffic>(traffic);
  const [plays,setPlays]=useState<number|null>(null);
  const rate=values.trial*values.paid/100;
  const visitors=plays===null?values.visits:Math.floor(plays*values.click/100);
  const fromViews=()=>setPlays(plays??10000);
  return <form className="na-settings" onSubmit={e=>{e.preventDefault();if(visitors<=limits.visits)apply({...values,visits:visitors})}}>
    <h3>每个市场用同一批假设</h3>
    <p>只算去重后进官网的人。调整月访客，就能对比流量小的时候哪个更划算。</p>
    <div className="na-tabs">
      <button type="button" aria-pressed={plays===null} onClick={()=>setPlays(null)}>按官网访客</button>
      <button type="button" aria-pressed={plays!==null} onClick={fromViews}>按视频播放量</button>
    </div>
    {plays===null?<div className="na-presets">
      {([0,300,1000,3000,10000]).map(n=><button key={n} type="button" aria-pressed={values.visits===n}
        onClick={()=>set({...values,visits:n})}>{number(n)} 人</button>)}
    </div>:<label>每月总播放量
      <input type="number" min="0" max="100000000" step="1" value={plays} required
        onFocus={e=>e.target.select()} onChange={e=>setPlays(Number(e.target.value))}/></label>}
    {(Object.keys(fields) as (keyof Traffic)[]).map(k=>k==='visits'&&plays!==null?null:<label key={k}>{fields[k]}
      <input type="number" min="0" max={limits[k]} step={k==='visits'?1:0.01} value={values[k]} required
        onFocus={e=>e.target.select()} onChange={e=>set({...values,[k]:Number(e.target.value)})}/></label>)}
    <p className="na-outcome">{number(visitors)} 人到站 → 约 {number(visitors*values.trial/100)} 人试用 → 约 {number(visitors*rate/100)} 人付款</p>
    {visitors>limits.visits?<p role="alert">官网月访客超过 100 万，请调低输入。</p>:plays===null?<p>{values.click>0?'若都来自视频，约需 '+number(Math.ceil(visitors*100/values.click))+' 次播放。':'到站率为零，视频带不来访客。'}按官网访客试算时，到站率仅用于反推播放量。</p>:<p>播放量乘到站率，向下取整后应用为官网月新访客。重复观看和重复进站不计新客。这里只是假设。</p>}
    <div className="b20-actions"><Button type="primary" disabled={visitors>limits.visits} htmlType="submit">应用到三地</Button>
      <Button onClick={()=>{set(defaults);setPlays(null)}}>恢复默认值</Button></div>
  </form>
}

function Regions({row,country,choose}:{row:MarketRow;country:Country;choose:(c:Country)=>void}){
  return <section>
    <h3>同一款产品在三地</h3>
    <table className="na-costs" aria-label="同条件三地试价">
      <thead><tr><th>地区</th><th>试价</th><th>首单</th><th>月访客回本</th><th>90 天盈亏</th></tr></thead>
      <tbody>{countries.map(c=>{
        const f=row[c];
        return <tr key={c} className={c===country?'na-current':''}>
          <td><button onClick={()=>choose(c)}>{markets[c]}</button></td><td>{priceLabel(f)}</td>
          <td>{firstLabel(f.first)}</td><td>{number(f.threshold)}</td><td>{money(f.result90)}</td>
        </tr>
      })}</tbody>
    </table>
    <small>点地区换算。试价为当地货币，盈亏折人民币，已扣工时。月访客按 90 天内回本反推。</small>
  </section>
}

function EntryNotes({country}:{country:Country}){
  return country==='cn'?<p>国内先核实账号能否使用站内试用或平台允许的入口。<Source name="小红书导流规则" url="https://school.xiaohongshu.com/rule/detail/1944"/> 对引导站外交易有限制，不能默认挂官网就有到站。</p>
    :<p>用英文实录，入口放在频道主页。<Source name="YouTube 官方说明" url="https://support.google.com/youtube/answer/13748639?hl=en"/> 指出 Shorts 描述和评论里的网址不可点。美国、加拿大分别看去重到站。</p>
}

function Pitch({r,country}:{r:Offer;country:Country}){
  const [copied,copy]=useState('');
  const lines=promo(r,country);
  return <section>
    <h3>短视频文案</h3>
    <div className="na-pitch" lang={country==='cn'?'zh-CN':'en'}>
      <b>{lines[0]}</b><p>{lines[1]}</p><p>{lines[2]}</p>
    </div>
    <Button onClick={async()=>{
      try{await navigator.clipboard.writeText(lines.join('\n'));copy('已复制')}
      catch{copy('可选中上方文案手动复制')}
    }}>{copied||'复制口播稿'}</Button>
    <EntryNotes country={country}/>
    <small>内部草稿。先用虚构材料录实操，确认交付和入口可用后再发。</small>
  </section>
}

function Sample({row,country}:{row:MarketRow;country:Country}){
  function launch(download:boolean){
    const html=landing.replace('data-market="us"','data-market="'+country+'"');
    const url=URL.createObjectURL(new Blob([html],{type:'text/html;charset=utf-8'}));
    const link=document.createElement('a');
    link.href=url;
    if(download)link.download='first-line-'+country+'.html';
    else{link.target='_blank';link.rel='noopener noreferrer'}
    link.click();
    window.setTimeout(()=>URL.revokeObjectURL(url),60000);
  }
  return <>
    <h3>先验证观众能否自己用完</h3>
    <p>同一段经历，切换数据分析和客户成功两个岗位。用自己的脱敏原句和关键词重排、复制，全程不需要有人接待。</p>
    <div className="b20-actions">
      <Button type="primary" onClick={()=>launch(false)}>打开试用页</Button>
      <Button onClick={()=>launch(true)}>下载官网</Button>
      <Button href={clips[country]} download={'first-line-'+country+'.mp4'}>下载竖屏片</Button>
    </div>
    <p>网页版标明 {priceLabel(row[country])} / 30 天试价，可离线试用。尚未发布、接入收款或统计。请分享下载后的文件，预览链接是临时的。</p>
    <video className="na-movie" key={clips[country]} src={clips[country]} aria-label="简历工坊演示" controls playsInline preload="metadata"/>
    <Pitch key={country} r={row.offer} country={country}/>
    <section><h3>何时停</h3>
      <p>先看用户是否换上自己的材料。点示例不算真实试用，询价不算成交。默认假设下，首 59 名独立访客零真实试用就停这个版本。开通收款后，首 29 名完整试过且过了考虑期的用户零实付，就停这个报价。</p>
      <small>这是控制预算的观察线，不足以判定整个市场。改了假设需重新设线。</small>
    </section>
    <div className="b20-actions"><Button href="#/app/resume">打开简历工坊</Button></div>
  </>
}

function Account({r,f,traffic}:{r:Offer;f:Projection;traffic:Traffic}){
  const labor=f.hours90*terms.hourCny;
  return <section>
    <h3>90 天算下来<strong>{money(f.result90,2)}</strong></h3>
    <p>每月 {number(traffic.visits)} 人到站，{traffic.trial}% 独立试用，其中 {traffic.paid}% 付款。首发用 {f.daysToLaunch} 天，考虑 {r.decision} 天，剩 {f.liveDays} 天可出约 {f.orders90} 单。</p>
    <p>准备和上线 {f.prep} 小时，每月视频与维护 {monthlyWork} 小时，售后每单 {r.support} 分钟。总计 {+f.hours90.toFixed(1)} 小时，折 {money(labor)}。扣现金与退款准备后留 {money(f.net90,2)}，每小时 {money(f.hourly,2)}。</p>
    <p>{Number.isFinite(f.threshold)?'90 天要卖 '+number(f.needed)+' 单才回本，平均每月需要 '+number(f.threshold)+' 名新访客。':'当前条件下无法在 90 天回本。'}
      {Number.isFinite(f.views)&&'按播放到站率 '+traffic.click+'%，相当于每月 '+number(f.views)+' 次播放。'}</p>
    <h3>上线后每月</h3>
    <p>当前流量上限 {f.orders} 单，毛收入 {money(f.income)}，现金支出 {money(f.cash,2)}。扣退款准备、固定维护、视频和售后人工后剩 {money(f.monthlyNet,2)}，未分摊首发工时。</p>
    <p>零单现金 {money(f.fixed,2)}，10 单现金 {money(f.fixed+10*f.cashPer,2)}。若每月用满 {terms.monthlyHours} 小时且一直有人买，按售后时间推得理论上限 {number(f.maxOrders)} 单、{money(f.maxOrders*f.price)}。目前没有对应流量证明。</p>
  </section>
}

type Props={type:string;original?:string;row?:MarketRow;country:Country;traffic:Traffic;close:()=>void;
  sample:(country:Country)=>void;apply:(t:Traffic)=>void;name?:string};
export default function MarketDetail({type,row,country:initial,traffic,name,close,sample,original,apply}:Props){
  const [country,choose]=useState(initial);
  const r=row?.offer,f=row?.[country],cn=country==='cn',demo=type==='sample';
  const title=type==='method'?'怎么排性价比':type==='assumptions'?'调整视频获客假设':name+(demo?' · 宣发样例':' · '+markets[country]);
  return <Drawer open onClose={close} size="min(560px,100vw)" title={title}>
    <div className="b20-detail na-detail">
      {type==='method'?<Method/>:type==='assumptions'?<Assumptions traffic={traffic} apply={apply}/>:row&&r&&f&&<>
        <div className="na-tabs" role="group" aria-label="详情地区">{countries.map(c=><button key={c}
          aria-pressed={country===c} onClick={()=>choose(c)}>{markets[c]}</button>)}</div>
        {demo?<Sample row={row} country={country}/>:<>
          <h3>{cn?r.domestic.headline:r.headline}<strong>#{f.rank} · {money(f.hourly,2)}/小时</strong></h3>
          <p>{cn?r.domestic.buyer:r.buyer}</p><p>{r.limit}</p>
          {f.block&&<p className="na-warning">暂缓 · {f.block}</p>}
          <div className="b20-actions">
            <Button type="primary" href={'#/app/'+r.slug}>试用产品</Button>
            {r.slug==='resume'&&<Button onClick={()=>sample(country)}>看官网与视频</Button>}
          </div>
          <Regions row={row} country={country} choose={choose}/>
          {r.slug==='resume'&&<p>同样流量下，大陆准备快。美国有按岗修改的付费自述，且频道主页能放试用入口。先用英文片测到站，美加分开统计。流量和复购没有实测。</p>}
          <section>
            <h3>{markets[country]} · {proof[f.level]}</h3>
            <p>{cn?r.domestic.note:country==='us'?r.usText:r.caText}</p>
            <p><b>增长核查</b>　{cn?r.domestic.growth:r.growth}</p>
            <p><b>要留意</b>　{cn?r.domestic.counter:r.counter}</p>
            <div className="b20-sources">{(cn?r.domestic.sources:r.sources).map(s=><Source {...s} key={s.url}/>)}</div>
          </section>
          <Pitch key={country} r={r} country={country}/>
          <Account r={r} f={f} traffic={traffic}/>
          <details><summary>完整算法与假设</summary><Method/></details>
        </>}
        <section className="b20-sources"><a href={'#/runs?run='+r.slug}>Codex 任务进度</a>{original&&<Source name="看板原任务" url={original}/>}</section>
      </>}
    </div>
  </Drawer>
}
