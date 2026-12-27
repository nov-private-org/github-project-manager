import { useState, useEffect, useRef, type FormEvent } from 'react';
import { ChevronRight, Download, FileUp, Plus, X, Trash2, Pencil, Save } from '../icons';
import { origins, states, restore, overview, totals, validateTrial, trialCSV, serialize, type Trial } from './trialModel';
import regions from './regions.json';
import './research.css';
import './trials.css';

const key='bol:trials:v1';
const codes=regions.map(r=>r.code);
const names=Object.fromEntries(regions.map(r=>[r.code,r.country+' · '+r.title]));
const country=Object.fromEntries(regions.map(r=>[r.code,r.country]));
const yuan=(c:number)=>(c<0?'−':'')+'¥'+(Math.abs(c)/100).toLocaleString('zh-CN',{maximumFractionDigits:2});
const today=()=>{const d=new Date();return new Date(+d-d.getTimezoneOffset()*60000).toISOString().slice(0,10)};
const duration=(n:number)=>Math.floor(n/60)+' 小时 '+n%60+' 分';
const blank=(region:string,records:Trial[]):Trial=>{
 const used=new Set(records.map(t=>t.account));
 let n=1;
 while(used.has('B'+String(n).padStart(4,'0')))n++;
 return {region:region||'CN',date:today(),account:'B'+String(n).padStart(4,'0'),id:crypto.randomUUID(),
  source:'熟人转介',stage:'仅沟通',decision:false,verified:false,quote:0,received:0,refund:0,spend:0,external:0,minutes:0,unpaid:0,timeRate:50,peerRate:50}
};
let memory:Trial[]|undefined;
function load(){
 if(memory)return memory;
 try {memory=restore(localStorage.getItem(key)||serialize([]),codes);return memory}
 catch {return []}
}
const fields=[['quote','对外报价 ¥'],['received','实际收款 ¥'],['refund','已退款 ¥'],['spend','获客和杂费 ¥'],['external','外协实付 ¥'],['minutes','本人用时（分）'],['timeRate','本人时薪 ¥'],['unpaid','未付协作（分）'],['peerRate','协作时薪 ¥']] as const;
function Editor({item,save,close,accounts}:{item:Trial;save:(t:Trial)=>void;close:()=>void;accounts:string[]}){
 const d=useRef<HTMLDialogElement>(null);
 const [value,update]=useState(item);
 const [failed,check]=useState(false);
 const problem=validateTrial(value,codes);
 const v=totals(value);
 useEffect(()=>{const el=d.current!;el.showModal();return()=>el.close()},[]);
 function post(e:FormEvent){e.preventDefault();if(problem)return check(true);save(value)}
 return <dialog ref={d} className="br-drawer bt-drawer" onCancel={e=>{e.preventDefault();close()}} aria-label="记录试单">
 <header><h2>记录试单</h2><button aria-label="关闭" onClick={close}><X /></button></header>
 <article>
 <p>只填实际进度和金额。请统一折成人民币，别填客户姓名或联系方式。</p>
 <form onSubmit={post}>
 <label>机会<select value={value.region} onChange={e=>update({...value,region:e.target.value})}>{codes.map(c=><option key={c} value={c}>{names[c]}</option>)}</select></label>
 <div className="bt-pair">
 <label>日期<input type="date" value={value.date} max={today()} required onChange={e=>update({...value,date:e.target.value})}/></label>
 <label>客户代号<input list="bt-clients" maxLength={7} value={value.account} placeholder="B0001" onChange={e=>update({...value,account:e.target.value.trim().toUpperCase()})}/></label>
 <datalist id="bt-clients">{accounts.map(c=><option key={c}>{c}</option>)}</datalist>
 <label>来源<select value={value.source} onChange={e=>update({...value,source:e.target.value as Trial['source']})}>{origins.map(s=><option key={s}>{s}</option>)}</select></label>
 <label>阶段<select value={value.stage} onChange={e=>update({...value,stage:e.target.value as Trial['stage']})}>{states.map(s=><option key={s}>{s}</option>)}</select></label>
 </div>
 <label className="bt-check"><input type="checkbox" checked={value.decision} onChange={e=>update({...value,decision:e.target.checked})}/>已与能决定预算的人沟通</label>
 <div className="bt-pair">{fields.map(([k,t])=><label key={k}>{t}<input type="number" inputMode="decimal" value={value[k]||''} placeholder="0" min="0" max="10000000" step={['unpaid','minutes'].includes(k)?1:.01} onChange={e=>update({...value,[k]:Number(e.target.value),verified:['received','refund'].includes(k)?false:value.verified})}/></label>)}</div>
 <small>把沟通、销售、交付和返工都算上。已付费的外协只记实付，朋友未收费的帮助按协作时薪计成本。</small>
 {value.received>0&&<label className="bt-check"><input type="checkbox" checked={value.verified} onChange={e=>update({...value,verified:e.target.checked})}/>已核对实收与退款凭据</label>}
 {failed&&problem&&<p role="alert" className="br-neg">{problem}</p>}
 <div className="br-note">现金结余 {yuan(v.net)}　计入工时后 {yuan(v.after)}</div>
 <div className="br-buttons"><button className="br-primary" type="submit">确认记录</button><button type="button" onClick={close}>取消</button></div>
 </form></article></dialog>
}

function download(body:string,ext:string){
 const link=document.createElement('a');link.href=URL.createObjectURL(new Blob([body],{type:ext==='csv'?'text/csv;charset=utf-8':'application/json'}));
 link.download='蓝海试单-'+today()+'.'+ext;link.click();setTimeout(()=>URL.revokeObjectURL(link.href),5000);
}

export default function Trials({route}:{route:string}){
 const code=new URLSearchParams(route.split('?')[1]).get('region')||'';
 const [region,filter]=useState(codes.includes(code)?code:'');
 const [records,set]=useState(load);
 const [message,say]=useState('');
 const [editing,edit]=useState<Trial|null>(null);
 const [page,turn]=useState(0);
 const file=useRef<HTMLInputElement>(null);
 const list=records.filter(t=>!region||t.region===region).sort((a,b)=>b.date.localeCompare(a.date));
 const stats=overview(list);
 const pages=Math.ceil(list.length/10);
 const current=Math.min(page,Math.max(pages-1,0));
 const [copy,snapshot]=useState(()=>{try{return localStorage.getItem(key)}catch{return null}});
 const unsaved=serialize(records)!==(copy||serialize([]));
 function update(data:Trial[]){
   memory=data;set(data);say('已更新当前页面。刷新前请按需保存或备份。');turn(0)
 }
 function save(t:Trial){
   if(records.length>=5000&&!records.some(x=>x.id===t.id))return say('已达 5000 条。请导出存档。');
   update([t,...records.filter(x=>x.id!==t.id)]);edit(null);
   if(region&&t.region!==region)filter(t.region);
 }
 function persist(){
   if(!confirm('只在私人设备使用。将以明文保存此刻的全部试单，替换本机旧副本？'))return;
   try{const raw=serialize(records);localStorage.setItem(key,raw);snapshot(raw);say('已在当前浏览器保存全部记录。后续改动需再次保存。')}
   catch{say('写入失败，请下载 JSON 备份。')}
 }
 async function read(f:File){
   try{
    if(f.size>6000000)throw Error('文件不能超过 6 MB。');
    const data=restore(await f.text(),codes);
    if(!confirm('用备份内的 '+data.length+' 条记录替换当前页面？已保存副本不会自动改变。'))return;
    filter('');update(data)
   }catch(e){say((e as Error).message)}
 }
 return <div className="br-page bt-page">
 <div className="bl-title"><h1>试单记录 <span>{list.length}</span></h1><div className="br-buttons"><button className="br-primary" onClick={()=>edit(blank(region,records))}><Plus size={17}/>记一笔</button></div></div>
 <p className="br-intro">同一次试单请持续编辑。复购另记一笔，沿用原客户代号。熟人转介和独立获客分开核算。</p>
 <div className="br-options"><select aria-label="筛选试单" value={region} onChange={e=>{filter(e.target.value);turn(0)}}><option value="">全部机会</option>{codes.map(c=><option key={c} value={c}>{names[c]}</option>)}</select>
 <button onClick={persist}><Save size={16}/>保存到本机</button>
 <button disabled={!records.length} onClick={()=>download(serialize(records),'json')}><Download size={16}/>全部备份</button>
 <button onClick={()=>file.current?.click()}><FileUp size={16}/>恢复</button>
 <input hidden ref={file} type="file" accept=".json" onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void read(f)}}/>
 <button disabled={!list.length} onClick={()=>download(trialCSV(list),'csv')}>导出当前 CSV</button>
 <button disabled={!copy&&!records.length} onClick={()=>{if(!confirm('清空全部试单和本机副本？已下载文件不受影响。'))return;
 try{localStorage.removeItem(key);snapshot(null);update([]);say('已清空。')}catch{say('本机副本无法删除，请检查浏览器设置。')}}}>清空</button></div>
 <p role="status" className="bt-status">{copy?'本机有副本':'默认仅在本页会话保留'}{unsaved?' · 有未保存的改动':''}　{message}</p>
 <dl className="bt-metrics">{[['沟通 / 报价',stats.total+' / '+stats.quoted],['已交付且有回款',stats.finished+' 单'],['独立获客交付',stats.independent+' 单'],['重复付费客户',stats.repeat+' / '+stats.buyers],['现金结余',yuan(stats.net)],['计工时后',yuan(stats.after)]].map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
 {list.length?<><div className="br-scroll"><table><thead><tr>{['日期','地区','客户','来源','阶段','报价','净收款','结余','计工时后','操作'].map(k=><th key={k}>{k}</th>)}</tr></thead>
 <tbody>{list.slice(current*10,current*10+10).map(t=>{const v=totals(t);return <tr key={t.id}><td>{t.date}</td><td>{country[t.region]}</td><td>{t.account}</td><td>{t.source}</td><td>{t.stage}</td><td>{yuan(t.quote)}</td><td>{yuan(v.income)}</td><td>{yuan(v.net)}</td><td className={v.after<0?'br-neg':'br-pos'}>{yuan(v.after)}</td>
 <td><button aria-label={'编辑'+t.account} onClick={()=>edit(t)}><Pencil size={16}/></button><button aria-label={'删除'+t.account} onClick={()=>{if(confirm('删除这条试单？本机副本需另存才会更新。'))update(records.filter(item=>t.id!==item.id))}}><Trash2 size={16}/></button></td></tr>})}</tbody>
 </table></div>
 {pages>1&&<div className="bl-pages"><button disabled={!current} onClick={()=>turn(current-1)}>上页</button>{current+1} / {pages}<button disabled={current+1===pages} onClick={()=>turn(current+1)}>下页</button></div>}
 <h3>获客来源</h3><div className="br-scroll"><table><thead><tr><th>来源</th><th>沟通</th><th>报价</th><th>已交付且有回款</th><th>计工时后</th></tr></thead><tbody>
 {stats.channels.map(c=><tr key={c.source}><td>{c.source}</td><td>{c.contacts}</td><td>{c.quotes}</td><td>{c.paid}</td><td>{yuan(c.after)}</td></tr>)}</tbody></table></div>
 <p className="br-intro">触达预算人 {stats.budget} 次 · 有净回款 {stats.paid} 单 · 本人 {duration(stats.minutes)} · 未付协作 {duration(stats.extra)}。</p></>:
 <div className="bt-empty"><h2>{region?names[region]:'从第一场真实沟通开始'}</h2>
 <p>{regions.find(r=>r.code===region)?.opening||'不必等到成交。先记录谁能决定预算，以及沟通花掉的时间。'}</p>
 <a className="bl-link" href={'#/markets'+(region?'?region='+region:'')}>查看试单提纲 <ChevronRight size={16}/></a></div>}
 <details className="br-rules"><summary>计算口径与隐私</summary>
 <p>以手动记录为准，无支付或客户系统连接。现金结余按回款减退款、获客杂费与外协实付计算，含尚未履约的定金。计入工时后再扣本人和未付款协作的时间价值，未计税费及未填成本。这个数字不等同于会计利润。</p>
 <p>仅已交付且退款后仍有回款的订单计入交付。独立获客只计自主获客和自然咨询。重复付费按同一地区和代号有至少两笔付费交付计算。不同币种应自行按实际入账汇率换成人民币。</p>
 <p>仅保存匿名代号和数值，备份为明文。正在筛选时，保存、恢复、清空均对全部记录生效，只有 CSV 导出遵循筛选。</p></details>
 {editing&&<Editor item={editing} save={save} close={()=>edit(null)} accounts={[...new Set(records.map(t=>t.account))]}/>}
 </div>
}
