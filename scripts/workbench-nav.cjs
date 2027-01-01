const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    let local=false, mode='cloud', revision=1;
    await page.route('**/*', route => {
      const { origin, pathname } = new URL(route.request().url());
      if (origin !== 'http://localhost') return route.abort();
      if (pathname === '/api/v2/owner/inbox-processing') {
        if (route.request().method()==='POST') {
          const body=route.request().postDataJSON();
          assert.equal(body.revision,revision++);
          mode=body.mode;
        }
        return route.fulfill({json:{local,mode,revision,enabled:mode==='cloud'}});
      }
      if (pathname === '/api/v2/owner/model-history') return route.fulfill({json:{logs:[],inbox:[],updated:{}}});
      if (pathname.startsWith('/admin/')) return route.fulfill({path:path.join(__dirname,'../web/dist/index.html')});
      if (pathname === '/' || pathname.startsWith('/assets/'))
        return route.fulfill({ path: path.join(__dirname, '../web/dist', pathname === '/' ? 'index.html' : pathname) });
      if (pathname === '/api/auth/status') return route.fulfill({ json: { authenticated: true, login: 'demo' } });
      if (pathname === '/api/clean-jobs') return route.fulfill({ json: { ids: [] } });
      if (pathname === '/api/briefing') {
        const at=Math.floor(Date.now()/1000);
        return route.fulfill({json:{at,sources:[],signal:{at:at+60,url:'https://example.test'},
          subscription:{provider:'gemini',label:'Gemini',period:'日额度',reading:{used:25,at,reset:at+3600,verified:true}}}});
      }
      return route.fulfill({ json: [] });
    });
    await page.addInitScript(() => localStorage.setItem('repo-board:video-launch:1', '3'));
    await page.goto('http://localhost/');
    await page.locator('#workspace-query').waitFor();
    for (const width of [2150, 1800, 1440, 1152, 960, 390]) {
      await page.setViewportSize({ width, height: 800 });
      assert.equal(await page.locator('.ev-current-panel,.ev-next,.gh .gh-menu').count(), 0);
      assert.doesNotMatch(await page.locator('body').innerText(), /上线清单|后续步骤|完成这一步|晚间三件事|全部计划与甘特/);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      const brand = await page.locator('.gh-brand').boundingBox();
      assert.ok(brand.x >= 0 && brand.x + brand.width <= width);
      await page.locator('.gh-brand').click({ trial: true });
      if (width < 1100) await page.getByLabel('打开主导航').click();
      const nav = page.locator('.gh-nav:visible');
      await nav.waitFor();
      assert.equal(await nav.locator('a').count(), 15);
      assert.equal(await page.locator('.gh-title').textContent(),'GPM');
      assert.equal(await nav.getByRole('list',{name:'内容创作'}).getByRole('link',{name:'自媒体孵化'}).getAttribute('href'),'/blue#/app/media21');
      assert.equal(await nav.locator('ul').count(), 5);
      assert.equal(await nav.locator('[aria-current]').innerText(), '工作台');
      if (width >= 1100) {
        const box = await nav.boundingBox();
        assert.ok(box.y + box.height <= 800);
        assert.ok(box.x + box.width <= (await page.locator('.ev-home').boundingBox()).x);
      } else if (width === 390) {
        await nav.getByText('仓库看板').click();
        await page.waitForURL('**/?view=table');
        await nav.waitFor({ state: 'hidden' });
      } else {
        await page.keyboard.press('Escape');
        await nav.waitFor({ state: 'hidden' });
      }
      console.log('passed', width);
    }
    assert.equal(await page.evaluate(() => localStorage.getItem('repo-board:video-launch:1')), '3');
    await page.setViewportSize({width:1440,height:800});
    const sidebar=page.locator('.gh-sidebar');
    assert.equal(await page.locator('.model-nav').count(),0);
    assert.deepEqual(await sidebar.getByRole('list',{name:'系统'}).getByRole('link').allTextContents(),['模型管理','飞书转换','视频转文字用量']);
    await sidebar.getByText('AI 快讯').click();
    await page.locator('main.bf-page').waitFor();
    assert.equal(await page.locator('.bf-account').count(),0);
    const shell = await page.evaluateHandle(() => [document.querySelector('.gh'),document.querySelector('.gh-sidebar')]);
    const sameShell = () => page.evaluate(([top,side]) =>
      top === document.querySelector('.gh') && side === document.querySelector('.gh-sidebar'), shell);
    let resume;
    const delayed = new Promise(resolve => { resume = resolve; });
    await page.route('**/assets/ModelHistory-*.js', async route => { await delayed; await route.fallback(); });
    const pending = page.waitForRequest(/ModelHistory-.*\.js/);
    await page.locator('.gh-sidebar').getByText('工作台',{exact:true}).click();
    await page.locator('#workspace-query').waitFor();
    await page.locator('.bf-account').getByText('Gemini · 日额度').waitFor();
    assert.match(await page.locator('.bf-account').innerText(),/剩余 75%/);
    assert.doesNotMatch(await page.locator('.bf-account').innerText(),/Tibo|GPT|Codex/);
    await sidebar.getByText('模型管理').click();
    await pending;
    await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
    assert.ok(await sameShell());
    assert.ok(await page.locator('#workspace-query').isVisible());
    assert.equal(await page.locator('.app-loading').count(),0);
    resume();
    const panel=page.locator('.model-admin');
    const active=page.locator('.gh-sidebar .is-active');
    const modes=panel.getByRole('switch');
    await panel.getByText('GPM 模型使用记录').waitFor();
    assert.equal(await active.innerText(),'模型管理');
    assert.equal(await modes.count(),1);
    assert.ok((await panel.boundingBox()).x >= 192);
    await panel.getByText('Gemini · 日额度').waitFor();
    await page.route('**/api/briefing',r=>r.fulfill({status:502}),{times:1});
    await panel.getByText('刷新额度').click();
    await panel.getByText('上次剩余 75%').waitFor();
    await panel.getByText('刷新额度').click();
    await panel.getByText('剩余 75%',{exact:true}).waitFor();
    await sidebar.getByText('飞书转换',{exact:true}).click();
    await panel.getByText('收件箱转化记录').waitFor();
    assert.equal(await active.innerText(),'飞书转换');
    await sidebar.getByText('视频转文字用量',{exact:true}).click();
    await panel.getByText('视频转文字调用记录').waitFor();
    assert.equal(await active.innerText(),'视频转文字用量');
    await page.goBack();
    await panel.getByText('收件箱转化记录').waitFor();
    await page.goForward();
    await panel.getByText('视频转文字调用记录').waitFor();
    assert.equal(await active.innerText(),'视频转文字用量');
    await page.goBack();
    await panel.getByText('收件箱转化记录').waitFor();
    assert.ok(await sameShell());
    local=true;
    await page.reload();
    await panel.getByText('收件箱转化记录').waitFor();
    await modes.nth(2).waitFor();
    for(const idx of [1,2,0]){
      await modes.nth(idx).click();
      await panel.locator('[role=switch][aria-checked=true]').and(modes.nth(idx)).waitFor();
      assert.equal(await panel.locator('[role=switch][aria-checked=true]').count(),1);
    }
    mode='dot'; local=false;
    await page.reload();
    await panel.getByText(/当前由 Mac 接管/).waitFor();
    assert.equal(await modes.count(),1);
    assert.ok(await modes.first().isDisabled());
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
