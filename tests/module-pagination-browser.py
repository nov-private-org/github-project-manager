"""Run after npm run build --prefix web with GPM_RADAR_TEST_PGLITE and GPM_TEST_CHROMIUM.
Real built UI and local in-memory API only. 101 radar modules plus 1 ordinary fixture."""
import json, os, runpy, subprocess, re
from pathlib import Path
from urllib.parse import urlencode, urlparse, parse_qs
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
helpers = runpy.run_path(str(ROOT/'tests/pr10-browser-e2e.py'))
fixture, req = helpers['fixture'], helpers['req']
shots = Path(os.environ.get('GPM_PAGING_SHOTS', '/tmp/gpm-module-pagination-shots'))
shots.mkdir(parents=True, exist_ok=True)
env = {**os.environ, 'GPM_MODULE_PAGING_FIXTURE':'1'}
server = subprocess.Popen(['node', str(ROOT/'tests/pr10-e2e-server.js')], env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
try:
    line = server.stdout.readline().strip()
    assert line.startswith('LISTENING '), (line, server.stderr.read())
    base = 'http://127.0.0.1:' + line.split()[1]
    owner = {'x-repo-board':'1'}
    ids = set()
    for i in range(101):
        n = str(92000+i)
        f = fixture('paging-'+n, 'https://www.douyin.com/video/'+n, 'https://item.taobao.com/item.htm?id='+n, n)
        f['case']['use'] = 'explain'
        f['case'].pop('market')
        f['case']['claims'] = [{'subject':'合成待证需求','metric':'unclear','value':None,'currency':None,'comparator':'unknown','period':'未知','source_level':'self_report','verified':'pending','source_id':'origin','note':'无已核订单'}]
        f['observation'] = {'evidence_level':'L1','gaps':['双窗口净单及类目基准待核']}
        status, r = req(base,'/api/v2/radar/inbox','POST',owner,f)
        assert status == 200 and r['current_gate']['mode']=='observation',(status,r)
        ids.add(r['module_id'])
        if i % 25 == 0: print('seed',i+1,flush=True)
    assert len(ids)==101
    first_url = '/api/v2/modules?limit=100&source=radar'
    status, first = req(base, first_url, headers=owner)
    assert status == 200 and len(first['items'])==100 and first['next_cursor'], first
    status, last = req(base, first_url+'&'+urlencode({'cursor':first['next_cursor']}), headers=owner)
    assert status==200 and len(last['items'])==1 and not last['next_cursor'],last
    assert {row['id'] for row in first['items']+last['items']} == ids
    oldest = last['items'][0]
    errors = []
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=os.environ.get('GPM_TEST_CHROMIUM','/usr/bin/chromium'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
        for mobile,viewport in [(False,{'width':1440,'height':900}),(True,{'width':390,'height':844})]:
            ctx=b.new_context(viewport=viewport,is_mobile=mobile,has_touch=mobile)
            pg=ctx.new_page()
            pg.on('pageerror',lambda e:errors.append(str(e)))
            pg.on('console',lambda m:errors.append(m.text) if m.type=='error' and '429' not in m.text and '404' not in m.text else None)
            path='/m' if mobile else '/ideas'
            row_selector='.mob-card' if mobile else '.ip-row'
            rows=pg.locator(row_selector)
            def source(name):
                if mobile:
                    pg.get_by_role('button',name='打开菜单').click()
                    pg.locator('.mob-menu-item').filter(has_text=name).click()
                else:
                    pg.get_by_label('灵感来源').select_option(label=name)
            radar_label='创业雷达待审' if mobile else '创业雷达'
            daily_label='灵感模块' if mobile else '日常灵感'
            pg.goto(base+path,wait_until='domcontentloaded')
            if not mobile: source(radar_label)
            expect(rows).to_have_count(100,timeout=20000)
            assert rows.filter(has_text=oldest['title']).count()==0
            more=pg.get_by_role('button',name=re.compile('加载更多模块'))
            expect(more).to_be_visible()
            attempts=[]
            def fail_once(route):
                q=parse_qs(urlparse(route.request.url).query)
                if q.get('cursor') and q.get('source')==['radar'] and not attempts:
                    attempts.append(q['cursor'][0])
                    route.fulfill(status=429,headers={'Retry-After':'1'},content_type='application/json',body=json.dumps({'error':'测试限流 429'}))
                else: route.continue_()
            pg.route('**/api/v2/modules?*',fail_once)
            more.click()
            expect(pg.get_by_text('测试限流 429',exact=True)).to_be_visible()
            expect(rows).to_have_count(100)
            assert attempts == [first['next_cursor']]
            pg.unroute('**/api/v2/modules?*',fail_once)
            # Deliberate duplicate on the recovered page (real response plus first-page row).
            def duplicate(route):
                q=parse_qs(urlparse(route.request.url).query)
                if q.get('cursor') and q.get('source')==['radar']:
                    assert q['cursor'][0] == attempts[0]
                    response=route.fetch()
                    d=response.json();d['items'].insert(0,first['items'][-1])
                    route.fulfill(response=response,json=d)
                else: route.continue_()
            pg.route('**/api/v2/modules?*',duplicate)
            more.click()
            expect(rows).to_have_count(101,timeout=20000)
            expect(rows.filter(has_text=oldest['title'])).to_have_count(1)
            expect(more).to_have_count(0)
            pg.unroute('**/api/v2/modules?*',duplicate)
            with pg.expect_response(lambda r: '/api/v2/modules?' in r.url and 'cursor=' in r.url and r.status == 200,timeout=20000):
                pg.get_by_role('button',name='刷新',exact=True).click()
            expect(rows).to_have_count(101,timeout=20000)
            expect(rows.filter(has_text=oldest['title'])).to_have_count(1)
            rows.filter(has_text=oldest['title']).click()
            root=pg.get_by_role('dialog') if mobile else pg.locator('.ip-detail')
            expect(root.get_by_role('heading',name=oldest['title'],exact=True)).to_be_visible(timeout=20000)
            expect(pg.get_by_role('button',name='项目·走蓝海' if mobile else '人工确认项目')).to_be_disabled()
            if not mobile: expect(rows.filter(has_text=oldest['title'])).to_have_attribute('aria-current','true')
            pg.wait_for_timeout(450)
            if mobile: assert pg.evaluate('document.documentElement.scrollWidth <= innerWidth+3')
            pg.screenshot(path=str(shots/('mobile-paging-last.png' if mobile else 'desktop-paging-last.png')))
            if mobile: pg.get_by_role('button',name='关闭详情',exact=True).click()
            # In-flight load-more response from old source must never overwrite daily rows.
            pg.goto(base+path,wait_until='domcontentloaded')
            if not mobile: source(radar_label)
            expect(rows).to_have_count(100,timeout=20000)
            held=[]
            def hold_old(route):
                q=parse_qs(urlparse(route.request.url).query)
                if q.get('cursor') and q.get('source')==['radar']: held.append(route)
                else: route.continue_()
            pg.route('**/api/v2/modules?*',hold_old)
            pg.get_by_role('button',name=re.compile('加载更多模块')).click()
            pg.wait_for_timeout(300)
            assert len(held)==1
            source(daily_label)
            expect(rows).to_have_count(1,timeout=20000)
            expect(rows.filter(has_text='合成日常分页模块')).to_be_visible()
            held[0].continue_()
            pg.wait_for_timeout(600)
            expect(rows).to_have_count(1)
            expect(rows.filter(has_text='合成日常分页模块')).to_be_visible()
            pg.unroute('**/api/v2/modules?*',hold_old)
            # Delayed detail A must neither overwrite B nor re-open after a source switch.
            source(radar_label)
            expect(rows).to_have_count(100,timeout=20000)
            item_a,item_b=first['items'][1:3]
            detail_a=base+'/api/v2/modules/'+item_a['id']
            held_detail=[]
            def delay_detail(route): held_detail.append(route)
            pg.route(detail_a,delay_detail)
            rows.filter(has_text=item_a['title']).click()
            pg.wait_for_timeout(150)
            assert len(held_detail)==1
            rows.filter(has_text=item_b['title']).click()
            root=pg.get_by_role('dialog') if mobile else pg.locator('.ip-detail')
            expect(root.get_by_role('heading',name=item_b['title'],exact=True)).to_be_visible(timeout=20000)
            held_detail[0].continue_()
            pg.wait_for_timeout(400)
            expect(root.get_by_role('heading',name=item_b['title'],exact=True)).to_be_visible()
            if mobile: pg.get_by_role('button',name='关闭详情',exact=True).click()
            rows.filter(has_text=item_a['title']).click()
            pg.wait_for_timeout(150)
            assert len(held_detail)==2
            source(daily_label)
            expect(rows).to_have_count(1,timeout=20000)
            held_detail[1].continue_()
            pg.wait_for_timeout(400)
            if mobile: expect(pg.get_by_role('dialog')).to_have_count(0)
            else: expect(pg.locator('.ip-detail h2')).to_have_text('合成日常分页模块')
            pg.unroute(detail_a,delay_detail)
            # Direct link to the old radar item, not initially in first page; exact selection and source.
            pg.goto(base+path+'?'+urlencode({'module':oldest['id']}),wait_until='domcontentloaded')
            root=pg.get_by_role('dialog') if mobile else pg.locator('.ip-detail')
            expect(root.get_by_role('heading',name=oldest['title'],exact=True)).to_be_visible(timeout=20000)
            expect(pg.get_by_role('button',name='项目·走蓝海' if mobile else '人工确认项目')).to_be_disabled()
            if mobile:
                expect(pg.locator('.mob-head-title')).to_have_text('创业雷达待审')
                pg.get_by_role('button',name='关闭详情',exact=True).click()
                expect(rows.filter(has_text=oldest['title'])).to_be_visible()
            else:
                expect(rows.filter(has_text=oldest['title'])).to_have_attribute('aria-current','true')
                expect(pg.get_by_label('灵感来源')).to_have_value('radar')
            # With A still in the URL, a failed ordinary click on B must retry B, not URL A.
            detail_b=base+'/api/v2/modules/'+item_b['id']
            failed_b=[]
            def fail_b(route):
                if not failed_b:
                    failed_b.append(1)
                    route.fulfill(status=429,content_type='application/json',body=json.dumps({'error':'测试详情限流 B'}))
                else: route.continue_()
            pg.route(detail_b,fail_b)
            rows.filter(has_text=item_b['title']).click()
            expect(pg.get_by_text('测试详情限流 B',exact=True).first).to_be_visible(timeout=20000)
            pg.get_by_role('button',name='重试详情',exact=True).click()
            root=pg.get_by_role('dialog') if mobile else pg.locator('.ip-detail')
            expect(root.get_by_role('heading',name=item_b['title'],exact=True)).to_be_visible(timeout=20000)
            assert root.get_by_role('heading',name=oldest['title'],exact=True).count()==0
            pg.unroute(detail_b,fail_b)
            pg.goto(base+path+'?module=paging-daily',wait_until='domcontentloaded')
            root=pg.get_by_role('dialog') if mobile else pg.locator('.ip-detail')
            expect(root.get_by_role('heading',name='合成日常分页模块',exact=True)).to_be_visible(timeout=20000)
            assert root.get_by_text('待验证 L1',exact=False).count()==0
            if mobile:
                expect(pg.locator('.mob-head-title')).to_have_text('灵感模块')
                assert pg.evaluate('document.documentElement.scrollWidth <= innerWidth+3')
            else:
                expect(rows.filter(has_text='合成日常分页模块')).to_have_attribute('aria-current','true')
                expect(pg.get_by_label('灵感来源')).to_have_value('daily')
            pg.wait_for_timeout(450)
            pg.screenshot(path=str(shots/('mobile-daily-deeplink.png' if mobile else 'desktop-daily-deeplink.png')))
            # Nonexistent target cannot silently show unrelated details.
            pg.goto(base+path+'?module=missing-pagination-id',wait_until='domcontentloaded')
            expect(pg.get_by_text('模块不存在',exact=True).first).to_be_visible(timeout=20000)
            if mobile: expect(pg.get_by_role('dialog')).to_have_count(0)
            else: expect(pg.locator('.ip-detail h2')).to_have_count(0)
            if not mobile:
                pg.goto(base+'/radar?module='+oldest['id'],wait_until='domcontentloaded')
                expect(pg.locator('.ip-detail h2')).to_have_text(oldest['title'],timeout=20000)
                assert 'module='+oldest['id'] in pg.url and pg.url.endswith('#radar'), pg.url
                pg.goto(base+'/radar',wait_until='domcontentloaded')
                expect(pg.get_by_role('tab',name=re.compile('任务看板'))).to_have_attribute('aria-selected','true',timeout=20000)
                pg.get_by_role('tab',name=re.compile('收件箱')).click()
                expect(pg.locator('.ri-scope')).to_contain_text('共 3 条',timeout=20000)
                pg.get_by_role('button',name=re.compile('待重试')).first.click()
                pg.locator('.ri-row',has_text='合成本地待重试').click()
                expect(pg.locator('.ri-why')).to_contain_text('本地处理队列标记待重试')
                expect(pg.locator('.ri-why')).to_contain_text('具体错误尚未返回')
                with pg.expect_request(lambda r:r.url.endswith('/api/video') and r.method=='POST') as sent:
                    pg.get_by_role('button',name='让内置岗位立即重试').click()
                assert sent.value.post_data_json=={'action':'inboxCheck'}
                pg.locator('.ri-row',has_text='合成Mac待重试').click()
                expect(pg.locator('.ri-why')).to_contain_text('Mac 同步快照标记待重试')
                pg.get_by_role('tab',name=re.compile('创业雷达')).click()
                expect(pg.get_by_label('灵感来源')).to_be_visible()
            print('PASS',viewport,'101 modules, old page, 429 retains, duplicates removed, refresh retains, stale list/detail isolated, A→B late response, B retry exact, radar/daily/missing deep link',flush=True)
            ctx.close()
        b.close()
    assert not errors,errors
    print('PASS 0 unexpected console/page errors; screenshots:',shots,flush=True)
finally:
    server.terminate()
    try: server.wait(timeout=5)
    except subprocess.TimeoutExpired: server.kill()
