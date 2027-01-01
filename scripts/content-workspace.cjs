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
      facts:{twitter:['下降 20%']},
    };
    await page.route('**/*', r => {
      const {origin,pathname} = new URL(r.request().url());
      if(origin!=='http://localhost') return r.abort();
      if(pathname==='/api/drafts/quick') return r.fulfill({json:{remaining:0,items:[],draft:{
        id:'demo',day:draft.date,source:'耗时下降20%。',moduleId:null,lastSlot:'xiaohongshu:0',
        edits:{'xiaohongshu:0':{title:'体验',body:'耗时上升20%。',rev:1}},variants:{},posts:[],assets:[]
      }}});
      if(pathname==='/api/drafts') return r.fulfill({json:{draft,today:draft.date,dates:[draft.date],line:draft.line,lines:{baxian:[draft.date]}}});
      if(pathname==='/api/drafts/feedback') return r.fulfill({status:503,json:{error:'模拟断网'}});
      if(pathname==='/api/v2/blue-runs') return r.fulfill({status:502,json:{}});
      if(pathname.startsWith('/api/')) return r.fulfill({json:{items:[],alerts:[]}});
      return r.fulfill({path:path.join(__dirname,'../web/dist',pathname.startsWith('/assets/')?pathname:'index.html')});
    });
    await page.goto('http://localhost/drafts');
    const editor=page.locator('.bx-card textarea').first();
    await editor.waitFor();
    assert.equal(await editor.inputValue(),'增长 20%');
    await page.getByText(/升降方向可能相反/).waitFor();
    await page.locator('.proof-line').click();
    assert.equal(await editor.evaluate(t=>t.value.slice(t.selectionStart,t.selectionEnd)),'增长 20%');
    await page.getByText('补充核对记录').click();
    await page.getByLabel('核对依据').fill('测试依据');
    await page.getByText('记录到本机').click();
    await page.getByText(/本人已核对/).waitFor();
    await page.getByText('预览',{exact:true}).click();
    await page.locator('.phone-paper').waitFor();
    await page.getByText('对比 2 版').click();
    await page.getByText('选这版').click();
    await page.getByText(/请补全.*40%/).waitFor();
    assert.ok(await page.getByText('我已核实此稿').isDisabled());
    await page.getByRole('button',{name:'B · 长稿'}).click();
    await page.getByText('我已核实此稿').click();
    await page.locator('.bx-steps').waitFor();
    await page.getByText('标记已发布',{exact:true}).click();
    await page.reload();
    await page.getByText('撤销发布标记').click();
    await page.getByText("人工复核",{exact:false}).click();
    await page.getByLabel("事实和个人经历有依据").check();
    await editor.fill('另外一版 30%');
    await page.getByText("人工复核 · 0/3").waitFor();
    await page.getByText(/素材未列出 30%/).waitFor();
    await page.locator('.bx-card').getByText('标记待修改').waitFor();
    await page.getByLabel('稿件分类').selectOption('quick');
    await page.getByText('预览与核对').click();
    await page.locator('.quick-proof .phone-paper').waitFor();
    await page.getByText("发布前真实性检查").waitFor();
    await page.getByText(/升降方向可能相反/).waitFor();
    await page.locator('.proof-line').click();
    await page.locator('.quick-proof').waitFor({state:'hidden'});
    assert.equal(await page.locator('#qw-body').evaluate(t=>t.value.slice(t.selectionStart,t.selectionEnd)),'耗时上升20%。');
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
