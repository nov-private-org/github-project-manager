'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {create:routerCreate}=require('../model-router'),{create:magpieCreate}=require('../magpie-gateway');
const model='workbuddy-ai/deepseek-v4.1-flash',members=[model];
test('A2 uses new owner-bound free model router, unbound/zero quota never calls fallback/CLI/paid',async t=>{
 const home=await fs.mkdtemp(path.join(os.tmpdir(),'gpm-bound-media-'));t.after(()=>fs.rm(home,{recursive:true,force:true}));
 let policy=null,limit=3,used=0,calls=0,paid=0,cli=0,fallback=0;
 const gate=magpieCreate({groups:()=>[{id:'gpm-test',members}],catalog:async()=>[{id:model,free:true}],
   connection:()=>({signedIn:true,safe:true}),read:()=>policy,write:v=>{policy=v;},
   writer:()=>({free:true,dailyLimit:limit}),used:()=>used,bump:()=>used++,
   measure:async()=>({window:'fixture',limit:1000000,left:900000,credits:100,balance:90}),
   fallback:async()=>{fallback++;throw Error('unexpected legacy route');},
   chat:async(_provider,m,_messages,options)=>{assert.equal(m,model);calls++;options.account({model:m,usage:{prompt_tokens:12,completion_tokens:4,total_tokens:16}});return '{"ok":true}';}
 });
 const route=routerCreate({home,free:gate.chat,hasCli:()=>true,cli:async()=>{cli++;throw Error('unexpected cli');},chat:async()=>{paid++;throw Error('unexpected paid');}});
 await route.admin('gpm',{action:'add',vendor:'openai',model:'synthetic',key:'synthetic-only',limit:2});
 await route.admin('gpm',{action:'doubao',enabled:true});
 const run=()=>route.route('gpm',[{role:'user',content:'synthetic'}],{freeOnly:true,requireBound:true,maxTokens:64});
 await assert.rejects(run(),/尚未绑定/);assert.equal(calls,0);
 policy={id:'gpm-test',free:true,members};limit=0;await assert.rejects(run());assert.equal(calls,0);
 limit=undefined;await assert.rejects(run());assert.equal(calls,0);
 limit=1;assert.equal((await run()).model,model);assert.equal(calls,1);assert.equal(used,1);
 await assert.rejects(run());assert.equal(calls,1);assert.deepEqual([fallback,cli,paid],[0,0,0]);
});
