// Exercise the production bundle in a disposable browser profile with no personal data.
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');
const dist = path.resolve(__dirname, '../web/dist');
const jobs = 'http://localhost/jobs';
const resume = jobs + '?tab=resume';

async function check(browser, width, simulateFailure) {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
  let missing = simulateFailure;
  let failures = 0;
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== 'http://localhost') return route.abort();
    const p = url.pathname;
    if (p === '/api/task-pools') return route.fulfill({ json: { pools: [] } });
    if (p === '/api/clean-jobs') return route.fulfill({ json: {
      jobs: [], external: [], applications: [], companies: [], info: [], partnerDue: false, at: Date.now(), due: false, retryAt: 0, failed: [], coverage: [],
    } });
    if (missing && /^\/assets\/ResumeStudio-.*\.js$/.test(p)) {
      failures++;
      return route.fulfill({ status: 404, body: 'not found' });
    }
    if (p === '/jobs' || p.startsWith('/assets/') || p === '/favicon.svg')
      return route.fulfill({ path: path.join(dist, p === '/jobs' ? 'index.html' : p) });
    return route.fulfill({ status: 404 });
  });
  const name = page.getByLabel('姓名', { exact: true });
  await page.goto(jobs);
  await page.locator('.jh-embed-cj .cj').waitFor();
  await page.getByRole('button', { name: '我的简历' }).click();
  await page.waitForURL(resume);
  if (simulateFailure) {
    const retry = page.getByRole('button', { name: '重新加载' });
    await retry.waitFor();
    assert.ok(await page.locator('#root').innerText());
    errors.length = 0;
    assert.ok(failures > 0);
    missing = false;
    await retry.click();
  }
  await name.fill('测试用户');
  await page.reload();
  await name.waitFor();
  assert.equal(await name.inputValue(), '测试用户');
  await page.goto(resume);
  await name.waitFor();
  assert.equal(await name.inputValue(), '测试用户');
  assert.equal(await page.locator('vite-error-overlay').count(), 0);
  if (process.env.RESUME_QA_DIR)
    await page.screenshot({ path: path.join(process.env.RESUME_QA_DIR, 'resume-' + width + '.png') });
  await page.getByRole('button', { name: '找岗位' }).click();
  await page.locator('.jh-embed-cj .cj').waitFor();
  assert.deepEqual(errors, []);
  await page.close();
  console.log('resume E2E passed', width, simulateFailure ? '404 recovery' : 'navigation, edit, reload, direct');
}

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    await check(browser, 1440, false);
    await check(browser, 390, false);
    await check(browser, 1280, true);
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
