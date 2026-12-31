'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {holdIndex,held,canonicalURL,candidateFrom,deduplicate,priorScreen,compareReview,buildRuntimeIndex}=require('../scripts/owner-history-review');
const {evaluateCandidate}=require('../core-api/owner-match');
const index=require('../core-api/owner-history-index');
const NOW='2026-12-31';
const profile={revision:1,digest:'synthetic-only',profile:{statements:[]},version:1};
const emptyHolds=holdIndex({});
function appearance(key,title,raw={},kind='archive'){
  return {key,provenance:'synthetic',kind,title,id:raw.id??null,decision:raw.decision??null,
    raw,urls:raw.links??[]};
}
test('legacy claims / projections are unknown, never treated as actual payment or owner score',()=>{
  const records=[appearance('old','Synthetic local delivery offer',{decision:'pass',claims:[{metric:'unclear',value:null,source_level:'self_report',verified:'pending'}],
    economics:{net:123456},sources:[{id:'old',url:'https://shop.synthetic.org/page',access:'indexed',role:'origin'}]})];
  const result=compareReview({records,holds:emptyHolds,coverage:{}},profile,evaluateCandidate,NOW);
  assert.equal(result.records[0].scoreKnown,null);
  assert.equal(result.records[0].transaction,'unknown');
  assert.equal(result.records[0].legacyTransactionLabel,'legacy-self-reported-or-L2');
  assert.equal(result.records[0].pilotEligible,false);
  assert.equal(result.top3,null);
  assert.equal(result.totals.historicalEliminatedClusters,1);
});
test('hold domain, path, historical prose reason and limited permission are closed',()=>{
  const h=holdIndex({'synthetic.org':{status:'scope_limited'},'other.org/source':'legacy reason','https://third.org/old?hl=ko':{status:'hold'}});
  assert.equal(held('https://www.synthetic.org/article',h),true);
  assert.equal(held('https://other.org/source?utm_medium=x',h),true);
  assert.equal(held('https://other.org/other',h),false);
  assert.equal(held('https://third.org/old?hl=ko',h),true);
  assert.equal(canonicalURL('https://other.org/a?sku=1&utm_medium=x'),'https://other.org/a?sku=1');
});
test('identical title is deduped, generic seat title not; shared source is a human-review near-neighbor',()=>{
  const rows=[
    appearance('a','Synthetic small service alpha',{links:['https://shop.synthetic.org/item']}),
    appearance('b','Synthetic small service alpha!'),
    appearance('c','Synthetic unrelated delivery beta',{links:['https://shop.synthetic.org/item']}),
    appearance('d','专业服务'),appearance('e','专业服务')
  ].map(r=>({...r,candidate:candidateFrom(r,emptyHolds)}));
  const d=deduplicate(rows);
  assert.equal(d.find(0),d.find(1));assert.notEqual(d.find(0),d.find(2));assert.notEqual(d.find(3),d.find(4));
  assert.ok(d.nearGroups.has(d.find(0)));assert.equal(d.clusters.size,4);
});
test('unknown or held references cannot be promoted to structured facts',()=>{
  const r=appearance('x','Synthetic source fixture',{candidate:{sources:[{id:'s',kind:'official',access:'readable',permission:'public',url:'https://held.synthetic.org/doc'}],
    facts:{actualPayment:{value:{amount:1},source_ids:['s'],locator:'line'}},fields:{payingCustomer:{value:'synthetic shops',source_ids:['s'],locator:'line'}}}});
  assert.deepEqual(candidateFrom(r,holdIndex({'held.synthetic.org':{status:'hold'}})).facts,{});
  assert.deepEqual(candidateFrom(r,holdIndex({'held.synthetic.org':{status:'hold'}})).fields,{});
});
test('all index records hash-only; prior rejected entry and restricted source remain stop, close semantic neighbor is human review',()=>{
  const prior=index.makeEntry({customer:'Synthetic small workshop',pain:'Failed package collection',delivery:'Collect and confirm mock packages',title:'Synthetic package collection',sources:['https://demo.synthetic.org/item']},
    {key:'test',status:'rejected',reason:'historical-screened'});
  const hold=index.holdEntry('held.synthetic.org',{domain:true});
  const manifest=index.makeManifest([prior,hold],{historyRows:1,holdRows:1});
  assert.ok(!JSON.stringify(manifest).includes('Synthetic small workshop'));
  assert.ok(!JSON.stringify(manifest).includes('held.synthetic.org'));
  assert.equal(index.lookupManifest(manifest,{title:'Synthetic package collection'}).status,'stop');
  assert.equal(index.lookupManifest(manifest,{title:'Synthetic unrelated ordinary item',sources:['https://held.synthetic.org/a']}).reasonCode,'restricted-source');
  assert.equal(index.lookupManifest(manifest,{title:'Synthetic another deliverable',sources:['https://demo.synthetic.org/item']}).status,'human_review');
  assert.equal(index.lookupManifest(manifest,{title:'Completely unrelated craft example'}).status,'clear');
  assert.throws(()=>index.lookupManifest({...manifest,batchId:'0'.repeat(64)},{title:'example'}),/digest mismatch/);
  assert.equal(priorScreen({kind:'task',raw:{project:'创业雷达',economics:{verdict:'证据不足'}},decision:'pending_approval'}),'historically-screened');
});
test('historical case becomes private manifest entry, not raw title or narrative',()=>{
  const corpus={records:[appearance('a','Synthetic old excluded case',{decision:'筛退',links:['https://demo.synthetic.org/a']})],
    holds:holdIndex({'restricted.synthetic.org':{status:'hold'}}),coverage:{archiveFiles:1,indexRows:1,indexMatched:1,errors:[]}};
  const review=compareReview(corpus,profile,evaluateCandidate,NOW);
  const m=buildRuntimeIndex(corpus,review);
  assert.equal(m.entries.length,2);
  assert.ok(!JSON.stringify(m).includes('Synthetic old excluded case'));
  assert.equal(index.lookupManifest(m,{title:'Synthetic old excluded case'}).status,'stop');
});
test('empty database fails closed, unauthorized imports and approvals rejected',async()=>{
  const executor={query:async()=>({rows:[]})};
  assert.equal((await index.lookup(executor,{title:'Synthetic candidate new'})).status,'unavailable');
  await assert.rejects(index.checkIntake(executor,{title:'Synthetic candidate new'}),e=>e.status===409);
  await assert.rejects(index.importIndex(null,{},{}),e=>e.status===403);
  await assert.rejects(index.approveMaterialChange(null,{},{}),e=>e.status===403);
});
test('unapproved material change cannot skip a historic rejection; approval bound to specific material and cohort',async()=>{
  const prior=index.makeEntry({title:'Synthetic historically rejected item'},{key:'a',status:'rejected',reason:'historical-screened'});
  const body={title:'Synthetic historically rejected item',sources:['https://proof.synthetic.org/updated'],
    materialChange:{entryKeys:[prior.entryKey],explanation:'Synthetic new independent evidence',evidenceSource:'https://proof.synthetic.org/updated',observedAt:'2026-01-01'}};
  const q=index.identity(body);
  let approved=false;
  const executor={query:async(sql,args)=>{
    if(sql.includes('pg_advisory_xact_lock'))return {rows:[]};
    if(sql.includes('SELECT batch_id'))return {rows:[{batch_id:'a'.repeat(64)}]};
    if(sql.includes('owner_history_change_approvals'))return {rows:approved&&args[1]===q.candidateDigest&&args[2]===q.materialDigest?[{entry_keys:[prior.entryKey]}]:[]};
    if(sql.includes('owner_history_index_entries'))return {rows:[{entry_key:prior.entryKey,status:prior.status,reason:prior.reason,aliases:prior.aliases,terms:prior.terms}]};
    throw Error('unexpected SQL');
  }};
  assert.equal((await index.lookup(executor,body)).status,'human_review');
  await assert.rejects(index.checkIntake(executor,body),e=>e.status===409);
  approved=true;
  assert.equal((await index.lookup(executor,body)).status,'approved_revisit');
  assert.equal((await index.lookup(executor,{...body,materialChange:{...body.materialChange,explanation:'Unapproved changed material'}})).status,'human_review');
});
test('old source name-only hold is retained without publishing names',()=>{
  const h=holdIndex({'MockRestricted (legacy source)':{status:'hold'}});
  assert.equal(h.labels.size,1);
  const m=index.makeManifest([index.holdEntry([...h.labels][0],{label:true})],{holdRows:1});
  assert.equal(index.lookupManifest(m,{title:'MockRestricted store alternative',sources:['https://mockrestricted.synthetic.org/product']}).status,'stop');
});
test('real isolated SQL import, idempotency, lookup and owner-only material change', {skip:!process.env.GPM_RADAR_TEST_PGLITE}, async()=>{
  const fs=require('node:fs');
  const path=require('node:path');
  const {PGlite}=require(process.env.GPM_RADAR_TEST_PGLITE);
  const db=new PGlite();
  try{
    await db.exec(fs.readFileSync(path.join(__dirname,'../core-api/migrations.sql'),'utf8'));
    const query=async(s,p)=>db.query(s,p);
    const pool={query,connect:async()=>({query,release(){}})};
    const e=index.makeEntry({title:'Synthetic rejected item',sources:['https://synthetic.org/item']},{key:'test',status:'rejected',reason:'historical-screened'});
    const h=index.holdEntry('blocked.synthetic.org',{domain:true});
    const m=index.makeManifest([e,h],{historyRows:1,holdRows:1});
    await index.importIndex(pool,m,{isOwner:true});
    await index.importIndex(pool,m,{isOwner:true});
    assert.equal((await index.lookup(pool,{title:'Synthetic rejected item'})).status,'stop');
    const b={title:'Synthetic rejected item',sources:['https://synthetic.org/update'],
      materialChange:{entryKeys:[e.entryKey],explanation:'Synthetic dated material revision',evidenceSource:'https://synthetic.org/update',observedAt:'2026-01-01'}};
    assert.equal((await index.lookup(pool,b)).status,'human_review');
    await index.approveMaterialChange(pool,b,{isOwner:true});
    assert.equal((await index.lookup(pool,b)).status,'approved_revisit');
    assert.equal((await index.lookup(pool,{title:'Synthetic unrelated',sources:['https://blocked.synthetic.org/a']})).reasonCode,'restricted-source');
    assert.equal((await db.query('select count(*)::int as count from owner_history_index_entries')).rows[0].count,2);
  }finally{await db.close();}
});
