const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({channel:'chrome'});
  try {
    const page = await browser.newPage({viewport:{width:1440,height:850}});
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const draft = {
      date:'2027-01-01',line:'baxian',topic:'示例',edition:'daily',history:[],
      platforms:{twitter:'示例'},versions:{twitter:[{style:'短稿',text:'待补充 40%'},{style:'长稿',text:'增长 20%'}]},
      facts:{twitter:['增长 20%']},
    };
    await page.route('**/*', r => {
      const {origin,pathname} = new URL(r.request().url());
      if(origin!=='http://localhost') return r.abort();
      if(pathname==='/api/drafts') return r.fulfill({json:{draft,today:draft.date,dates:[draft.date],line:draft.line,lines:{baxian:[draft.date]}}});
      if(pathname==='/api/v2/blue-runs') return r.fulfill({status:502,json:{}});
      if(pathname.startsWith('/api/')) return r.fulfill({json:{items:[],alerts:[]}});
      return r.fulfill({path:path.join(__dirname,'../web/dist',pathname.startsWith('/assets/')?pathname:'index.html')});
    });
    await page.goto('http://localhost/drafts');
    await page.locator('.bx-check').first().waitFor();
    assert.match(await page.locator('.bx-check').first().innerText(),/待补全.*[\s\S]*40%/);
    assert.doesNotMatch(await page.locator('.bx-check').last().innerText(),/20%/);
    await page.getByText('选这版').last().click();
    await page.locator('.bx-steps').waitFor();
    await page.locator('.gh-sidebar').getByText('自媒体孵化').click();
    await page.locator('.m21-heading').waitFor();
    assert.equal(await page.locator('.b20-top').count(),0);
    assert.equal(await page.locator('.gh-sidebar .is-active').innerText(),'自媒体孵化');
    await page.locator('.gh-sidebar').getByText('蓝海工作台').click();
    await page.locator('.b20-top').getByText('Codex 任务进度').click();
    await page.getByText('暂时无法获取 Codex 任务进度。').waitFor();
    assert.doesNotMatch(await page.locator('.brun').innerText(),/502|本机同步中断|离线快照/);
    assert.deepEqual(errors,[]);
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1});
