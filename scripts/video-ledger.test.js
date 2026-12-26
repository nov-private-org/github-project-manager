const test=require('node:test'),assert=require('node:assert/strict');
const {merge,checkPeer,gatewayRow,videoCalls}=require('../video-ledger');
const {forecast}=require('../video-usage');
const model='workbuddy-ai/deepseek-v4.1-flash',now=Date.now();
const event={provider:'workbuddy-ai',providerAccount:'alice',model,t:new Date(now-200).toISOString(),
  response_id:'answer',rid:'req',status:200,in:10,out:8,cache_read:2};
const first=gatewayRow(event,'alice',now);
const sample=(id,run,total=10)=>({model,item:{id,duration:435},chars:2374,run,total,ok:true,complete:true});
const mac={version:1,tag:'acct',device:'desktop',at:now-300,asOf:now-330,credits:{remaining:80},limit:100,
  calls:[{...sample('a',1),id:'a'}],events:[first]};
const cloud={...mac,device:'cloud',at:now,asOf:now-100,credits:{remaining:60},events:[first,{id:'z',at:now,total:10},{id:'error',at:now,failed:true}]};
test('只读取同账号近期 DeepSeek 事件，计入缓存，不复制网关标识和正文',()=>{
  assert.equal(first.total,20);
  assert.equal(gatewayRow(event,'bob',now),undefined);
  assert.equal(gatewayRow({...event,model:'other'},'alice',now),undefined);
  assert.equal(gatewayRow(event,'alice',now+86400000),undefined);
  assert.ok(!JSON.stringify(first).includes('answer'));
});
test('账户隔离、同端拒绝、断线保留历史并标记、重连不重复计费',()=>{
  assert.throws(()=>checkPeer(mac,{...cloud,tag:'other'}));
  assert.throws(()=>checkPeer(mac,mac));
  assert.equal(checkPeer(mac,cloud),cloud);
  assert.equal(merge([mac],now).ledger.synced,false);
  const offline=merge([mac,cloud],now+310000);
  assert.equal(offline.ledger.synced,false);
  assert.equal(offline.ledger.spent,30);
  const merged=merge([mac,cloud],now);
  assert.equal(merged.ledger.synced,true);
  assert.equal(merged.ledger.spent,30);
  assert.equal(merged.ledger.failed,1);
  assert.equal(merged.ledger.missing,1);
  assert.equal(merged.tokens.remaining,70);
  assert.equal(merged.credits.remaining,60);
  assert.equal(merged.calls.length,1);
  assert.equal(merge([cloud,mac],now+86400001).ledger.spent,0);
});
test('视频同步去掉转写原文和跟踪参数，同一调用副本去重，不吞掉真实重试',()=>{
  const row={item:{id:'BV1bP41177cf',title:'视频',url:'https://www.bilibili.com/video/BV1bP41177cf/?foo=secret'},
    text:'secret',calls:[{model,at:1,ok:false,total:22,prompt:'secret'},{model,at:2,ok:true,total:45},{model:'zhipu/other',at:3}]};
  const calls=videoCalls(new Map([['a',row]]),'desktop');
  assert.equal(calls.length,2);
  assert.ok(!JSON.stringify(calls).includes('secret'));
  assert.equal(merge([{...mac,calls},{...cloud,calls}],now).calls.length,2);
});
test('同视频两次汇总算一份样本，按时长和字数分组，缺测或样本少不报条数',()=>{
  const rows=[sample('a',1,15),sample('a',2,5),sample('b',3),sample('c',4),sample('d',5)];
  const report=()=>forecast(rows,1000).buckets[0];
  assert.equal(report().samples,4);
  assert.equal(report().high,undefined);
  rows.push(sample('e',6),{...sample('e',6),ok:false});
  assert.equal(report().low,50);
  assert.equal(report().high,100);
  assert.equal(report().failed,1);
  assert.equal(forecast(rows,undefined).buckets[0].low,undefined);
  rows.push({...sample('f',7),complete:false,ok:false});
  assert.equal(report().low,45);
  rows.push({...sample('f',7),total:undefined,ok:false});
  assert.equal(report().low,undefined);
  rows.push({...sample('x',9),chars:9000},{...sample('y',10),item:{id:'y',duration:900}});
  assert.equal(forecast(rows,1000).buckets.length,3);
});

test('明细优先打开当前账号的笔记，跨端使用来源标记，无笔记不生成链接',t=>{
  const fs=require('node:fs'),path=require('node:path');
  const root=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'gpm-usage-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const h=require('../video-history').createHistory(root);
  const item={id:'BV1bP41177cf',title:'测试',url:'https://www.bilibili.com/video/BV1bP41177cf'};
  const calls=[{model,at:now,ok:true}];
  const row={item,hasSummary:true,calls};
  const shared=videoCalls(new Map([[item.id,row]]),'cloud');
  const note=()=>h.activity('one',{},shared).rows[0].note;
  h.save('other',{item,summary:'other note'});
  assert.equal(note(),'cloud');
  shared[0].hasSummary=false;
  assert.equal(note(),null);
  h.save('one',{item,text:'原文'});
  assert.equal(note(),'text');
  h.save('one',{item,summary:'自己的笔记'});
  assert.equal(note(),'local');
  assert.equal(h.activity('one',{filter:'测试'},shared).rows[0].note,'local');
});

test('未计量按失败和成功分开，展示安全原因，去重优先保留有计量的副本',()=>{
  const missing=(rid,status,err)=>gatewayRow({...event,response_id:null,rid,status,err,ms:30000,in:0,out:0,cache_read:0},'alice',now);
  const canceled=missing('a',499,'private');
  const limit=missing('b',502,'empty reasoning max_tokens private');
  const success=missing('c',200,'private');
  const measured={...missing('d',499,''),total:12};
  const a={...mac,events:[canceled,limit,success,measured]};
  const b={...cloud,events:[{...measured,total:undefined},first]};
  const {ledger}=merge([a,b],now);
  assert.equal(ledger.requests,5);
  assert.equal(ledger.spent,32);
  assert.equal(ledger.missing,3);
  assert.equal(ledger.failed,3);
  assert.equal(ledger.failedUnmetered,2);
  assert.deepEqual(ledger.unmetered.map(e=>e.cause),['canceled','reasoning-limit',undefined]);
  assert.ok(ledger.unmetered.every(e=>e.device==='desktop'&&e.ms===30000&&!e.id));
  assert.ok(!JSON.stringify(a.events).includes('private'));
  assert.equal(merge([a,b],now+86400001).ledger.unmetered.length,0);
});
test('蒸馏新窗口须有已过期的真实拒绝时间、两端完整同步且重置后没有请求',()=>{
  const {distillBalance}=require('../video-ledger');
  const reset=now-60000;
  const stamp=new Date(reset+28800000).toISOString().slice(0,19).replace('T',' ');
  const e=gatewayRow({...event,t:new Date(reset-60000).toISOString(),status:429,err:'usage will reset at '+stamp+' UTC+8'},'alice',now);
  const a={...mac,limit:undefined,events:[]},b={...cloud,limit:undefined,events:[e]};
  assert.ok(distillBalance([a,b],now).tokens.estimated);
  for(const list of [[a],[a,{...b,events:[]}],[a,{...b,partial:true}],[a,{...b,events:[e,first]}]])
    assert.equal(distillBalance(list,now).tokens,undefined);
  assert.equal(distillBalance([a,{...b,events:[{...e,reset:now+1}]}],now),null);
});
test('Kimi 五小时窗口与混元未知额度分开统计，去重后按 50% 预留',()=>{
  const {modelWindows}=require('../video-ledger');
  const mk=(id,model,h,total)=>({id,model,at:now-h*3600000,total});
  const other=[mk('a','kimi-k3.2-flash',1,20),mk('b','kimi-k3.2-flash',6,200),mk('c','hy4.1-flash',2,300)];
  const [d,h,k]=modelWindows([{events:[],other},{events:[],other}],[],now);
  assert.equal(d.used,0);assert.equal(h.used,300);assert.equal(h.limit,null);assert.equal(h.availableCalls,null);
  assert.equal(k.used,20);assert.equal(k.headroom,12499980);assert.equal(k.availableCalls,624999);
});
