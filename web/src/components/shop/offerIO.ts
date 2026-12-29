import {catalog,bySKU} from './catalog.ts';
import {cents,today} from './compare.ts';
import {validateOffer,type Offer,type Ledger,type Change} from './ledger.mjs';

export const headers=['品类','商品型号及规格','商家','标价','运费','已确认优惠','库存','报价日期','有效至','待满足条件','商品链接'];
const status={in:'有货',out:'缺货',unknown:'待核实'};
const blank=(sku=''):Offer=>({id:crypto.randomUUID(),sku,category:'',name:'',seller:'',price:0,shipping:null,
  discount:0,stock:'unknown',observed:today(),until:'',condition:'',url:''});
export function initOffer(sku=''){
  const p=bySKU.get(sku);
  return {...blank(sku),category:p?.category||'',name:p?.name||''};
}
export function exportCsv(offers:Offer[]) {
  function cell(value:string){
    const text=/^[=+\-@\t\r]/.test(value)?"'"+value:value;
    return '"'+text.replaceAll('"','""')+'"';
  }
  const lines=[headers,...offers.map(o=>[o.category,o.name,o.seller,(o.price/100).toFixed(2),o.shipping===null?'':(o.shipping/100).toFixed(2),
    (o.discount/100).toFixed(2),status[o.stock],o.observed,o.until,o.condition,o.url])];
  return '\ufeff'+lines.map(r=>r.map(cell).join(',')).join('\r\n');
}
export function parseCsv(raw:string):Offer[]{
  if(raw.length>650000)throw Error('请分批导入，每批不超过 200 条。');
  const str=raw.replace(/^\ufeff/,'').trim();
  const sep=str.split(/\r?\n/)[0].includes('\t')?'\t':',';
  const records:string[][]=[];let row:string[]=[],field='',quoted=false;
  for(let i=0;i<str.length;i++){
    const c=str[i];
    if(c==='"'){
      if(quoted&&str[i+1]==='"'){field+='"';i++;}else quoted=!quoted;
    }else if(!quoted&&c===sep){row.push(field.trim());field='';}
    else if(!quoted&&c==='\n'){records.push([...row,field.trim()]);row=[];field='';}
    else field+=c;
  }
  if(quoted)throw Error('引号未闭合。');
  records.push([...row,field.trim()]);
  if(records.shift()?.join('|')!==headers.join('|'))throw Error('表头不匹配，请下载模板后填写。');
  if(!records.length||records.length>200)throw Error('每次请导入 1 到 200 条报价。');
  return records.map((r,i)=>{
    try{
      if(r.length!==headers.length)throw Error('列数不一致。');
      const [category,name,seller,price,shipping,discount,stock,observed,until,condition,url]=r;
      const item=catalog.find(p=>[p.name,p.sku].some(s=>s.toLowerCase()===name.toLowerCase()));
      if(item&&item.category!==category)throw Error('品类和型号不一致。');
      if(!item&&['硬盘盒','充电器'].includes(category))throw Error('请用目录里的完整型号名，避免错配规格。其他商品可用自定义品类。');
      if(!['有货','缺货','待核实',''].includes(stock))throw Error('库存请填有货、缺货或待核实。');
      if(!observed)throw Error('请填写报价日期。');
      return validateOffer({...initOffer(item?.sku),category,name:item?.name||name,seller,price:cents(price),
        shipping:shipping==='包邮'?0:cents(shipping),discount:cents(discount,0),stock:stock==='有货'?'in':stock==='缺货'?'out':'unknown',observed,until,condition,url});
    }catch(e){throw Error('第 '+(i+2)+' 行，'+(e as Error).message);}
  });
}
export function uniqueOffers(current:Offer[],next:Offer[]) {
  const key=(o:Offer)=>JSON.stringify([o.category,o.name,o.seller,o.price,o.shipping,o.discount,o.stock,o.observed,o.until,o.condition,o.url]);
  const seen=new Set(current.map(key));
  return next.filter(o=>{const s=key(o);if(seen.has(s))return false;seen.add(s);return true;});
}
export async function ledgerApi(input?:Change&{version:number},signal?:AbortSignal):Promise<Ledger>{
  const response=await fetch('/api/shop/offers',{method:input?'POST':'GET',signal,cache:'no-store',
    headers:{'x-repo-board':'1','Content-Type':'application/json'},body:input?JSON.stringify(input):undefined});
  const data=await response.json().catch(()=>null);
  if(!response.ok||!Array.isArray(data?.offers)||!Number.isSafeInteger(data.version))throw Error(data?.error||'暂时无法读取商家报价。');
  return data;
}
