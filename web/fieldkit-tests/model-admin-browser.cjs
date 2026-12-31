// Built UI regression with synthetic API responses, no production connection.
const assert=require('node:assert/strict');
const http=require('node:http');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {chromium}=require('playwright');
const dist=path.resolve(__dirname,'../dist');
const DS='workbuddy-ai/deepseek-v4.1-flash',HY='workbuddy-ai/hy4.1-flash',KIMI='workbuddy-ai/kimi-k3.2-flash';
const evidence=process.env.GPM_UI_SCREENSHOT_DIR||fs.mkdtempSync(path.join(os.tmpdir(),'gpm-quota-ui-'));
fs.mkdirSync(evidence,{recursive:true});
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp'};
const server=http.createServer((req,res)=>{
  const url=new URL(req.url,'http://local');
  const rel=url.pathname.startsWith('/assets/')||url.pathname.endsWith('.svg')?url.pathname:'/index.html';
  const file=path.resolve(dist,'.'+rel);
  if(!file.startsWith(dist+path.sep)||!fs.existsSync(file)){res.writeHead(404);res.end();return;}
  res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream'});
  fs.createReadStream(file).pipe(res);
});
function qa(){
  const now=Date.now(),model=(model,limit,calls,ok,used)=>({model,limit,hours:24,remaining:limit==null?null:limit-used,missing:0,calls,ok,used,availableCalls:null});
  const quota={models:[model(HY,null,0,0,0),model(DS,50000000,1,0,0),model(KIMI,25000000,0,0,0)],credits:{remaining:25,limit:210},synced:true,asOf:now};
  const policy={id:'gpm-synthetic-free',members:[HY,DS],paused:false,free:true};
  const models=[{id:HY,free:true},{id:DS,free:true},{id:KIMI,free:false}];
  const success={kind:'magpie',model:DS,at:now-60000,status:200,total:844,credits:0,input:592,output:252};
  const unverified={kind:'unverified',model:DS,at:now-10000,status:200};
  return {policy,models,quota,success,unverified};
}
(async()=>{
  await new Promise((ok,fail)=>server.once('error',fail).listen(0,'127.0.0.1',ok));
  const origin='http://127.0.0.1:'+server.address().port;
  let browser,checks=0,catalogFail=false,tokenBlocked=false,boundary='',post=0;
  const check=(condition,name)=>{assert.ok(condition,name);checks++;console.log('PASS '+name);};
  try{
    browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
    const context=await browser.newContext({viewport:{width:1440,height:900},reducedMotion:'reduce'});
    await context.route('**/*',async route=>{
      const u=new URL(route.request().url());
      if(u.origin!==origin)return route.abort();
      if(!u.pathname.startsWith('/api/'))return route.continue();
      if(route.request().method()!=='GET'){post++;return route.fulfill({status:403,json:{error:'fixture refuses writes'}});}
      const x=qa();
      if(tokenBlocked){x.quota.credits.remaining=106;const m=x.quota.models.find(row=>row.model===DS);m.remaining=m.limit/2+4096;m.used=m.limit-m.remaining;}
      if(boundary){x.quota.credits.remaining=200;
        const m=x.quota.models.find(row=>row.model===DS);
        if(boundary==='invalid')delete m.missing;
        if(boundary==='stale')x.quota.asOf-=300000;
        if(boundary==='cooldown')m.until=Date.now()+60000;
        if(boundary==='nonfree-binding')x.policy.free=false;
      }
      if(u.pathname==='/api/models/magpie')return route.fulfill(catalogFail?
        {status:503,json:{error:'synthetic catalogue offline'}}:{json:{models:x.models,policy:x.policy}});
      if(u.pathname==='/api/models/routes'){
        const common={quota:x.quota,limit:16,used:0,checkedAt:Date.now()};
        if(u.searchParams.has('overview'))return route.fulfill(boundary==='snapshot-failed'?{status:503,json:{error:'synthetic snapshot offline'}}:{json:common,headers:{Date:new Date().toUTCString()}});
        return route.fulfill({headers:{Date:new Date().toUTCString()},json:{...common,policy:x.policy,installed:false,doubao:false,paid:[],vendors:[],cool:{},
          log:u.searchParams.get('app')==='vt'?[x.success]:[x.unverified,x.success]}});
      }
      if(u.pathname==='/api/models/resources')return route.fulfill({json:{at:Date.now(),disk:{total:10737418240,available:5368709120,percent:50,level:0},memory:{total:10737418240,available:5368709120,percent:50,level:0},cpu:null}});
      if(u.pathname==='/api/briefing')return route.fulfill({json:{at:Date.now()/1000,sources:[],items:[]}});
      return route.fulfill({status:404,json:{error:'fixture not implemented'}});
    });
    const page=await context.newPage(), errors=[],consoleErrors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('console',m=>{if(m.type()==='error')consoleErrors.push(m.text());});
    const modelCard=id=>page.getByRole('article',{name:id,exact:true});
    const body=()=>page.locator('main.model-admin');
    async function open(url){
      await page.goto(origin+url);
      await page.locator('.overview .qk-panel').waitFor();
      await page.getByText('账号共享积分 ≠ 免费模型费率', {exact:false}).first().waitFor();
      check(new URL(page.url()).pathname===url.split('?')[0],url+' page identity');
      check(await body().isVisible(),url+' rendered');
    }
    await open('/admin/models');
    let ds=modelCard('WorkBuddy · deepseek-v4.1-flash'),hy=modelCard('WorkBuddy · HY4.1 Flash'),kimi=modelCard('WorkBuddy · kimi-k3.2-flash');
    check((await ds.innerText()).includes('本地保护中')&&(await ds.innerText()).includes('最近已核成功')&&(await ds.innerText()).includes('0 积分'),'DeepSeek blocked plus historical verified zero-credit sample');
    check((await ds.innerText()).includes('HTTP 200 · 对账未核实')&&await ds.getByRole('img').count()===0,'unverified 200 not promoted to success or available meter');
    check((await hy.innerText()).includes('目录零价')&&(await hy.innerText()).includes('未实测')&&await hy.getByRole('img').count()===0,'HY eligible but untested and blocked');
    check((await kimi.innerText()).includes('目录非免费')&&(await kimi.innerText()).includes('未绑定')&&!(await kimi.innerText()).includes('100%')&&await kimi.getByRole('img').count()===0,'Kimi no available full meter');
    check((await body().innerText()).includes('保留线 105')&&(await body().innerText()).includes('不发上游推理请求'),'local reserve policy explicitly displayed');
    check((await body().innerText()).includes('当前服务器未安装'),'Doubao installation state shown');
    await page.locator('.overview').screenshot({path:path.join(evidence,'gpm-quota-desktop.png')});
    await page.locator('label').filter({hasText:'豆包 CLI'}).first().click();
    await page.locator('.overview[data-channel="doubao"]').waitFor();
    check((await page.locator('.overview').innerText()).includes('当前服务器未安装'),'channel interaction shows CLI state');
    await page.locator('label').filter({hasText:'WorkBuddy'}).first().click();
    await page.locator('.overview[data-channel="workbuddy"]').waitFor();
    check(await modelCard('WorkBuddy · kimi-k3.2-flash').isVisible(),'return to WorkBuddy renders correct cards');
    await open('/admin/vt');
    check((await body().innerText()).includes('Video Transcriber · 摘要线路管理'),'VT actual summary route');
    check((await modelCard('WorkBuddy · deepseek-v4.1-flash').innerText()).includes('已核成功')&&(await body().innerText()).includes('当前应用最近实测'),'VT real receipt status table');
    await page.locator('main.model-admin .ant-card').filter({hasText:'WorkBuddy AI · 路由组'}).first().screenshot({path:path.join(evidence,'vt-summary-desktop.png')});
    await page.setViewportSize({width:390,height:844});
    await open('/admin/vt?view=quota');
    check(await modelCard('WorkBuddy · kimi-k3.2-flash').count()===1,'standalone mobile still uses live catalogue');
    const width=await page.evaluate(()=>({cw:document.documentElement.clientWidth,sw:document.documentElement.scrollWidth,main:document.querySelector('main.model-admin').clientWidth,inner:document.querySelector('main.model-admin').scrollWidth}));
    check(width.sw<=width.cw+1&&width.inner<=width.main+1,'390px no page horizontal overflow');
    await page.locator('.overview').screenshot({path:path.join(evidence,'vt-quota-mobile.png')});
    tokenBlocked=true;
    await page.getByRole('button',{name:'刷新额度'}).click();
    await page.getByText('Token 本地保护中',{exact:true}).first().waitFor();
    const dsProbe=await modelCard('WorkBuddy · deepseek-v4.1-flash').innerText();
    check(dsProbe.includes('4096')&&dsProbe.includes('不发上游请求')&&await modelCard('WorkBuddy · deepseek-v4.1-flash').getByRole('img').count()===0,'106 credits does not override token reserve');
    tokenBlocked=false;boundary='invalid';
    await page.getByRole('button',{name:'刷新额度'}).click();
    await page.getByText('Token 读数待核',{exact:true}).first().waitFor();
    check(await modelCard('WorkBuddy · deepseek-v4.1-flash').getByRole('img').count()===0,'incomplete meter cannot show full green quota');
    boundary='stale';
    await page.evaluate(()=>{window.__realWallClock=Date.now;Date.now=()=>window.__realWallClock()-150000;});
    await page.getByRole('button',{name:'刷新额度'}).click();
    await page.getByText('200 / 210 点 · 仅历史余额',{exact:true}).waitFor();
    check(await modelCard('WorkBuddy · deepseek-v4.1-flash').getByRole('img').count()===0,'server clock rejects stale quota despite slow device clock');
    await page.evaluate(()=>{Date.now=window.__realWallClock;delete window.__realWallClock;});
    boundary='cooldown';
    await page.getByRole('button',{name:'刷新额度'}).click();
    await page.getByText('限流冷却中',{exact:true}).first().waitFor();
    check(await modelCard('WorkBuddy · deepseek-v4.1-flash').getByRole('img').count()===0,'future cooldown suppresses availability meter');
    boundary='nonfree-binding';
    await page.getByRole('button',{name:'刷新额度'}).click();
    await page.getByText('绑定待核',{exact:true}).first().waitFor();
    check(await modelCard('WorkBuddy · deepseek-v4.1-flash').getByRole('img').count()===0,'unverified free binding is not presented as available');
    boundary='snapshot-failed';
    await page.getByRole('button',{name:'刷新额度'}).click();
    await page.getByText('暂时无法更新，保留上次额度快照').waitFor();
    check(await modelCard('WorkBuddy · deepseek-v4.1-flash').getByRole('img').count()===0,'failed refresh retains historical balance, not available quota');
    boundary='';catalogFail=true;
    await page.getByRole('button',{name:'刷新额度'}).click();
    await page.getByText('WorkBuddy 模型目录不可读，免费资格待核，不显示可用模型额度').waitFor();
    kimi=modelCard('WorkBuddy · kimi-k3.2-flash');
    check((await kimi.innerText()).includes('资格待核')&&!(await kimi.innerText()).includes('目录非免费')&&await kimi.getByRole('img').count()===0,'catalogue outage unknown not assumed paid/free and no meter');
    check(post===0,'all browser calls read-only');
    check(errors.length===0,'zero page errors');
    console.log(JSON.stringify({checks,post,errors,consoleErrors:consoleErrors.filter(x=>!x.includes('503')).slice(0,5),screenshots:evidence}));
  }finally{if(browser)await browser.close();server.close();}
})().catch(e=>{console.error(e.stack);process.exitCode=1;});
