'use strict';
const {spawn,execFile}=require('node:child_process');
const {promisify,stripVTControlCharacters}=require('node:util');
const path=require('node:path');
const home=require('node:os').homedir();
const budget=require('./pool-budget');
const qa=require('./vt-qa-protocol');
const {retryUntil}=require('./model-router');
const cli=process.platform==='darwin'?'/Applications/magpie.app/Contents/MacOS/magpie':path.join(home,'.local/bin/magpie');
const baseUrl='http://127.0.0.1:3425/v1';
const check=(ok,message)=>{if(!ok)throw Object.assign(Error(message),{status:400});};
const validId=id=>typeof id==='string'&&/^[a-z0-9][a-z0-9-]{0,62}$/.test(id);
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);

const pauseMessages={
  receipt:'缺少唯一且匹配的网关回执，无法核实单笔用量',
  stale:'调用后的额度读数没有更新',
  delta:'共享账本的请求数或用量变化与单笔回执不一致',
  pending:'上次请求仍未完成核对',
  unreadable:'调用后暂时读不到用量，未能核实这次消耗',
  incomplete:'调用后用量记录不完整，暂时无法核对',
  cycle:'调用期间共享积分的统计周期或上限发生变化',
  balance:'共享积分余额发生变化，无法归因到这次调用',
  tokens:'滚动窗口内的估算剩余量增加，消耗尚未核实',
};
const snapshot=q=>q&&Object.fromEntries(['at','balance','credits','left','limit','missing','calls','used']
  .filter(k=>Number.isFinite(q[k])).map(k=>[k,q[k]]));
function validReading(q){
  return q && Number.isFinite(q.at) && q.at<=Date.now() && Date.now()-q.at<300000 &&
    typeof q.window==='string' && !!q.window && Number.isFinite(q.balance) && q.balance>=0 &&
    Number.isFinite(q.credits) && q.credits>0 && q.balance<=q.credits && q.missing===0 &&
    Number.isSafeInteger(q.calls) && q.calls>=0 && Number.isSafeInteger(q.used) && q.used>=0 &&
    (q.limit===null ? q.left===null : Number.isSafeInteger(q.limit) && q.limit>0 &&
      Number.isSafeInteger(q.left) && q.left===q.limit-q.used && q.left>=0);
}
function accountingIssue(before,after,usage,started){
  if(!after)return 'unreadable';
  if(before.window!==after.window||before.credits!==after.credits||before.limit!==after.limit)return 'cycle';
  if(!validReading(after))return 'incomplete';
  if(!budget.accounted('workbuddy',before,after))return 'balance';
  if(Number.isFinite(before.left)&&after.left>before.left)return 'tokens';
  if(!usage)return 'receipt';
  if(after.at<=before.at || after.at<started)return 'stale';
  if(after.calls!==before.calls+1 || after.used-before.used!==usage.total)return 'delta';
}
function pauseReason(policy){
  if(!policy?.paused)return;
  return pauseMessages[policy.incident?.kind]||'上次未能核对模型用量，旧记录没有保留具体原因';
}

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
  let stopped=false;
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
    if(!body){
      const policy=ctx.read();
      return {groups:groups(),models:await ctx.catalog(),policy,pauseReason:pauseReason(policy),login,lastLimit,lastSuccess,...ctx.connection()};
    }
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
        ctx.audit?.clear();
        stopped=false;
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
  // Read-only capability snapshot: do not dispatch, change the group or
  // acquire a quota reservation. POST still rechecks using the actual input.
  async function qaAvailability(cool={}){
    const no=reason=>({available:false,reason});
    try{
      const policy=ctx.read();
      if(stopped||ctx.audit?.pending()||policy?.paused)return no('ACCOUNTING_UNAVAILABLE');
      if(!policy?.id||policy.free!==true||!policy.members?.length||
         !same(groups().find(g=>g.id===policy.id)?.members,policy.members))return no('FREE_UNBOUND');
      if(busy||calling||['starting','waiting'].includes(login))return no('BUSY');
      const {signedIn,safe}=ctx.connection();
      if(!signedIn||!safe)return no('CONNECTION_UNAVAILABLE');
      const w=ctx.writer();
      if(w?.free!==true)return no('FREE_DISABLED');
      if(!Number.isSafeInteger(w.dailyLimit)||w.dailyLimit<1||ctx.used()>=w.dailyLimit)return no('DAILY_LIMIT');
      const models=await ctx.catalog();
      let reason='FREE_UNVERIFIED';
      for(const model of policy.members){
        if(cool[model]>Date.now()){reason='COOLDOWN';continue;}
        if(!models.some(m=>m.id===model&&m.free===true))continue;
        const before=await ctx.measure(model);
        if(!validReading(before))return no('LEDGER_UNAVAILABLE');
        if(before.unavailable){reason=before.until?'COOLDOWN':'LEDGER_UNAVAILABLE';continue;}
        if(before.balance<=before.credits/2){reason='CREDIT_RESERVE';continue;}
        if(before.limit===null){reason='TOKEN_LIMIT_UNKNOWN';continue;}
        // Conservative allowance for a short text and the maximum QA output;
        // the actual transcript/prompt token reserve is checked again on POST.
        if(before.limit!==null&&(budget.gate(before)!=='可用'||before.left-before.limit/2<=qa.maxTokens+1024)){
          reason='TOKEN_RESERVE';continue;
        }
        ctx.checkpoint(true); // confirm the shared receipt source is a readable regular file; no write
        const nowPolicy=ctx.read(),nowWriter=ctx.writer(),nowConnection=ctx.connection();
        if(stopped||ctx.audit?.pending()||nowPolicy?.paused)return no('ACCOUNTING_UNAVAILABLE');
        if(busy||calling)return no('BUSY');
        if(nowPolicy?.id!==policy.id||nowPolicy.free!==true||!same(nowPolicy.members,policy.members)||
           !same(groups().find(g=>g.id===policy.id)?.members,policy.members))return no('FREE_UNBOUND');
        if(!nowConnection.signedIn||!nowConnection.safe)return no('CONNECTION_UNAVAILABLE');
        if(nowWriter?.free!==true)return no('FREE_DISABLED');
        if(!Number.isSafeInteger(nowWriter.dailyLimit)||nowWriter.dailyLimit<1||ctx.used()>=nowWriter.dailyLimit)
          return no('DAILY_LIMIT');
        if(!validReading(before))return no('LEDGER_UNAVAILABLE');
        return {available:true,reason:null};
      }
      return no(reason);
    }catch{return no('LEDGER_UNAVAILABLE');}
  }
  async function chat(messages,opts={}){
    if(opts.boundedQA){qa.checkOptions(messages,opts);opts.signal?.throwIfAborted();}
    let policy=ctx.read();
    check(!stopped&&!ctx.audit?.pending(),'上次请求未完成对账，已暂停，请核对用量后重新授权该组');
    if(opts.probeGroup){
      check(!policy,'已有绑定或暂停记录，请按当前配置处理');
      const g=groups().find(g=>g.id===opts.probeGroup);
      check(g?.members?.includes(budget.wbModel),'试跑组缺少 DeepSeek 免费成员');
      policy={free:true,id:g.id,members:g.members};
    }
    if(policy?.paused&&!opts.visionImages?.length)check(false,pauseReason(policy)+'。文字通道已暂停，核对后可重新授权该组，无需重复登录');
    if(opts.external429)check(policy?.free===true&&policy.id&&!policy.paused,'尚未绑定可用的 Magpie 蒸馏组');
    if(opts.visionImages?.length)return ctx.fallback(messages,opts);
    check(policy,'尚未绑定可用的 Magpie 蒸馏组，未发送请求');
    check(!busy&&!calling&&!['starting','waiting'].includes(login),'Magpie 忙，请稍后重试');
    calling=true;
    try{
      verifyConnection();
      const {id,members}=policy;
      check(policy.free===true&&members?.length&&same(groups().find(g=>g.id===id)?.members,members),'路由组已变化，请重新授权');
      const skipped=new Set();
      // Pin the approved members. Sending group/<id> would delegate paid fallback to Magpie.
      for(const model of opts.probeGroup?[budget.wbModel]:members){
        if(opts.boundedQA)opts.signal?.throwIfAborted();
        if(opts.controls?.cool?.[model]>Date.now()){skipped.add('请求限流，等待恢复');continue;}
        const models=await ctx.catalog();
        if(!models.some(m=>m.id===model&&m.free)){skipped.add('未核实免费资格');continue;}
        const before={...await ctx.measure(model)};
        check(Number.isFinite(before?.balance)&&before.credits>0,'共享积分暂时不可读，尚未发送请求');
        check(validReading(before),'用量记录不完整或过期，尚未发送请求');
        if(before.unavailable){skipped.add(before.until?'请求限流，等待恢复':'模型暂不可用');continue;}
        if(before.balance<=before.credits/2){skipped.add('已到积分保留线');continue;}
        if((opts.boundedQA||opts.beforeSend)&&before.limit===null){skipped.add('Token 窗口上限未知');continue;}
        if(before.limit!==null&&(budget.gate(before)!=='可用'||before.left-before.limit/2<=
          Buffer.byteLength(JSON.stringify(messages))+(opts.maxTokens||2048))){skipped.add('预计会触及 token 保留线');continue;}
        const w=ctx.writer();
        check(w?.free===true,'免费开关关闭');
        if(!Number.isSafeInteger(w.dailyLimit)||w.dailyLimit<1||ctx.used()>=w.dailyLimit){skipped.add('已达工作台每日请求上限');break;}
        if(opts.inboxReceipt && ctx.used()>=Math.floor(w.dailyLimit/2))throw Error('已到每日请求保留线');
        verifyConnection();
        if(opts.boundedQA)opts.signal?.throwIfAborted();
        const readReceipt=ctx.checkpoint(opts.boundedQA===true);
        await opts.beforeSend?.();
        const started=Date.now();
        ctx.audit?.begin({model,started,before:snapshot(before)});
        stopped=true;
        ctx.bump();
        let text,err,usage,response,after,kind,received=0;
        const account=value=>{received++;response=value;};
        try{text=await ctx.chat({baseUrl,apiKey:'magpie'},model,messages,{...opts,account,...require('./video-router').gatewayOptions(model,messages)});}
        catch(e){err=e;}
        if(err?.upstream===429)lastLimit={model,at:Date.now()};
        // A delayed receipt may arrive on the second read. Never repeat inference.
        for(let i=0;i<2;i++){
          after=undefined;
          usage=undefined;
          try{after=await ctx.measure(model);}catch{}
          try{if(received===1)usage=readReceipt(response,model);}catch{}
          kind=accountingIssue(before,after,usage,started);
          if(!['unreadable','stale','receipt','incomplete'].includes(kind))break;
        }
        const status=err?(err.upstream||0):200;
        opts.inboxReceipt?.({provider:'magpie',model,group:'group/'+id,before,after,usage,verified:!kind});
        if(kind){
          const incident={kind,model,at:Date.now(),before:snapshot(before),after:snapshot(after),usage,status};
          ctx.write({paused:true,id,members,incident});
          ctx.audit?.hold(incident);
          opts.controls?.note(model,status,undefined,'unverified',opts.boundedQA&&status===429?retryUntil(err.retryAfter):undefined);
          if(opts.boundedQA)throw qa.fail('UPSTREAM_FAILED',status===429?429:503);
          check(false,'WorkBuddy 对账异常。'+(status===429?'429 限流，':'')+pauseMessages[kind]+'，已暂停文字通道');
        }
        opts.controls?.note(model,status,usage);
        ctx.audit?.finish({model,started,status,before:snapshot(before),after:snapshot(after),usage});
        stopped=false;
        if(err){if(opts.boundedQA)throw err;throw Error('Magpie 文字蒸馏失败');}
        if(opts.boundedQA){
          // Check both the actual upstream response and the unique audited
          // usage receipt; never expose an over-cap or tool-format answer.
          if(qa.validateResponse(response,opts.maxTokens)!==text||
             !Number.isSafeInteger(usage?.output)||usage.output<1||
             usage.output!==response.usage.completion_tokens||usage.credits!==0)
            throw qa.fail('INVALID_RESPONSE',503);
        }
        const returned=response.model,finish=response.choices?.[0]?.finish_reason;
        lastSuccess={model,at:Date.now()};
        return {text,provider:'magpie',group:'group/'+id,model,usage,
          ...(opts.probeGroup?{trial:true,before,after}:{}),
          ...(opts.auditFree?{before,after,finish}:{}),
          ...(opts.boundedQA?{qaVerified:true}:{}),
          ...(typeof returned==='string'&&/^[a-z0-9._/-]{1,100}$/i.test(returned)?{reportedModel:returned}:{})};
      }
      throw Object.assign(Error('免费组暂不可用。'+[...skipped].join('，')),{status:400});
    }finally{calling=false;}
  }
  return {handle,chat,qaAvailability};
}
async function run(args){
  try{await promisify(execFile)(cli,args,{timeout:15000});}
  catch{throw Error('Magpie 更新路由组失败，请检查 CLI 版本和权限');}
}
module.exports={create,catalog,run,loginLink,pauseReason};
