'use strict';
const {spawn,execFile}=require('node:child_process');
const {promisify,stripVTControlCharacters}=require('node:util');
const path=require('node:path');
const home=require('node:os').homedir();
const budget=require('./pool-budget');
const cli=process.platform==='darwin'?'/Applications/magpie.app/Contents/MacOS/magpie':path.join(home,'.local/bin/magpie');
const baseUrl='http://127.0.0.1:3425/v1';
const check=(ok,message)=>{if(!ok)throw Object.assign(Error(message),{status:400});};
const validId=id=>typeof id==='string'&&/^[a-z0-9][a-z0-9-]{0,62}$/.test(id);
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);

async function catalog(){
  const r=await fetch(baseUrl+'/models',{redirect:'error',signal:AbortSignal.timeout(5000)});
  check(r.ok,'Magpie 目录不可用');
  const {data}=await r.json();
  return data.filter(m=>/^workbuddy-ai\/[a-z0-9._-]+$/i.test(m.id)).map(m=>({
    id:m.id,free:m.free===true&&m.rate===0&&!/-paid$|\/(auto|max-model)$/i.test(m.id)
  }));
}
function loginLink(output){
  for(const raw of stripVTControlCharacters(output).match(/https:\/\/[^\s<>"']+/g)||[]){
    try{
      const u=new URL(raw);
      if(!u.username&&!u.password&&!u.port&&/^(?:[a-z0-9-]+\.)*workbuddy\.ai$/.test(u.hostname)
        &&u.searchParams.has('loginSessionId'))return u.href;
    }catch{}
  }
}
function create(ctx){
  let login='idle',busy=false,calling=false;
  const cooldown=new Map();
  let lastSuccess=null,lastLimit=null;
  const groups=()=>ctx.groups().map(({id,members,routing})=>({id,members,routing}));
  function verifyConnection(){
    const {signedIn,safe}=ctx.connection();
    check(signedIn,'请先登录 WorkBuddy AI');
    check(safe,'无法确认网关配置或已设供应商回退，暂停使用');
  }
  async function startLogin(){
    check(!busy&&!calling,'正在处理请求，请稍后再试');
    check(!['starting','waiting'].includes(login),'已有授权进行中');
    login='starting';
    return new Promise((resolve,reject)=>{
      const child=spawn(cli,['plugin','login','workbuddy-ai','1','--no-open'],{stdio:['ignore','pipe','pipe'],timeout:310000});
      let buf='';
      const timer=setTimeout(()=>{child.kill();finish(false);},20000);
      let closed=false;
      function finish(ok){
        if(closed)return;
        closed=true;
        clearTimeout(timer);
        login=ok?'done':'failed';
        if(!ok)reject(Error('未取得授权链接，请检查 Magpie 的 WorkBuddy AI 插件'));
      }
      child.on('error',()=>finish(false));
      child.on('close',code=>finish(code===0&&login==='waiting'));
      for(const stream of [child.stdout,child.stderr])stream.on('data',part=>{
        if(login!=='starting'||closed)return;
        buf=(buf+part).slice(-16384);
        const url=loginLink(buf.split(/\r?\n/).slice(0,-1).join('\n'));
        if(url){clearTimeout(timer);login='waiting';buf='';resolve({url});}
      });
    });
  }
  async function handle(body){
    if(body?.action==='login')return startLogin();
    if(body?.action==='status')return {login};
    if(!body)return {groups:groups(),models:await ctx.catalog(),policy:ctx.read(),login,lastLimit,lastSuccess,...ctx.connection()};
    check(!busy&&!calling,'正在处理请求，请稍后再试');
    busy=true;
    try{
      if(body.action==='disable'){ctx.write(null);return {ok:true};}
      const {id,members,action}=body;
      check(validId(id),'组 ID 仅支持小写字母、数字和连字符');
      const models=await ctx.catalog();
      const g=groups().find(x=>x.id===id);
      check(Array.isArray(members)&&members.length>0&&members.length<=20&&new Set(members).size===members.length
        &&members.every(id=>models.some(m=>m.id===id&&m.free)),'只允许目录中已核实的免费 WorkBuddy 模型');
      if(action==='enable'){
        verifyConnection();
        check(g&&same(g.members,members),'组已变化，请刷新');
        check(ctx.writer()?.free===true,'免费额度开关未启用');
        ctx.write({id,members,free:true});
      }else{
        check(action==='create'||action==='edit','未知操作');
        check(action==='create'?!g&&id.startsWith('gpm-'):g&&same(g.members,body.previous)
          &&g.members.every(x=>typeof x==='string'&&x.startsWith('workbuddy-ai/')),'组已变化、重名或含其他渠道，请新建 gpm- 开头的组');
        check(ctx.read()?.id!==id,'请先停用此组的蒸馏绑定');
        await ctx.run(['group',action==='create'?'add':'set',id,'models='+members.join(','),...(g?[]:['routing=order'])]);
        check(same(groups().find(x=>x.id===id)?.members,members),'组写入未确认，请刷新');
      }
      return {ok:true};
    }finally{busy=false;}
  }
  async function chat(messages,opts={}){
    let policy=ctx.read();
    if(opts.probeGroup){
      check(!policy,'已有绑定或暂停记录，请按当前配置处理');
      const g=groups().find(g=>g.id===opts.probeGroup);
      check(g?.members?.includes(budget.wbModel),'试跑组缺少 DeepSeek 免费成员');
      policy={free:true,id:g.id,members:g.members};
    }
    if(opts.external429||opts.requireBound)check(policy?.free===true&&policy.id&&!policy.paused,'尚未绑定可用的 Magpie 蒸馏组');
    if(!policy||opts.visionImages?.length){
      check(!opts.requireBound,'自动蒸馏未获免费文字线路授权');
      return ctx.fallback(messages,opts);
    }
    check(!policy.paused,'对账异常，需重新授权');
    check(!busy&&!calling&&!['starting','waiting'].includes(login),'Magpie 忙，请稍后重试');
    calling=true;
    try{
      const {id,members}=policy;
      check(policy.free===true&&members?.length&&same(groups().find(g=>g.id===id)?.members,members),'路由组已变化，请重新授权');
      // Pin the approved members. Sending group/<id> would delegate paid fallback to Magpie.
      for(const model of opts.probeGroup?[budget.wbModel]:members){
        if(cooldown.get(model)>Date.now()||opts.controls?.cool?.[model]>Date.now())continue;
        const models=await ctx.catalog();
        if(!models.some(m=>m.id===model&&m.free))continue;
        const before=await ctx.measure(model);
        if(before.unavailable||before.balance<=before.credits/2)continue;
        if(before.limit!==null&&(budget.gate(before)!=='可用'||before.left-before.limit/2<=
          Buffer.byteLength(JSON.stringify(messages))+(opts.maxTokens||2048)))continue;
        const w=ctx.writer();
        check(w?.free===true,'免费开关关闭');
        const used=ctx.used();
        if(opts.requireBound&&(!Number.isSafeInteger(w.dailyLimit)||w.dailyLimit<=0||!Number.isSafeInteger(used)||used<0))break;
        if(used>=w.dailyLimit)break;
        verifyConnection();
        ctx.bump();
        let text,err,usage,returned,finish;
        const started=Date.now();
        const account=response=>{
          returned=response.model;
          finish=response.choices?.[0]?.finish_reason;
          usage=require('./video-usage').meter(response,model,started);
        };
        try{text=await ctx.chat({baseUrl,apiKey:'magpie'},model,messages,{...opts,account,...require('./video-router').gatewayOptions(model,messages)});}
        catch(e){err=e;}
        let after;
        try{after=await ctx.measure(model);}
        catch{ctx.write({paused:true});throw Error('调用后账本不可用，已暂停');}
        if(before.window!==after.window||!budget.accounted('workbuddy',before,after)||after.left>before.left&& !err){
          ctx.write({paused:true});
          throw Error('WorkBuddy 对账异常，已停用蒸馏绑定');
        }
        if(err?.upstream===429){
          lastLimit={model,at:Date.now()};
          const until=Math.max(after.until||0,require('./model-router').retryUntil(err.retryAfter));
          cooldown.set(model,until);
          opts.controls?.note(model,429,usage,'magpie',until);
          continue;
        }
        opts.controls?.note(model,err?(err.upstream||0):200,usage);
        if(err)throw Error('Magpie 文字蒸馏失败');
        lastSuccess={model,at:Date.now()};
        return {text,provider:'magpie',group:'group/'+id,model,usage,
          ...(opts.probeGroup?{trial:true,before,after}:{}),
          ...(opts.auditFree?{before,after,finish}:{}),
          ...(typeof returned==='string'&&/^[a-z0-9._/-]{1,100}$/i.test(returned)?{reportedModel:returned}:{})};
      }
      throw Object.assign(Error('免费组无可用成员或已限流（429），已暂停'),{exhausted:true});
    }finally{calling=false;}
  }
  return {handle,chat};
}
async function run(args){
  try{await promisify(execFile)(cli,args,{timeout:15000});}
  catch{throw Error('Magpie 更新路由组失败，请检查 CLI 版本和权限');}
}
module.exports={create,catalog,run,loginLink};
