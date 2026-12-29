const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');

function checkTotal(page) {
  return page.locator('.kc-parts').evaluate(panel => {
    const amount = el=>Number(el.innerText.replace(/[^0-9.]/g,''));
    const sum = [...panel.querySelectorAll('li:not(.kc-omitted) b')].reduce((total,el)=>total+amount(el),0);
    return [sum,amount(panel.querySelector('.kc-parts-total b')),amount(document.querySelector('.buy-inspect b'))];
  });
}

async function buildTest(page,capture) {
  const total=page.locator('.kc-amount strong');
  const slider=page.getByRole('slider',{name:'拖动查看历史记录'});
  const open=()=>page.locator('.kc-product-picker .ant-select').click();
  const popup=page.locator('.kc-product-options:visible');
  const toggle=name=>popup.getByRole('option',{name:new RegExp('^'+name+' ·')}).click();
  await page.getByText('装一台台式机',{exact:true}).click();
  await page.locator('.buy-trend').waitFor();
  assert.equal(await total.innerText(),'¥4,785');
  assert.equal(await page.locator('.buy select').count(),0);
  assert.equal(await page.locator('.kc-parts li').count(),8);
  assert.equal(await page.getByRole('combobox',{name:'查看商品'}).count(),1);
  assert.deepEqual(await checkTotal(page),[4785,4785,4785]);
  await capture('chart');
  await slider.press('Home');
  assert.deepEqual(await checkTotal(page),[4925,4925,4925]);
  await slider.press('End');
  await page.getByRole('button',{name:'近14天'}).click();
  assert.match(await page.locator('.buy-trend').getAttribute('aria-label'),/7 个观察点/);
  await page.getByRole('button',{name:'全部',exact:true}).click();
  await open();
  await toggle('显卡');
  assert.equal(await total.innerText(),'¥2,725');
  assert.equal(await page.locator('.kc-omitted').count(),1);
  await popup.getByRole('button',{name:'清空'}).click();
  await page.locator('.kc-cost .buy-empty').waitFor();
  assert.equal(await page.locator('.buy-trend').count(),0);
  await toggle('内存');
  await toggle('处理器');
  await page.keyboard.press('Escape');
  assert.equal(await total.innerText(),'¥1,210');
  assert.deepEqual(await checkTotal(page),[1210,1210,1210]);
  await page.getByRole('button',{name:'恢复整套'}).click();
  assert.equal(await total.innerText(),'¥4,785');
  await page.locator('.kc-machine .ant-select').click();
  await page.locator('.kc-systems:visible').getByText('AI 与 3D 工作站').click();
  assert.equal(await total.innerText(),'¥14,919');
  await page.getByPlaceholder(/填入目标价/).fill('15000');
  assert.match(await page.locator('.buy-calc').innerText(),/低 ¥81/);
  await open();
  await toggle('显卡');
  await toggle('处理器');
  assert.equal(await total.innerText(),'¥6,539');
  assert.equal(await page.locator('.buy-calc').count(),0);
  await popup.getByRole('button',{name:'全选'}).click();
  await page.keyboard.press('Escape');
  assert.deepEqual(await checkTotal(page),[14919,14919,14919]);
  await page.getByText('修改需求',{exact:false}).click();
  await page.locator('#buy-question').fill('预算1万元，买台式机做 AI 生图和 3D 资产');
  await page.getByRole('button',{name:'帮我选'}).click();
  assert.equal(await total.innerText(),'¥9,635');
  assert.match(await page.locator('.buy-calc').innerText(),/低 ¥365/);
  await page.getByText('修改需求',{exact:false}).click();
  await page.locator('#buy-question').fill('只看一件');
  await page.keyboard.press('Escape');
  assert.equal(await total.innerText(),'¥9,635');
}

async function historyTest(page) {
  await page.getByText('看五年价格走势',{exact:true}).click();
  await page.locator('.buy-trend').waitFor();
  const item=page.getByRole('combobox',{name:'查看商品'});
  await page.locator('.kc-product-picker .ant-select').click();
  await item.fill('DDR5-6000 16G');
  await page.locator('.kc-product-options:visible').getByText('DDR5-6000 16G×2 套条',{exact:true}).click();
  await page.keyboard.press('Escape');
  assert.match(await page.locator('.buy-price-grid b').first().innerText(),/6,781/);
  await page.getByRole('button',{name:/只看 DDR5-6000/}).click();
  assert.match(await page.locator('.kc-advice h2').innerText(), /DDR5/);
  for(const name of ['近一年','近90天'])await page.getByText(name,{exact:true}).click();
  await page.locator('.buy-trend').click();
  await page.getByPlaceholder(/填入目标价/).fill('3000');
  await page.locator('.buy-calc').waitFor();
  await page.getByText('国内历史参考价',{exact:true}).click();
  await page.getByRole('combobox',{name:'历史型号'}).waitFor();
}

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
      await buildTest(page,capture);
      await page.getByText('重新选购',{exact:true}).click();
      await historyTest(page);
      await page.getByText('重新选购',{exact:true}).click();
      await page.locator('#buy-question').waitFor();
      assert.deepEqual(errors,[]);
      console.log('shop passed',width);
    }
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
