"""Built UI smoke test; synthetic responses only, no real account or network."""
import json
import os
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

DIST = Path(__file__).resolve().parents[1] / 'dist'


class Preview(SimpleHTTPRequestHandler):
    def do_GET(self):
        if urlparse(self.path).path == '/radar':
            self.path = '/index.html'
        return super().do_GET()

    def log_message(self, *_):
        pass


def record(id_, value, kind='explicit'):
    return dict(id=id_, category='synthetic', statement='合成测试：' + id_, kind=kind,
                confidence=None if kind == 'unknown' else 1,
                source=None if kind == 'unknown' else 'synthetic source',
                asOf='2026-01-01', value=value)


def candidate(n):
    return dict(case_id='synthetic-case-' + str(n), module_id='synthetic-module-' + str(n),
                title='合成候选 ' + str(n), status='unprocessed', is_project=False,
                current_gate=dict(eligible=True, reason='合成门槛'),
                owner_assessment=dict(
                    scoreKnown=90, maxPossible=90, status='eligible', band='85+', unknown=[],
                    validation=dict(complete=True, missing=[], invalid=[]),
                    profileRevision=1, profileDigest='synthetic-one', checks=[], dimensions=[],
                    fields=dict(payingCustomer=dict(value='合成客户', source_ids=['sample'], locator='测试定位')),
                    facts=dict(
                        firstOrder=dict(value=dict(steps=['核验样例', '合成首单演示'], channel='测试渠道',
                                                   deliverable='合成交付', acceptance='合成验收'),
                                        source_ids=['sample'], locator='测试定位'),
                        validation=dict(value=dict(failCondition='无真实实付时停止', days=2),
                                        source_ids=['sample'], locator='测试定位')),
                    actualPayment=dict(status='supported', reason='合成数据表示结构回执，不是真实交易', source_ids=['sample']),
                    evidence=[dict(kind='self_report', id='sample', url='https://example.invalid/source',
                                   observedAt='2026-01-01', access='readable', permission='public', locator='测试定位')],
                    notice='合成数据', pilotEligible=False),
                assessment_input=None)


def run():
    assert (DIST / 'index.html').is_file(), '先构建 web'
    server = ThreadingHTTPServer(('127.0.0.1', 0), partial(Preview, directory=str(DIST)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    origin = f'http://127.0.0.1:{server.server_port}'
    saved = dict(revision=1, version=1, digest='synthetic-one',
                 profile=dict(statements=[record('maxStartupCny', 123), record('monthlyNetTarget', None, 'unknown'),
                                           record('separateLivingReserve', True)]))
    posts = []
    trade_posts = []
    state = {'fail_read': False, 'conflict': False, 'has_trade': False}

    def mock(route):
        nonlocal saved
        parsed = urlparse(route.request.url)
        if f'{parsed.scheme}://{parsed.netloc}' != origin:
            return route.abort()
        if not parsed.path.startswith('/api/'):
            return route.continue_()
        path = parsed.path
        status, body = 200, {}
        if path == '/api/v2/owner/profile' and route.request.method == 'PUT':
            submitted = json.loads(route.request.post_data)
            posts.append(submitted)
            assert route.request.headers['x-repo-board'] == '1'
            assert submitted['expectedRevision'] == saved['revision']
            if state['conflict']:
                status, body = 409, dict(error='画像已被更新，请重新读取后再提交')
            else:
                saved = dict(revision=saved['revision'] + 1, version=1, digest='synthetic-two',
                             profile=submitted['profile'])
                body = saved
        elif path == '/api/v2/owner/profile':
            status, body = (503, dict(error='synthetic read failure')) if state['fail_read'] else (200, saved)
        elif path == '/api/v2/owner/profile/history':
            body = dict(items=[dict(saved, createdAt='2026-01-01')])
        elif path == '/api/v2/owner/radar-ranking':
            assert parsed.query == 'limit=5'
            # Intentionally stale after correction, and excessive count before correction.
            body = dict(profile_revision=1, profile_digest='synthetic-one', unknown_count=7,
                        items=[candidate(i) for i in range(6)], reason='合成排序')
        elif path == '/api/v2/owner/trades':
            assert route.request.method == 'POST'
            submitted = json.loads(route.request.post_data)
            trade_posts.append(submitted)
            assert submitted['receivedFen'] == 456
            assert submitted['costs']['purchaseFen'] == 120
            assert submitted['costs']['refundFen'] == 456
            assert submitted['costs']['marketingFen'] == submitted['costs']['fixedAllocationFen'] == submitted['costs']['taxFen'] == 1
            assert len(submitted['costs']) == 9
            assert submitted['expectedRevision'] == 0
            assert submitted['ownerConfirmed'] and submitted['allCostsIncluded']
            state['has_trade'] = True
            body = dict(revision=1, orderKey=submitted['orderKey'], receivedFen=456, netFen=-123)
        elif path == '/api/v2/owner/trades/summary':
            body = dict(totalOrders=0, grossOrders=1 if state['has_trade'] else 0,
                        totalNetFen=-123 if state['has_trade'] else 0,
                        firstOrderRecorded=False,
                        months=[dict(month='2026-01', orders=0, grossOrders=1, positiveOrders=0, netFen=-123, receivedFen=456)] if state['has_trade'] else [],
                        targets=dict(stage2=dict(monthlyOrders=[8, 12], monthlyNetFen=[100, 200]),
                                     stage3=dict(monthlyNetFen=[300, 400])),
                        notice='合成摘要，不是实际交易')
        elif path == '/api/v2/stats':
            body = dict(raw=dict(pending=0, retry=0), modules=dict(total=0, dismissed=0))
        elif path == '/api/v2/modules':
            body = dict(items=[])
        route.fulfill(status=status, json=body)

    try:
        with sync_playwright() as play:
            browser = play.chromium.launch(executable_path=os.environ.get('CHROMIUM', '/usr/bin/chromium'),
                                           headless=True, args=['--no-sandbox'])
            context = browser.new_context(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce')
            context.route('**/*', mock)
            page = context.new_page()
            page.set_default_timeout(8000)
            errors = []
            page.on('pageerror', lambda error: errors.append(str(error)))
            page.goto(origin + '/radar?view=owner#radar')
            page.get_by_text('格式 v1', exact=True).wait_for()
            page.get_by_text('暂无真实结算记录（0 条记录，不代表收入为零或已完成首单）。', exact=True).wait_for()
            page.get_by_role('button', name='登记实际结算', exact=True).click()
            assert page.get_by_role('button', name='本人确认登记', exact=True).is_disabled()
            page.get_by_label('匿名稳定订单标识').fill('synthetic-order')
            page.get_by_label('关联案例标识').fill('synthetic-case')
            page.get_by_label('匿名结算凭据引用').fill('synthetic-voucher')
            page.get_by_label('实际结算日期').fill('2026-01-01')
            page.get_by_label('退款前实际已收款（元）').fill('4.56')
            test_costs = {'实际采购成本':'1.20', '物流成本':'0', '平台费用':'0', '已退款金额':'4.56',
                          '售后成本':'0', '获客成本':'0.01', '固定费用分摊':'0.01', '其他实际成本':'0'}
            for label, amount in test_costs.items():
                page.get_by_label(label + '（元）').fill(amount)
            page.get_by_role('dialog').get_by_role('checkbox').first.check()
            assert page.get_by_role('button', name='本人确认登记', exact=True).is_disabled()
            page.get_by_role('dialog').get_by_role('checkbox').last.check()
            assert page.get_by_role('button', name='本人确认登记', exact=True).is_disabled()  # missing actual tax
            page.get_by_label('税费（元）').fill('0.01')
            page.get_by_role('button', name='本人确认登记', exact=True).click()
            page.get_by_text('-¥1.23', exact=True).wait_for()
            assert page.get_by_text('结算记录 1 条 · 全退 1 条（不计入净单）', exact=True).is_visible()
            assert page.get_by_text('暂无净单', exact=True).is_visible()
            assert page.get_by_text('暂无真实结算记录（0 条记录，不代表收入为零或已完成首单）。', exact=True).count() == 0
            assert len(trade_posts) == 1
            page.locator('.op-candidate').first.wait_for()
            assert page.locator('.op-candidate').count() == 5
            assert page.get_by_text('优先核验', exact=True).count() == 3
            assert page.get_by_text('其他候选', exact=True).count() == 2
            assert page.locator('.op-budget').get_by_text('123 元', exact=True).is_visible()
            assert page.locator('.op-budget').get_by_text('未知', exact=True).is_visible()
            assert page.locator('.op-budget').get_by_text('是', exact=True).is_visible()
            assert page.get_by_text('无真实实付时停止', exact=True).count() == 5
            assert page.get_by_text('结构化实付凭证（待人工核证）', exact=True).count() == 5
            page.get_by_role('button', name='纠正最高启动资金').click()
            page.get_by_label('筛选数值').fill('456')
            page.get_by_label('文字说明').fill('合成测试主动更正')
            page.get_by_role('button', name='确认并保存新版本').click()
            page.get_by_text('修订 r2', exact=True).wait_for()
            page.get_by_text('结果与当前画像版本不一致，暂不显示旧评分。', exact=True).wait_for()
            assert page.locator('.op-candidate').count() == 0
            assert len(posts) == 1
            assert posts[0]['profile']['statements'][0]['value'] == 456
            assert posts[0]['profile']['statements'][1] == record('monthlyNetTarget', None, 'unknown')
            # CAS rejection stays visible without overwriting another revision.
            state['conflict'] = True
            page.get_by_role('button', name='纠正最高启动资金').click()
            page.get_by_label('筛选数值').fill('888')
            page.get_by_role('button', name='确认并保存新版本').click()
            page.get_by_text('画像已被其他会话更新，未覆盖原记录。请重新读取后确认。', exact=True).wait_for()
            assert saved['profile']['statements'][0]['value'] == 456
            page.get_by_role('button', name='取消本次纠正', exact=True).click()
            # Mobile viewport remains within document width; no personal data in fixture.
            page.set_viewport_size({'width': 390, 'height': 844})
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
            page.get_by_role('button', name='纠正最高启动资金').click()
            assert page.get_by_role('dialog').is_visible()
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
            page.get_by_role('button', name='取消本次纠正', exact=True).click()
            page.get_by_role('button', name='登记实际结算', exact=True).click()
            assert page.get_by_label('税费（元）').count() == 1
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
            page.get_by_role('button', name='取消结算登记', exact=True).click()
            # Unconfigured profile has honest empty-state; unavailable API is different.
            saved = dict(revision=0, version=1, digest=None, profile=None)
            page.reload()
            page.get_by_text('尚无主人画像', exact=True).wait_for()
            page.get_by_text('先确认画像；暂无可排序结果', exact=True).wait_for()
            state['fail_read'] = True
            page.get_by_role('button', name='重新读取', exact=True).click()
            page.get_by_text('主人画像读取失败', exact=True).wait_for()
            assert not errors, errors
            context.close()
            browser.close()
            print('owner-profile browser smoke: trade confirmation and summary, bounded ranking, explicit save, CAS rejection, stale and empty/error states, mobile width PASS')
    finally:
        server.shutdown()


if __name__ == '__main__':
    run()
