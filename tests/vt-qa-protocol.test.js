'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs/promises'),path=require('node:path'),http=require('node:http');
const qa=require('../vt-qa-protocol'),{create:routerCreate,listenVT}=require('../model-router');
const {create:gatewayCreate}=require('../magpie-gateway'),{match,journal,checkpoint}=require('../workbuddy-audit');
const members=['workbuddy-ai/hy4.1-flash','workbuddy-ai/deepseek-v4.1-flash'];
const fixturePrompt={system:'仅基于用户给的素材回答',prompt:'测试：内容是什么？',max_tokens:700,free_only:true};
const msg=[{role:'system',content:fixturePrompt.system},{role:'user',content:fixturePrompt.prompt}];
function req(socketPath,url='/qa',data=fixturePrompt,method='POST'){
  return new Promise((ok,fail)=>{
    const r=http.request({socketPath,path:url,method,headers:{'Content-Type':'application/json'}},res=>{
      const parts=[];res.on('data',b=>parts.push(b));res.on('end',()=>ok({status:res.statusCode,body:JSON.parse(Buffer.concat(parts).toString('utf8'))}));
    });r.on('error',fail);r.end(method==='GET'?undefined:Buffer.isBuffer(data)?data:JSON.stringify(data));
  });
}
async function fixture(t,extra={}){
  // Short path keeps the real Unix socket within macOS path limits.
  const home=await fs.mkdtemp('/tmp/vtqa-');
  let policy={id:'gpm-wb-free',members,free:true};
  const balance={at:Date.now()-1000,calls:1,used:1000,missing:0,window:'today',limit:50000,left:49000,balance:106,credits:210};
  const requests=[];let paid=0,cli=0,used=0,receipt,reply;
  const ctx={
    connection:()=>({signedIn:true,safe:true}),
    catalog:async()=>members.map(id=>({id,free:true})),
    groups:()=>[{id:'gpm-wb-free',members}],
    read:()=>policy,write:v=>{policy=v;},
    writer:()=>({free:true,dailyLimit:extra.dailyLimit||16}),used:()=>used,bump:()=>{used++;},
    measure:async()=>({...balance,...extra.measure?.()}),
    audit:journal(path.join(home,'journal')),
    checkpoint:()=>{receipt=undefined;return (response,model)=>receipt&&match(response,model,[receipt],'fixture');},
    fallback:()=>assert.fail('legacy fallback'),
    chat:async(provider,model,messages,opts)=>{
      if(!opts.boundedQA){
        assert(!opts.freeOnly,'legacy summary changed');
        reply=result(model,4);
        record(model,reply);
        opts.account(reply);
        return reply.choices[0].message.content;
      }
      return qa.chat(provider,model,messages,opts,async(url,options)=>{
        requests.push({url,body:JSON.parse(options.body)});
        assert.equal(url,'http://127.0.0.1:3425/v1/chat/completions');
        assert.equal(options.redirect,'error');
        if(extra.fetch)return extra.fetch({model,options,record,result});
        reply=result(model,4);record(model,reply);
        return Response.json(reply);
      });
    },
    ...extra.gateway,
  };
  function result(model,count=4,message={role:'assistant',content:'完成'}){
    return {id:'fixture-'+(balance.calls+1),model,choices:[{finish_reason:'stop',message}],usage:{prompt_tokens:10,completion_tokens:count,total_tokens:10+count}};
  }
  function record(model,d,patch={}){
    receipt={provider:'workbuddy-ai',providerAccount:'fixture',req:model,served:model,model,response_id:d.id,
      status:200,in:d.usage.prompt_tokens,out:d.usage.completion_tokens,cache_read:0,cache_write:0,credits:0,...patch};
    balance.calls++;balance.used+=d.usage.total_tokens;balance.left-=d.usage.total_tokens;balance.at=Math.max(Date.now(),balance.at+1);
  }
  const gateway=gatewayCreate(ctx);
  const router=routerCreate({home,free:extra.free||gateway.chat,qaAvailability:gateway.qaAvailability,hasCli:()=>true,
    cli:async()=>{cli++;return {text:'unsafe cli'};},chat:async()=>{paid++;return 'unsafe paid';}});
  await router.admin('vt',{action:'doubao',enabled:true});
  await router.admin('vt',{action:'add',vendor:'openai',model:'fixture-paid',key:'fixture-only',limit:10});
  const server=await listenVT(home,router.route,{qaTimeoutMs:extra.timeout||2000,qaAvailability:router.qaAvailability});
  t.after(async()=>{await new Promise(resolve=>server.close(resolve));await fs.rm(home,{recursive:true,force:true});});
  const sock=path.join(home,'private-router/vt.sock');
  return {home,sock,router,ctx,gateway,requests,balance,get used(){return used},get paid(){return paid},get cli(){return cli}};
}
test('real host-local socket: protocol capabilities, strict bound, audited zero-credit and no tools',async t=>{
  const f=await fixture(t);
  assert.equal((await fs.stat(f.sock)).mode&0o777,0o600);
  assert.equal((await fs.stat(path.dirname(f.sock))).mode&0o777,0o700);
  assert.deepEqual(await req(f.sock,'/qa-capabilities',null,'GET'),{status:200,body:{...qa.capabilities(),available:true,reason:null}});
  assert.equal(f.requests.length,0);
  for(const limit of [700,4]){
    const got=await req(f.sock,'/qa',{...fixturePrompt,max_tokens:limit});
    assert.deepEqual(got,{status:200,body:{text:'完成',protocol:'vt-qa-v1',free:true,paid_fallback:false,tools:false,max_tokens:limit,dispatched:true,route:'workbuddy'}});
    const sent=f.requests.at(-1);
    assert.deepEqual(sent.body,{model:members[0],messages:msg,max_tokens:limit,temperature:0.2});
  }
  assert.equal(f.used,2);assert.equal(f.balance.balance,106);
  assert.equal(f.paid,0);assert.equal(f.cli,0);
  const ledger=await fs.readFile(path.join(f.home,'journal','usage.jsonl'),'utf8');
  assert.equal(ledger.trim().split('\n').length,2);
  assert(!ledger.includes(fixturePrompt.prompt));
  assert(!ledger.includes(fixturePrompt.system));assert(!ledger.includes('fixture-only'));
});
test('reject caller-supplied routing/tools, illegal cap, malformed UTF-8 and oversized input before inference',async t=>{
  const f=await fixture(t);
  const bad=[
    ...['tools','tool_choice','function_call','functions','uid','provider','model','messages','route','paid_fallback','options','__proto__','constructor'].map(k=>JSON.parse(JSON.stringify(fixturePrompt).replace(/}$/,',"'+k+'":1}'))),
    ...[0,-1,701,1.5,'700',null,true,1e50].map(max_tokens=>({...fixturePrompt,max_tokens})),
    {...fixturePrompt,free_only:false},{...fixturePrompt,free_only:'true'},
    {...fixturePrompt,prompt:' '},{...fixturePrompt,system:['text']},
    {...fixturePrompt,prompt:'\ud800'},{...fixturePrompt,prompt:'汉'.repeat(90000)},
    null,[],Buffer.from([0xff,0xfe]),
    Buffer.from('{"system":'),
  ];
  for(const d of bad){
    const r=await req(f.sock,'/qa',d);
    assert.equal(r.status,400,typeof d==='object'&&!Buffer.isBuffer(d)?Object.keys(d||{}).join(','):'bad body');
    assert.equal(r.body.dispatched,false);
    assert.equal(r.body.error,'INVALID_REQUEST');
  }
  assert.equal(f.requests.length,0);assert.equal(f.used,0);assert.equal(f.paid,0);assert.equal(f.cli,0);
});
test('credit retention, non-free catalog and normal/exhausted 429 never use paid or unbounded CLI',async t=>{
  for(const extra of [{measure:()=>({balance:105})},{gateway:{catalog:async()=>members.map(id=>({id,free:false}))}},
    {free:async()=>{throw Object.assign(Error('ordinary 429'),{upstream:429});}},
    {free:async()=>{throw Object.assign(Error('both exhausted'),{exhausted:true});}}]){
    const f=await fixture(t,extra);
    const r=await req(f.sock);
    assert([429,503].includes(r.status));assert.equal(r.body.dispatched,false);
    assert.equal(f.requests.length,0);assert.equal(f.used,0);assert.equal(f.paid,0);assert.equal(f.cli,0);
  }
});
test('real GPM + VT legacy and QA share the identical free account and daily cap',async t=>{
  const f=await fixture(t,{dailyLimit:2});
  const old=await req(f.sock,'/summary',{system:'s',prompt:'p',max_tokens:1,free_only:true});
  assert.deepEqual(old,{status:200,body:{text:'完成'}});
  assert.equal(f.used,1);
  assert.equal((await req(f.sock)).status,200);
  assert.equal((await req(f.sock)).body.dispatched,false);
  assert.equal(f.used,2);
  await assert.rejects(f.router.route('gpm',msg,{external429:true,maxTokens:700}),/每日请求/);
  assert.equal(f.used,2);
  assert.equal(f.requests.length,1);assert.equal(f.paid,0);assert.equal(f.cli,0);
});
test('upstream 429 halts shared audit and records per-model Retry-After; never retries or invokes paid',async t=>{
  const f=await fixture(t,{fetch:async()=>new Response('',{status:429,headers:{'Retry-After':'300'}})});
  const r=await req(f.sock);
  assert.equal(r.status,429);assert.equal(r.body.dispatched,true);
  assert.equal(f.ctx.read().paused,true);
  const state=await f.router.admin('gpm');
  assert(state.cool[members[0]]>Date.now());
  assert.equal((await req(f.sock)).body.dispatched,false);
  assert.equal(f.requests.length,1);assert.equal(f.paid,0);assert.equal(f.cli,0);
});
test('zero-credit receipt is mandatory; reject over-cap or tool/function/unknown outputs even if usage verified',async t=>{
  for(const invalid of ['over','tools','function','unknown','finish','credits']){
    const f=await fixture(t,{fetch:async({model,record,result})=>{
      const d=result(model,invalid==='over'?701:4);
      if(invalid==='tools')d.choices[0].message.tool_calls=[{id:'fake'}];
      if(invalid==='function')d.choices[0].message.function_call={name:'fake'};
      if(invalid==='unknown')d.choices[0].message.content={text:'not plain'};
      if(invalid==='finish')d.choices[0].finish_reason='length';
      record(model,d,invalid==='credits'?{credits:1}:{});
      return Response.json(d);
    }});
    const r=await req(f.sock);
    assert.equal(r.status,503);assert.equal(r.body.dispatched,true);assert.equal(r.body.text,undefined);
    assert.equal(r.body.error,invalid==='credits'?'UPSTREAM_FAILED':'INVALID_RESPONSE');
    assert.equal(f.requests.length,1);assert.equal(f.paid,0);assert.equal(f.cli,0);
  }
});
test('timeout while queued does not later send; dispatch timeout aborts and never uses another route',async t=>{
  let release;
  const hold=new Promise(resolve=>{release=resolve;});
  const f=await fixture(t,{timeout:45,free:async(_,opts)=>{
    if(!opts.boundedQA){await hold;return {text:'old'};}
    assert.fail('expired QA attempted delayed dispatch');
  }});
  const old=f.router.route('gpm',msg,{external429:true,maxTokens:100});
  const r=await req(f.sock);
  assert.equal(r.status,504);assert.equal(r.body.dispatched,false);
  release();await old;
  await f.router.admin('vt');
  assert.equal(f.requests.length,0);
  const g=await fixture(t,{timeout:100,fetch:async({options})=>new Promise((_,rej)=>{
    options.signal.addEventListener('abort',()=>rej(options.signal.reason),{once:true});
  })});
  const dispatched=await req(g.sock);
  assert.equal(dispatched.status,504);assert.equal(dispatched.body.dispatched,true);
  await g.router.admin('vt'); // waits for the audit to finish without retry
  assert.equal(g.requests.length,1);
  assert.equal(g.paid,0);assert.equal(g.cli,0);
});
test('legacy listener behavior remains stable and unknown endpoints return 404',async t=>{
  const home=await fs.mkdtemp('/tmp/vtqa-');
  const server=await listenVT(home,async(app,messages,opts)=>{
    assert.equal(app,'vt');assert.equal(opts.maxTokens,8192);assert.equal(opts.freeOnly,undefined);
    return {text:'legacy'};
  });
  t.after(async()=>{await new Promise(resolve=>server.close(resolve));await fs.rm(home,{recursive:true,force:true});});
  const sock=path.join(home,'private-router/vt.sock');
  assert.deepEqual(await req(sock,'/summary',{system:'',prompt:'old',max_tokens:1,free_only:true}),{status:200,body:{text:'legacy'}});
  assert.equal((await req(sock,'/admin')).status,404);
  assert.equal((await req(sock,'/qa-capabilities',{},'POST')).status,404);
  assert.deepEqual(await req(sock,'/qa-capabilities',null,'GET'),{status:200,body:{...qa.capabilities(),available:false,reason:'LEDGER_UNAVAILABLE'}});
});
test('raw JSON payload is bounded before any model dispatch',async t=>{
  const f=await fixture(t);
  // Declared over-limit body is rejected immediately, before the sender even
  // uploads it. A sender that ignores a close may instead receive EPIPE.
  const r=await new Promise((resolve,reject)=>{
    const request=http.request({socketPath:f.sock,path:'/qa',method:'POST',headers:{
      'Content-Type':'application/json','Content-Length':1024*1024+1
    }},res=>{
      const data=[];res.on('data',x=>data.push(x));res.on('end',()=>resolve({status:res.statusCode,body:JSON.parse(Buffer.concat(data))}));
    });
    request.on('error',reject);request.flushHeaders();
  });
  assert.equal(r.status,413);assert.equal(r.body.dispatched,false);assert.equal(f.requests.length,0);
});
test('eight mock turns on shared account, bounded output receipts and cap reset prohibited',async t=>{
  const f=await fixture(t,{dailyLimit:8});
  for(let i=1;i<=8;i++){
    const r=await req(f.sock,'/qa',{...fixturePrompt,prompt:'合成问题 '+i,max_tokens:700});
    assert.equal(r.status,200);assert.equal(r.body.max_tokens,700);
  }
  const last=await req(f.sock,'/qa',{...fixturePrompt,prompt:'第九次尝试'});
  assert.equal(last.status,503);assert.equal(last.body.dispatched,false);
  assert.equal(f.requests.length,8);assert.equal(f.used,8);
  assert(f.requests.every(r=>r.body.max_tokens===700&&!Object.hasOwn(r.body,'tools')));
  assert.equal(f.balance.balance,106);assert.equal(f.paid,0);assert.equal(f.cli,0);
});
test('bounded QA leaves paid day/counters/config unchanged even across an old paid-ledger day',async t=>{
  const f=await fixture(t),file=path.join(f.home,'model-routes.private.json');
  const before=JSON.parse(await fs.readFile(file,'utf8'));
  for(const app of ['gpm','vt']){
    before[app].day='2000-01-01';
    before[app].counts={arbitrary:7};
  }
  await fs.writeFile(file,JSON.stringify(before),{mode:0o600});
  assert.equal((await req(f.sock)).status,200);
  const after=JSON.parse(await fs.readFile(file,'utf8'));
  for(const app of ['gpm','vt']){
    for(const key of ['paid','day','counts','doubao'])assert.deepEqual(after[app][key],before[app][key]);
  }
  assert.equal(f.paid,0);assert.equal(f.cli,0);
});
test('capabilities reports actual read-only shared gate, not inference availability by declaration',async t=>{
  for(const [extra,reason] of [
    [{measure:()=>({balance:25})},'CREDIT_RESERVE'],
    [{measure:()=>({balance:105})},'CREDIT_RESERVE'],
    [{measure:()=>({missing:1})},'LEDGER_UNAVAILABLE'],
    [{measure:()=>({at:Date.now()-600000})},'LEDGER_UNAVAILABLE'],
    [{measure:()=>({used:24500,left:25500})},'TOKEN_RESERVE'],
    [{measure:()=>({unavailable:true,until:Date.now()+5000})},'COOLDOWN'],
    [{gateway:{catalog:async()=>members.map(id=>({id,free:false}))}},'FREE_UNVERIFIED'],
    [{gateway:{read:()=>null}},'FREE_UNBOUND'],
    [{gateway:{writer:()=>({free:false,dailyLimit:8})}},'FREE_DISABLED'],
    [{gateway:{used:()=>16}},'DAILY_LIMIT'],
    [{gateway:{connection:()=>({signedIn:false,safe:true})}},'CONNECTION_UNAVAILABLE'],
    [{gateway:{checkpoint:()=>{throw Error('missing receipt source');}}},'LEDGER_UNAVAILABLE']
  ]){
    const f=await fixture(t,extra),file=path.join(f.home,'model-routes.private.json');
    const before=await fs.readFile(file);
    const r=await req(f.sock,'/qa-capabilities',null,'GET');
    assert.deepEqual(r,{status:200,body:{...qa.capabilities(),available:false,reason}});
    assert.deepEqual(await fs.readFile(file),before);
    assert.equal(f.used,0);assert.equal(f.requests.length,0);assert.equal(f.paid,0);assert.equal(f.cli,0);
  }
});
test('match VT exact decimal UTF-8 cap; reject duplicate/decode-aliased keys and accept structural delimiters in strings',async t=>{
  const f=await fixture(t),make=prompt=>Buffer.from(JSON.stringify({...fixturePrompt,system:'',prompt}));
  assert.equal(Buffer.byteLength(qa.parseRequest(make('汉'.repeat(8000))).prompt),24000);
  assert.throws(()=>qa.parseRequest(make('汉'.repeat(8000)+'a')),e=>e.qaCode==='INVALID_REQUEST');
  assert.equal(qa.parseRequest(make('literal \"[{}]\": escaped')).prompt,'literal \"[{}]\": escaped');
  for(const raw of [
    '{"system":"","prompt":"safe","max_tokens":700,"free_only":false,"free_only":true}',
    '{"system":"","prompt":"safe","max_tokens":700,"max_\\u0074okens":700,"free_only":true}',
    '{"system":"","prompt":"safe","prompt":"other","max_tokens":700,"free_only":true}'
  ]){
    const r=await req(f.sock,'/qa',Buffer.from(raw));
    assert.equal(r.status,400);assert.equal(r.body.dispatched,false);
  }
  assert.equal(f.requests.length,0);assert.equal(f.used,0);
});
test('ambiguous provider tool/usage JSON is rejected even if last-value parsing looks plain',async t=>{
  for(const key of ['tool_calls','tool_\\u0063alls','function_call']){
    const f=await fixture(t,{fetch:async({model,result,record})=>{
      const d=result(model);record(model,d);
      const malicious=JSON.stringify(d).replace('"content":"完成"','"content":"完成","'+key+'":[{}],"'+(key==='function_call'?'function_call':'tool_calls')+'":null');
      return new Response(malicious,{headers:{'Content-Type':'application/json'}});
    }});
    const r=await req(f.sock);
    assert.equal(r.status,503);assert.equal(r.body.dispatched,true);assert.equal(r.body.text,undefined);
    assert.equal(f.requests.length,1);assert.equal(f.paid,0);assert.equal(f.cli,0);
  }
});
test('real receipt path strict preflight rejects a directory; unknown token window refuses before dispatch',async t=>{
  const dir=await fs.mkdtemp('/tmp/vtqa-meter-');
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  assert.throws(()=>checkpoint('fixture',dir,{verifyReadable:true}),/普通文件/);
  const regular=path.join(dir,'meter.jsonl');await fs.writeFile(regular,'',{mode:0o600});
  assert.equal(typeof checkpoint('fixture',regular,{verifyReadable:true}),'function');
  for(const [extra,reason] of [
    [{gateway:{checkpoint:strict=>checkpoint('fixture',dir,{verifyReadable:strict})}},'LEDGER_UNAVAILABLE'],
    [{measure:()=>({limit:null,left:null})},'TOKEN_LIMIT_UNKNOWN']
  ]){
    const f=await fixture(t,extra);
    assert.deepEqual(await req(f.sock,'/qa-capabilities',null,'GET'),{status:200,body:{...qa.capabilities(),available:false,reason}});
    const r=await req(f.sock);
    assert.equal(r.status,503);assert.equal(r.body.dispatched,false);
    assert.equal(f.requests.length,0);assert.equal(f.used,0);assert.equal(f.paid,0);assert.equal(f.cli,0);
  }
});
