const test=require('node:test');
const assert=require('node:assert/strict');
const {check,bulletin,isPreview,refill}=require('../codex-notify');
const now=1798266690;
const url='https://x.com/thsottiaux/status/2136595292728484104';
const quota={plan:'Pro 100',at:now,reset:now+300000,used:15,verified:true};
const notice={url,published:now+10,at:now+3600};
function setup(){
  let state;
  const messages=[];
  const opts={load:()=>structuredClone(state),save:s=>{state=structuredClone(s);},
    deliver:async(message,key)=>messages.push({message,key})};
  return {messages,opts};
}
test('existing preview is skipped, one new direct post, no duplicate archive and no clock-only reset',async()=>{
  const {messages,opts}=setup();
  await check(opts,{quota},{...notice,published:now-3600},now);
  assert.equal(messages.length,0);
  const post={url,title:'Second reset landing tomorrow by 4pm PST.',at:now+10};
  await check(opts,{quota,sources:[{name:'Tibo',rows:[post]}]},null,now+20);
  await check(opts,{quota},notice,now+30);
  await check(opts,{},notice,now+3601);
  assert.equal(messages.length,1);
  assert.match(messages[0].message,/重置预告/);
  const restored={...quota,at:now+3900,used:0,reset:now+608700};
  await check(opts,{quota:restored},notice,now+3900);
  await check(opts,{quota:{...restored,at:now+4200}},null,now+4200);
  assert.equal(messages.length,2);
  assert.match(messages[1].message,/周额度已重置.*\n.*100%/);
  assert.notEqual(messages[0].key,messages[1].key);
});
test('invalid, unverified or stale data cannot confirm a reset',async()=>{
  const {messages,opts}=setup();
  await check(opts,{quota},null,now);
  for(const change of [{verified:false},{at:now-1},{reset:null},{used:-1},{at:now-7200}]){
    await check(opts,{quota:{...quota,used:0,at:now+15,...change}},null,now+20);
  }
  await check(opts,{quota:{...quota,used:14,at:now+60,reset:quota.reset+1}},null,now+60);
  assert.equal(messages.length,0);
  assert.equal(refill(quota,{...quota,at:now+60,used:0,plan:'Plus'}),false);
  assert.equal(refill(quota,{...quota,at:quota.reset+60,reset:quota.reset+604800}),true);
});
test('failed delivery retries with the same idempotency key across reloads',async()=>{
  const {messages,opts}=setup();
  await check(opts,{quota},null,now);
  let key;
  await check({...opts,deliver:async(_,k)=>{key=k;throw Error();}},{},notice,now+20);
  await check(opts,{},notice,now+30);
  assert.equal(messages.length,1);
  assert.equal(messages[0].key,key);
  assert.match(messages[0].message,/北京时间/);
});
test('distinguish preview from speculation, old jokes and non-Tibo links',()=>{
  assert.equal(isPreview('making sound for my reset button'),false);
  assert.equal(isPreview('maybe reset tomorrow?'),false);
  assert.equal(isPreview('Reset lands before 1pm PST today.'),true);
  const html='<section class="signal-bulletin" data-signal-url="'+url+'">Codex reset expected <div class="signal-deadline"><time datetime="2026-12-27T00:00:00Z"></time></div><div class="signal-source"><time datetime="2026-12-25T22:49:48Z"></time></div></section>';
  assert.equal(bulletin(html).at,1798329600);
  assert.equal(bulletin(html.replace('thsottiaux','someone')),undefined);
});

test('minute watch skips history, sends translated originals once and shares reset IDs',async()=>{
  const {messages,opts}=setup();
  opts.watch=true;
  const source={name:'Tibo',kind:'X',origin:'https://x.com/thsottiaux',rows:[]};
  const snapshot={sources:[source]};
  source.rows.push({url,title:'Old post',at:now-60,zh:'历史'});
  await check(opts,snapshot,null,now);
  const fresh={url:url.slice(0,-1)+'5',title:'New release',at:now+1};
  source.rows.push(fresh,{...fresh,url:'https://x.com/other/status/2136595292728484107',zh:'其他'});
  await check(opts,snapshot,null,now+60);
  assert.equal(messages.length,0);
  fresh.zh='新版本';
  source.rows.push(fresh);
  await check(opts,snapshot,null,now+120);
  await check(opts,snapshot,{...notice,url:fresh.url},now+180);
  assert.equal(messages.length,1);
  assert.ok(messages[0].message.includes('新版本\n'+fresh.url));
});

test('cloud overlay preserves quota and drops stale feeds',()=>{
  const {merge}=require('../x-watch');
  const mac={quota,sources:[{kind:'X'},{kind:'社区'}]};
  const cloud={at:now,sources:[{kind:'X',name:'Tibo'}]};
  assert.equal(merge(mac,cloud,now+181),mac);
  const feed=merge(mac,cloud,now);
  assert.deepEqual(feed.sources,[cloud.sources[0],mac.sources[1]]);
  assert.equal(feed.quota,quota);
});
