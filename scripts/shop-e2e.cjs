const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
(async () => {
  const browser = await chromium.launch({channel:'chrome'});
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(4000);
    const errors = [];
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',r=>{
      const url = new URL(r.request().url());
      if (url.hostname !== 'localhost') return r.abort();
      const p = url.pathname;
      if (p.startsWith('/api/')) return r.fulfill({json:{offers:[],version:0}});
      return r.fulfill({path:path.join(__dirname,'../web/dist',p.startsWith('/assets/')?p:'index.html')});
    });
    for (const width of [1680,390,320,960,1280,768]) {
      const capture = async name=>{
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,name+' '+width);
        if (process.env.SHOP_QA_DIR) await page.screenshot({path:path.join(process.env.SHOP_QA_DIR,name+width+'.png')});
      };
      await page.setViewportSize({width,height:width>800?960:844});
      await page.goto('http://localhost/'+(width===1680||width===320?'?view=shop':'m?tab=shop'));
      await page.locator(width>=960?'.kc-poster img':'.kc-mini img').waitFor();
      const background = selector => page.locator(selector).first().evaluate(el => getComputedStyle(el).backgroundColor);
      assert.equal(await background('.kc-cover'),'rgb(255, 241, 23)');
      assert.equal((await page.locator('.kc-cover').boundingBox()).x,0);
      await page.locator('.kc-cover img').evaluate(img=>img.decode());
      await capture('home');
      await page.getByText('装一台台式机',{exact:true}).click();
      await page.locator('.buy-trend').waitFor();
      const item=page.locator('.buy-graph select').first();
      await item.selectOption('retail-ddr5');
      assert.match(await page.locator('.kc-timing h2').first().innerText(), /DDR5/);
      assert.equal(await background('.buy-verdict'),'rgb(32, 32, 32)');
      await capture('chart');
      await page.getByText('近一年',{exact:true}).click();
      await page.getByText('近90天',{exact:true}).click();
      await page.locator('.buy-trend').click();
      await page.getByPlaceholder(/填入目标价/).fill('3000');
      await page.locator('.buy-calc').waitFor();
      await page.getByText('国内历史参考价',{exact:true}).click();
      await page.locator('.kc-reference select').last().waitFor();
      await page.getByText('重新选购',{exact:true}).click();
      await page.locator('#buy-question').waitFor();
      assert.deepEqual(errors,[]);
      console.log('shop passed',width);
    }
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
