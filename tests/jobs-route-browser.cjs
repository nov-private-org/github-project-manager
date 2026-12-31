'use strict';
// Opt-in actual browser acceptance. The host MUST be a local synthetic GPM server;
// no production jobs, credentials, external clicks or third-party network requests.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.GPM_TEST_PLAYWRIGHT || 'playwright');
const base = process.env.GPM_JOBS_TEST_URL || 'http://127.0.0.1:18855';
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(base)) throw Error('Local synthetic server required');
const get = (path, opts) => fetch(base + path, opts);
const pass = msg => console.log('PASS ' + msg);
async function main() {
  // Actual server route, not a Vite fallback.
  for (const path of ['/jobs', '/jobs/?tab=resume', '/?view=jobs', '/jobs?scope=licensed', '/jobs?mode=classic']) {
    const r=await get(path); assert.equal(r.status,200,path); assert.match(await r.text(), /<html/i);
  }
  const denied = await get('/api/clean-jobs', {method:'POST',headers:{'content-type':'application/json'},body:'{"op":"cities"}'});
  assert.equal(denied.status,403);
  const snapshot = await get('/api/clean-jobs', {method:'POST',headers:{'content-type':'application/json','x-repo-board':'1'},body:'{"op":"cities"}'});
  assert.equal(snapshot.status,200);
  const board = await snapshot.json();
  assert(board.jobs.some(j=>j.id==='synthetic-1'&&!j.review));
  assert(board.jobs.some(j=>j.id==='synthetic-2'&&j.review));
  pass('5 server SPA entries, missing anti-CSRF rejected, synthetic official cache read');
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_BIN||'/tmp/chromium',args:['--no-sandbox','--disable-dev-shm-usage','--no-zygote','--single-process']});
  const ctx = await browser.newContext({viewport:{width:1366,height:900}});
  await ctx.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
  const page=await ctx.newPage();
  const errors=[]; page.on('pageerror',e=>errors.push(e.message)); page.setDefaultTimeout(12000);
  const wait=locator=>locator.waitFor({state:'visible'});
  const row=title=>page.locator('.jh-row-main').filter({hasText:title});
  const nav=page.getByRole('navigation',{name:'纯净招聘',exact:true});
  const mainNav=page.getByRole('navigation',{name:'主导航',exact:true});
  const tab=name=>nav.getByRole('button',{name});
  const controls=page.getByRole('group',{name:'岗位范围'});
  try {
    await page.goto(base+'/jobs');
    await wait(row('合成前端岗位'));
    assert.equal(await mainNav.getByRole('link',{name:'找工作'}).getAttribute('aria-current'),'page');
    assert.equal(await row('合成未知岗位').count(),0);
    await controls.getByRole('button',{name:/全部线索/}).click();
    await wait(row('合成未知岗位'));
    assert.match(await row('合成未知岗位').innerText(),/薪资未知.*经验未知/s);
    await page.locator('summary').filter({hasText:'更多证据筛选'}).click();
    const salary=page.getByRole('spinbutton',{name:'最低明确人民币月薪'});
    await salary.fill('20000'); await salary.press('Tab');
    await wait(row('合成前端岗位')); assert.equal(await row('合成未知岗位').count(),0);
    await salary.fill('50000'); await salary.press('Tab');
    await wait(page.getByText('暂无匹配的开发岗',{exact:true}));
    await page.getByRole('button',{name:'清除筛选',exact:true}).first().click();
    pass('desktop priority/all, known/unknown evidence, minimum explicit salary and empty state');
    const file=page.getByLabel('选岗位 JSON 文件');
    const record={title:'合成手工导入岗位',company:'合成测试公司',city:'广州',url:'https://example.org/jobs/42',skills:['React']};
    const send=items=>file.setInputFiles({name:'synthetic.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(items))});
    await send([record,{...record,url:record.url+'?utm_source=test'}]);
    await wait(row(record.title)); assert.match(await row(record.title).innerText(),/手工导入.*待核验/s);
    await wait(page.getByText(/本机新增 1 条，重复 1 条/));
    await send([{...record,url:'javascript:alert(1)'}]);
    await wait(page.getByText(/来源必须是公开 HTTPS 域名/));
    assert.equal(await row(record.title).count(),1);
    // New import rejects internal trailing-root DNS names and encoded fragment
    // secrets atomically, leaving the prior local-only state byte-for-byte intact.
    const readImport=()=>page.evaluate(()=>localStorage.getItem('gpm.jobs.imported-leads.v1'));
    const before=await readImport();
    await send([{...record,title:'不应存储本地地址',url:'https://foo.localhost./jobs'}]);
    await wait(page.getByText(/来源必须是公开 HTTPS 域名/).last());
    await send([{...record,title:'不应存储签名',url:'https://example.org/jobs#%2573ig=fixture'}]);
    await wait(page.getByText(/来源链接不能包含凭证或个人联系方式/).last());
    assert.equal(await readImport(),before);
    await page.reload(); await wait(row('合成前端岗位'));
    assert.equal(await row(record.title).count(),0);
    await controls.getByRole('button',{name:/全部线索/}).click(); await wait(row(record.title));
    await row(record.title).click();
    await wait(page.getByText(/这是你导入的未核验线索/));
    assert.equal(await page.getByRole('link',{name:/查看来源（未核验）/}).getAttribute('href'),'https://example.org/jobs/42');
    pass('strict local import, duplicate, invalid URL rejection, reload persistence, no official promotion');
    await tab('我的简历').click(); await page.waitForURL('**/jobs?tab=resume');
    await tab('投递记录').click(); await page.waitForURL('**/jobs?tab=tracking');
    await page.goBack(); await page.waitForURL('**/jobs?tab=resume');
    assert.equal(await tab('我的简历').getAttribute('aria-current'),'page');
    await page.goForward(); await page.waitForURL('**/jobs?tab=tracking');
    assert.equal(await tab('投递记录').getAttribute('aria-current'),'page');
    await page.goto(base+'/?view=jobs'); await wait(row('合成前端岗位'));
    await tab('我的简历').click(); await page.waitForURL('**/jobs?tab=resume');
    await page.goto(base+'/jobs/'); await wait(row('合成前端岗位'));
    await page.locator('.jh-classic').filter({hasText:'授权远程来源'}).click();
    await page.waitForURL('**/jobs?scope=licensed');
    await page.goBack(); await wait(row('合成前端岗位'));
    pass('tabs, reload, back/forward, legacy canonicalization and authorized feed entry');
    await page.setViewportSize({width:390,height:844});
    await page.goto(base+'/m');
    await page.getByRole('button',{name:'打开菜单'}).click();
    const jobsLink=page.locator('a[href="/jobs"]').filter({hasText:'找工作'}).last();
    await jobsLink.click(); await page.waitForURL('**/jobs'); await wait(row('合成前端岗位'));
    await row('合成前端岗位').click(); await page.waitForURL('**/jobs?detail=synthetic-1');
    await wait(page.locator('.jh-detail h1').filter({hasText:'合成前端岗位'}));
    await page.reload(); await wait(page.locator('.jh-detail h1').filter({hasText:'合成前端岗位'}));
    assert(await page.evaluate(()=>document.documentElement.scrollWidth <= window.innerWidth+1),'mobile horizontal page overflow');
    assert.deepEqual(errors,[]);
    pass('mobile menu entry, mobile detail route, reload, no page overflow or JS exception');
  } finally { await ctx.close(); await browser.close(); }
}
main().catch(error=>{console.error(error);process.exitCode=1});
