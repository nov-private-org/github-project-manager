'use strict';
// The only persisted request data is usage metadata. Keys stay in a host-local
// 0600 file outside the shared blob store (fs.promises is not patched by dbstore).
const fs=require('node:fs/promises');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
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
  async function load(){
    let state;
    try{state=JSON.parse(await fs.readFile(file,'utf8'));}
    catch(e){if(e.code!=='ENOENT')throw e;state={};}
    for(const name of ['gpm','vt']){
      const c=state[name] ||= missing();
      if(c.day!==day()){c.day=day();c.counts={};}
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
    return serial(async()=>{
      const state=await load(),c=state[app],shared=state.gpm;
      const note=(model,status,usage,kind='magpie',until)=>{
        c.log.push({at:Date.now(),kind,model,status,until,input:usage?.input,output:usage?.output,total:usage?.total,credits:usage?.credits});
        c.log=c.log.slice(-300);
        if(until&&kind!=='paid')shared.cool[model]=until;
      };
      const controls={cool:shared.cool,note};
      try{
        try{return await ctx.free(messages,{...opts,controls});}
        catch(e){
          // Only verified route exhaustion permits escalation. Never charge on
          // malformed replies, unconfirmed accounting, permission or transport errors.
          if(!e.exhausted||opts.probeGroup||opts.freeOnly)throw e;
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
  return {admin,route,cliHistory};
}
module.exports={create,retryUntil};

// VT and the dashboard run under the same Unix account. No network listener
// and no owner session or API key are ever passed to the public service.
async function listenVT(home,route){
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
    try{
      if(req.method!=='POST'||req.url!=='/summary')return end(404);
      const chunks=[];let size=0;
      for await(const chunk of req){
        if((size+=chunk.length)>1024*1024)return end(413);
        chunks.push(chunk);
      }
      const {system,prompt}=JSON.parse(Buffer.concat(chunks).toString());
      if(typeof system!=='string'||typeof prompt!=='string'||!prompt.trim())return end(400);
      const result=await route('vt',[{role:'system',content:system},{role:'user',content:prompt}],{maxTokens:8192,temperature:0.2,external429:true,signal:AbortSignal.timeout(240000)});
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
    external429:true,freeOnly:true,auditFree:true,maxTokens:4096,temperature:0.1
  });
  return {model:r.model,group:r.group,text:r.text,usage:r.usage,finish:r.finish,
    before:r.before.balance,after:r.after.balance};
};
