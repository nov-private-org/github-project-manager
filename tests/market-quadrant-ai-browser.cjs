'use strict';
// Opt-in test using existing local Chrome + Playwright, real GPM API + isolated PG.
const assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const {PGlite}=require(process.env.GPM_RADAR_TEST_PGLITE);
const {chromium}=require(process.env.GPM_TEST_PLAYWRIGHT||'playwright');
const ai=require('../core-api/market-quadrant-ai');
const db=new PGlite(),pool={query:async(s,p)=>!p&&s.includes('CREATE TABLE IF NOT EXISTS api_tokens')?(await db.exec(s),{rows:[],rowCount:0}):db.query(s,p)};
const dist=path.resolve(__dirname,'../web/dist');
const owner={type:'owner',name:'synthetic owner'};
(async()=>{
 const core=require('../core-api/http').createCoreApi({pool,enableTimers:false,inboxDbPath:'/tmp/nonexistent-market-browser.sqlite',logger:{warn(){}}});
 await core.ensureReady();
 await pool.query("INSERT INTO idea_modules(id,title,summary) VALUES('m1','测试商业灵感','合成上下文')");
 await pool.query("INSERT INTO quests(id,title,instruction,acceptance,quest_type,project,deliverable_type,deliverable_desc,module_id) VALUES('q1','测试商业任务','合成','合成验收','main','synthetic','doc','result','m1')");
 for(const kind of ['module','quest']){
  const r=(await ai.queue(pool,owner,{kind,source:kind==='module'?'daily':null})).items[0];
  await ai.submit(pool,owner,{kind,id:r.id,input_version:r.input_version,expectedRevision:r.revision,status:'estimated',saturation:50,saturation_low:25,saturation_high:75,annual:118800,annual_low:59400,annual_high:237600,basis:'合成假设，不代表成交',sources:[],confidence:'low',formula:'99元 × 每月100人 × 12 = 118800元',dimensions:{direct_competitors:19,leader_coverage:12.5,substitutes:6,acquisition_crowding:12.5},missing_dimensions:['leader_coverage','acquisition_crowding']});
 }
 const server=http.createServer((req,res)=>{
  const u=new URL(req.url,'http://localhost');
  if(u.pathname.startsWith('/api/v2/'))return core.handle(req,res,u,{ownerSession:true,trustedBoard:true,actor:'isolated-owner'});
  if(u.pathname.startsWith('/api/')){res.setHeader('Content-Type','application/json');return res.end(JSON.stringify({alerts:[],items:[]}));}
  let f=path.join(dist,u.pathname);if(!f.startsWith(dist)){res.statusCode=403;return res.end();}
  if(!fs.existsSync(f)||fs.statSync(f).isDirectory())f=path.join(dist,'index.html');
  res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml'})[path.extname(f)]||'application/octet-stream');
  return fs.createReadStream(f).pipe(res);
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const base='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({executablePath:process.env.GPM_TEST_CHROMIUM,headless:true,args:['--no-sandbox']});
 try{
 for(const width of [1363,390,320]){
  const p=await browser.newPage({viewport:{width,height:850},hasTouch:width<500,reducedMotion:'reduce'}),errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  await p.route('**/*',r=>r.request().url().startsWith(base+'/')?r.continue():r.abort());
  for(const [url,title] of [['/radar?view=modules#radar','测试商业灵感'],['/radar#radar','测试商业灵感'],['/radar#quests','测试商业任务'],['/m?tab=ideas','测试商业灵感'],['/m?tab=business','测试商业灵感'],['/m?tab=quests','测试商业任务']]){
   await p.goto(base+url);const mq=p.getByTestId('market-quadrant');await mq.locator('.mq-estimated').waitFor();
   assert.equal(await mq.locator('.mq-estimated').count(),1);
   await mq.getByRole('button',{name:title,exact:true}).click();
   const body=await mq.getByLabel('评估详情',{exact:true}).innerText();
   assert.match(body,/25–75/);assert.match(body,/99元 × 每月100人 × 12/);assert.match(body,/待复核|未人工审核/);assert.match(body,/来源记录/);
   assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  }
  assert.deepEqual(errors,[]);await p.close();
  console.log('PASS',width,'six real API routes: estimate dot, conditional ranges, provenance, no horizontal overflow');
 }
 }finally{await browser.close();await new Promise(r=>server.close(r));await db.close();}
})().catch(e=>{console.error(e);process.exit(1)});
