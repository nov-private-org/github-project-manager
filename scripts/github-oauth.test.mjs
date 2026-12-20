import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import oauth from '../github-oauth.js';

test('only the verified github.com socket wins',async()=>{
  let calls=0;
  const agent=oauth.oauthAgent([],opts=>{
    assert.equal(opts.servername,'github.com');
    assert.equal(opts.rejectUnauthorized,true);
    const s=Object.assign(new EventEmitter(),{authorized:++calls===2,destroy(){}});
    queueMicrotask(()=>s.emit('secureConnect'));
    return s;
  });
  const winner=await new Promise((resolve,reject)=>agent.createConnection({},(e,s)=>e?reject(e):resolve(s)));
  assert.ok(winner.authorized);
  assert.equal(calls,2);
  agent.destroy();
});

test('exchange survives a profile outage without redeeming twice',async()=>{
  const source=readFileSync(new URL('../server.js',import.meta.url),'utf8');
  let record,attempts=0,profiles=0;
  const ctx={
    AUTH_FILE:'memory',crypto:{randomUUID},settings:()=>({}),auth:()=>record,writeJson:(_,v)=>{record=v},
    deviceRequest:async()=>{attempts++;return {access_token:randomUUID()}},
    gh:async()=>{if(!profiles++) throw new Error('offline');return {login:'fixture'}}
  };
  runInNewContext(source.slice(source.indexOf('async function devicePoll'),source.indexOf('/* ===== 本机 git')),ctx);
  await assert.rejects(ctx.devicePoll(randomUUID()),{status:503});
  assert.ok(record.access_token);
  assert.equal(await ctx.completeLogin(record),'fixture');
  assert.equal(record.login,'fixture');
  assert.equal(attempts,1);
});

test('optional forward uses loopback and verifies the GitHub certificate, with direct fallback',async()=>{
  for (const offline of [false,true]) {
    const calls=[];
    const agent=oauth.oauthAgent([],opts=>{
      calls.push(opts);
      const s=Object.assign(new EventEmitter(),{authorized:true,destroy(){}});
      queueMicrotask(()=>s.emit(offline && opts.port===18943 ? 'error' : 'secureConnect'));
      return s;
    },Infinity,true);
    await new Promise((resolve,reject)=>agent.createConnection({},e=>e?reject(e):resolve()));
    assert.deepEqual(calls.map(c=>[c.host,c.port]),offline?[['127.0.0.1',18943],['github.com',443]]:[['127.0.0.1',18943]]);
    assert.ok(calls.every(c=>c.servername==='github.com' && c.rejectUnauthorized));
    agent.destroy();
  }
});

function renewalFixture(send){
  let clock=Date.now();
  const rec={access_token:randomUUID(),refresh_token:randomUUID(),client_id:randomUUID(),
    expires_in:28800,obtained_at:new Date(clock).toISOString()};
  let saved=rec;
  const api=oauth.createRenewal({load:()=>saved,save:v=>saved=v,now:()=>clock,idle:30*86400000,
    client:a=>a.client_id,send});
  return {...api,rec,read:()=>saved,replace:v=>saved=v,tick:ms=>clock+=ms};
}

test('refreshes once before expiry, preserving last use and rejecting a late 401',async()=>{
  let calls=0;
  const pair={access_token:randomUUID(),refresh_token:randomUUID(),expires_in:28800};
  const f=renewalFixture(async(route,data)=>{
    calls++;
    assert.equal(route,'/login/oauth/access_token');
    assert.equal(data.client_id,f.rec.client_id);
    assert.equal(data.refresh_token,f.rec.refresh_token);
    return pair;
  });
  await f.renew();
  assert.equal(calls,0);
  f.tick(27900000);
  await Promise.all([f.renew(),f.renew(f.rec.access_token)]);
  await f.renew(f.rec.access_token);
  assert.equal(calls,1);
  assert.equal(f.read().last_used,f.rec.obtained_at);
  assert.equal(f.read().refresh_token,pair.refresh_token);
  f.tick(31*86400000);
  await f.renew();
  assert.equal(calls,1);
});

test('late refresh cannot overwrite logout or another login',async()=>{
  for (const replacement of [null,{access_token:randomUUID()}]){
    const f=renewalFixture(async()=>({access_token:randomUUID(),refresh_token:randomUUID()}));
    const task=f.renew(f.rec.access_token);
    f.replace(replacement);
    await task;
    assert.equal(f.read(),replacement);
  }
});

test('temporary errors back off and invalid client is distinct from revoked authorization',async()=>{
  let attempts=0;
  const f=renewalFixture(async()=>{if(!attempts++)throw Error();return {error:'incorrect_client_credentials'}});
  f.tick(28800000);
  await f.renew();
  await f.renew();
  assert.equal(attempts,1);
  assert.equal(f.issue(f.read()),'network');
  f.tick(60000);
  await f.renew();
  assert.equal(f.issue(f.read()),'incorrect_client_credentials');
  assert.equal(f.read(),f.rec);
});
