import {useState} from 'react';
import {archive,entries,keys,parseArchive,restore,type Row} from './transferModel';
import './transfer.css';

export default function Transfer(){
 const legacy=location.port==='5186';
 const [source,load]=useState<Row[]>([]);
 const [chosen,choose]=useState<string[]>([]);
 const [status,notify]=useState('');
 const [saving,write]=useState(false);
 let local:Row[]=[];
 try{local=entries(localStorage);}catch{return <p>浏览器禁止访问本地存储，当前不能迁移。</p>;}
 const occupied=new Set(local.map(r=>r.key));
 function download(){
   const blob=new Blob([archive(local)],{type:'application/json'});
   const href=URL.createObjectURL(blob);
   const a=document.createElement('a');
   a.href=href;
   a.download='蓝海工作台-浏览器备份-'+new Date().toISOString().slice(0,10)+'.json';
   a.click();setTimeout(()=>URL.revokeObjectURL(href),30000);
 }
 async function read(file?:File){
   if(!file)return;
   write(true);load([]);choose([]);notify('');
   try{
     if(file.size>16*1024*1024)throw Error('文件过大，请确认选择了正确的浏览器备份。');
     const rows=parseArchive(await file.text());
     load(rows);choose(rows.filter(r=>!occupied.has(r.key)).map(r=>r.key));
   }catch(e){notify(e instanceof Error&&!(e instanceof SyntaxError)?e.message:'无法读取备份，未写入数据。');}
   finally{write(false);}
 }
 function accept(){
   try{
     const n=restore(localStorage,source.filter(r=>chosen.includes(r.key)));
     load([]);choose([]);notify('已导入 '+n+' 项。原来的数据保持不变。');
     window.dispatchEvent(new Event('storage'));
   }catch(e){notify(e instanceof Error?e.message:'导入失败');}
 }
 return <article className="bl-section bl-transfer">
   <h1>迁移浏览器数据</h1>
   <p>旧工作台、本机 GPM 和云端 GPM 的浏览器存储相互独立。只迁移你明确保存过的蓝海数据。</p>
   <section><h2>1　从原来的页面导出</h2>
    <p>这里有 {local.length} 项已保存数据。{local.map(v=>keys[v.key]).join('、')}</p>
    <p>备份是明文文件，可能包含简历、客户信息和图片。请妥善保管，只导入自己导出的文件。</p>
    <button type="button" disabled={!local.length} onClick={download}>导出当前备份</button>
    {!legacy&&<a href="http://127.0.0.1:5186/#/transfer" target="_blank" rel="noreferrer">去旧工作台导出 ↗</a>}
   </section>
   <section><h2>2　在要用的页面导入</h2>
    <p>仅在浏览器内读取。先预览选项，确认后导入。已有数据会跳过，不覆盖。</p>
    <input aria-label="选择蓝海备份" type="file" accept="application/json,.json" disabled={saving} onChange={e=>{void read(e.target.files?.[0]);e.target.value='';}}/>
    {source.length>0&&<>
     <div>{source.map(r=><label key={r.key}>
       <input type="checkbox" checked={chosen.includes(r.key)} disabled={occupied.has(r.key)}
         onChange={e=>choose(e.target.checked?[...chosen,r.key]:chosen.filter(k=>k!==r.key))}/>
       {keys[r.key]} {occupied.has(r.key)?'· 已有数据':''}</label>)}</div>
     <button type="button" disabled={!chosen.length} onClick={accept}>导入已选 {chosen.length} 项</button>
     <button type="button" onClick={()=>{load([]);choose([]);}}>取消</button>
    </>}
    {legacy&&<a href="http://127.0.0.1:8935/blue#/transfer" target="_blank" rel="noreferrer">去本机 GPM 导入 ↗</a>}
    <p role="status">{status}</p>
   </section>
 </article>;
}
