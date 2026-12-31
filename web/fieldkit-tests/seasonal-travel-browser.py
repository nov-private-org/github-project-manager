"""Actual local GPM production bundle / travel handler with synthetic import; never load external URLs."""
import json,os,re
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

origin=os.environ['GPM_TRAVEL_TEST_URL'].rstrip('/')
assert urlparse(origin).hostname in ('127.0.0.1','localhost')
screens=os.environ.get('GPM_TRAVEL_SCREENSHOTS')
if screens: Path(screens).mkdir(parents=True,exist_ok=True)
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM','/usr/bin/chromium'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
    for width,height in [(1440,900),(390,844)]:
        context=browser.new_context(viewport={'width':width,'height':height},reduced_motion='reduce')
        external=[]
        def route(r):
            if not r.request.url.startswith(origin+'/'):
                external.append(r.request.url);r.abort()
            else: r.continue_()
        context.route('**/*',route)
        page=context.new_page();page.set_default_timeout(15000)
        errors=[];console=[];failed_responses=[]
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.on('console',lambda m:console.append(m.text) if m.type=='error' else None)
        page.on('response',lambda r:failed_responses.append((urlparse(r.url).path,r.status)) if r.status>=400 else None)
        page.goto(origin+'/travel')
        page.get_by_role('heading',name='四季旅游',exact=True).wait_for()
        expected_total=70 if width==1440 else 71
        page.get_by_text(f'{expected_total} 条符合筛选',exact=True).wait_for()
        page.get_by_text('本资料视图已收录 34/34 个省级地区',exact=True).wait_for()
        assert page.url==origin+'/travel'
        assert page.locator('.travel-record').count()==24
        page.get_by_label('搜索旅行资料').fill('阳澄湖大闸蟹')
        page.get_by_text('阳澄湖大闸蟹',exact=True).wait_for()
        assert page.get_by_role('link',name='四季旅游',exact=True).get_attribute('aria-current')=='page'
        assert page.get_by_text('当前开放、客流与实际游览体验均未知。非现场实时数据。',exact=True).count()>=1
        assert page.locator('.travel-record').filter(has_text='阳澄湖大闸蟹').get_by_role('link').first.get_attribute('href').startswith('https://www.suzhou.gov.cn/')
        page.get_by_role('button',name='清空筛选').click()
        if screens: page.screenshot(path=str(Path(screens)/f'travel-{width}.png'),full_page=False)
        page.get_by_role('button',name=re.compile('^冬季')).click()
        assert page.locator('.travel-record').count()==2
        assert page.get_by_text('东湖樱花园',exact=True).count()==0
        page.get_by_role('button',name='清空筛选').click()
        page.get_by_role('button',name=re.compile('^春季')).click()
        spring=page.locator('.travel-record').filter(has_text='东湖樱花园')
        assert spring.count()==1 and '原文短事实' in spring.inner_text()
        assert page.locator('.travel-record').filter(has_text='合成HTTP旅行地点').count()==1
        assert '合成三月测试' in page.locator('.travel-record').filter(has_text='合成HTTP旅行地点').inner_text()
        page.get_by_role('button',name='清空筛选').click()
        page.get_by_role('button',name=re.compile('^秋季')).click()
        assert page.locator('.travel-record').filter(has_text='合成HTTP旅行地点').count()==1
        assert '合成十月测试' in page.locator('.travel-record').filter(has_text='合成HTTP旅行地点').inner_text()
        page.get_by_role('button',name='清空筛选').click()
        page.get_by_label('搜索旅行资料').fill('新西兰')
        assert page.locator('.travel-record').count()==2
        for card in page.locator('.travel-record').all():
            assert '具体地点待核实' in card.inner_text() and '适游季未知' in card.inner_text()
            assert card.locator('dt').filter(has_text='事件日期').locator('xpath=following-sibling::dd[1]').inner_text()=='未知'
            assert card.get_by_role('link',name=re.compile('CC BY 4.0')).get_attribute('href')=='https://www.doc.govt.nz/footer-links/copyright'
        assert page.get_by_text('历史事件：曾报告关闭',exact=True).count()==1
        assert page.get_by_text('历史事件：曾报告恢复',exact=True).count()==1
        page.get_by_role('button',name='清空筛选').click()
        page.get_by_label('搜索旅行资料').fill('不存在XYZ123')
        page.get_by_text('当前筛选没有符合条件的资料',exact=True).wait_for()
        assert page.locator('.travel-record').count()==0
        page.get_by_role('button',name='清空筛选').click()
        if width==1440:
            payload=dict(version=1,rows=[dict(place='合成浏览器导入地点',region='隔离验证区',country='中国',category='food',provider='合成浏览器来源',sourceUrl='https://example.org/browser-fixture',seasons=[],summary='用于浏览器测试，非真实旅行资料')])
            page.locator('input[type=file]').set_input_files(dict(name='synthetic-travel.json',mimeType='application/json',buffer=json.dumps(payload,ensure_ascii=False).encode()))
            page.get_by_text('71 条符合筛选',exact=True).wait_for()
            page.get_by_label('搜索旅行资料').fill('合成浏览器导入地点')
            page.get_by_text('合成浏览器导入地点',exact=True).wait_for()
            card=page.locator('.travel-record').filter(has_text='合成浏览器导入地点')
            assert '用户导入 · 待核实' in card.inner_text() and '适游季未知' in card.inner_text()
        assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1')
        assert page.locator('.travel-main').evaluate('(e)=>e.scrollWidth <= e.clientWidth + 1')
        page.get_by_role('link',name='找租房',exact=True).click()
        page.get_by_role('heading',name='找租房',exact=True).wait_for()
        assert page.url==origin+'/?view=rental'
        page.go_back()
        page.get_by_role('heading',name='四季旅游',exact=True).wait_for()
        page.reload(); page.get_by_role('heading',name='四季旅游',exact=True).wait_for()
        page.get_by_text('71 条符合筛选',exact=True).wait_for()
        page.get_by_label('搜索旅行资料').fill('合成浏览器导入地点')
        page.get_by_text('合成浏览器导入地点',exact=True).wait_for()
        assert not errors,errors
        assert not external,external
        # Shared header polls task-pools, which requires a real GitHub credential;
        # this synthetic isolated user intentionally has none. Any other 4xx/5xx fails.
        assert all(path=='/api/task-pools' and status==401 for path,status in failed_responses),failed_responses
        print(f'{width}x{height}: real local route, source, seasons, search/empty, persisted synthetic import, route separation, back/reload, no overflow; pageerrors={len(errors)}, consoleErrors={len(console)}; failedResponses={failed_responses}; console={console}')
        context.close()
    browser.close()
