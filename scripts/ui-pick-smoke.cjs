// Isolated extension profile. Only select a static navigation label, never submit a GPM task.
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require('playwright');

(async () => {
  const ext = path.resolve(__dirname, '../../ui-pick-inspector/extension');
  const source = 'web/src/components/GlobalHeader.tsx';
  const lines = fs.readFileSync(path.resolve(__dirname, '..', source), 'utf8').split('\n');
  const i = lines.findIndex(line => line.includes('<span>{item.label}</span>'));
  assert.ok(i >= 0);
  const expected = source + ':' + (i+1) + ':' + (lines[i].indexOf('<span>')+1);
  const context = await chromium.launchPersistentContext('', {
    executablePath: chromium.executablePath(),
    args: ['--disable-extensions-except='+ext, '--load-extension='+ext],
    viewport: {width:1440, height:900},
  });
  try {
    for (const base of ['http://localhost:5173', 'http://127.0.0.1:8935']) {
      const page = await context.newPage();
      page.setDefaultTimeout(10000);
      const url = base + '/admin/models?view=history';
      await page.route('**/api/**', route => route.fulfill({status:503,json:{error:'offline'}}));
      await page.goto(url);
      const panel = page.locator('ui-pick-host [data-devfb]');
      const button = panel.getByText('选择元素',{exact:true});
      const label = page.locator('.gh-sidebar .gh-link span').filter({hasText:/^创业雷达$/});
      await label.waitFor();
      assert.equal(await label.getAttribute('data-ui-source'),expected);
      await button.click();
      await page.keyboard.press('Escape');
      await button.click();
      await label.hover();
      await panel.getByText(expected,{exact:true}).waitFor();
      await label.click();
      await panel.locator('textarea').fill('调整间距');
      assert.equal(page.url(),url);
      await panel.getByText('加入清单').click();
      await panel.locator('[data-ui-marker]').waitFor();
      await page.reload();
      await panel.getByText('清单 (1)').click();
      await panel.getByText('调整间距').waitFor();
      assert.ok((await panel.innerText()).includes(expected));
      await panel.getByTitle('删除').click();
      await panel.locator('li').waitFor({state:'detached'});
      console.log(base,expected,'passed');
      await page.close();
    }
  } finally { await context.close(); }
})().catch(e => {console.error(e); process.exitCode=1;});
