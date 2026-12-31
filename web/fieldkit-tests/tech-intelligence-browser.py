"""Real production-bundle UI, synthetic API fixtures only; no real network/data."""
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse, parse_qs
from playwright.sync_api import sync_playwright
import os

DIST=Path(__file__).resolve().parents[1]/'dist'
BASE='/api/v2/tech-intelligence'
ID='synthetic-tech-a'
ID2='synthetic-tech-b'
STAMP='2026-01-01T00:00:00Z'
SOURCE=dict(id='s1',url='https://example.invalid/synthetic-source',kind='official',access='readable',observed_at='2026-01-01',locator='合成出处',label='合成来源',excerpt='合成证据，仅供界面测试')
ROLES=[dict(id=f'{i:02d}',name=f'合成席位{i}',focus=f'合成职责{i}',ownership='合成任务') for i in range(1,7)]
PROFILE={'version':1,'revision':1,'digest':'synthetic-digest'}
record=dict(id=ID,title='合成技术 A',category='cross_platform',version='synthetic-v1',
    author='合成作者',license='Synthetic License',source_url=SOURCE['url'],project_url='https://example.invalid/project',
    github_url='https://example.invalid/repo',discovered_at=STAMP,published_at='2026-01-01',last_checked_at='2026-01-01',
    observed_at=STAMP,created_at=STAMP,first_public_at='2026-01-01',technology_stack=['合成语言'],
    use_cases=['合成场景'],architecture_summary=dict(text='合成架构',source_ids=['s1']),
    basic_evidence={'author':['s1'],'version':['s1']},
    platform_support={'android':{'status':'official','source_ids':['s1'],'note':'合成Android支持'},
                      'web':{'status':'community','source_ids':['s1'],'note':'合成Web社区支持'},
                      'harmonyos_next':{'status':'unknown','source_ids':[],'note':None}},
    benchmark_evidence=[dict(metric='Synthetic memory',value=42,unit='MB',device='合成设备',conditions='合成条件',kind='official',source_ids=['s1'])],
    ecosystem_status=dict(text='合成生态',source_ids=['s1'],metrics=[]),
    competitors=[dict(name='合成竞品一',comparison='合成架构差异一',source_ids=['s1']),dict(name='合成竞品二',comparison='合成架构差异二',source_ids=['s1'])],
    score_dimensions={'innovation':{'value':10,'reason':'合成评分依据','source_ids':['s1']}},
    score={'known':10,'maxPossible':95,'value':None,'band':'unknown'},risk_level='medium',risk_reasons=['合成风险'],risk_source_ids=['s1'],
    owner_relevance=dict(text='合成项目匹配说明',source_ids=['s1']),related_projects=['合成关联项目'],
    share_draft={'title':'合成分享标题','why':'合成关注理由','problem':'合成旧痛点','principle':'合成原理','comparison':'合成比较',
        'team_value':'合成价值','use_cases':'合成场景','risks':'合成缺点','owner_thoughts':'合成思考','source_ids':['s1']},
    verification_task={'project':'合成关联项目','instruction':'合成验证步骤','deliverable_type':'report','deliverable_desc':'合成报告','acceptance':'合成验收','source_ids':['s1']},
    verification_status='unverified',verification_result=None,sources=[SOURCE],
    source_edges=[dict(**{'from':'合成作者','to':'合成项目','relation':'author','source_ids':['s1']})],
    observation_count=2,task_count=1,latest_observation_id='synthetic-obs',
    tasks=[dict(id='synthetic-quest',title='合成待审工程验证',intent='verify',status='pending_approval',require_human_review=True)])
record2={**record,'id':ID2,'title':'合成技术 B','category':'product_engineering','score':{'known':80,'maxPossible':80,'value':80,'band':'70–84'},'risk_level':'low','share_draft':None,'tasks':[]}
history=dict(id='synthetic-obs',seq='2',version='synthetic-v1',evidence_hash='a'*64,record=record,created_at=STAMP)

class Preview(SimpleHTTPRequestHandler):
    def do_GET(self):
        if urlparse(self.path).path=='/radar': self.path='/index.html'
        return super().do_GET()
    def log_message(self,*_): pass

def run():
    assert (DIST/'index.html').is_file()
    server=ThreadingHTTPServer(('127.0.0.1',0),partial(Preview,directory=str(DIST)))
    threading.Thread(target=server.serve_forever,daemon=True).start()
    origin=f'http://127.0.0.1:{server.server_port}'
    writes=[]; mode={'empty':False,'error':False,'runs_empty':False}
    endpoints=[]
    def mock(route):
        url=urlparse(route.request.url)
        if route.request.url.startswith(origin+'/') is False:
            return route.abort()
        path=url.path
        if not path.startswith('/api/'): return route.continue_()
        if path.startswith(BASE):
            endpoints.append((path,route.request.method))
            if route.request.method!='GET':
                writes.append(path); return route.fulfill(status=405,json={'error':'Only synthetic GET allowed'})
            if path==BASE+'/plan':
                return route.fulfill(json={'version':'synthetic-test-v1','owner_profile':PROFILE,'seat_roles':ROLES,'score':{'weights':{'innovation':15},'bands':[]},
                    'schedule':{'daily':'合成每日计划','weekly':'合成每周计划'},'sources':[dict(id='seed',title='合成种子非证据',url='https://example.invalid/seed',kind='github',status='seed')]})
            if path==BASE+'/runs':
                return route.fulfill(json={'items':[] if mode['runs_empty'] else [dict(id='synthetic-run',created_at=STAMP,profile_revision=1,profile_digest='synthetic-digest',
                    seats=[dict(seat_id=f'{i:02d}',role=f'合成职责{i}',state=['planned','dispatched','reported','failed','reported','dispatched'][i-1],dispatched_at=STAMP,reported_at=STAMP) for i in range(1,7)])]})
            if path==BASE+'/sources':
                return route.fulfill(json={'items':[dict(source_url=SOURCE['url'],source_kind='official',project_count=1,observation_count=2,last_checked_at='2026-01-01')],
                    'edges':[dict(**{'from':'合成人物','to':'合成项目','relation':'author','source_ids':['s1']})],'truncated':True})
            if path==BASE:
                if mode['error']: return route.fulfill(status=503,json={'error':'合成读取失败'})
                if mode['empty']: return route.fulfill(json={'items':[],'next_cursor':None})
                return route.fulfill(json={'items':[record2] if 'cursor' in parse_qs(url.query) else [record],'next_cursor':None if 'cursor' in parse_qs(url.query) else 'synthetic-next'})
            if path==BASE+'/'+ID: return route.fulfill(json=record)
            if path==BASE+'/'+ID2: return route.fulfill(json=record2)
            if path==BASE+'/'+ID+'/history':
                return route.fulfill(json={'project_id':ID,'items':[dict(**{**history,'id':'synthetic-older','seq':'1','version':'synthetic-v0'})] if 'cursor' in parse_qs(url.query) else [history],
                    'next_cursor':None if 'cursor' in parse_qs(url.query) else 'older'})
            if path==BASE+'/'+ID2+'/history': return route.fulfill(json={'project_id':ID2,'items':[],'next_cursor':None})
            return route.fulfill(status=404,json={'error':'Unavailable synthetic endpoint'})
        if path=='/api/v2/stats': return route.fulfill(json={'raw':{'pending':0,'retry':0},'modules':{'total':0,'dismissed':0},'quests':{}})
        # Existing global header uses a read-only POST alerts action.
        return route.fulfill(json={'items':[],'alerts':[],'ok':True})
    try:
      with sync_playwright() as play:
        browser=play.chromium.launch(executable_path=os.environ.get('CHROMIUM','/usr/bin/chromium'),headless=True,args=['--no-sandbox'])
        for width in [1440,390]:
            ctx=browser.new_context(viewport={'width':width,'height':900},reduced_motion='reduce',permissions=['clipboard-read','clipboard-write'])
            ctx.route('**/*',mock)
            page=ctx.new_page();page.set_default_timeout(12000);errors=[]
            page.on('pageerror',lambda e:errors.append(str(e)))
            page.goto(origin+'/radar#tech')
            page.get_by_role('heading',name='技术情报雷达').wait_for()
            page.get_by_text('合成技术 A',exact=True).first.wait_for()
            page.locator('.ti-detail-head h2').get_by_text('合成技术 A').wait_for()
            assert page.locator('.ti-seat').count()==6
            assert page.locator('.ti-seat').get_by_text('已回报',exact=True).count()==2
            assert page.locator('.ti-seat').get_by_text('已派发',exact=True).count()==2
            assert page.locator('.ti-seat').get_by_text('计划中',exact=True).count()==1
            assert page.locator('.ti-seat').get_by_text('失败',exact=True).count()==1
            assert page.locator('.ti-platform').count()==8
            assert '未知' in page.locator('.ti-platform').filter(has_text='HarmonyOS NEXT').inner_text()
            assert '未知' in page.locator('.ti-platform').filter(has_text='微信小程序').inner_text()
            assert '官方支持' in page.locator('.ti-platform').filter(has_text='Android').inner_text()
            assert '合成设备' in page.locator('.ti-detail').inner_text() and '合成条件' in page.locator('.ti-detail').inner_text()
            assert page.get_by_text('合成待审工程验证',exact=True).get_attribute('href')=='/radar?quest=synthetic-quest#quests'
            assert page.get_by_text('印证失败示例',exact=True).count()==0
            page.get_by_role('button',name='独立阅读').click()
            assert '合成分享标题' in page.get_by_role('dialog').inner_text()
            assert 'https://example.invalid/synthetic-source' in page.get_by_role('dialog').inner_text()
            page.get_by_role('button',name='复制正文').click()
            page.get_by_text('已复制完整分享草稿',exact=True).last.wait_for()
            assert '合成原理' in page.evaluate('navigator.clipboard.readText()')
            page.get_by_role('button',name='关闭').click()
            page.get_by_role('button',name='加载更多历史').click()
            page.get_by_text('synthetic-v0',exact=True).wait_for()
            page.get_by_role('button',name='加载更多',exact=True).click()
            page.get_by_text('合成技术 B',exact=True).wait_for()
            page.get_by_label('搜索技术情报').fill('合成技术 B')
            page.locator('.ti-detail-head h2').get_by_text('合成技术 B').wait_for()
            assert page.locator('.ti-record').count()==1
            assert page.get_by_text('尚无可独立阅读的技术分享草稿。',exact=True).is_visible()
            assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1')
            assert page.locator('.ti-page').evaluate('(e)=>e.scrollWidth <= e.clientWidth + 1')
            assert not errors,errors
            ctx.close()
        # No fixture state/records on the surface when API is empty or unavailable.
        ctx=browser.new_context(viewport={'width':390,'height':844},reduced_motion='reduce')
        ctx.route('**/*',mock);page=ctx.new_page();page.set_default_timeout(10000)
        mode.update(empty=True,runs_empty=True)
        page.goto(origin+'/radar#tech')
        page.get_by_text('暂无实际运行回执；以下仅是分工，不代表已派发。',exact=True).wait_for()
        page.locator('.ti-list').get_by_text('当前没有记录',exact=True).wait_for()
        assert page.locator('.ti-record').count()==0
        assert page.locator('.ti-seat').get_by_text('无回执',exact=True).count()==6
        mode.update(empty=False,error=True)
        page.get_by_role('button',name='刷新技术情报',exact=True).click()
        page.locator('.ti-list').get_by_text('合成读取失败',exact=True).wait_for()
        assert page.locator('.ti-record').count()==0
        assert not writes,writes
        ctx.close();browser.close()
    finally:
      server.shutdown();server.server_close()
    print('tech-intelligence built UI: 1440 / 390, six real receipt-shapes, eight platforms, filters, list/history pagination, independent read/copy, task link, empty/error, GET-only synthetic APIs passed')
if __name__=='__main__':run()
