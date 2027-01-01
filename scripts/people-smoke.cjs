// Run against the production bundle with local responses only.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
async function check(browser,width) {
  const page = await browser.newPage({ viewport:{ width,height:820 } });
  page.setDefaultTimeout(6000);
  let report = null;
  const errors = [], tasks = [];
  page.on('pageerror',error => errors.push(error.message));
  await page.route('**/*',route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin !== 'http://localhost') return route.abort();
    const p = url.pathname;
    if (p.startsWith('/api/')) {
      if (p === '/api/people-dot') return route.fulfill({json:{report}});
      if (p === '/api/v2/quests/create') {
        const quest = {...request.postDataJSON(),id:'demo',status:'available',created_at:'2027-01-01'};
        tasks.push(quest);
        return route.fulfill({json:{quest}});
      }
      if (p === '/api/v2/quests') return route.fulfill({json:{quests:tasks,total:tasks.length}});
      if (p === '/api/v2/stats') return route.fulfill({json:{raw:{pending:0,retry:0},modules:{total:0,dismissed:0},quests:{pending_approval:0}}});
      return route.fulfill({json:{items:[],alerts:[]}});
    }
    return route.fulfill({path:path.join(__dirname,'../web/dist',p.startsWith('/assets/') ? p : 'index.html')});
  });
  await page.goto('http://localhost/m?tab=business');
  await page.getByRole('link',{name:/寻找牛人/}).first().click();
  const panel = page.locator('.people-panel');
  await panel.getByText('陈腾辉',{exact:true}).click();
  await panel.getByText(/十多年销售经验/).waitFor();
  assert.match(page.url(), /person=chen-tenghui/);
  await page.reload();
  await panel.getByText(/十多年销售经验/).waitFor();
  await panel.getByRole('button',{name:'程序员',exact:true}).click();
  await panel.getByText('陈随易',{exact:true}).waitFor();
  await panel.getByLabel('搜人物或作品').fill('没有这个人');
  await panel.getByText('清除筛选').click();
  await panel.getByRole('button',{name:'AI',exact:true}).click();
  await panel.getByText('Dot 提示词').click();
  await page.getByText('复制后发给 Dot').waitFor();
  await page.getByText(/qingque-01.*人物篇：.*公司篇：.*早期信号/s).first().waitFor();
  await page.keyboard.press('Escape');
  assert.equal(tasks.length,0);
  report={result:'模拟人物报告',usage:'未知',sources:['https://example.org']};
  await page.reload();
  await panel.getByText('模拟人物报告').waitFor();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth && document.querySelector('.people-panel').scrollWidth<=document.querySelector('.people-panel').clientWidth+1));
  assert.deepEqual(errors,[]);
  await page.close();
  console.log('people OK',width);
}
(async()=>{
  const browser = await chromium.launch({channel:'chrome'});
  try { for (const w of [390,1366,320]) await check(browser,w); }
  finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
