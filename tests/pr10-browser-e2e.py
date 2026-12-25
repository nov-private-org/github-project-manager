import re
# PR #10 隔离全栈浏览器验收：真实 core-api + 内存 PGlite + 构建后的 web/dist。
# 覆盖 PC 1440x900：单 Token 混合授权一次提交、提示词与授权一致、同一 Bearer 访问两类接口、
# 雷达待审模块人工审核、无 JS 报错。手机端暂缓（当前为内部自用工具，优先电脑端）。
# 运行：GPM_RADAR_TEST_PGLITE=/path/to/@electric-sql/pglite GPM_TEST_CHROMIUM=/path/to/chrome \
#       GPM_PR10_SHOTS=/path/to/shots python tests/pr10-browser-e2e.py
import json, os, subprocess, sys, time, urllib.request, urllib.error, urllib.parse
from datetime import date, timedelta
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
SHOTS = Path(os.environ.get('GPM_PR10_SHOTS', '/tmp/gpm-pr10-shots'))
SHOTS.mkdir(parents=True, exist_ok=True)
TODAY = date.today()

def ago(n): return (TODAY - timedelta(days=n)).isoformat()

def fixture(cid, origin, shop, key):
    scope = {'seller': '合成商户', 'listing_key': key, 'variant': '标准款'}
    c = {
        'id': cid, 'title': '合成雷达候选 ' + cid, 'topic': '服务', 'use': 'pilot',
        'reason': '合成证据，不代表真实商机', 'next_check': '48小时内验证三单订金',
        'sources': [
            {'id': 'origin', 'label': '合成线索', 'url': origin, 'role': 'origin', 'access': 'readable', 'observed_at': ago(0)},
            {'id': 'shop', 'label': '合成产品页', 'url': shop, 'role': 'corroboration', 'access': 'readable', 'observed_at': ago(0)},
            {'id': 'bench', 'label': '合成基准', 'url': 'https://market.example.com/bench', 'role': 'context', 'access': 'readable', 'observed_at': ago(0)},
            {'id': 'risk', 'label': '合成趋势资料', 'url': 'https://market.example.com/risk', 'role': 'context', 'access': 'readable', 'observed_at': ago(0)},
        ], 'claims': [],
    }
    c['market'] = {
        'listing_status': 'on_sale', 'listing_source_id': 'shop', 'listing_note': '合成在售',
        'listing_proof': {**scope, 'excerpt': f'合成商户 {key} 标准款 在售', 'locator': '商品' + key},
        'min_units_per_window': 90, 'benchmark_source_id': 'bench', 'benchmark_note': '合成类目基准',
        'benchmark_excerpt': '类目每周基准 90 件', 'benchmark_locator': '合成榜单',
        'sales_windows': [], 'ai_risk': 'low', 'ai_rationale': '合成实体履约', 'ai_source_ids': ['risk'],
        'ai_excerpt': '合成实体履约', 'ai_locator': '合成报告',
    }
    for s, e, v in [[ago(16), ago(10), 110], [ago(9), ago(3), 100]]:
        period = s + '/' + e
        c['market']['sales_windows'].append({'claim_index': len(c['claims']), 'start': s, 'end': e})
        c['claims'].append({'subject': '同款', 'metric': 'sales_units', 'value': v, 'currency': None, 'comparator': 'eq',
            'period': period, 'source_level': 'platform', 'verified': 'verified', 'source_id': 'shop', 'note': '合成期间',
            'evidence': {**scope, 'excerpt': f'合成商户 {key} 标准款 {period} 销量 {v}', 'locator': '销量 ' + period}})
    ev = lambda claim, ids: {'claim': claim, 'source_ids': ids, 'locator': '合成出处位置'}
    blue = {
        'audience': ev('模拟付费受众', ['shop']), 'saturation': ev('模拟品类饱和度', ['bench']), 'pain': ev('模拟痛点', ['origin']),
        'competition': ev('模拟竞品和普通/失败对照', ['bench']), 'trend': ev('模拟趋势与AI替代风险', ['risk']),
        'cost': {'team_size': 2, 'budget_cny': 50, 'plan': '合成低成本计划：1–2人能力边界/获客/交付/复用', 'evidence': ev('合成成本依据', ['risk'])},
        'validation': {'hours': 48, 'action': '合成同类访谈', 'pass': '三单订金', 'fail': '零付费则停止'},
    }
    return {'case': c, 'blue_ocean': blue, 'idempotency_key': cid + ':ui'}

def req(base, path, method='GET', headers=None, body=None):
    data = json.dumps(body).encode() if body is not None else None
    h = dict(headers or {})
    if data is not None: h['content-type'] = 'application/json'
    r = urllib.request.Request(base + path, data=data, headers=h, method=method)
    try:
        with urllib.request.urlopen(r, timeout=15) as resp:
            return resp.status, json.loads(resp.read().decode())
    except urllib.error.HTTPError as e:
        raw = e.read().decode()
        try: j = json.loads(raw)
        except Exception: j = raw
        return e.code, j

def overflow(page_or_loc):
    return page_or_loc.evaluate('(e)=>e.scrollWidth>e.clientWidth+3')

def main():
    env = dict(os.environ)
    if not env.get('GPM_RADAR_TEST_PGLITE'):
        print('FAIL: GPM_RADAR_TEST_PGLITE not set'); sys.exit(2)
    srv = subprocess.Popen(['node', str(ROOT / 'tests' / 'pr10-e2e-server.js')], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, env=env)
    line = srv.stdout.readline().strip()
    if not line.startswith('LISTENING '):
        print('FAIL: server did not start:', line, srv.stderr.read()); sys.exit(1)
    base = 'http://127.0.0.1:' + line.split()[1]
    results, errors = [], []
    console_errors = []
    def check(name, cond, detail=''):
        results.append((name, bool(cond), detail))
        if not cond: errors.append(f'{name} {detail}')
        print(('PASS ' if cond else 'FAIL ') + name + (' — ' + detail if detail else ''))
    try:
        owner = {'x-repo-board': '1'}
        # 合成雷达候选 A（PC 审核）与 B（手机审核）
        st, tk = req(base, '/api/v2/tokens', 'POST', owner, {'name': '初始化雷达席', 'scopes': ['radar:read', 'radar:write']})
        check('seed token created', st == 200 and tk.get('token'), str(st))
        radar_token = tk['token']
        fa = fixture('ui-radar-a', 'https://www.douyin.com/video/41001', 'https://item.taobao.com/item.htm?id=41001', '41001')
        fb = fixture('ui-radar-b', 'https://www.douyin.com/video/41002', 'https://item.taobao.com/item.htm?id=41002', '41002')
        sa, ra = req(base, '/api/v2/radar/inbox', 'POST', {'authorization': 'Bearer ' + radar_token}, fa)
        sb, rb = req(base, '/api/v2/radar/inbox', 'POST', {'authorization': 'Bearer ' + radar_token}, fb)
        check('seed radar candidates inserted', sa == 200 and sb == 200 and ra.get('status') == 'unprocessed' and rb.get('is_project') is False, f'{sa}/{sb}')
        mid_a, mid_b = ra['module_id'], rb['module_id']

        with sync_playwright() as p:
            browser = p.chromium.launch(executable_path=os.environ.get('GPM_TEST_CHROMIUM'), headless=True,
                args=['--no-sandbox', '--disable-dev-shm-usage'])

            # ---------- PC 1440x900 ----------
            ctx = browser.new_context(viewport={'width': 1440, 'height': 900})
            page = ctx.new_page()
            page.on('console', lambda m: console_errors.append(m.text) if m.type == 'error' else None)
            page.on('pageerror', lambda e: console_errors.append(str(e)))
            token_posts = []
            page.on('request', lambda r: token_posts.append(r.post_data_json) if r.method == 'POST' and r.url.endswith('/api/v2/tokens') else None)
            page.goto(base + '/', wait_until='domcontentloaded')
            page.get_by_role('button', name='账号 fixture-owner 菜单').wait_for(timeout=20000)
            page.get_by_role('button', name='账号 fixture-owner 菜单').click()
            page.get_by_text('Agent Token 管理', exact=True).click()
            page.get_by_role('button', name='新建 Token').click()
            dlg = page.get_by_role('dialog', name='新建 Agent Token'); dlg.wait_for()
            # 默认只开拆解三项，不默认全开
            checked_default = [dlg.get_by_role('checkbox', name=n).is_checked() for n in ['inspiration:read（读灵感）', 'quest:read（读任务）', 'quest:write（拆解草稿）', 'quest:execute（领取/执行）', 'radar:read（仅雷达回查）', 'radar:write（仅候选入箱）']]
            check('PC default scopes are triage-only (not all open)', checked_default == [True, True, True, False, False, False], str(checked_default))
            for n in ['quest:execute（领取/执行）', 'radar:read（仅雷达回查）', 'radar:write（仅候选入箱）']:
                dlg.get_by_role('checkbox', name=n).check()
            check('PC six scopes selected in one form', dlg.get_by_text('权限（已选 6 项）', exact=True).is_visible())
            check('PC token dialog no horizontal overflow', not overflow(dlg))
            dlg.get_by_placeholder('例如：拆解 Agent / Mac-执行 Agent').fill('PC验收混合席')
            dlg.get_by_role('button', name='生成 Token').click()
            dlg.get_by_text('本 Token 实际授权：').wait_for()
            check('PC single POST creates token', len(token_posts) == 1, str(len(token_posts)))
            posted = set(token_posts[0]['scopes'])
            six = {'inspiration:read', 'quest:read', 'quest:write', 'quest:execute', 'radar:read', 'radar:write'}
            check('PC request scopes == six selected', posted == six, str(sorted(posted)))
            ui_text = dlg.inner_text()
            check('PC UI shows all six actual grants', all(s in ui_text for s in six))
            pc_token = dlg.locator('input[readonly]').first.input_value()
            pc_prompt = dlg.locator('textarea').input_value()
            check('PC prompt embeds real token and all selected route families',
                  pc_token in pc_prompt and all(r in pc_prompt for r in ['/api/v2/stats', '/api/v2/triage', '/api/v2/quests/claim', '/api/v2/radar/plan', '/api/v2/radar/inbox']))
            check('PC prompt has radar human-review boundary', '未经 Owner' in pc_prompt and '人工批准' in pc_prompt)
            page.screenshot(path=str(SHOTS / 'pc-01-token-created.png'))
            dlg.screenshot(path=str(SHOTS / 'pc-01-token-dialog.png'))
            # 同一 Token 实际调用两类接口
            st1, _ = req(base, '/api/v2/stats', 'GET', {'authorization': 'Bearer ' + pc_token})
            st2, plan2 = req(base, '/api/v2/radar/plan?topic=' + urllib.parse.quote('宠物SaaS'), 'GET', {'authorization': 'Bearer ' + pc_token})
            f3 = fixture('ui-radar-c', 'https://www.douyin.com/video/41003', 'https://item.taobao.com/item.htm?id=41003', '41003')
            st3, r3 = req(base, '/api/v2/radar/inbox', 'POST', {'authorization': 'Bearer ' + pc_token}, f3)
            check('PC same Bearer accesses ordinary + radar endpoints', st1 == 200 and st2 == 200 and st3 == 200 and r3.get('submission_status') == 'inserted', f'{st1}/{st2}/{st3}')
            check('PC radar plan prompt exposes both families to mixed token', 'POST /api/v2/radar/inbox' in plan2.get('prompt', ''))
            dlg.get_by_role('button', name='我已妥善保存，关闭').click()

            # PC 灵感模块人工审核
            page.goto(base + '/ideas#modules', wait_until='domcontentloaded')
            page.get_by_label('灵感来源').select_option(label='创业雷达',timeout=20000)
            row = page.locator('.ip-row', has_text='合成雷达候选 ui-radar-a').first
            row.wait_for(timeout=15000)
            row.click()
            page.get_by_text('创业雷达 · 人工审核').wait_for(timeout=10000)
            detail_text = page.locator('.ip-detail').inner_text()
            check('PC radar review shows non-project, 0 tasks, structure warning',
                  '非项目' in page.locator('.ip-detail').inner_text() and '关联任务（0）' in detail_text and '通过结构门禁' in page.locator('.ip-detail').inner_text())
            page.screenshot(path=str(SHOTS / 'pc-02-radar-review.png'))
            page.get_by_role('button', name='人工确认项目').click()
            page.wait_for_timeout(800)
            st, md = req(base, '/api/v2/modules/' + mid_a, 'GET', owner)
            mod = md.get('module', {})
            check('PC owner confirm project + processed persisted', st == 200 and mod.get('is_project') is True and mod.get('status') == 'processed' and len(md.get('quests', [])) == 0, str(mod.get('status')) + '/' + str(mod.get('is_project')))
            page.screenshot(path=str(SHOTS / 'pc-03-radar-processed.png'))
            page.get_by_role('button',name='做 → 转成待审任务').click()
            page.wait_for_timeout(800)
            st, md = req(base, '/api/v2/modules/' + mid_a, 'GET', owner)
            check('PC explicit reviewed pilot creates one pending approval only', st==200 and len(md.get('quests',[]))==1 and md['quests'][0]['status']=='pending_approval')

            browser.close()

        check('No console/page errors during full-stack browser run', len(console_errors) == 0, '; '.join(console_errors[:3]))
    finally:
        try: srv.terminate(); srv.wait(timeout=5)
        except Exception: srv.kill()
    passed = sum(1 for _, ok, _ in results if ok)
    print(f'SUMMARY {passed}/{len(results)} passed; screenshots in {SHOTS}')
    if errors: print('FAILURES:\n' + '\n'.join(errors)); sys.exit(1)

if __name__ == '__main__':
    main()