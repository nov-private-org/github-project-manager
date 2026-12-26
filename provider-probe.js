// Keep provider URLs fixed. Only non-sensitive measurements may leave the server.
const sources=[
  {id:'modelscope',name:'魔搭',unit:'魔粒',base:'https://api-inference.modelscope.cn/v1',
    url:'https://www.modelscope.cn/openapi/v1/magicubes/balance',field:'available_balance'},
  {id:'zhipu',name:'智谱',unit:'元',base:'https://open.bigmodel.cn/api/paas/v4',
    url:'https://open.bigmodel.cn/api/biz/account/query-customer-account-report',field:'availableBalance'},
  {id:'qianfan',name:'百度千帆',base:'https://qianfan.baidubce.com/v2',
    catalog:'https://qianfan.baidubce.com/v2/models',note:'模型接口不返回余额，请到控制台查看额度。',link:'https://console.bce.baidu.com/qianfan/'},
  {id:'siliconflow',name:'硅基流动',note:'平台已停用原余额接口'},
];
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));

async function balance(source,p,fetcher){
  try{
    const r=await fetcher(source.url,{headers:{Authorization:'Bearer '+p.apiKey},redirect:'error',signal:AbortSignal.timeout(6000)});
    if(!r.ok)return null;
    const d=await r.json();
    const value=d?.data?.[source.field];
    if(d?.success!==true||value==null||value===''||!Number.isFinite(Number(value)))return null;
    return Number(value);
  }catch{return null;}
}

async function snapshot(source,p,fetcher=fetch){
  const result={balance:await balance(source,p,fetcher)};
  if(source.id!=='modelscope')return result;
  try{
    const r=await fetcher('https://www.modelscope.cn/openapi/v1/magicubes/transactions?page=1&page_size=50',{
      headers:{Authorization:'Bearer '+p.apiKey},redirect:'error',signal:AbortSignal.timeout(6000)});
    const d=await r.json();
    if(!r.ok||!d.success||!Array.isArray(d.data?.records))return result;
    result.day=new Date(Date.now()+8*3600000).toISOString().slice(0,10);
    const spent=d.data.records.filter(x=>x.gmt_created===result.day&&x.type==='SPEND_CONFIRM'&&x.category_key==='api_inference');
    result.spent=spent.reduce((n,x)=>n+Number(x.total_amount),0);
    result.count=spent.reduce((n,x)=>n+Number(x.count),0);
  }catch{}
  return result;
}
function difference(a,b){
  if(a.day&&a.day===b.day){
    if(b.count-a.count===1&&b.spent>=a.spent)return {delta:Number((b.spent-a.spent).toFixed(8)),basis:'流水'};
    if(b.count!==a.count)return {};
  }
  if(a.balance==null||b.balance==null||a.balance<b.balance)return {};
  return {delta:Number((a.balance-b.balance).toFixed(8)),basis:'余额差'};
}

function createProbe({providers,load,save,fetcher=fetch,wait=sleep,reserve,cooldown}){
  const active=new Set();
  const get=(id)=>providers().find(p=>p.id===id);
  const configured=(source,p)=>p?.enabled&&p.apiKey?.trim()&&source.base&&p.baseUrl?.replace(/\/$/,'')===source.base;
  const free=p=>p.free===true&&Array.isArray(p.freeModels)?p.freeModels.filter(m=>p.models?.includes(m)):[];
  async function list(owner){
    const history=load(owner);
    return Promise.all(sources.map(async s=>{
      const p=get(s.id);
      const row={id:s.id,name:s.name,unit:s.unit,link:s.link,models:[],
        hasKey:!!p?.apiKey?.trim(),enabled:!!p?.enabled};
      if(!row.hasKey||!row.enabled)return row;
      if(!s.url&&!s.catalog)return {...row,note:s.note};
      if(!configured(s,p))return {...row,note:'当前地址与官方接口不符，已跳过查询'};
      if(s.catalog){
        row.note=s.note;
        try{
          const r=await fetcher(s.catalog,{headers:{Authorization:'Bearer '+p.apiKey.trim()},
            redirect:'error',signal:AbortSignal.timeout(6000)});
          if(!r.ok)return {...row,connection:'failed',httpStatus:r.status};
          const data=(await r.json())?.data;
          if(Array.isArray(data))return {...row,connection:'connected',modelCount:data.length};
        }catch{}
        return {...row,connection:'failed'};
      }
      const detail=await snapshot(s,p,fetcher);
      row.balance=detail.balance;
      if(detail.count>0)row.today={count:detail.count,spent:detail.spent};
      row.models=free(p);
      row.last=history[s.id];
      if(!row.models.length)row.note='未指定可用免费模型，只查余额';
      if(row.balance==null)row.note='余额查询未成功';
      return row;
    }));
  }
  async function run(owner,id,model){
    const source=sources.find(s=>s.id===id),p=get(id);
    const fail=message=>{throw Object.assign(Error(message),{status:400});};
    if(!source?.url||!configured(source,p)||!free(p).includes(model))fail('只可测试已启用的免费模型');
    if(active.has(id))fail('该渠道正在测试');
    active.add(id);
    try{
      const initial=await snapshot(source,p,fetcher);
      const before=initial.balance;
      if(before===null)fail('无法确认起始余额，未发送测试题');
      if(await cooldown?.activeUntil(id))fail('免费渠道正在冷却，未发测试题');
      if(reserve&&(!Number.isSafeInteger(p.dailyLimit)||p.dailyLimit<=0||
         !await reserve({[id]:p.dailyLimit},[id,'provider-probe-'+id],id)))fail('共享免费额度不足，未发测试题');
      const start=Date.now();
      const result={model,before,at:start,ok:false};
      try{
        const body={model,messages:[{role:'user',content:'2+2 等于几？只回答一个阿拉伯数字。'}],max_tokens:32,
          ...(id==='zhipu'?{thinking:{type:'disabled'}}:{enable_thinking:false})};
        const r=await fetcher(source.base+'/chat/completions',{method:'POST',redirect:'error',signal:AbortSignal.timeout(20000),
          headers:{Authorization:'Bearer '+p.apiKey,'Content-Type':'application/json'},body:JSON.stringify(body)});
        result.status=r.status;
        if(r.status===429)await cooldown?.mark429(id,r.headers.get('retry-after'));
        const d=await r.json();
        result.ok=r.ok&&d?.choices?.[0]?.message?.content?.trim()==='4';
        if(Number.isFinite(d?.usage?.total_tokens))result.tokens=d.usage.total_tokens;
      }catch{result.ok=false;}
      result.ms=Date.now()-start;
      await wait(1400);
      let final=await snapshot(source,p,fetcher);
      if(final.balance===before&&result.ok&&!difference(initial,final).delta){
        await wait(2500);
        final=await snapshot(source,p,fetcher);
      }
      result.after=final.balance;
      Object.assign(result,difference(initial,final));
      if(result.delta>0&&result.ok&&result.after!=null)
        result.estimate=Math.max(0,Math.floor(result.after/result.delta+1e-9));
      save(owner,{...load(owner),[id]:result});
      return result;
    }finally{active.delete(id);}
  }
  return {list,run,active};
}
module.exports={createProbe,snapshot,difference,sources};
