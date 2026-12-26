'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createGatewayState,USAGE,COOLDOWN,migrateLegacyUsage}=require('../core-api/shared-gateway-state');
const {createStreamChat}=require('../core-api/stream-gateway');
const {candidates,writer}=require('../video-router');
const {gatewayModels,gatewayWrite}=require('../daily-drafts');

const now=Date.UTC(2026,11,26,3),day='2026-12-26';
const config={free:true,dailyLimit:30,freeModels:[gatewayModels[0]]};
const gateway={baseUrl:'http://127.0.0.1:3425/v1',apiKey:'synthetic'};
async function setup(t){
  const {PGlite}=require(process.env.GPM_RADAR_TEST_PGLITE);
  const db=new PGlite();
  await db.exec('CREATE TABLE blobs(key text PRIMARY KEY,content text,encoding text,size integer,updated_at timestamptz)');
  // PGlite is a single embedded SQL session; serialize client transactions in
  // this test adapter (real PG uses the advisory xact lock between sessions).
  // Separate application state instances still read/write actual shared SQL rows.
  let tail=Promise.resolve(),failCommit=false;
  const query=(s,p)=>db.query(s,p);
  const pool={query,
    connect:async()=>{
      const before=tail;let release;tail=new Promise(r=>{release=r;});await before;
      return {async query(s,p){
        if(failCommit&&s==='COMMIT'){failCommit=false;throw Error('synthetic commit lost before acknowledgement');}
        return db.query(s,p);
      },release};
    }};
  let clock=now;
  const create=()=>createGatewayState({pool,now:()=>clock});
  const seed=async (k,v)=>{
    const b=Buffer.from(JSON.stringify(v));
    await query("INSERT INTO blobs VALUES($1,$2,'base64',$3,now()) ON CONFLICT(key) DO UPDATE SET content=EXCLUDED.content,size=EXCLUDED.size",
      [k,b.toString('base64'),b.length]);
  };
  t.after(()=>db.close());
  return {db,pool,seed,create,advance:ms=>{clock+=ms;},clock:()=>clock,failNextCommit:()=>{failCommit=true;}};
}
test('旧视频/备稿/池计数一次性迁入旧共享台账，不重置已有消耗',()=>{
  const orig={[day]:{'daily-magpie':3,'video-magpie':4,'pool-workbuddy':2,'distill-magpie':1,modelscope:7}};
  const migrated=migrateLegacyUsage(orig,day);
  assert.equal(migrated[day]['daily-magpie'],10);
  assert.equal(migrated[day]['video-magpie'],4);
  assert.equal(migrated[day].modelscope,7);
  assert.deepEqual(migrateLegacyUsage(migrated,day),migrated);
  assert.equal(migrateLegacyUsage({[day]:{'video-magpie':-1}},day),null);
});
test('共享PG SQL真账本：旧计数、冷启动、50并发尝试共同cap、失败COMMIT保守阻断', {skip:!process.env.GPM_RADAR_TEST_PGLITE}, async t=>{
  const f=await setup(t),a=f.create(),b=f.create();
  await f.seed(USAGE,{[day]:{'daily-magpie':4,'video-magpie':3,'pool-workbuddy':1,modelscope:5}});
  assert.equal(await a.reserve({'daily-magpie':8},['daily-magpie','stream-magpie'],'magpie'),false);
  // No success => the original blob was not reset even on a fresh state instance.
  assert.equal((await b.readUsage())[day]['daily-magpie'],4);
  const cap=10;
  const outcomes=await Promise.all(Array.from({length:50},(_,i)=>(i%2?a:b).reserve({'daily-magpie':cap},
    i%2?['daily-magpie','stream-magpie','stream-organize']:['daily-magpie','video-magpie'],'magpie')));
  assert.equal(outcomes.filter(Boolean).length,2);
  let usage=(await f.create().readUsage())[day];
  assert.equal(usage['daily-magpie'],10);assert.equal(usage['shared-magpie-v1'],1);
  assert.equal(usage.modelscope,5);
  let modelCalls=0;
  const run=createStreamChat({readConfig:()=>({writer:{...config,dailyLimit:11}}),gateway,
    reserve:f.create().reserve,cooldown:f.create().cooldown,readQuota:()=>({tokens:{remaining:50}}),
    chat:async()=>{modelCalls++;return 'ok';}});
  f.failNextCommit();
  await assert.rejects(()=>run([]),/共享或独立调用额度/);
  assert.equal(modelCalls,0);
  usage=(await a.readUsage())[day];assert.equal(usage['daily-magpie'],10);
  // An old counted path and the new A2 process cannot overwrite each other.
  assert.equal(await b.reserve({'daily-magpie':11},['daily-magpie'],'magpie'),true);
  await assert.rejects(()=>run([]),/共享或独立调用额度/);assert.equal(modelCalls,0);
});
test('A2与video同端点429双向阻断新任务/重启，到期才恢复；原全局预算逐尝试累加', {skip:!process.env.GPM_RADAR_TEST_PGLITE}, async t=>{
  const f=await setup(t),a=f.create(),b=f.create();
  let aCalls=0,vCalls=0,dCalls=0,mode='a429';
  const makeA=state=>createStreamChat({readConfig:()=>({writer:config}),gateway,
    reserve:state.reserve,cooldown:state.cooldown,readQuota:()=>({tokens:{remaining:100000}}),
    chat:async()=>{aCalls++;if(mode==='a429')throw Object.assign(Error('429'),{upstream:429,retryAfter:'120'});return 'a-ok';}});
  const makeV=state=>writer({routes:candidates(config,[],{},{allowWorkBuddy:true}),active:new Set(),
    reserve:state.reserve,cooldown:state.cooldown,workbuddy:async()=>({tokens:100000,balance:100}),
    chat:async()=>{vCalls++;if(mode==='v429')throw Object.assign(Error('429'),{upstream:429,retryAfter:'90'});return {texts:'v-ok'};},
    wait:async()=>{}});
  const daily=state=>gatewayWrite({config,reserve:state.reserve,cooldown:state.cooldown,hasQuota:()=>true,
    chat:async()=>{dCalls++;return {texts:'d-ok'};}},[],()=>true);
  await assert.rejects(()=>makeA(a)([]),/HTTP 429/);
  assert.equal(aCalls,1);
  assert.equal(await makeV(b)([],()=>true,()=>()=>{}),undefined);
  assert.equal(await daily(f.create()),undefined);
  assert.equal(vCalls,0);assert.equal(dCalls,0);
  assert.equal(await b.cooldown.activeUntil('workbuddy-ai'),now+120000);
  // Independent writer on the same endpoint only extends, never shortens.
  await b.cooldown.mark429('workbuddy-ai','60');
  assert.equal(await f.create().cooldown.activeUntil('magpie'),now+120000);
  assert.equal(await b.reserve({'daily-magpie':30},['daily-magpie'],'workbuddy-ai'),false);
  f.advance(119999);
  assert.equal(await makeV(f.create())([],()=>true,()=>()=>{}),undefined);assert.equal(vCalls,0);
  f.advance(1);mode='v429';
  assert.equal(await makeV(f.create())([],()=>true,()=>()=>{}),undefined);assert.equal(vCalls,1);
  await assert.rejects(()=>makeA(f.create())([]),/限流冷却中/);assert.equal(aCalls,1);
  assert.equal(await f.create().cooldown.activeUntil('magpie'),now+210000);
  f.advance(90000);mode='success';
  assert.equal((await makeA(a)([])).text,'a-ok');
  assert.equal((await makeV(b)([],()=>true,()=>()=>{})).texts,'v-ok');
  assert.equal((await daily(a)).texts,'d-ok');
  const usage=(await f.create().readUsage())[day];
  assert.equal(usage['daily-magpie'],5);assert.equal(usage['stream-magpie'],2);assert.equal(usage['video-magpie'],2);
  assert.equal(dCalls,1);
});

test('已绑定的原#13手动和A2均用#14实际SQL共享账本；视频429双向传播而不切换同端点成员', {skip:!process.env.GPM_RADAR_TEST_PGLITE}, async t=>{
  const f=await setup(t),a=f.create(),b=f.create();
  let mode='bound429',aCalls=0,bCalls=0,vCalls=0;
  const members=[gatewayModels[0],gatewayModels[1]];
  const makeBound=(state,which)=>{
    const {create}=require('../magpie-gateway');
    let policy={id:'gpm-distill',members,free:true};
    const w={...config,dailyLimit:20,freeModels:members};
    const ctl=create({read:()=>policy,write:value=>{policy=value;},groups:()=>[{id:'gpm-distill',members}],
      writer:()=>w,catalog:async()=>members.map(id=>({id,free:true})),connection:()=>({safe:true,signedIn:true}),cooldown:state.cooldown,
      measure:async()=>({window:'w',limit:100000,left:80000,balance:90,credits:100,missing:0,expires:Date.now()+60000})});
    const stream=createStreamChat({readConfig:()=>({writer:w}),gateway,reserve:state.reserve,cooldown:state.cooldown,
      prepareBinding:ctl.prepare,chat:async(_,model)=>{
        assert.equal(model,gatewayModels[0]);
        if(which==='a')aCalls++;else bCalls++;
        if(mode==='bound429')throw Object.assign(Error('429'),{upstream:429,retryAfter:'120'});
        return 'ok';
      }});
    return {stream,manual:()=>ctl.manualChat([],{},stream,()=>{throw Error('bound fallback forbidden')})};
  };
  const makeV=state=>writer({routes:candidates(config,[],{},{allowWorkBuddy:true}),active:new Set(),reserve:state.reserve,cooldown:state.cooldown,
    workbuddy:async()=>({tokens:100000,balance:90}),chat:async()=>{vCalls++;if(mode==='video429')throw Object.assign(Error('429'),{upstream:429,retryAfter:'180'});return {texts:'ok'};},wait:async()=>{}});
  await f.seed(USAGE,{[day]:{'daily-magpie':1,'video-magpie':2,'pool-workbuddy':3,'distill-magpie':4}});
  await assert.rejects(makeBound(a,'a').manual(),e=>e.retryAt===now+120000);
  assert.equal(aCalls,1);
  assert.equal((await a.readUsage())[day]['daily-magpie'],11);
  assert.equal((await a.readUsage())[day]['distill-magpie'],5);
  await assert.rejects(makeBound(b,'b').stream([]),e=>e.retryAt===now+120000);
  assert.equal(await makeV(b)([],()=>true,()=>()=>{}),undefined);
  assert.equal(bCalls,0);assert.equal(vCalls,0);
  f.advance(120000);mode='video429';
  assert.equal(await makeV(b)([],()=>true,()=>()=>{}),undefined);
  await assert.rejects(makeBound(f.create(),'b').manual(),e=>e.retryAt===now+300000);
  assert.equal(bCalls,0);assert.equal(vCalls,1);
  f.advance(179999);await assert.rejects(makeBound(f.create(),'b').stream([]));assert.equal(bCalls,0);
  f.advance(1);mode='success';assert.equal((await makeBound(f.create(),'b').stream([])).text,'ok');
  const u=(await f.create().readUsage())[day];
  assert.equal(u['daily-magpie'],13);assert.equal(u['distill-magpie'],6);assert.equal(u['video-magpie'],3);assert.equal(bCalls,1);
});

test('已提交平台绑定配置：冷启动直读、并发CAS、DB失败及损坏不冒认为未绑定',{skip:!process.env.GPM_RADAR_TEST_PGLITE},async t=>{
  const f=await setup(t);
  const {createBindingStore}=require('../magpie-gateway'),key='magpie-distill-linux.json';
  const a=createBindingStore({pool:f.pool,key}),b=createBindingStore({pool:f.pool,key});
  const policy={id:'gpm-distill',free:true,members:[gatewayModels[0]]};
  assert.equal(await a.read(),null);await a.write(policy,null);
  assert.deepEqual(await b.read(),policy);
  await assert.rejects(b.write(null,null),e=>e.status===409);
  assert.deepEqual(await a.read(),policy);
  f.failNextCommit();await assert.rejects(a.write(null,policy));assert.deepEqual(await b.read(),policy);
  await b.write(null,policy);assert.equal(await a.read(),null);
  await f.seed(key,'malformed');
  await assert.rejects(a.read(),/存储损坏/);
  const broken=createBindingStore({pool:{query:async()=>{throw Error('DB unavailable');}},key});
  await assert.rejects(broken.read(),/DB unavailable/);
});
