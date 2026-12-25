import os, threading
from pathlib import Path
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright
class Static(SimpleHTTPRequestHandler):
    def log_message(self,*args): pass
os.chdir(Path(__file__).resolve().parents[1] / 'web' / 'dist')
server=ThreadingHTTPServer(('127.0.0.1',0),Static)
threading.Thread(target=server.serve_forever,daemon=True).start()
base='http://127.0.0.1:'+str(server.server_port)
synthetic='gpm_live_'+'A'*43
calls=[]
def mock(r):
    url=r.request.url; method=r.request.method
    if url.endswith('/api/v2/tokens'):
        if method=='POST':
            d=r.request.post_data_json
            calls.append(d)
            r.fulfill(json={'token':synthetic,'token_record':{'scopes':d['scopes']}})
        else:r.fulfill(json={'tokens':[]})
    elif '/api/auth/status' in url:r.fulfill(json={'authenticated':True,'login':'fixture-owner'})
    elif '/api/version' in url:r.fulfill(json={'v':'fixture'})
    elif '/api/circles' in url:r.fulfill(json={'circles':[],'repoCircles':{}})
    elif '/api/repos' in url:r.fulfill(json={'repos':[]})
    else:r.fulfill(json={'items':[],'repos':[],'alerts':[],'tasks':[],'projects':[],'state':{},'ok':True})
try:
    with sync_playwright() as p:
        b=p.chromium.launch(executable_path=os.environ.get('GPM_TEST_CHROMIUM'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--single-process','--no-zygote'])
        page=b.new_page(viewport={'width':1280,'height':850});page.route('**/api/**',mock)
        page.goto(base);page.get_by_role('button',name='账号 fixture-owner 菜单').wait_for(timeout=15000)
        page.get_by_role('button',name='账号 fixture-owner 菜单').click()
        page.get_by_text('Agent Token 管理',exact=True).click()
        page.get_by_role('button',name='新建 Token').click()
        dlg=page.get_by_role('dialog',name='新建 Agent Token');dlg.wait_for()
        assert dlg.get_by_role('checkbox',name='inspiration:read（读灵感）').is_checked()
        assert not dlg.get_by_role('checkbox',name='radar:read（仅雷达回查）').is_checked()
        page.set_viewport_size({'width':390,'height':844})
        dlg.get_by_role('checkbox',name='radar:read（仅雷达回查）').check()
        dlg.get_by_role('checkbox',name='radar:write（仅候选入箱）').check()
        assert dlg.get_by_text('权限（已选 5 项）',exact=True).is_visible()
        assert dlg.evaluate('(e)=>e.scrollWidth<=e.clientWidth+3')
        dlg.get_by_placeholder('例如：拆解 Agent / Mac-执行 Agent').fill('fixture-agent')
        dlg.get_by_role('button',name='生成 Token').click()
        dlg.get_by_text('本 Token 实际授权：').wait_for()
        assert len(calls)==1 and set(calls[0]['scopes'])=={'inspiration:read','quest:read','quest:write','radar:read','radar:write'},calls
        prompt=dlg.locator('textarea').input_value()
        for route in ['/api/v2/stats','/api/v2/triage','/api/v2/radar/plan','/api/v2/radar/inbox']:
            assert route in prompt
        assert '/api/v2/quests/claim' not in prompt
        assert dlg.evaluate('(e)=>e.scrollWidth<=e.clientWidth+3')
        print('Desktop menu and 390px modal PASS: single POST, five selected grants, composed real prompt with synthetic token, no horizontal dialog overflow.')
        b.close()
finally:server.shutdown()
