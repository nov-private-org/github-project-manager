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
      const models=(await ctx.catalog()).map(m=>({...m,canDistill:m.free&&m.id===budget.wbModel&&ctx.writer()?.free===true&&ctx.writer().freeModels?.includes(m.id)}));
      const retryAt=await ctx.cooldown.activeUntil('magpie');
      return {groups:groups(),models,policy:await ctx.read(),login,lastLimit,lastSuccess,retryAt,...ctx.connection()};
    }
    check(!busy&&!calling,'正在处理请求，请稍后再试');
    busy=true;
    try{
      const existing=await ctx.read();
      if(body.action==='disable'){await ctx.write(null,existing);return {ok:true};}
      const {id,members,action}=body;
      check(validId(id),'组 ID 仅支持小写字母、数字和连字符');
      const models=await ctx.catalog();
      const g=groups().find(x=>x.id===id);
      check(Array.isArray(members)&&members.length>0&&members.length<=20&&new Set(members).size===members.length
        &&members.every(id=>models.some(m=>m.id===id&&m.free)),'只允许目录中已核实的免费 WorkBuddy 模型');
      if(action==='enable'){
        verifyConnection();
        check(g&&same(g.members,members),'组已变化，请刷新');
        const w=ctx.writer();
        check(w?.free===true&&Number.isSafeInteger(w.dailyLimit)&&w.dailyLimit>0,'免费额度开关或日限额未启用');
        check(members.some(model=>model===budget.wbModel&&w.freeModels?.includes(model)),
          '当前绑定至少需要一个有独立免费账本并获免费白名单授权的 DeepSeek 模型');
        await ctx.write({id,members,free:true},existing);
      }else{
        check(action==='create'||action==='edit','未知操作');
        check(action==='create'?!g&&id.startsWith('gpm-'):g&&same(g.members,body.previous)
          &&g.members.every(x=>typeof x==='string'&&x.startsWith('workbuddy-ai/')),'组已变化、重名或含其他渠道，请新建 gpm- 开头的组');
        check((await ctx.read())?.id!==id,'请先停用此组的蒸馏绑定');
        await ctx.run(['group',action==='create'?'add':'set',id,'models='+members.join(','),...(g?[]:['routing=order'])]);
        check(same(groups().find(x=>x.id===id)?.members,members),'组写入未确认，请刷新');
      }
      return {ok:true};
    }finally{busy=false;}
  }
  // Control/verification only: actual model calls, quota counters and 429
  // persistence are exclusively performed by createStreamChat.
  async function prepare(messages,opts={}){
    const stored=await ctx.read();
    let policy=stored;
    const trial=opts.probeGroup!==undefined;
    if(trial){
      check(opts.external429===true&&validId(opts.probeGroup)&&!stored,'仅未绑定或暂停记录为空时允许Owner单次试跑');
      check(Array.isArray(messages)&&messages.length===1&&messages[0].role==='user'&&typeof messages[0].content==='string'&&
        Buffer.byteLength(messages[0].content)<=512&&Number.isInteger(opts.maxTokens)&&opts.maxTokens>0&&opts.maxTokens<=128,'单次试跑仅限小样本');
      const g=groups().find(g=>g.id===opts.probeGroup);
      check(g?.members?.includes(budget.wbModel),'试跑组缺少 DeepSeek 免费成员');
      policy={free:true,id:g.id,members:g.members};
    }
    if(opts.external429)check(policy?.free===true&&policy.id&&!policy.paused,'尚未绑定可用的 Magpie 蒸馏组');
    if(!policy)return null;
    check(!policy.paused,'对账异常，需重新授权');
    check(!busy&&!calling&&!['starting','waiting'].includes(login),'Magpie 忙，请稍后重试');
    const {id,members}=policy;
    check(policy.free===true&&Array.isArray(members)&&members.length&&same(groups().find(g=>g.id===id)?.members,members),'路由组已变化，请重新授权');
    verifyConnection();
    calling=true;
    async function assertCurrent(model){
      check(same(await ctx.read(),stored)&&same(groups().find(g=>g.id===id)?.members,members),'绑定已变化，请重新授权');
      verifyConnection();
      const w=ctx.writer();
      check(w?.free===true&&Number.isSafeInteger(w.dailyLimit)&&w.dailyLimit>0&&w.freeModels?.includes(model),'免费开关、日限额或白名单已变化');
    }
    return {
      // Current shared ledger proves DeepSeek token entitlement only. Other
      // free catalog rows remain configurable, but are not executable yet.
      models:members.filter(m=>m===budget.wbModel),group:'group/'+id,trial,
      async before(model){
        await assertCurrent(model);
        const models=await ctx.catalog();
        if(!models.some(m=>m.id===model&&m.free))return null;
        const before=await ctx.measure();
        await assertCurrent(model);
        // The newest main can estimate a reset window from complete paired
        // logs. Only the Owner's explicit bounded trial may use this estimate;
        // automated or normal bound inference requires measured entitlement.
        check((!before.estimatedWindow&&before.missing===0||trial&&before.estimatedWindow===true)&&budget.gate(before)==='可用'&&before.left-before.limit/2>
          Buffer.byteLength(JSON.stringify(messages))+(opts.maxTokens||2048),'额度不足或接近保留线');
        return before;
      },
      async after(model,before,{rateLimited=false,usage,failed=false}={}){
        const pause=async()=>{
          if(trial)return;
          const current=await ctx.read();
          if(same(current,stored))await ctx.write({...policy,paused:true},policy);
        };
        let after;
        try{after=await ctx.measure();}
        catch{
          if(rateLimited)throw Object.assign(Error('HTTP 429 已冷却，调用后账本暂不可读；待回读后再试'),{status:503});
          await pause();throw Error('调用后账本不可用，已暂停');
        }
        const estimatedTrial=trial&&before.estimatedWindow===true;
        const mismatch=before.window!==after.window||!budget.accounted('workbuddy',before,after)||(!estimatedTrial&&after.left>before.left);
        const badMissing=estimatedTrial?after.missing>before.missing:after.missing!==0;
        if(mismatch||!rateLimited&&badMissing){
          await pause();throw Error(trial?'WorkBuddy 试跑对账异常，未绑定':'WorkBuddy 对账异常，已暂停蒸馏绑定');
        }
        // The trial is one small measurement, never a binding mutation. It
        // succeeds only with an actual metered receipt and observed (not estimated)
        // after-window. A transient 429 still uses shared cooling, no retry.
        if(trial&&!failed&&(!Number.isFinite(usage?.total)||usage.total<=0||
          usage.credits!=null&&usage.credits!==0||after.estimatedWindow===true))
          throw Error('试跑未获得实际免费计量回执，未绑定');
        return after;
      },
      limited(model,retryAt){lastLimit={model,at:Date.now(),retryAt};},
      succeeded(model){lastSuccess={model,at:Date.now()};},
      close(){calling=false;},
    };
  }
  async function manualChat(messages,opts,stream,fallback){
    if(opts?.external429||opts?.probeGroup!==undefined)
      return stream(messages,{...opts,boundManual:true});
    if(opts?.visionImages?.length)return fallback(messages,opts);
    return await ctx.read()?stream(messages,{...opts,boundManual:true}):fallback(messages,opts);
  }
  return {handle,prepare,manualChat};
}
async function run(args){
  try{await promisify(execFile)(cli,args,{timeout:15000});}
  catch{throw Error('Magpie 更新路由组失败，请检查 CLI 版本和权限');}
}
function createBindingStore({pool,key,onCommitted=()=>{}}){
  if(!/^magpie-distill-[a-z0-9-]+\.json$/.test(key))throw Error('蒸馏绑定键无效');
  async function read(executor=pool){
    const r=await executor.query('SELECT content,encoding FROM blobs WHERE key=$1',[key]);
    if(!r.rows.length)return null;
    const row=r.rows[0];
    if(row.encoding!=='base64'||typeof row.content!=='string')throw Error('蒸馏绑定存储损坏，暂停');
    let value;
    try{value=JSON.parse(Buffer.from(row.content,'base64').toString('utf8'));}catch{throw Error('蒸馏绑定存储损坏，暂停');}
    if(value!==null&&(!value||typeof value!=='object'||Array.isArray(value)||
      !(value.paused===true||(validId(value.id)&&value.free===true&&Array.isArray(value.members)&&value.members.length))))
      throw Error('蒸馏绑定存储损坏，暂停');
    return value;
  }
  async function write(value,expected){
    const client=await pool.connect();let buf;
    try{
      await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',['gpm-magpie-binding:'+key]);
      if(!same(await read(client),expected))throw Object.assign(Error('蒸馏绑定已变化，请刷新'),{status:409});
      buf=Buffer.from(JSON.stringify(value));
      await client.query(`INSERT INTO blobs(key,content,encoding,size,updated_at) VALUES($1,$2,'base64',$3,now())
        ON CONFLICT(key) DO UPDATE SET content=EXCLUDED.content,encoding=EXCLUDED.encoding,size=EXCLUDED.size,updated_at=now()`,
        [key,buf.toString('base64'),buf.length]);
      await client.query('COMMIT');
    }catch(e){await client.query('ROLLBACK').catch(()=>{});throw e;}
    finally{client.release();}
    try{onCommitted(key,buf);}catch{/* display only */}
    return true;
  }
  return {read:()=>read(),write};
}
module.exports={create,catalog,run,loginLink,createBindingStore};
