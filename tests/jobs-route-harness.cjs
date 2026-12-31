'use strict';
// Standalone synthetic harness for jobs-route-browser.cjs. Builds must already exist.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { spawn, execFileSync } = require('node:child_process');
const { feeds } = require('../core-api/city-sources');
const repo = path.resolve(__dirname,'..');
const delay = ms => new Promise(resolve=>setTimeout(resolve,ms));
async function port() {
  const server=net.createServer();
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
  const p=server.address().port;
  await new Promise(resolve=>server.close(resolve)); return p;
}
async function main() {
  assert(fs.existsSync(path.join(repo,'web/dist/index.html')), 'Build web first');
  const pg=process.env.GPM_TEST_PG_BIN;
  const psql=process.env.GPM_TEST_PSQL;
  if (!pg || !psql || !path.isAbsolute(pg) || !path.isAbsolute(psql)) throw Error('Set GPM_TEST_PG_BIN and GPM_TEST_PSQL to absolute local binaries');
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'gpm-jobs-synthetic-'));
  const home=path.join(root,'home'),conf=path.join(root,'conf'),db=path.join(root,'pg');
  for(const dir of [home,conf,conf+'-jobs']) fs.mkdirSync(dir,{mode:0o700});
  const env={HOME:home,PATH:[path.dirname(process.execPath),path.dirname(psql),'/usr/bin','/bin'].join(':'),LANG:'C.UTF-8'};
  if(process.env.GPM_TEST_PG_LIB) env.LD_LIBRARY_PATH=process.env.GPM_TEST_PG_LIB;
  const pgPort=await port(),appPort=await port(),base='http://127.0.0.1:'+appPort;
  const dbUrl='postgresql://synthetic@127.0.0.1:'+pgPort+'/postgres';
  const invoke=(bin,args)=>execFileSync(bin,args,{cwd:repo,env,stdio:'pipe',timeout:60000});
  const now=Date.now(),date=new Date(now+8*3600000).toISOString().slice(0,10);
  const parts=Object.fromEntries(feeds.map(f=>[f.key,{at:now,attempt:now,failed:false,rows:[],pages:1,total:0,scanned:0}]));
  const first={source:'official',sourceName:'合成官网（测试）',direct:true,id:'synthetic-1',title:'合成前端岗位',company:'合成厂商甲',city:'广州',url:'https://example.org/careers?id=1',skills:['React','TypeScript'],roles:['前端'],topics:[],team:'',experience:'3-5年',pay:'CNY 20000–30000 / 月',work:'Remote',start:date,checkedAt:now,since:now,end:'',focus:'前端'};
  const second={...first,id:'synthetic-2',title:'合成未知岗位',company:'合成厂商乙',url:'https://example.org/careers?id=2',city:'深圳',start:'',work:'',experience:'',pay:''};
  parts[feeds[0].key]={...parts[feeds[0].key],rows:[first,second],total:2,scanned:2,received:2,overlap:0};
  fs.writeFileSync(path.join(conf+'-jobs','clean-jobs-cities.json'),JSON.stringify({schema:3,parts,checks:{[first.id]:{url:first.url,state:'matched',at:now,proof:'detail',firstPosted:date}},history:{}}),{mode:0o600});
  // This synthetic previous open-index observation lets the integrated browser
  // check unknown-season filtering and an empty collection through the real
  // HTTP handler without initiating a single outbound request.
  if(process.env.GPM_ROUTE_INTEGRATION_BROWSER==='1'){
    const travelDir=conf+'-travel';fs.mkdirSync(travelDir,{mode:0o700});
    const observedAt=new Date(now-3600001).toISOString();
    const indexRow={id:'wd-Q107635',entityId:'Q107635',indexStatus:'observed',sourceId:'wikidata-cn',provider:'合成来源（测试）',
      place:'合成未知季节实体',country:'国家/地区未知',region:null,category:'unknown',seasons:[],months:[],
      seasonBasis:null,summary:null,publishedDate:null,eventDate:null,sourceUpdatedAt:null,sourceLocator:'合成索引',
      sourceUrl:'https://www.wikidata.org/wiki/Q107635',license:'合成测试数据',licenseUrl:null,
      currentStatus:'unknown',isLive:false,validUntil:null,event:'reference',observedAt,evidence:'open-index'};
    const prior={id:'synthetic-prior',mode:'collect',status:'complete',started:observedAt,finished:observedAt,
      total:1,attempted:1,settled:1,succeeded:1,collected:1,rawCount:1,observations:[indexRow],
      message:'合成历史（测试）',retained:false};
    fs.writeFileSync(path.join(travelDir,'seasonal-travel-v1.json'),JSON.stringify({version:1,runs:[prior],
      indexRows:[indexRow],imported:[],active:null,nextAllowedAt:null}),{mode:0o600});
  }
  const guard=path.join(root,'deny-external.cjs');
  fs.writeFileSync(guard,`
const net=require('node:net'),orig=net.Socket.prototype.connect;
net.Socket.prototype.connect=function(...args){
  const opts=Array.isArray(args[0])?args[0][0]:args[0];
  const host=typeof opts==='object'?opts.host:typeof opts==='number'&&typeof args[1]==='string'?args[1]:undefined;
  if(host&&!['localhost','127.0.0.1','::1'].includes(host)) throw Error('isolated jobs tests: outside network disabled');
  return orig.apply(this,args);
};
const real=globalThis.fetch;
globalThis.fetch=(url,opts)=>{
  const parsed=new URL(typeof url==='string'||url instanceof URL?url:url.url);
  // Exact adapter interception, explicitly synthetic and never a real network call.
  if(process.env.GPM_ROUTES_TRAVEL_FIXTURE==='1'&&parsed.origin==='https://www.wikidata.org'&&parsed.pathname==='/w/api.php'){
    const ids=parsed.searchParams.get('ids')?.split('|')||[];
    if(parsed.searchParams.get('action')!=='wbgetentities'||!ids.includes('Q107635')||ids.length>50||
      opts?.redirect!=='manual'||opts?.credentials!=='omit') return Promise.reject(Error('unexpected travel fixture request'));
    return Promise.resolve(new Response(JSON.stringify({entities:{},success:1}),{headers:{'Content-Type':'application/json'}}));
  }
  if(!['127.0.0.1','localhost','[::1]'].includes(parsed.hostname)) return Promise.reject(Error('isolated jobs tests: outside network disabled'));
  return real(url,opts);
};`,{mode:0o600});
  let app,pgStarted=false;
  try {
    invoke(path.join(pg,'initdb'),['-D',db,'-A','trust','-U','synthetic','--no-locale','-E','UTF8']);
    invoke(path.join(pg,'pg_ctl'),['-D',db,'-l',path.join(root,'pg.log'),'-o',"-h 127.0.0.1 -p "+pgPort+" -k ''",'start']);
    pgStarted=true;
    invoke(psql,[dbUrl,'-c','CREATE TABLE blobs (key text primary key, content text, encoding text, size int, updated_at timestamptz default now())']);
    const log=fs.openSync(path.join(root,'server.log'),'w',0o600);
    app=spawn(process.execPath,['--require',guard,'server.js'],{cwd:repo,env:{...env,DATABASE_URL:dbUrl,REPO_BOARD_HOME:conf,BIND_HOST:'127.0.0.1',PORT:String(appPort),GPM_CORE_API_ENABLE:'0',GPM_ROUTES_TRAVEL_FIXTURE:process.env.GPM_ROUTE_INTEGRATION_BROWSER==='1'?'1':'0'},stdio:['ignore',log,log]});
    fs.closeSync(log);
    for(let i=0;i<40;i++) {
      if(app.exitCode!==null) throw Error('Local server exited');
      try{if((await fetch(base+'/jobs',{signal:AbortSignal.timeout(1000)})).ok) break;}catch{}
      if(i===39)throw Error('Local server not ready');
      await delay(500);
    }
    const browserEnv={...env,GPM_JOBS_TEST_URL:base};
    for(const name of ['GPM_TEST_PLAYWRIGHT','CHROMIUM_BIN']) if(process.env[name]) browserEnv[name]=process.env[name];
    execFileSync(process.execPath,[path.join(__dirname,'jobs-route-browser.cjs')],{cwd:repo,env:browserEnv,stdio:'inherit',timeout:180000});
    if(process.env.GPM_ROUTE_INTEGRATION_BROWSER==='1') {
      const integrationEnv={...browserEnv};
      if(process.env.GPM_ROUTES_SCREENSHOTS)integrationEnv.GPM_ROUTES_SCREENSHOTS=process.env.GPM_ROUTES_SCREENSHOTS;
      execFileSync(process.execPath,[path.join(__dirname,'routes-integration-browser.cjs')],{cwd:repo,env:integrationEnv,stdio:'inherit',timeout:180000});
    }
    console.log('Synthetic harness complete (real SPA and API, no external sources)');
  } catch(e) {
    console.error('Synthetic logs: '+root);
    throw e;
  } finally {
    if(app) {app.kill('SIGTERM'); await Promise.race([new Promise(r=>app.once('exit',r)),delay(1500)]);}
    if(pgStarted) invoke(path.join(pg,'pg_ctl'),['-D',db,'-m','fast','stop']);
  }
}
main().catch(error=>{console.error(error.message);process.exitCode=1});
