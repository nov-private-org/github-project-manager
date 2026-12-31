'use strict';
// Isolated, in-memory synthetic HTTP service for the six research seats. This
// is never loaded by production. No real data, secrets, models or external calls.
const {PGlite}=require(process.env.GPM_RADAR_TEST_PGLITE);
const http=require('node:http');
const fs=require('node:fs');
const path=require('node:path');
const {createCoreApi}=require('../core-api/http');
const profiles=require('../core-api/owner-profile');
const {SEAT_ROLES}=require('../core-api/radar-inbox');

(async()=>{
  const db=new PGlite();
  const query=async(s,p)=>{if(!p&&s.includes('CREATE TABLE IF NOT EXISTS api_tokens')){await db.exec(s);return {rows:[],rowCount:0};}const r=await db.query(s,p);return {...r,rowCount:r.affectedRows??r.rows.length};};
  const pool={query,connect:async()=>({query,release(){}})};
  const core=createCoreApi({pool,enableTimers:false,inboxDbPath:'/tmp/nonexistent-owner-profile-seats.sqlite',logger:{warn(){}}});
  await core.ensureReady();
  const profile=await profiles.putProfile(pool,{version:1,profile:{statements:[
    {id:'maxStartupCny',category:'synthetic-test',statement:'Synthetic budget, not owner information',kind:'explicit',confidence:1,source:'synthetic test only',asOf:null,value:1234},
    {id:'privateNarrative',category:'synthetic-private',statement:'SYNTHETIC_PRIVATE_CANARY_DO_NOT_EXPOSE',kind:'explicit',confidence:1,source:'synthetic test only',asOf:null,value:'SYNTHETIC_PRIVATE_CANARY_DO_NOT_EXPOSE'},
  ]}},{expectedRevision:0,actor:'synthetic-only'});
  // Owner routes are deliberately unavailable on this fixture service. Each
  // seat has its own synthetic least-privilege credential, not a shared token.
  const server=http.createServer((req,res)=>core.handle(req,res,new URL(req.url,'http://localhost'),{ownerSession:false}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const seats=[];
  for(const role of SEAT_ROLES){
    const issued=await core.service.createToken({name:'synthetic-'+role.id,scopes:['radar:read']});
    seats.push({id:role.id,base:'http://127.0.0.1:'+server.address().port,token:issued.token,expectedRevision:profile.revision,expectedDigest:profile.digest});
  }
  if(['--self-check','--check-seat'].includes(process.argv[2])){
    const assert=require('node:assert/strict');
    const requested=process.argv[3];
    const selected=requested?seats.filter(s=>s.id===requested):seats;
    assert.ok(selected.length,'unknown synthetic seat');
    try{
      for(const seat of selected){
        for(const endpoint of ['/api/v2/radar/profile','/api/v2/radar/plan','/api/v2/agent/instructions?workflow=radar']){
          const response=await fetch(seat.base+endpoint,{headers:{authorization:'Bearer '+seat.token}});
          assert.equal(response.status,200,endpoint);
          const body=await response.json();
          assert.equal(body.owner_profile?.revision,profile.revision);assert.equal(body.owner_profile?.digest,profile.digest);
          assert.ok(!JSON.stringify(body).includes('SYNTHETIC_PRIVATE_CANARY_DO_NOT_EXPOSE'));
        }
        const denied=await fetch(seat.base+'/api/v2/owner/profile',{headers:{authorization:'Bearer '+seat.token}});
        assert.equal(denied.status,403);
        console.log(JSON.stringify({seat:seat.id,revision:profile.revision,digest:profile.digest,readChecks:3,ownerDenied:denied.status,canaryExposed:false}));
      }
    }finally{await new Promise(r=>server.close(r));await db.close();}
    return;
  }
  // Keep credentials outside the git checkout, within a dedicated private
  // workspace directory (the host may mount /tmp and the test sandbox RO).
  const parent=path.resolve(__dirname,'..','..','seat-local');
  fs.mkdirSync(parent,{mode:0o700,recursive:true});
  fs.chmodSync(parent,0o700);
  const directory=fs.mkdtempSync(path.join(parent,'run-'));
  for(const {id,...seat} of seats)fs.writeFileSync(path.join(directory,id+'.json'),JSON.stringify(seat),{mode:0o600});
  console.log('SYNTHETIC_SEAT_FILES='+directory);
  const close=async()=>{await new Promise(r=>server.close(r));await db.close();fs.rmSync(directory,{recursive:true,force:true});};
  process.on('SIGTERM',()=>close().then(()=>process.exit(0)));
  process.on('SIGINT',()=>close().then(()=>process.exit(0)));
  // Hard time box for a temporary service. Files are removed on shutdown.
  setTimeout(()=>close().then(()=>process.exit(0)),10*60*1000).unref();
})().catch(e=>{console.error(e.message);process.exitCode=1;});
