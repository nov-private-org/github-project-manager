const test=require('node:test'), assert=require('node:assert/strict');
const {create,reconcile,empty}=require('../task-pool');
const {gate,grant,accounted,msModel,wbModel}=require('../pool-budget');
const now=Date.now(), expiry=now+86400000;
const m=(left=190)=>({window:'reward',left,limit:200,unit:'魔粒',balance:left+100,spent:200-left,expires:expiry});
const wb={window:'day',left:100000,limit:120000,unit:'tokens',balance:160,credits:160,expires:expiry};
const claim={id:'task',seat:3,run:'run-unit-1',at:new Date(now).toISOString()};
const report={...claim,result:'仅供测试',sources:['https://github.com/example'],usage:'未知'};
test('grant includes yesterday spend before midnight and protects reserve',()=>{
  const date=Date.parse('2026-12-21T08:00:00+08:00');
  const rows=[{type:'EARN',category_key:'daily',total_amount:200,gmt_created:'2026-12-20',expire_at:'2026-12-21 22:21:16'},
    {type:'SPEND_CONFIRM',gmt_created:'2026-12-20',total_amount:3},{type:'SPEND_CONFIRM',gmt_created:'2026-12-21',total_amount:92}];
  const meter=grant(205,rows,date);
  assert.equal(meter.left,105);assert.equal(gate(meter,null,date),'保留一半');
  assert.equal(gate(meter,meter.window,date),'已放行');
  assert.equal(gate(meter,meter.window,date+86400000),'不可用');
  assert.throws(()=>grant(300,[],date));
});
test('period grants never cross cycles and mismatched ledgers fail closed',()=>{
  assert.equal(gate(m(100),'other'),'保留一半');
  assert.equal(gate({...wb,balance:70}),'保留一半');
  assert.equal(gate(m(0),'reward'),'不可用');
  assert.equal(accounted('modelscope',m(155),m(150)),true);
  assert.equal(accounted('modelscope',m(155),m(100)),false);
  assert.equal(accounted('workbuddy',wb,{...wb,balance:159}),false);
});
test('only matching live seat and report are accepted',()=>{
  const d={...empty(),queue:[{id:'task'}],claim,report};
  assert.equal(reconcile(d,now).seat,3);
  assert.deepEqual(reconcile({...d,report:null},now+91*60000),{expired:true});
  for(const patch of [{run:'stale-id'},{sources:[]},{sources:['file:///secret']},{at:new Date(now+91*60000).toISOString()}])
    assert.throws(()=>reconcile({...d,report:{...report,...patch}},now));
  assert.throws(()=>reconcile({...d,claim:{...claim,seat:7}},now));
});
function fixture(){
  let state,rev=0,remote=empty();
  const files={},calls=[],meters={modelscope:m(111),workbuddy:wb};
  const ctx={home:'test',read:(_,d)=>structuredClone(state||d),write:(_,s)=>state=structuredClone(s),
    providers:()=>[{id:'modelscope',enabled:true,free:true,apiKey:true,baseUrl:'https://api-inference.modelscope.cn/v1',
      models:[msModel],freeModels:[msModel]}],writer:()=>({free:true,freeModels:[wbModel]}),
    measure:async(_,id)=>meters[id],generate:async(_,j,reserve)=>{
      reserve();calls.push(j.route);if(j.route==='modelscope')meters.modelscope=m(meters.modelscope.left-2);
      j.result='模拟结果';j.sources=['https://github.com/example'];
    },
    gh:async(method,url,options)=>{
      if(!url.includes('/contents/')){
        const project=url.split('/').slice(2,4).join('/');
        return [{title:'title',html_url:'https://github.com/'+project+'/issues/12'}];
      }
      const file=url.split('/contents/')[1].split('?')[0];
      const pool=file==='pool.json';
      if(method==='PUT'){
        const data=JSON.parse(Buffer.from(options.body.content,'base64'));
        if(pool){assert.equal(options.body.sha,String(rev));rev++;remote=data;}
        else files[file]=data;return {};
      }
      if(!pool&&!files[file])throw Object.assign(Error(),{status:404});
      return {sha:String(rev),content:Buffer.from(JSON.stringify(pool?remote:files[file])).toString('base64')};
    }};
  const service=create(ctx);
  return {ctx,calls,meters,remote:()=>remote,files,run:body=>service.handle('me',body)};
}
test('first channel reaches half, switches, remains paused until explicit approval',async()=>{
  const f=fixture(), kinds=['scan','pain','competitor'];
  const d=await f.run({action:'send',kinds,routes:['modelscope','workbuddy']});
  assert.deepEqual(f.calls,['modelscope','workbuddy','workbuddy']);
  assert.equal(d.alerts.length,1);
  assert.ok(d.jobs.every(j=>j.archive));
  await assert.rejects(f.run({action:'permit',route:'modelscope',window:'stale'}));
  const x=await f.run({action:'permit',route:'modelscope',window:'reward'});
  assert.equal(x.alerts.length,0);
  assert.equal((await f.run({action:'reserve',route:'modelscope'})).alerts.length,1);
  await assert.rejects(f.run({action:'send',kinds,routes:['qianfan']}));
});
test('all channels at half: wait, do not spend, release just one',async()=>{
  const f=fixture();f.meters.modelscope=m(100);f.meters.workbuddy={...wb,left:40000};
  const d=await f.run({action:'send',kinds:['scan'],routes:['modelscope','workbuddy']});
  assert.equal(d.alerts.length,2);assert.equal(d.jobs[0].status,'等待额度');assert.deepEqual(f.calls,[]);
  await f.run({action:'permit',route:'workbuddy',window:'day'});
  assert.deepEqual(f.calls,['workbuddy']);
});
test('Dot queue survives repeated dispatch, refuses active cancellation, archives once',async()=>{
  const f=fixture(),send={action:'send',kinds:['pain'],routes:['dot']};
  await f.run(send);await f.run(send);assert.equal(f.remote().queue.length,1);
  const id=f.remote().queue[0].id;
  f.remote().claim={...claim,id};
  await assert.rejects(f.run({action:'cancel',id}));
  f.remote().report={...report,id};
  const d=await f.run({action:'sync'});
  assert.equal(d.jobs[0].seat,3);assert.equal(f.remote().queue.length,0);
  await f.run({action:'sync'});assert.equal(Object.keys(f.files).length,1);
});
test('only the bound account receives one notification per channel window',async()=>{
  const {notify,pending}=require('../pool-notify');
  const board={owner:'test',meters:{modelscope:m(100)},alerts:[{id:'modelscope',window:'reward'}]};
  assert.deepEqual(pending(board,'other'),[]);
  const peer={poolAlerts:pending(board,'test')};
  let saved,count=0;
  const invoke=()=>notify('fake',peer,()=>saved,(_,v)=>saved=v,async(_,ids)=>{assert.deepEqual(ids,['modelscope']);count++});
  await invoke();await invoke();assert.equal(count,1);
  board.permits={modelscope:'reward'};
  assert.deepEqual(pending(board,'test'),[]);
});

test('a pending Dot task cannot divert more pools away from the preferred model',async()=>{
  const f=fixture();
  f.meters.modelscope=m(200);
  await f.run({action:'send',kinds:['scan'],routes:['dot']});
  await f.run({action:'daily',kinds:['competitor','pain'],routes:['dot','modelscope','workbuddy']});
  assert.equal(f.remote().queue.length,1);
  assert.deepEqual(f.calls,['modelscope','modelscope']);
  await assert.rejects(f.run({action:'tick',internal:true}));
});
