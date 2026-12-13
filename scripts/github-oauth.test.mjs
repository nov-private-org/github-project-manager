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
    AUTH_FILE:'memory',settings:()=>({}),auth:()=>record,writeJson:(_,v)=>{record=v},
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
