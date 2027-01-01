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
    await page.route('**/*', route => {
      const { origin, pathname } = new URL(route.request().url());
      if (origin !== 'http://localhost') return route.abort();
      if (pathname === '/' || pathname.startsWith('/assets/'))
        return route.fulfill({ path: path.join(__dirname, '../web/dist', pathname === '/' ? 'index.html' : pathname) });
      if (pathname === '/api/auth/status') return route.fulfill({ json: { authenticated: true, login: 'demo' } });
      if (pathname === '/api/clean-jobs') return route.fulfill({ json: { ids: [] } });
      if (pathname.includes('briefing')) return route.fulfill({ status: 503 });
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
      assert.equal(await nav.locator('a').count(), 12);
      assert.equal(await nav.locator('ul').count(), 5);
      assert.equal(await nav.locator('[aria-current]').innerText(), '工作台');
      if (width >= 1100) {
        const box = await nav.boundingBox();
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
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
