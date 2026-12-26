'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {create,listenVT,retryUntil,privateDir}=require('../model-router');
const exhausted=()=>{throw Object.assign(Error('no free'),{exhausted:true});};
async function setup(t,overrides={}){
  const home=await fs.mkdtemp('/tmp/route-');
  t.after(()=>Promise.all([fs.rm(home,{recursive:true,force:true}),fs.rm(privateDir(home),{recursive:true,force:true})]));
  const calls=[];
  const ctx={home,free:exhausted,hasCli:()=>false,chat:async(p,m)=>{calls.push(m);return 'done';},...overrides};
  const router=create(ctx);
  const add=(model='test',limit=1)=>router.admin('vt',{action:'add',model,limit,vendor:'openai',key:'fixture-only'});
  return {home,router,ctx,add,calls};
}
test('paid keys are server only, scopes isolated and simultaneous calls cannot exceed limit',async t=>{
  const {router,add,home,calls}=await setup(t);
  const s=await add();
  assert(!JSON.stringify(s).includes('fixture-only'));
  assert.equal((await fs.stat(path.join(privateDir(home),'model-routes.private.json'))).mode&0o777,0o600);
  assert.equal((await fs.stat(privateDir(home))).mode&0o777,0o700);
  await assert.rejects(router.route('gpm',[]),{status:429});
  const results=await Promise.allSettled([router.route('vt',[]),router.route('vt',[])]);
  assert.equal(results.filter(x=>x.status==='fulfilled').length,1);
  assert.deepEqual(calls,['test']);
  await router.admin('vt',{action:'remove',id:s.paid[0].id});
  assert(!(await fs.readFile(path.join(privateDir(home),'model-routes.private.json'),'utf8')).includes('fixture-only'));
});
test('free before CLI before paid, 429 persists, non-quota errors never charge',async t=>{
  const {router,ctx,calls,add}=await setup(t,{hasCli:()=>true,cli:async()=>({text:'cli'}),free:async()=>({text:'free'})});
  await add('last',3);
  await router.admin('vt',{action:'doubao',enabled:true});
  assert.equal((await router.route('vt',[])).text,'free');
  ctx.free=()=>{throw Error('账本异常');};
  await assert.rejects(router.route('vt',[]),/账本异常/);
  ctx.free=exhausted;
  assert.equal((await router.route('vt',[])).text,'cli');
  assert.deepEqual(calls,[]);
  ctx.cli=()=>{throw Object.assign(Error(),{upstream:429,retryAfter:'900'});};
  await router.route('vt',[]);
  ctx.cli=()=>assert.fail('CLI cooldown ignored');
  await create(ctx).route('vt',[]);
  assert.deepEqual(calls,['last','last']);
  assert.equal(retryUntil('120',100),120100);
});
test('no user-supplied hosts, explicit switches and paid route order',async t=>{
  const {router,add,ctx}=await setup(t);
  await assert.rejects(router.admin('vt',{action:'add',vendor:'http://localhost'}));
  const first=await add('a'),second=await add('b');
  await router.admin('vt',{action:'up',id:second.paid[1].id});
  const seen=[];
  ctx.chat=async(_,model)=>{seen.push(model);if(model==='b')throw Object.assign(Error(),{upstream:429});return 'ok';};
  await router.route('vt',[]);
  assert.deepEqual(seen,['b','a']);
  await router.admin('vt',{action:'toggle',enabled:false,id:first.paid[0].id});
  await assert.rejects(router.route('vt',[]),{status:429});
});
test('VT socket exposes text only and rejects other paths',async t=>{
  const {home}=await setup(t);
  const server=await listenVT(home,async(app,messages)=>{
    assert.equal(app,'vt');assert.equal(messages[1].content,'sample');
    return {text:'done',private:'hidden'};
  });
  t.after(()=>server.close());
  const socketPath=path.join(home,'private-router/vt.sock');
  assert.equal((await fs.stat(socketPath)).mode&0o777,0o600);
  const post=url=>new Promise((resolve,reject)=>{
    const r=require('http').request({socketPath,path:url,method:'POST'},res=>{
      let data='';res.on('data',b=>data+=b);res.on('end',()=>resolve([res.statusCode,JSON.parse(data)]));
    });
    r.on('error',reject);r.end(JSON.stringify({system:'',prompt:'sample',app:'gpm',key:'invalid'}));
  });
  assert.deepEqual(await post('/summary'),[200,{text:'done'}]);
  assert.equal((await post('/admin'))[0],404);
});
test('private draft client cannot select paid or override routing',async t=>{
  const {freeText}=require('../model-router');
  const {router,add,ctx}=await setup(t);
  await add('paid',1);
  await assert.rejects(freeText(router.route,' '),{status:400});
  ctx.free=exhausted;
  await assert.rejects(freeText(router.route,'test'),{exhausted:true});
  const r=await freeText(async(app,messages,opts)=>{
    assert.equal(app,'gpm');
    assert.ok(opts.freeOnly&&opts.external429&&opts.auditFree);
    return {before:{balance:10},after:{balance:10},finish:'stop',secret:'private'};
  },'test');
  assert.equal(r.before,10);
  assert.equal(r.finish,'stop');
  assert.equal(r.secret,undefined);
});

test('latest private free-text is blocked by legacy accounting and CLI forecast is honest',async t=>{
  const {freeText,legacyForecast}=require('../model-router');
  const {router,home,ctx}=await setup(t,{hasCli:()=>true,cli:async()=>({text:'local',usage:{total:7}})});
  await router.admin('gpm',{action:'doubao',enabled:true});
  assert.equal((await router.route('gpm',[])).text,'local');
  const newHistory=await router.cliHistory();
  assert.equal(newHistory.length,1);assert.equal(newHistory[0].total,7);
  await fs.writeFile(path.join(home,'model-routes.private.json'),'synthetic malformed legacy state',{mode:0o600});
  ctx.free=async()=>assert.fail('legacy gate must block before free model call');
  await assert.rejects(freeText(router.route,'fixture'),{status:429});
  assert.deepEqual(await router.cliHistory(),newHistory); // no old state read or reset
  const trends={synced:true,hy:{samples:2,remaining:8,reference:10,safe:11},mira:{safe:22},native:{attempts:2,episodes:1,remaining:null,reset:456},cli:{hours:24,used:7,samples:3,reference:37,remaining:30,safe:15,expected:123,heavyMinutes:4}};
  assert.equal(legacyForecast(trends,null),trends);
  const blocked=legacyForecast(trends,'legacy unavailable');
  assert.deepEqual(blocked,{...trends,cli:{...trends.cli,remaining:null,safe:null,expected:null,heavyMinutes:null,partial:true}});
  const {summary}=await import('../quota-kit/dashboard.mjs');
  const shown=summary({limit:16,used:2,trends:blocked});
  const cli=shown.find(item=>item.name.endsWith('· GPM')&&item.name.includes('CLI'));
  assert.equal(cli.remaining,null);assert.equal(cli.limit,null);
  assert.match(cli.detail,/暂停估算/);assert(!cli.detail.includes('分钟到保留线'));
  assert.equal(shown.find(item=>item.name.endsWith('HY4.1 Flash')).remaining,8);
  assert.equal(shown.find(item=>item.name.includes('原生 CLI')).remaining,null);
  assert.equal(blocked.native,trends.native); // native task observations use a different source
  assert.equal(trends.cli.safe,15); // not mutated
});
