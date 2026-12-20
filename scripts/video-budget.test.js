const test=require('node:test'),assert=require('node:assert/strict');
const {percent,remaining,budgets}=require('../web/src/components/video-budget.ts');
const model='workbuddy-ai/deepseek-v4.1-flash';
const quota={tokens:{remaining:99914940,limit:100000000},credits:{remaining:160,limit:160}};
test('按完整总结累计，旧记录以当前窗口为参考，小额消耗不舍入为零',()=>{
  const [r]=budgets([{model,total:9652,credits:0},{model,total:11918,credits:0}],quota);
  assert.equal(r.share,'0.02157%');
  assert.equal(r.times,undefined);
  assert.equal(r.current,true);
  assert.equal(percent(1,1e8),'<0.00001%');
  assert.equal(percent(99999999,1e8),'>99.99999%');
  assert.equal(percent(0,0),undefined);
  assert.equal(remaining(0,2),0);
  assert.equal(remaining(0.3,0.1),3);
});
test('调用时占比和可用次数分别取历史上限和当前余量，积分独立',()=>{
  const row={model,tokenLimit:100,total:5,tokensLeft:15,credits:2,creditLimit:20,after:18};
  const [tokens,credits]=budgets([row],quota);
  assert.equal(tokens.share,'5%');
  assert.equal(tokens.times,undefined);
  assert.equal(credits.share,'10%');
  assert.equal(credits.times,80);
  assert.equal(budgets([row])[0].times,undefined);
  assert.equal(budgets([row])[0].current,false);
});
test('第三方按调用前余额计算，已用 5% 则余 19 次，失败、零扣费、缺失数据不推算',()=>{
  const row={model:'modelscope/m',before:100,after:95,delta:5};
  assert.deepEqual(budgets([row],quota),[{share:'5%',label:'调用前余额',times:19,current:false}]);
  assert.equal(budgets([row],quota,90)[0].times,18);
  assert.equal(budgets([row],quota,0)[0].times,0);
  assert.equal(budgets([{...row,ok:false}])[0].times,undefined);
  assert.equal(budgets([{...row,delta:0}])[0].times,undefined);
  assert.deepEqual(budgets([{...row,delta:0,before:0}]),[]);
  assert.deepEqual(budgets([row,{model,total:20}],quota),[]);
  assert.deepEqual(budgets([{model,total:1},{model}],quota),[]);
  assert.deepEqual(budgets([{model,total:1,tokenLimit:2},{model,total:1,tokenLimit:4}],quota),[]);
});

test('使用明细只显示实际消费的一个单位，零扣费优先显示 token',()=>{
  const {usageLabel}=require('../web/src/components/video-budget.ts');
  assert.equal(usageLabel({model,total:3347,credits:0,delta:0,before:160,after:160}),'3,347 tokens');
  assert.equal(usageLabel({model,total:3347,credits:2}),'2 积分');
  assert.equal(usageLabel({model:'modelscope/m',total:500,unit:'魔粒',delta:1}),'1 魔粒');
  assert.equal(usageLabel({model:'zhipu/m',total:34,unit:'元',delta:0.000002}),'¥0.000002');
  assert.equal(usageLabel({model,ok:false,delta:0}),'用量未知');
  assert.equal(usageLabel({model,ok:true,delta:0}),'未扣费');
});
