"""Existing inbox review on desktop and 390px; real built UI + isolated PGlite.
Run after 'npm run build --prefix web'. Never contacts production.
"""
import os, runpy, subprocess, re
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

ROOT=Path(__file__).resolve().parents[1]
helpers=runpy.run_path(str(ROOT/'tests/pr10-browser-e2e.py'))
fixture, req=helpers['fixture'], helpers['req']
shots=Path(os.environ.get('GPM_OBSERVATION_SHOTS','/tmp/gpm-observation-shots'))
shots.mkdir(parents=True,exist_ok=True)
server=subprocess.Popen(['node',str(ROOT/'tests/pr10-e2e-server.js')],stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
try:
    line=server.stdout.readline().strip()
    assert line.startswith('LISTENING '),line
    base='http://127.0.0.1:'+line.split()[1]
    owner={'x-repo-board':'1'}
    status, issued=req(base,'/api/v2/tokens','POST',owner,{'name':'synthetic observation','scopes':['radar:read','radar:write']})
    assert status==200
    headers={'authorization':'Bearer '+issued['token']}
    cases=[]
    for n in (81001,81002):
        f=fixture('ui-lead-'+str(n),'https://www.douyin.com/video/'+str(n),'https://item.taobao.com/item.htm?id='+str(n),str(n))
        f['case']['use']='explain';f['case'].pop('market')
        f['case']['claims']=[{'subject':'合成待证需求','metric':'unclear','value':None,'currency':None,'comparator':'unknown','period':'未知','source_level':'self_report','verified':'pending','source_id':'origin','note':'无已核订单'}]
        f['observation']={'evidence_level':'L1','gaps':['连续双周期净订单待核','同类基准待核']}
        status,r=req(base,'/api/v2/radar/inbox','POST',headers,f)
        assert status==200 and r['current_gate']['mode']=='observation',(status,r)
        cases.append(r['module_id'])
    errors=[]
    with sync_playwright() as p:
        b=p.chromium.launch(executable_path=os.environ.get('GPM_TEST_CHROMIUM','/usr/bin/chromium'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
        for viewport, mobile in [({'width':1440,'height':900},False),({'width':390,'height':844},True)]:
            ctx=b.new_context(viewport=viewport,is_mobile=mobile,has_touch=mobile)
            pg=ctx.new_page()
            pg.on('pageerror',lambda e:errors.append(str(e)))
            pg.on('console',lambda m:errors.append(m.text) if m.type=='error' else None)
            pg.goto(base+('/m' if mobile else '/ideas#modules'),wait_until='domcontentloaded')
            if mobile:
                pg.locator('.mob-card',has_text='ui-lead-81002').first.click(timeout=20000)
                root=pg.get_by_role('dialog')
                action=pg.get_by_role('button',name='标为已处理',exact=True)
            else:
                pg.get_by_label('灵感来源').select_option(label='创业雷达',timeout=20000)
                pg.locator('.ip-row',has_text='ui-lead-81001').first.click(timeout=20000)
                root=pg.locator('.ip-detail')
                action=pg.get_by_role('button',name='标为已处理',exact=True)
            alert=root.locator('.ant-alert' if mobile else '.ip-warn').filter(has_text='待验证 L1（提交者判断，非实锤）')
            expect(alert.get_by_text(re.compile('待验证 L1（提交者判断'))).to_be_visible()
            expect(alert.get_by_text(re.compile('连续双周期净订单待核'))).to_be_visible()
            expect(alert.get_by_text(re.compile('下一步：48小时内验证三单订金'))).to_be_visible()
            expect(pg.get_by_role('button',name='项目·走蓝海' if mobile else '人工确认项目')).to_be_disabled()
            if not mobile: expect(pg.get_by_role('button',name='做 → 转成待审任务')).to_be_disabled()
            if mobile: assert pg.evaluate('document.documentElement.scrollWidth <= innerWidth+3')
            pg.wait_for_timeout(450)  # Drawer/select transition must settle before screenshot.
            pg.screenshot(path=str(shots/('mobile-lead.png' if mobile else 'desktop-lead.png')))
            mid=cases[1 if mobile else 0]
            def no_gate(route):
                response=route.fetch()
                data=response.json();data.pop('radar_gate',None)
                route.fulfill(response=response,json=data)
            path=base+'/api/v2/modules/'+mid
            pg.route(path,no_gate)
            if mobile:
                pg.get_by_role('button',name='关闭详情',exact=True).click()
                pg.locator('.mob-card',has_text='ui-lead-81002').first.click()
            else:
                pg.locator('.ip-row',has_text='ui-lead-81001').first.click()
            expect(root.get_by_text(re.compile('门禁信息未加载'))).to_be_visible()
            expect(pg.get_by_role('button',name='项目·走蓝海' if mobile else '人工确认项目')).to_be_disabled()
            if not mobile: expect(pg.get_by_role('button',name='做 → 转成待审任务')).to_be_disabled()
            pg.unroute(path,no_gate)
            if mobile:
                pg.get_by_role('button',name='关闭详情',exact=True).click()
                pg.locator('.mob-card',has_text='ui-lead-81002').first.click()
            else:
                pg.locator('.ip-row',has_text='ui-lead-81001').first.click()
            expect(alert.get_by_text(re.compile('待验证 L1（提交者判断'))).to_be_visible()
            action.click()
            # The actual persisted state is the test, not a toast.
            pg.wait_for_timeout(600)
            status,d=req(base,'/api/v2/modules/'+mid,'GET',owner)
            assert status==200 and d['module']['status']=='processed' and d['module']['is_project'] is False and not d['quests']
            print('PASS',viewport,'待验证/缺口/下一步可读，项目/拆解禁用，人工处理落库且零任务')
            ctx.close()
        b.close()
    assert not errors,errors
    print('PASS 0 browser console/page errors; screenshots:',shots)
finally:
    server.terminate()
    try:server.wait(timeout=5)
    except subprocess.TimeoutExpired:server.kill()
