// Exercise the production bundle with a synthetic owner session and no external requests.
const {chromium}=require('playwright');
const path=require('node:path');
const assert=require('node:assert/strict');
const dist=path.resolve(__dirname,'../web/dist');
const items=[{id:'a',name:'封面.png',mime:'image/png'},{id:'b',name:'短片.mp4',mime:'video/mp4'}];
const draft={id:'test',source:'预览',edits:{},variants:{},posts:[],assets:[items[0]],day:'2026-12-29'};
async function check(browser,width){
  const page=await browser.newPage({viewport:{width,height:850}});
  page.setDefaultTimeout(5000);
  await page.route('**/*',r=>{
    const u=new URL(r.request().url()),p=u.pathname;
    if(u.origin!=='http://localhost')return r.abort();
    if(p==='/api/drafts/quick/media') {
      assert.equal(r.request().headers()['x-repo-board'],'1');
      const file=u.searchParams.get('id')==='a'?process.env.TEST_IMAGE:process.env.TEST_VIDEO;
      return file?r.fulfill({path:file}):r.fulfill({path:path.join(dist,'favicon.svg')});
    }
    if(p==='/api/drafts/quick')return r.fulfill({json:u.searchParams.has('library')?{items}:
      {draft,items:[{id:draft.id,label:draft.source,day:draft.day}],remaining:0}});
    if(p.startsWith('/api/'))return r.fulfill({json:{}});
    return r.fulfill({path:path.join(dist,p.startsWith('/assets/')?p:'index.html')});
  });
  await page.goto('http://localhost/drafts?line=quick');
  await page.getByText('从素材库选').click();
  const gallery=page.locator('.qw-gallery');
  await gallery.locator('img').waitFor();
  assert(await gallery.getByText('已加入').isDisabled());
  assert(await gallery.evaluate(el=>el.scrollWidth===el.clientWidth));
  if(process.env.TEST_VIDEO)await gallery.locator('span').filter({hasText:/▶ \d+:/}).waitFor();
  await gallery.getByRole('button',{name:'预览 封面.png'}).click();
  await page.locator('.qw-full img').waitFor();
  await page.keyboard.press('Escape');
  await page.getByLabel('搜索素材').fill('短片');
  assert.equal(await gallery.locator('.qw-tile').count(),1);
  await page.getByText('图片',{exact:true}).click();
  await page.getByText('没有匹配的素材').waitFor();
  await page.close();
  console.log(width,'passed');
}
(async()=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{for(const width of [390,1440])await check(browser,width);}
  finally{await browser.close();}
})().catch(e=>{console.error(e.message);process.exitCode=1;});
