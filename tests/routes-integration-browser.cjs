'use strict';
// Actual integrated server and browser; both routes use only synthetic test data
// from jobs-route-harness. No external URL is followed or sent.
const assert=require('node:assert/strict');
const {chromium}=require(process.env.GPM_TEST_PLAYWRIGHT||'playwright');
const base=process.env.GPM_JOBS_TEST_URL;
if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(base||''))throw Error('isolated localhost required');
const title='合成跨路由旅行地点';
const get=async(p,opts)=>fetch(base+p,opts);
async function main(){
  const entryPaths=['/travel','/travel/','/jobs','/jobs/','/?view=jobs','/jobs?scope=licensed','/jobs?mode=classic','/?view=rental','/radar','/m'];
  for(const p of entryPaths){const r=await get(p);assert.equal(r.status,200,p);assert.match(await r.text(),/<html/i);}
  assert.equal((await get('/api/travel/runs')).status,403);
  const header={'x-repo-board':'1','content-type':'application/json'};
  const rentalBefore=await (await get('/api/rental/runs',{headers:header})).json();
  const source={place:title,region:'合成区域',country:'中国',category:'nature',seasons:['spring'],months:[3],seasonBasis:'合成三月线索',provider:'合成数据源',sourceUrl:'https://example.invalid/integration-fixture'};
  const r=await get('/api/travel/runs',{method:'POST',headers:header,body:JSON.stringify({action:'import',data:{version:1,rows:[source]}})});
  assert.equal(r.status,202);
  assert.deepEqual(await (await get('/api/rental/runs',{headers:header})).json(),rentalBefore);
  console.log('PASS real server both routes/legacy/old entries, protected travel API, rental data untouched');
  for(const [width,height,touch] of [[1440,900,false],[390,844,true]]){
    const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_BIN||'/tmp/chromium',args:['--no-sandbox','--disable-dev-shm-usage','--no-zygote','--single-process']});
    const context=await browser.newContext({viewport:{width,height},...(touch?{hasTouch:true,isMobile:true,deviceScaleFactor:1}:{}),reducedMotion:'reduce'});
    const external=[],errors=[];
    await context.route('**/*',route=>new URL(route.request().url()).origin===base?route.continue():(external.push(new URL(route.request().url()).hostname),route.abort()));
    const page=await context.newPage();page.setDefaultTimeout(10000);page.on('pageerror',e=>errors.push(e.message));
    const wait=async l=>l.waitFor({state:'visible'});
    const act=async(l,label)=>{
      await l.scrollIntoViewIfNeeded({timeout:5000});
      const b=await l.boundingBox();const v=await page.evaluate(()=>({width:innerWidth,height:innerHeight}));
      assert(b && b.width>0 && b.height>0, label+' no box');
      const x=b.x+b.width/2,y=b.y+b.height/2;
      assert(x>=0&&x<v.width&&y>=0&&y<v.height,JSON.stringify({label,touch,box:b,viewport:v,shell:await page.locator('.travel-shell').evaluate(e=>e.scrollTop).catch(()=>null)}));
      if(touch)await page.touchscreen.tap(x,y);else await page.mouse.click(x,y);
    };
    const select=async(name,regexp)=>{
      const trigger=page.getByRole('button',{name,exact:true});
      await wait(trigger);await act(trigger,'open '+name);
      const list=page.getByRole('listbox',{name,exact:true});
      await wait(list);
      const option=list.getByRole('option',{name:regexp}).first();
      await wait(option);await act(option,name+' option '+regexp);
      await list.waitFor({state:'hidden'});
      assert.match(await trigger.innerText(),regexp);
    };
    const travel=async()=>{await wait(page.getByRole('heading',{name:'四季旅游',exact:true}));await wait(page.getByText('阳澄湖大闸蟹',{exact:true}));};
    const jobs=async()=>{await wait(page.locator('.jh-row-main').filter({hasText:'合成前端岗位'}));assert.equal(await page.getByRole('navigation',{name:'主导航',exact:true}).getByRole('link',{name:'找工作'}).getAttribute('aria-current'),'page');};
    const clear=()=>act(page.getByRole('button',{name:'清空筛选',exact:true}),'clear travel filters');
    const filters=async()=>{
      await select('月份',/^3月$/);
      await wait(page.locator('.travel-record').filter({hasText:title}));
      await clear();
      await select('类别',/^地方美食$/);
      await wait(page.getByText('阳澄湖大闸蟹',{exact:true}));
      assert.equal(await page.getByText('东湖樱花园',{exact:true}).count(),0);
      await clear();
      await select('采集历史',/^导入\s*·/);
      await select('采集历史',/^当前资料库$/);
      await travel();
    };
    try{
      await page.goto(base+'/travel');await travel();
      await filters();
      if(!touch){
        const month=page.getByRole('button',{name:'月份',exact:true});
        await month.focus();
        await page.keyboard.press('ArrowDown');
        await wait(page.getByRole('listbox',{name:'月份',exact:true}));
        await page.keyboard.press('End');
        await page.keyboard.press('Enter');
        assert.match(await month.innerText(),/^12月/);
        await month.focus();await page.keyboard.press('ArrowDown');await wait(page.getByRole('listbox',{name:'月份',exact:true}));
        await page.keyboard.press('Escape');assert.equal(await month.getAttribute('aria-expanded'),'false');
        await clear();
      }
      // Cross navigation from a deeply scrolled history card, then return
      // to the same actual SPA. Neither pointer path uses keyboard selection.
      await act(page.getByRole('navigation',{name:'主导航',exact:true}).getByRole('link',{name:'找工作'}),'global jobs link');
      await page.waitForURL('**/jobs');await jobs();
      await act(page.getByRole('navigation',{name:'主导航',exact:true}).getByRole('link',{name:'四季旅游'}),'global travel link');
      await page.waitForURL('**/travel');await travel();await filters();
      await page.goBack();await page.waitForURL('**/jobs');await jobs();
      if(touch){
        await page.goto(base+'/m');await act(page.getByRole('button',{name:'打开菜单'}),'mobile drawer');
        await act(page.locator('a[href="/travel"]').filter({hasText:'四季旅游'}).last(),'mobile travel link');
        await page.waitForURL('**/travel');await travel();
        await page.goto(base+'/m');await act(page.getByRole('button',{name:'打开菜单'}),'mobile drawer again');
        await act(page.locator('a[href="/jobs"]').filter({hasText:'找工作'}).last(),'mobile jobs link');
        await page.waitForURL('**/jobs');await jobs();
      }
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'horizontal overflow');
      assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
      console.log('PASS '+width+'x'+height+' '+(touch?'real touchscreen taps':'real mouse clicks')+' month/category/history twice, global travel/jobs/back, mobile drawer, no overflow/errors/external');
    }catch(e){
      console.error('Pointer/route failure',width,touch,e.message);
      if(process.env.GPM_ROUTES_SCREENSHOTS)await page.screenshot({path:process.env.GPM_ROUTES_SCREENSHOTS+'/route-failure-'+width+'.png'}).catch(()=>{});
      throw e;
    }finally{await context.close();await browser.close();}
  }
}
main().catch(e=>{console.error(e.message);process.exitCode=1});
