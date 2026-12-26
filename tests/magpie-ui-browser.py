"""Real built models tab, actual Magpie control handler, synthetic account/catalog.
Run after npm run build --prefix web; Chromium local path via GPM_TEST_CHROMIUM."""
import json, os, re, subprocess
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
ROOT=Path(__file__).resolve().parents[1]
server=subprocess.Popen(['node',str(ROOT/'tests/magpie-ui-fixture.js')],stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
try:
    line=server.stdout.readline().strip()
    assert line.startswith('LISTENING '),line
    base='http://127.0.0.1:'+line.split()[1]
    with sync_playwright() as p:
        b=p.chromium.launch(executable_path=os.environ.get('GPM_TEST_CHROMIUM','/usr/bin/chromium'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
        context=b.new_context(viewport={'width':1440,'height':900})
        page=context.new_page()
        errors=[]
        page.on('pageerror',lambda err:errors.append(str(err)))
        context.route('**/*',lambda route:route.continue_() if route.request.url.startswith(base+'/') else route.abort())
        page.goto(base+'/?panel=models&view=table',wait_until='domcontentloaded')
        expect(page.get_by_text('Magpie · WorkBuddy AI',exact=True)).to_be_visible()
        expect(page.get_by_text('当前服务器 · 目录 3 个模型，零倍率免费 2 个')).to_be_visible()
        expect(page.get_by_role('button',name='已登录 · 重新授权 WorkBuddy AI')).to_be_visible()
        card=page.locator('.ant-card').filter(has=page.get_by_text('Magpie · WorkBuddy AI',exact=True))
        enable=card.get_by_role('button',name='用于文字蒸馏')
        expect(enable).to_be_enabled()
        def confirm(prompt='允许将手动和定时整理的文字发送给所选 WorkBuddy 模型？'):
            page.locator('.ant-popover:visible').filter(has_text=prompt).get_by_role('button',name=re.compile(r'确\s*定|OK')).click()
        enable.click();confirm()
        expect(card.get_by_text('文字蒸馏 · free-only',exact=True)).to_be_visible()
        expect(enable).to_be_disabled()
        page.request.get(base+'/fixture/cooldown')
        card.get_by_role('button',name='刷新').click()
        expect(card.get_by_text(re.compile('Magpie 共享限流.*暂停全部该端点调用'))).to_be_visible()
        card.get_by_role('button',name='恢复原配置').click()
        expect(card.get_by_text('文字蒸馏 · 沿用原配置',exact=True)).to_be_visible()
        card.get_by_label('路由组').click()
        page.get_by_text('group/gpm-hy-only · order',exact=True).last.click()
        expect(enable).to_be_disabled()
        print('PASS existing group bind and persisted cooldown readback; non-metered group cannot bind')
        card.get_by_label('路由组').click()
        page.get_by_text('＋ 新建路由组',exact=True).last.click()
        card.get_by_label('组 ID').fill('gpm-browser-test')
        model=card.get_by_label('WorkBuddy 模型')
        model.click()
        page.get_by_text('deepseek-v4.1-flash',exact=True).last.click()
        page.keyboard.press('Escape')
        card.get_by_role('button',name='创建组').click();confirm('在当前服务器创建路由组？')
        expect(card.get_by_text('group/gpm-browser-test · order',exact=True)).to_be_visible()
        expect(enable).to_be_enabled()
        enable.click();confirm()
        expect(card.get_by_text('文字蒸馏 · gpm-browser-test',exact=True)).to_be_visible()
        state=page.request.get(base+'/api/models/magpie',headers={'x-repo-board':'1'}).json()
        assert state['policy']['id']=='gpm-browser-test' and state['policy']['members']==['workbuddy-ai/deepseek-v4.1-flash'],state
        assert (page.request.get(base+'/api/models/magpie')).status==403
        assert not errors,errors
        print('PASS create group and bind actual handler; exact member readback; header rejection; zero page errors')
        print('Actual Chromium 1440x900; isolated fixture only; no OAuth/model calls')
        context.close();b.close()
finally:
    server.terminate();server.wait(timeout=10)
