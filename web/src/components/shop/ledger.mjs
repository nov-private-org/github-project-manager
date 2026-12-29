// Shared by the GPM host, the owner-only temporary host and the import preview.
// Values are integer fen. There is no supplier-controlled "verified" flag or ranking.
const invalid=(message,status=400)=>{throw Object.assign(Error(message),{status})};
const single=(value,max,required=false)=>{
  if(typeof value!=='string'||value.length>max||/[\p{Cc}]/u.test(value))invalid('请检查文字长度和换行。');
  const text=value.trim();
  if(required&&!text)invalid('请填完整商品和商家信息。');
  if(/(?:gh[pousr]_|github_pat_|sk-|gpm_live_)[\w-]{9,}|Bearer\s+\S{10,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|(?:api[_ -]?key|(?:access|refresh)?[_ -]?token|password|authorization|clientSecret|密码|密钥)["']?\s*[:=：]\s*\S{4,}/i.test(text))invalid('请移除账号密钥或密码。');
  return text;
};
export function sourceUrl(input){
  const raw=single(input??'',1024);
  if(!raw)return '';
  let url;
  try{url=new URL(raw)}catch{invalid('商品链接须为有效的 HTTPS 地址。')}
  if(!/^https:\/\/[^/]/i.test(raw)||url.protocol!=='https:'||url.username||url.password||!url.hostname.includes('.')||/[\s\\]/.test(raw))invalid('只支持不含账号信息的 HTTPS 商品链接。');
  for(const key of url.searchParams.keys())if(/token|passw|secret|^key$|signatur|cookie|session|auth/i.test(key))invalid('请移除含登录信息的链接参数。');
  return url.href;
}
function amount(value,positive=false){
  if(!Number.isSafeInteger(value)||value<(positive?1:0)||value>100000000)invalid('请核对金额，单项上限为 100 万元。');
  return value;
}
function identifier(value){
  if(typeof value!=='string'||!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value))invalid('报价编号无效。');
  return value.toLowerCase();
}
export function validateOffer(row){
  if(!row||typeof row!=='object'||Array.isArray(row))invalid('报价内容不完整。');
  const id=identifier(row.id),sku=single(row.sku,60);
  if(sku&&!/^[a-z0-9-]+$/.test(sku))invalid('型号编码无效。');
  const category=single(row.category,28,true),name=single(row.name,90,true),seller=single(row.seller,60,true);
  const price=amount(row.price,true),shipping=row.shipping===null?null:amount(row.shipping),discount=amount(row.discount);
  if(discount>=price)invalid('优惠必须小于商品价。');
  if(!['in','out','unknown'].includes(row.stock))invalid('请确认库存状态。');
  const observed=single(row.observed,10,true);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(observed)||!Number.isFinite(Date.parse(observed))||new Date(observed).toISOString().slice(0,10)!==observed||observed>new Date(Date.now()+8*3600e3).toISOString().slice(0,10))invalid('请填写有效的报价日期，不能晚于今天。');
  const until=single(row.until,10);
  if(until&&(!/^\d{4}-\d{2}-\d{2}$/.test(until)||!Number.isFinite(Date.parse(until))||new Date(until).toISOString().slice(0,10)!==until))invalid('有效日期格式为年-月-日。');
  if(until&&until<observed)invalid('截止日期不能早于报价日期。');
  return {id,sku,category,name,seller,price,shipping,discount,stock:row.stock,observed,until,
    condition:single(row.condition??'',90),url:sourceUrl(row.url)};
}
export function applyChange(state,change){
  if(!state||!Number.isSafeInteger(state.version)||!Array.isArray(state.offers))invalid('报价库暂时不能读取。',503);
  if(!change||change.version!==state.version)invalid('另一台设备刚刚更新了报价，请刷新后核对。',409);
  const next=new Map(state.offers.map(o=>[o.id,o]));
  if(change.action==='remove'){
    if(!next.delete(identifier(change.id)))invalid('报价已不存在。',404);
  }else if(change.action==='save'){
    if(!Array.isArray(change.items)||!change.items.length||change.items.length>200)invalid('每次可保存 1 到 200 条报价。');
    const seen=new Set();
    for(const row of change.items){
      const item=validateOffer(row);
      if(seen.has(item.id))invalid('同一批内有重复的报价编号。');
      seen.add(item.id);
      const prev=next.get(item.id);
      if(prev&&change.items.length>1)invalid('批量导入不能覆盖已有报价。');
      next.set(item.id,item);
    }
  }else invalid('不支持此操作。');
  if(next.size>500)invalid('报价库已满，请先整理旧报价。');
  const offers=[...next.values()];
  if(new TextEncoder().encode(JSON.stringify(offers)).length>800000)invalid('报价总量过大，请移除过长的链接。');
  return {version:state.version+1,offers};
}
