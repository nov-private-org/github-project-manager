'use strict';
const path=require('node:path'),fs=require('node:fs'),os=require('node:os');
const {randomUUID}=require('node:crypto');
const queue=require('../draft-publish');
const {digest}=require('../drafts');
const root=path.join(os.homedir(),'.local/share/gpm-xhs');
const auth=path.join(root,'session.json');
const url='https://creator.xiaohongshu.com/publish/publish';
const creator=page=>new URL(page.url()).origin===new URL(url).origin;
const delay=n=>new Promise(r=>setTimeout(r,n));
function session(){
  try{return JSON.parse(fs.readFileSync(auth,'utf8'))}catch{return {}}
}
async function browse(state,fn){
  const {chromium}=require(path.join(root,'node_modules/playwright-core'));
  const browser=await chromium.launch({channel:'chrome',headless:false,chromiumSandbox:true,args:['--no-proxy-server']});
  try{
    const ctx=await browser.newContext({storageState:state,locale:'zh-CN'});
    const page=await ctx.newPage();
    page.setDefaultTimeout(18000);
    await page.goto(url,{waitUntil:'domcontentloaded'});
    return await fn(page,ctx);
  }finally{await browser.close()}
}
const tab=p=>p.locator('div.creator-tab:visible').filter({hasText:'上传图文'}).first();
async function login(){
  await browse(undefined,async(page,ctx)=>{
    await tab(page).waitFor({timeout:180000});
    if(!creator(page))throw Error();
    const state=await ctx.storageState();
    if(!state.cookies.some(c=>c.domain.endsWith('xiaohongshu.com')))throw Error();
    fs.writeFileSync(auth+'.tmp',JSON.stringify({state,id:randomUUID()}),{mode:0o600});
    fs.renameSync(auth+'.tmp',auth);
  });
}
async function fill(page,data,files,check,mark){
  await tab(page).click();
  if(!creator(page))throw Error();
  await page.locator('input.upload-input[type=file]').last().setInputFiles(files);
  const previews=page.locator('.img-preview-area .pr');
  await previews.nth(files.length-1).waitFor({timeout:60000});
  const title=page.locator('div.d-input input:visible').first();
  const body=page.locator('div[role=textbox][contenteditable=true]:visible,div.tiptap[contenteditable=true]:visible,div.ql-editor:visible').first();
  await title.fill(data.title);
  await body.fill(data.body);
  await body.blur();
  const button=page.locator('xhs-publish-btn:not([is-publish=false]):not([submit-disabled=true]):visible,.publish-page-publish-btn button.bg-red:visible').first();
  await button.waitFor();
  await check();
  const norm=s=>s.replace(/\r/g,'').replace(/\n+/g,'\n').trim();
  if(!creator(page)||await previews.count()!==files.length||await title.inputValue()!==data.title||
     norm(await body.innerText())!==norm(data.body)||await page.getByText(/请完成验证|安全验证|扫码登录/).first().isVisible())throw Error();
  mark();
  await button.click({timeout:5000});
  await page.getByText(/^(笔记)?发布成功[！!]?$/).first().waitFor({timeout:20000});
  if(!creator(page))throw Error();
}
async function publish(db,job){
  let clicked=false,state='failed',info='请检查登录、图片或发布页面后重新安排';
  try{
    const account=session();
    if(!account.id||account.id!==job.session)throw Error();
    const data=await queue.load(db,job.day,job.revision);
    const {rows}=await db.query('SELECT key,content FROM blobs WHERE key=ANY($1)',[data.images.map(n=>'drafts/'+n)]);
    const files=data.images.map(name=>{
      const buffer=Buffer.from(rows.find(r=>r.key==='drafts/'+name).content,'base64');
      if(digest(buffer)+'.png'!==name)throw Error();
      return {name,mimeType:'image/png',buffer};
    });
    await browse(account.state,page=>fill(page,data,files,async()=>{
      const current=await queue.load(db,job.day,job.revision);
      if(JSON.stringify(data)!==JSON.stringify(current)||Date.now()-job.due>300000||session().id!==job.session)throw Error();
    },()=>{clicked=true}));
    state='submitted';info='页面提示发布成功，请在创作中心核对审核结果';
  }catch(e){
    if(clicked){state='unknown';info='已尝试提交，请先核对平台记录，不自动重发'}
    else if(e.status===409)info=e.message;
  }
  await db.query('UPDATE gpm_xhs_jobs SET state=$2,info=$3,changed=now() WHERE ticket=$1 AND state=\'running\'',[job.ticket,state,info]);
}
async function main(){
  process.umask(0o077);
  const db=require('../core-api/db').createPool();
  await db.query(queue.schema);
  let info='',busy=false;
  const beat=()=>db.query('UPDATE gpm_xhs_device SET seen=now(),session=$1,info=$2',[session().id||null,info]);
  setInterval(()=>{if(busy)beat().catch(()=>{})},15000).unref();
  for(;;){
    try{
      await beat();
      const r=await db.query("UPDATE gpm_xhs_device SET login=NULL WHERE login IS NOT NULL RETURNING login>now()-interval '60 seconds' AS fresh");
      busy=true;
      if(r.rows[0]?.fresh){
        fs.rmSync(auth,{force:true});
        info='请在 Ubuntu 的 Chrome 窗口登录，限时 3 分钟';await beat();
        try{await login();info='桌面账号已连接'}catch{info='未完成登录，请检查 Chrome 或网络后重试'}
      }else{
        const job=await queue.claim(db);
        if(job)await publish(db,job);
      }
    }catch{console.warn('发布服务暂不可用，稍后检查队列')}
    finally{busy=false}
    await delay(12000);
  }
}
if(require.main===module)main().catch(()=>{console.error('发布服务启动失败');process.exitCode=1});
module.exports={fill};
