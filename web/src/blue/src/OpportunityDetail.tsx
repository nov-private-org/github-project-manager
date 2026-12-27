import {useState} from 'react';
import {Button, Drawer} from 'antd';
import {blank,checkActual,maxHours,metrics,today,yuan,type Projection,type Actual} from './opportunity';

type InputKey=Exclude<keyof Actual,'peakBill'>;
type Save=(a:Actual)=>string;
type Entry=Projection&{name:string;idx:number;link:string};
function Account({current,save}:{current?:Actual;save:Save}){
  const [value,set]=useState(current||blank);
  const [error,warn]=useState('');
  const change=(key:InputKey,s:string)=>{set({...value,[key]:s,peakBill:key==='month'?false:value.peakBill});warn('')};
  function field(k:InputKey,label:string,type='text'){
    return <label>{label}<input type={type} value={value[k]} inputMode={type==='text'?'decimal':undefined}
      max={type==='month'?today().slice(0,7):type==='date'?today():undefined}
      onChange={e=>change(k,e.target.value)}/></label>
  }
  function submit(a:Actual){
    const err=checkActual(a)||save({...a,peakBill:!!a.month&&!!a.peakBill});
    if(!err)set(a);
    warn(err);
  }
  return <details className="b20-actual">
    <summary>{current?'修改首款或月账':'记录实际首款或月账'}</summary>
    <form onSubmit={e=>{e.preventDefault();submit(value)}}>
      <p>两组可单独填。只记已到账且扣除退款后仍有余额的客户订单。金额单位为元。</p>
      <div className="b20-fields">
        {field('started','开工日','date')}{field('paid','首次到账日','date')}
        {field('amount','首单净收款')}
        <label>成交类型<select value={value.kind} onChange={e=>change('kind',e.target.value)}><option>软件</option><option>人工</option></select></label>
      </div>
      <div className="b20-fields">
        {field('month','账单月份','month')}{field('server','服务器')}{field('api','API')}{field('other','其他现金支出')}
      </div>
      {value.month&&<label><input type="checkbox" checked={!!value.peakBill}
        onChange={e=>set({...value,peakBill:e.target.checked})}/> 这份账单能代表峰值月成本，用于排名</label>}
      <p>本机保存一笔首款与一个月的账单。填写新月份会替换旧月份，免费填 0。</p>
      {error&&<p role="alert">{error}</p>}
      <div className="b20-actions"><Button type="primary" htmlType="submit">保存实账</Button>
        {current&&<Button type="text" onClick={()=>{if(window.confirm('清除本产品的首款和账单记录，恢复估算？'))submit(blank)}}>清除记录</Button>}</div>
    </form>
  </details>
}
const external={target:'_blank',rel:'noreferrer'};
export default function OpportunityDetail({row:r,current,close,save}:{row:Entry;current?:Actual;close:()=>void;save:Save}){
  const m=r.model,{days,bill,months,cost,efficiency,surplus,comparable}=metrics(r,current);
  return <Drawer open onClose={close} size="min(510px,100vw)" title={r.name+' · '+r.offer}
    footer={<div className="b20-actions"><Button type="primary" href={'#/app/'+r.slug}>试用产品</Button>
      <Button href={'#/runs?target='+r.slug}>给这个会话派任务</Button>
      <a href={r.link} {...external}>原任务</a></div>}>
    <div className="b20-detail">
      <div className="b20-formula">
        <h3>综合性价比 <strong>{surplus>0?efficiency.toFixed(1):'未覆盖成本'}</strong></h3>
        <p>{surplus>0?'（'+yuan(r.income)+' − '+yuan(cost)+'）÷ '+months+' 个月':'月收入上限未超过成本，排在有结余的项目之后。'}</p>
        <small>只用于比较项目。按开工到首笔软件回款计时，实收每 30 天算一个月，不足一个月按一个月。未扣个人工时和一次性投入。</small>
        {bill!==undefined&&!comparable&&<small>这份实付账单未标为峰值月，排名仍用峰值预算。</small>}
      </div>
      <h3>{r.market} · {r.strength}</h3>
      <p>{r.signal}</p>
      <p>{r.risk}</p>
      <div className="b20-sources">{r.sources.map(s=><a key={s.url} {...external} href={s.url}>{s.name} ↗</a>)}</div>
      <small>2026-12-27 查证。地区按同类应用、机构或商店选取，尚未核实自己的买家分布。</small>
      <section>
       <h3>单月收入上限 <strong>{yuan(r.income)}</strong></h3>
       <p>按首年乐观情景，第 {r.month} 个月达到 {r.units} {m.churn?'位付费用户':'单'} × {yuan(m.price)}。这是未扣成本的流水，实际可能为零。</p>
       <details><summary>查看销量和工时假设</summary>
         <p>从第 {m.early} 个月开始，每月新增 {m.high} 单。{m.churn?'按月订阅，每月流失 '+m.churn+'%，上月留存和当月新增合计后向下取整。':'一次性购买，不累计上月订单。'}</p>
         <p>每月按 1 人 {maxHours} 小时，预留 {m.hours} 小时开发和获客，每单服务 {Math.round(m.service*60*10)/10} 分钟，最多承接 {r.capacity} 单。销量沿用原任务情景，未获真实订单验证。</p>
       </details>
      </section>
      <section>
       <h3>开工到首单回款 <strong>{days===undefined?'预计第 '+m.first+' 个月':(days?days+' 天':'当天')+' · '+current?.kind}</strong></h3>
       {current?.paid&&<p>{current.started} 开工，{current.paid} {current.kind}订单净收 {yuan(Number(current.amount))}。{current.kind==='人工'?'软件首单仍待验证。':''}</p>}
       <p>按常规情景，第 {m.first} 个月首次收款，当月 {m.monthly} 单。乐观到保守为第 {m.early}～{m.late} 个月，也可能始终无人付款。上线、注册和口头意向都不计首单。</p>
      </section>
      <section>
        <h3>每月现金成本 <strong>{bill===undefined?'预计 '+yuan(r.cost):current?.month+' 实付 '+yuan(bill)}</strong></h3>
        {bill!==undefined&&current&&<p>本机账单含服务器 {yuan(Number(current.server))}、API {yuan(Number(current.api))} 及其他支出 {yuan(Number(current.other))}。</p>}
        <p>峰值月预算 {yuan(r.cost)}，含固定支出 {yuan(m.fixed)} 和随订单增加的费用 {yuan(r.variable)}（流水的 {100-m.margin}%）。另留启动金 {yuan(m.startup)}，只算一次。不含自己的工时。</p>
        <details><summary>服务器和 API 要花多少钱</summary>
         <p>用现有电脑运行本地版，新增服务器和 API 支出可为 ¥0。没有分项目云账单，以下价格只作参考，不重复加进上面的预算。</p>
         <p><a href="https://cloud.tencent.com/document/product/1207/73452" {...external}>腾讯云轻量服务器</a> 中国内地入门档 ¥35/月。共享部署需分摊。</p>
         {['transcript','speech','minutes'].includes(r.slug)?
           <p><a href="https://help.aliyun.com/zh/model-studio/model-pricing" {...external}>阿里云 Paraformer</a> 北京录音文件识别按 ¥0.00008/秒，100 计费小时约 ¥28.80。</p>:
           <p>若加文本生成，<a href="https://help.aliyun.com/zh/model-studio/qwen-plus" {...external}>Qwen-Plus</a> 北京非思考短文本档每百万输入、输出分别按 ¥0.80、¥2。每单输入 1 万、输出 2 千 token，100 单约 ¥1.20。</p>}
         <p>示例未计免费额度和重试。获客、存储、支付等费用需按实际账单核对。</p>
        </details>
      </section>
      <Account current={current} save={save}/>
    </div>
  </Drawer>
}
