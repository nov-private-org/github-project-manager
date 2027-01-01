'use strict';
// The only persisted request data is usage metadata. Keys stay in a host-local
// 0600 file outside the shared blob store (fs.promises is not patched by dbstore).
const fs=require('node:fs/promises');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const qa=require('./vt-qa-protocol');
const vendors={
  deepseek:'https://api.deepseek.com/v1',openai:'https://api.openai.com/v1',
  zhipu:'https://open.bigmodel.cn/api/paas/v4',siliconflow:'https://api.siliconflow.cn/v1',
  modelscope:'https://api-inference.modelscope.cn/v1',qianfan:'https://qianfan.baidubce.com/v2'
};
const day=()=>new Date(Date.now()+28800000).toISOString().slice(0,10);
const check=(ok,msg)=>{if(!ok)throw Object.assign(Error(msg),{status:400});};
const missing=()=>({paid:[],counts:{},log:[],cool:{},doubao:false});
function retryUntil(value,at=Date.now()){
  const t=/^\d+$/.test(value)?at+Number(value)*1000:Date.parse(value);
  return Number.isFinite(t)&&t>at?t:at+60000;
}
function create(ctx){
  const file=path.join(ctx.home,'model-routes.private.json');
  let tail=Promise.resolve();
  function serial(job){
    const result=tail.then(job);
    tail=result.catch(()=>{});
    return result;
  }
  async function load({preservePaidCounters=false}={}){
    let state;
    try{state=JSON.parse(await fs.readFile(file,'utf8'));}
    catch(e){if(e.code!=='ENOENT')throw e;state={};}
    for(const name of ['gpm','vt']){
      const c=state[name] ||= missing();
      if(!preservePaidCounters&&c.day!==day()){c.day=day();c.counts={};}
    }
    return state;
  }
  async function save(state){
    const temp=file+'.'+randomUUID();
    await fs.mkdir(ctx.home,{recursive:true,mode:0o700});
    await fs.writeFile(temp,JSON.stringify(state),{flag:'wx',mode:0o600});
    await fs.rename(temp,file);
  }
  function admin(app,b){
    check(['gpm','vt'].includes(app),'无效项目');
    return serial(async()=>{
      const state=await load(),c=state[app];
      if(b){
        if(b.action==='add'){
          check(Object.hasOwn(vendors,b.vendor)&&typeof b.model==='string'&&/^[\w./:-]{1,128}$/.test(b.model),'请选择供应商并填写模型 ID');
          check(typeof b.key==='string'&&/^[!-~]{6,2048}$/.test(b.key),'密钥格式不正确');
          check(Number.isSafeInteger(b.limit)&&b.limit>0&&b.limit<=1000000,'请填写每日付费请求上限');
          check(c.paid.length<12,'最多设置 12 条线路');
          c.paid.push({id:randomUUID(),vendor:b.vendor,key:b.key,model:b.model,enabled:true,limit:b.limit});
        }else if(b.action==='doubao'){
          check(typeof b.enabled==='boolean'&&(!b.enabled||ctx.hasCli()),'本机未检测到豆包 CLI');
          c.doubao=b.enabled;
        }else{
          const i=c.paid.findIndex(p=>p.id===b.id);
          check(i>=0,'线路不存在');
          if(b.action==='remove')c.paid.splice(i,1);
          else if(b.action==='toggle'&&typeof b.enabled==='boolean')c.paid[i].enabled=b.enabled;
          else if(b.action==='up'&&i>0)[c.paid[i-1],c.paid[i]]=[c.paid[i],c.paid[i-1]];
          else check(false,'未知操作');
        }
        await save(state);
      }
      return {app,vendors:Object.keys(vendors),doubao:c.doubao,installed:ctx.hasCli(),
        paid:c.paid.map(({id,vendor,model,limit,enabled})=>({id,vendor,model,limit,enabled,used:c.counts[id]||0,until:c.cool[id]})),
        log:c.log.slice(-30).reverse(),cool:state.gpm.cool,day:c.day};
    });
  }
  function route(app,messages,opts={}){
    check(['gpm','vt'].includes(app),'无效项目');
    if(opts.boundedQA){check(app==='vt','无效项目');qa.checkOptions(messages,opts);}
    return serial(async()=>{
      if(opts.boundedQA)opts.signal?.throwIfAborted();
      const state=await load({preservePaidCounters:opts.boundedQA===true}),c=state[app],shared=state.gpm;
      const note=(model,status,usage,kind='magpie',until)=>{
        c.log.push({request:opts.inboxRequest,purpose:opts.boundedQA?'qa':opts.purpose,
          at:Date.now(),device:process.platform==='darwin'?'mac':'cloud',kind,model,status,until,input:usage?.input,output:usage?.output,total:usage?.total,credits:usage?.credits});
        c.log=c.log.slice(-300);
        if(until&&kind!=='paid')shared.cool[model]=until;
      };
      const controls={cool:shared.cool,note};
      try{
        try{return await ctx.free(messages,{...opts,controls});}
        catch(e){
          // Only verified route exhaustion permits escalation. Never charge on
          // malformed replies, unconfirmed accounting, permission or transport errors.
          if(!e.exhausted||opts.probeGroup||opts.freeOnly||opts.boundedQA)throw e;
        }
        if(c.doubao&&ctx.hasCli()&&!(shared.cool.doubao>Date.now())){
          try{
            const result=await ctx.cli(messages,opts);
            note('doubao',200,result.usage,'doubao');
            return result;
          }catch(e){
            note('doubao',e.upstream||0,null,'doubao',e.upstream===429?retryUntil(e.retryAfter):undefined);
            if(e.upstream!==429)throw Error('豆包 CLI 请求失败');
          }
        }
        for(const p of c.paid){
          if(!p.enabled||c.cool[p.id]>Date.now()||(c.counts[p.id]||0)>=p.limit)continue;
          c.counts[p.id]=(c.counts[p.id]||0)+1;
          await save(state);
          let usage;
          try{
            const text=await ctx.chat({baseUrl:vendors[p.vendor],apiKey:p.key},p.model,messages,{
              maxTokens:opts.maxTokens,temperature:opts.temperature,timeout:90000,
              account:d=>{usage={input:d.usage?.prompt_tokens,output:d.usage?.completion_tokens,total:d.usage?.total_tokens};}
            });
            note(p.vendor+'/'+p.model,200,usage,'paid');
            return {provider:p.vendor,model:p.model,group:'paid/'+app,usage,text};
          }catch(e){
            if(e.upstream===429)c.cool[p.id]=retryUntil(e.retryAfter);
            note(p.vendor+'/'+p.model,e.upstream||0,null,'paid',c.cool[p.id]);
            if(e.upstream!==429)throw Error('付费渠道调用失败，未重复请求');
          }
        }
        throw Object.assign(Error('没有可用线路，请检查额度、限流和后台配置'),{status:429});
      }finally{await save(state);}
    });
  }
  const cliHistory=async()=>require('./usage-forecast').cliEvents(await load());
  const qaAvailability=async()=>{
    if(!ctx.qaAvailability)return {available:false,reason:'LEDGER_UNAVAILABLE'};
    const state=await load({preservePaidCounters:true});
    return ctx.qaAvailability(state.gpm.cool);
  };
  return {admin,route,cliHistory,qaAvailability,readHistory:()=>load({preservePaidCounters:true})};
}
module.exports={create,retryUntil};

// VT and the dashboard run under the same Unix account. No network listener
// and no owner session or API key are ever passed to the public service.
async function listenVT(home,route,{qaTimeoutMs=120000,qaAvailability}={}){
  const http=require('node:http');
  const dir=path.join(home,'private-router');
  await fs.mkdir(dir,{recursive:true,mode:0o700});
  const file=path.join(dir,'vt.sock');
  await fs.rm(file,{force:true});
  const server=http.createServer(async(req,res)=>{
    const end=(status,text='')=>{
      res.writeHead(status,{'Content-Type':'application/json'});
      res.end(JSON.stringify({text}));
    };
    if(req.method==='GET'&&req.url==='/qa-capabilities'){
      let timer,availability={available:false,reason:'LEDGER_UNAVAILABLE'};
      try{
        if(qaAvailability)availability=await Promise.race([qaAvailability(),
          new Promise(resolve=>{timer=setTimeout(()=>resolve(availability),10000);timer.unref();})]);
      }catch{}finally{clearTimeout(timer);}
      const reason=typeof availability?.reason==='string'&&/^[A-Z_]{1,40}$/.test(availability.reason)?
        availability.reason:'LEDGER_UNAVAILABLE';
      const available=availability?.available===true&&availability.reason===null;
      res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});
      return res.end(JSON.stringify({...qa.capabilities(),available,reason:available?null:reason}));
    }
    if(req.method==='POST'&&req.url==='/qa'){
      let dispatched=false;
      const abort=new AbortController(), deadline=AbortSignal.timeout(qaTimeoutMs);
      const signal=AbortSignal.any([abort.signal,deadline]);
      res.once('close',()=>{if(!res.writableEnded)abort.abort();});
      const reply=(status,body)=>{
        if(res.destroyed||res.writableEnded)return;
        res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});
        res.end(JSON.stringify(body));
      };
      let listener;
      const stopBody=()=>{if(!req.complete)req.destroy();};
      signal.addEventListener('abort',stopBody,{once:true});
      try{
        if(String(req.headers['content-type']||'').split(';')[0].trim().toLowerCase()!=='application/json')
          throw qa.fail('INVALID_REQUEST');
        if(Number(req.headers['content-length'])>qa.maxBodyBytes){
          res.setHeader('Connection','close');
          req.resume();
          throw qa.fail('INVALID_REQUEST',413);
        }
        const chunks=[];let size=0;
        for await(const chunk of req.iterator({destroyOnReturn:false})){
          if((size+=chunk.length)>qa.maxBodyBytes){
            res.setHeader('Connection','close');
            req.resume();
            throw qa.fail('INVALID_REQUEST',413);
          }
          chunks.push(chunk);
        }
        signal.removeEventListener('abort',stopBody);
        const {system,prompt,max_tokens}=qa.parseRequest(Buffer.concat(chunks));
        signal.throwIfAborted();
        const timeout=new Promise((_,reject)=>{
          listener=()=>reject(qa.fail('UPSTREAM_TIMEOUT',504));
          if(signal.aborted)listener();else signal.addEventListener('abort',listener,{once:true});
        });
        const result=await Promise.race([route('vt',[{role:'system',content:system},{role:'user',content:prompt}],{
          boundedQA:true,freeOnly:true,external429:true,maxTokens:max_tokens,temperature:0.2,
          signal,onDispatch:()=>{dispatched=true;}
        }),timeout]);
        if(!dispatched)throw qa.fail('INVALID_RESPONSE',503);
        return reply(200,qa.verifiedResult(result,max_tokens));
      }catch(e){
        const timeout=signal.aborted||e.name==='TimeoutError'||e.name==='AbortError'||e.qaCode==='UPSTREAM_TIMEOUT';
        const code=timeout?'UPSTREAM_TIMEOUT':e.qaCode||(!dispatched?'FREE_UNAVAILABLE':'UPSTREAM_FAILED');
        const status=timeout?504:code==='INVALID_REQUEST'?(e.status===413?413:400):
          (e.status===429||e.upstream===429||e.exhausted?429:503);
        return reply(status,{protocol:qa.protocol,error:code,dispatched});
      }finally{signal.removeEventListener('abort',stopBody);if(listener)signal.removeEventListener('abort',listener);}
    }
    try{
      if(req.method!=='POST'||req.url!=='/summary')return end(404);
      const chunks=[];let size=0;
      for await(const chunk of req){
        if((size+=chunk.length)>1024*1024)return end(413);
        chunks.push(chunk);
      }
      const {system,prompt}=JSON.parse(Buffer.concat(chunks).toString());
      if(typeof system!=='string'||typeof prompt!=='string'||!prompt.trim())return end(400);
      const result=await route('vt',[{role:'system',content:system},{role:'user',content:prompt}],{purpose:'vtText',maxTokens:8192,temperature:0.2,external429:true,signal:AbortSignal.timeout(240000)});
      end(200,result.text);
    }catch(e){end(e.status===429?429:503);}
  });
  await new Promise((ok,fail)=>server.once('error',fail).listen(file,ok));
  await fs.chmod(file,0o600);
  return server;
}
module.exports.listenVT=listenVT;

// SSH callers can request a single audited free draft, never set routing options.
module.exports.freeText=async function freeText(route,prompt){
  check(typeof prompt==='string'&&prompt.trim()&&Buffer.byteLength(prompt)<=32768,'请输入短文本');
  const r=await route('gpm',[{role:'user',content:prompt}],{
    purpose:'text',external429:true,freeOnly:true,auditFree:true,maxTokens:4096,temperature:0.1
  });
  return {model:r.model,group:r.group,text:r.text,usage:r.usage,finish:r.finish,
    before:r.before.balance,after:r.after.balance};
};
