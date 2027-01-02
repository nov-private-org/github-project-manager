// Local production bundle with synthetic jobs, no account or external traffic.
const { chromium } = require(process.env.GPM_TEST_PLAYWRIGHT || 'playwright');
const assert = require('node:assert/strict');
const path = require('node:path');

async function check(browser, width) {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.setDefaultTimeout(7000);
  const now = Date.now();
  const job = {
    id: 'market-test', title: '合成智能体岗位', company: '合成公司', roles: ['AI Agent'], city: '深圳',
    url: 'https://example.org/position', skills: ['Python'], topics: [], work: '', source: 'official',
    start: '', end: '', checkedAt: now, priorityUntil: now + 60000, direct: true,
  };
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== 'http://localhost') return route.abort();
    const p = url.pathname;
    if (p === '/api/task-pools') return route.fulfill({ json: { pools: [] } });
    if (p === '/api/clean-jobs' && route.request().postDataJSON()?.op === 'catalog')
      return route.fulfill({json:{jobs:[{...job,sourceName:'智联招聘',ownership:'国企',signals:['AI Agent']}]}});
    if (p === '/api/clean-jobs') return route.fulfill({ json: {
      jobs: width === 320 ? [] : [job], at: now, due: false, failed: [], companies: [], coverage: [],
    } });
    if (p === '/jobs' || p.startsWith('/assets/') || p === '/favicon.svg')
      return route.fulfill({ path: path.join(__dirname, '../web/dist', p === '/jobs' ? 'index.html' : p) });
    return route.fulfill({ status: 404 });
  });
  const fits = async () => assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.goto('http://localhost/jobs');
  await page.getByRole('button', { name: '招聘市场' }).click();
  await page.waitForURL('**/jobs?tab=market');
  await page.locator('.jc-panel').first().waitFor();
  assert.equal(await page.locator('.jc-line').count(),8);
  if(width>=1100) assert.equal(await page.locator('.gh-sidebar [data-job-menu] button[aria-current]').count(),1);
  await fits();
  await page.getByRole('button', { name: '统计对比' }).click();
  await page.waitForURL('**/jobs?tab=analysis');
  await page.locator('.jm-row').first().waitFor();
  assert.equal(await page.locator('.jm-row').count(), 6);
  await fits();
  await page.locator('.jm-row').filter({ hasText: '后端' }).click();
  await page.getByText('后端 · 职责与技能').waitFor();
  await page.getByText('中文历史库', { exact: true }).click();
  await page.getByText(/跨行业记录/).waitFor();
  await fits();
  await page.getByText('企业类型', { exact: true }).click();
  await page.getByText('企业性质', { exact: true }).waitFor();
  await fits();
  await page.reload();
  if (width === 320) await page.getByText(/暂无通过核验/).waitFor();
  else {
    await page.locator('.jm-job').click();
    await page.waitForURL('**/jobs?detail=market-test');
    await page.goBack();
    await page.locator('.jm-row').first().waitFor();
  }
  assert.deepEqual(errors, []);
  await page.close();
  console.log('market passed', width);
}

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    for (const width of [1366, 1024, 815, 390, 320]) await check(browser, width);
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
