const test=require('node:test');
const assert=require('node:assert/strict');
const {createProbe}=require('../provider-probe');
function fixture(balances,ok=true){
  const config={id:'modelscope',baseUrl:'https://api-inference.modelscope.cn/v1',enabled:true,free:true,
    apiKey:require('crypto').randomUUID(),models:['test'],freeModels:['test']};
  let n=0,history={};
  const panel=createProbe({providers:()=>[config],wait:async()=>{},load:()=>history,save:(_,v)=>history=v,
    fetcher:async(url,opts)=>{
      assert.equal(opts.redirect,'error');
      if(url.includes('transactions'))return Response.json({success:false});
      if(opts.method==='POST'){
        assert.equal(JSON.parse(opts.body).max_tokens,32);
        n++;
        return Response.json({choices:[{message:{content:ok?'4':'other'}}],usage:{total_tokens:13}});
      }
      return Response.json({success:true,data:{available_balance:balances.shift()}});
    }});
  return {...panel,config,count:()=>n};
}
test('一次小题，余额前后对比，向下取整并保存',async()=>{
  const f=fixture([100,98.5,98.5]);
  const running=f.run('me','modelscope','test');
  await assert.rejects(f.run('me','modelscope','test'));
  const d=await running;
  assert.equal(f.count(),1);
  assert.equal(d.delta,1.5);
  assert.equal(d.estimate,65);
  assert.equal(d.tokens,13);
  const rows=await f.list('me');
  assert.equal(rows[0].last.estimate,65);
  assert.ok(!JSON.stringify(rows).includes(f.config.apiKey));
});
test('延迟扣费、未扣费、余额增加、答错和余额未知不会误报可用次数',async()=>{
  for(const [balances,ok,estimate] of [[[10,10,9],true,9],[[10,10,10],true],[[10,50],true],[[10,9],false],[[10,null],true]]){
    const d=await fixture(balances,ok).run('me','modelscope','test');
    assert.equal(d.estimate,estimate);
  }
});
test('余额未知、非白名单、关闭免费、非官方地址均不发送模型请求',async()=>{
  const f=fixture([null,100]);
  const run=(m='test')=>f.run('me','modelscope',m);
  await assert.rejects(run());
  await assert.rejects(run('not-allowed'));
  f.config.free=false;
  await assert.rejects(run());
  f.config.free=true;
  f.config.baseUrl='https://example.org';
  await assert.rejects(run());
  assert.equal(f.count(),0);
});

test('恰好一次消费按流水计算，不受当日赠送干扰，多次并发无法归因',()=>{
  const {difference}=require('../provider-probe');
  const a={day:'today',count:0,balance:100,spent:0};
  assert.deepEqual(difference(a,{day:'today',count:1,balance:299,spent:1}),{basis:'流水',delta:1});
  assert.deepEqual(difference(a,{day:'today',count:2,balance:98,spent:2}),{});
});

test('千帆只读取官方模型列表，连接成功不等于可查余额或可免费推理',async()=>{
  const config={id:'qianfan',enabled:true,apiKey:require('crypto').randomUUID(),
    baseUrl:'https://qianfan.baidubce.com/v2/',free:true,freeModels:['test'],models:['test']};
  let calls=0;
  const probe=createProbe({providers:()=>[config],load:()=>({}),fetcher:async(url,opts)=>{
    calls++;
    assert.equal(url,'https://qianfan.baidubce.com/v2/models');
    assert.equal(opts.redirect,'error');
    assert.ok(opts.headers.Authorization==='Bearer '+config.apiKey);
    return Response.json({data:[{},{}],message:config.apiKey});
  }});
  const read=async()=>(await probe.list('me')).find(r=>r.id==='qianfan');
  const row=await read();
  assert.ok(row.hasKey&&row.enabled);
  assert.equal(row.connection,'connected');
  assert.equal(row.modelCount,2);
  assert.equal(row.balance,undefined);
  assert.deepEqual(row.models,[]);
  assert.ok(!JSON.stringify(row).includes(config.apiKey));
  await assert.rejects(probe.run('me','qianfan','test'));
  config.enabled=false;
  assert.equal((await read()).enabled,false);
  config.enabled=true;
  config.baseUrl='https://example.org/v2';
  assert.equal((await read()).connection,undefined);
  config.baseUrl='https://qianfan.baidubce.com/v2';
  config.apiKey=' ';
  assert.equal((await read()).hasKey,false);
  assert.equal(calls,1);
});

test('千帆区分未授权、服务异常和空列表，不暴露响应体或密钥',async()=>{
  const config={id:'qianfan',enabled:true,apiKey:require('crypto').randomUUID(),baseUrl:'https://qianfan.baidubce.com/v2'};
  for(const status of [401,403,429,500,200,0]){
    const probe=createProbe({providers:()=>[config],load:()=>({}),fetcher:async()=>{
      if(!status)throw Error(config.apiKey);
      return Response.json({message:config.apiKey},{status});
    }});
    const row=(await probe.list('me')).find(r=>r.id==='qianfan');
    assert.equal(row.hasKey,true);
    assert.equal(row.connection,'failed');
    assert.equal(row.httpStatus,status>=400?status:undefined);
    assert.ok(!JSON.stringify(row).includes(config.apiKey));
  }
  const probe=createProbe({providers:()=>[config],load:()=>({}),fetcher:async()=>Response.json({data:[]})});
  assert.equal((await probe.list('me')).find(r=>r.id==='qianfan').modelCount,0);
});
