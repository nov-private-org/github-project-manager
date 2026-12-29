import {useRef,useState} from 'react';
import {App,Button,Input,Modal} from 'antd';
import {PlusOutlined} from '@ant-design/icons';
import {jdUrl,packages} from './listing-feed.mjs';
import {catalog,bySKU,type Item} from './catalog.ts';
import {cents,displayName,today,total,unavailable,yuan} from './compare.ts';
import {validateOffer,type Offer,type Change} from './ledger.mjs';
import {exportCsv,initOffer,parseCsv,uniqueOffers} from './offerIO.ts';

function downloadCsv(rows:Offer[]){
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([exportCsv(rows)],{type:'text/csv;charset=utf-8'}));
  a.download=rows.length?'万能购-报价-'+today()+'.csv':'万能购-商家报价模板.csv';
  document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),15000);
}
type Props={all:Offer[];start?:Item|'new';jdId?:string;save:(change:Change)=>Promise<void>;close:()=>void;search:(s:string)=>void;reload:()=>void};
export default function Quotes({all,start,jdId,save,close,search,reload}:Props){
  const {modal}=App.useApp();
  const [row,setRow]=useState<Offer|undefined>(()=>{
    if(!start)return;
    const o=initOffer(start==='new'?'':start.sku);
    // Do not carry over a masked price, assumed shipping or another region's stock.
    if(jdId&&packages[jdId]?.sku===o.sku){
      o.seller='绿联（UGREEN）京东自营旗舰店';o.url=jdUrl(jdId);
    }
    return o;
  });
  const [money,setMoney]=useState({price:'',shipping:'',discount:''});
  const [batch,setBatch]=useState<Offer[]>(),[note,warn]=useState(''),[busy,wait]=useState(false);
  const [filter,setFilter]=useState('');
  const file=useRef<HTMLInputElement>(null);
  const known=bySKU.get(row?.sku||'');
  const editing=!!row&&all.some(o=>o.id===row.id);
  function edit(o?:Offer){
    setRow(o);setBatch(undefined);warn('');
    setMoney({price:o?.price?String(o.price/100):'',shipping:o&&o.shipping!==null?String(o.shipping/100):'',discount:o?.discount?String(o.discount/100):''});
  }
  function patch(delta:Partial<Offer>){if(row)setRow({...row,...delta});}
  async function submit(change:Change,finish=false) {
    wait(true);warn('');
    try{
      await save(change);
      if(finish){close();return;}
      edit();warn(change.action==='save'?'已存入个人报价库。':'已移除该报价。');
    }catch(e){warn((e as Error).message);}finally{wait(false);}
  }
  function commit(){
    if(!row)return;
    try{
      if(!known&&['硬盘盒','充电器'].includes(row.category.trim()))throw Error('这两个品类请在型号列表里选，避免把不兼容的报价混到一起。');
      const value=validateOffer({...row,price:cents(money.price),shipping:cents(money.shipping),discount:cents(money.discount,0)});
      if(!uniqueOffers(all.filter(o=>o.id!==value.id),[value]).length)throw Error('已有完全相同的报价。');
      void submit({action:'save',items:[value]},!!start);
    }catch(e){warn((e as Error).message);}
  }
  async function upload(f:File){
    warn('');setBatch(undefined);
    try{
      if(f.size>1100000)throw Error('请分成较小的 CSV 文件。');
      const data=uniqueOffers(all,parseCsv(await f.text()));
      if(!data.length)throw Error('这些报价已经导入过了。');
      setBatch(data);
    }catch(e){warn((e as Error).message);}
  }
  const alert=note&&<div className="buy-caution" role="status">{note} {note.includes('刷新')&&<Button onClick={reload}>刷新报价</Button>}</div>;
  return <Modal className="buy-modal" open title={row?editing?'编辑商家报价':'添加商家报价':batch?'确认导入':'我的报价库'} footer={null} onCancel={()=>{if(!busy)close();}} width={585}>
    <div className="buy buy-quotes">
      {row?<form onSubmit={e=>{e.preventDefault();commit();}}>
        <label>商品型号<select value={row.sku} disabled={busy} onChange={e=>{
          const p=bySKU.get(e.target.value);
          if(jdId&&!editing){edit(initOffer(e.target.value));return}
          patch({sku:e.target.value,category:p?.category||'',name:p?.name||''});
        }}>
          <option value="">其他商品 · 自填品类与完整型号</option>
          {['硬盘盒','充电器'].map(c=><optgroup key={c} label={c}>
            {catalog.filter(p=>p.category===c).map(p=><option key={p.sku} value={p.sku}>{p.name}</option>)}
          </optgroup>)}
        </select></label>
        {!known?<><label>品类<Input value={row.category} maxLength={28} placeholder="例如无线耳机" onChange={e=>patch({category:e.target.value})}/></label>
          <label>商品和完整规格<Input value={row.name} maxLength={90} placeholder="品牌、型号、容量及套装内容" onChange={e=>patch({name:e.target.value})}/></label></>:
          <p className="buy-small">{known.detail}</p>}
        <label>商家或购买渠道<Input value={row.seller} maxLength={60} placeholder="填写店铺名称" onChange={e=>patch({seller:e.target.value})}/></label>
        <div className="buy-form-grid">
          {(['price','shipping','discount'] as const).map((k,i)=><label key={k}>{['标价（元）','运费（元）','已确认优惠（元）'][i]}
            <Input inputMode="decimal" maxLength={11} value={money[k]} placeholder={['必填','包邮填 0','不重复减'][i]} onChange={e=>setMoney({...money,[k]:e.target.value})}/></label>)}
          <label>库存<select value={row.stock} onChange={e=>patch({stock:e.target.value as Offer['stock']})}>
            <option value="unknown">待核实</option><option value="in">有货</option><option value="out">缺货</option></select></label>
          <label>报价日期<input type="date" max={today()} value={row.observed} onChange={e=>patch({observed:e.target.value})}/></label>
          <label>有效至（选填）<input type="date" min={row.observed} value={row.until} onChange={e=>patch({until:e.target.value})}/></label>
        </div>
        <label>待满足条件（选填）<Input value={row.condition} maxLength={90} onChange={e=>patch({condition:e.target.value})} placeholder="例如新客专享、还没领券"/></label>
        <label>商品链接（选填）<Input inputMode="url" value={row.url} maxLength={1024} onChange={e=>patch({url:e.target.value})} placeholder="https://"/></label>
        <p className="buy-small">只有有货、运费明确且没有待满足条件的报价才会参与排名。没写有效期的报价当天有效。历史记录请用新增报价保留。</p>
        {alert}<div className="buy-actions"><Button htmlType="submit" type="primary" loading={busy}>保存报价</Button>
          <Button disabled={busy} onClick={()=>start?close():edit()}>返回</Button></div>
      </form>:batch?<><p>将新增 {batch.length} 条，已跳过完全重复的报价。导入不会自动打开商品链接。</p>
        <div className="buy-preview">{batch.map(o=><p key={o.id}>{o.name} · {o.seller} · {yuan(total(o))}{o.shipping===null?' + 未知运费':''} · {o.observed}</p>)}</div>
        {alert}<div className="buy-actions"><Button type="primary" loading={busy} onClick={()=>void submit({action:'save',items:batch})}>确认导入</Button>
          <Button disabled={busy} onClick={()=>edit()}>取消</Button></div></>:<>
        <p className="buy-small">多个厂商可以为同一型号分别报价。仅你能维护这里的记录，不接收公开商家提交。</p>
        <div className="buy-actions">
          <Button type="primary" icon={<PlusOutlined aria-hidden="true"/>} onClick={()=>edit(initOffer())}>添加报价</Button>
          <Button onClick={()=>file.current?.click()}>导入 CSV</Button>
          <Button onClick={()=>downloadCsv([])}>下载模板</Button>
          <Button disabled={!all.length} onClick={()=>downloadCsv(all)}>导出报价</Button>
        </div>
        <input type="file" ref={file} hidden accept=".csv,text/csv" onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void upload(f);}}/>
        <details><summary>如何填写商家报价表</summary>
          <p>用 UTF-8 CSV。品类可自填。硬盘盒和充电器请用目录中的型号，其他商品须逐字填写相同的完整规格才能比同一款。库存填有货、缺货或待核实，日期形如 2026-12-29。价格单位为元。包邮填 0。</p>
          <p>{catalog.map(p=>p.name).join('、')}</p>
        </details>
        {alert}
        {!!all.length&&<Input type="search" aria-label="搜索报价" placeholder="查商家、品类或型号" value={filter} onChange={e=>setFilter(e.target.value)}/>}
        {!all.length&&<p>还没有私人报价。你可以先查公开规格与行情。</p>}
        {[...all].reverse().filter(o=>(o.seller+o.category+o.name).toLowerCase().includes(filter.trim().toLowerCase())).map(o=><div key={o.id} className="buy-entry">
          <div className="buy-between"><b>{displayName(o)}</b><b>{yuan(total(o))}{o.shipping===null?' + 运费':''}</b></div>
          <p>{o.seller} · {o.observed} · {unavailable(o,all)||'可比价'}</p>
          <div className="buy-actions">
            <Button onClick={()=>{close();search(o.sku?o.category+' '+displayName(o):o.category+' '+o.name);}}>查同款</Button>
            <Button onClick={()=>edit(o)}>编辑</Button>
            <Button onClick={()=>edit({...o,id:crypto.randomUUID(),observed:today(),until:''})}>新增一期</Button>
            <Button type="text" disabled={busy} onClick={()=>modal.confirm({title:'移除这条报价？',content:o.seller+' · '+o.name,okText:'移除',cancelText:'保留',onOk:()=>submit({action:'remove',id:o.id})})}>移除</Button>
          </div>
        </div>)}
      </>}
    </div>
  </Modal>;
}
