"""Local-only: build web first. Python playwright + local Chromium; no network or real user data."""
import argparse, json, os, threading
from functools import partial
from pathlib import Path
from urllib.parse import urlparse,parse_qs
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]
parser=argparse.ArgumentParser(); parser.add_argument('--out',type=Path); args=parser.parse_args()
class SPA(SimpleHTTPRequestHandler):
 def do_GET(self):
  if self.path.split('?')[0] in ['/radar','/m','/ideas','/quests']:self.path='/index.html'
  super().do_GET()
 def log_message(self,*a):pass
server=ThreadingHTTPServer(('127.0.0.1',0),partial(SPA,directory=str(root/'web/dist')));threading.Thread(target=server.serve_forever,daemon=True).start();origin='http://127.0.0.1:'+str(server.server_port)
def mod(i):
 return dict(id='m'+str(i),title='示例灵感'+str(i),summary='本机合成验收',status='unprocessed',is_project=True,keywords=[],clustered_by='manual',direction='做产品',category='数字工具',source_time_range={},member_count=1,text_count=1,image_count=0,link_count=0,updated_at='2026-12-01T00:00:00Z',created_at='2026-12-01T00:00:00Z')
def quest(i):
 return dict(id='q'+str(i),title='测试任务'+str(i),instruction='核对订单数据',project='测试项目',quest_type='main' if i%2==0 else 'side',status='available' if i%2==0 else 'pending_approval',deliverable_desc='本地验收',deliverable_type='文档',acceptance='校核完成',risk_flags=[],prereq_ids=[],result_urls=[],pr_urls=[],updated_at='2026-12-01T00:00:00Z',created_at='2026-12-01T00:00:00Z',priority=1,unmet_prereq_count=0)
mods=[mod(i) for i in range(7)]; qs=[quest(i) for i in range(7)]
def edit(kind,i,x,y):
 return dict(kind=kind,id=('m' if kind=='module' else 'q')+str(i),status='assessed',saturation=x,annual=y,currency='CNY',period='year',basis='本地测试证据',sources=['https://example.org/facts'],confidence='low',revision=1)
cfg={}; calls=[]; mode={'forbid':False}; ERR=[]
def reset():
 cfg.update(thresholds=dict(saturation=50,annual=600000,revision=0),assessments=[edit(k,i,x,y) for k in ['module','quest'] for i,(x,y) in enumerate([(20,800000),(72,800000),(20,200000),(75,200000),(21,799999)])])
def route(rt):
 url=urlparse(rt.request.url);path=url.path
 if url.netloc!=urlparse(origin).netloc:return rt.abort()
 if not path.startswith('/api'):return rt.continue_()
 calls.append((rt.request.method,path))
 status=200
 if path.endswith('/owner/market-quadrant'):
  data=cfg
  if mode['forbid']:status=403;data={'error':'forbidden'}
  elif rt.request.method=='PUT':
   body=rt.request.post_data_json
   if 'assessment' in body:
    a=body['assessment'];current=next((r for r in cfg['assessments'] if r['kind']==a['kind'] and r['id']==a['id']),None);assert a.pop('expectedRevision')==(current or {}).get('revision',0)
    if current:cfg['assessments'].remove(current)
    cfg['assessments'].append(dict(a,currency='CNY',period='year',revision=(current or {}).get('revision',0)+1))
   else:
    t=body['thresholds'];assert t.pop('expectedRevision')==cfg['thresholds']['revision'];cfg['thresholds']={**t,'revision':cfg['thresholds']['revision']+1}
 elif path=='/api/v2/modules':data={'items':mods,'next_cursor':None}
 elif path.startswith('/api/v2/modules/'):data={'module':next(m for m in mods if m['id']==path.split('/')[-1]),'quests':[],'members':[]}
 elif path=='/api/v2/quests':data={'quests':qs,'total':len(qs)}
 elif path.startswith('/api/v2/quests/'):data={'quest':next(m for m in qs if m['id']==path.split('/')[-1]),'events':[],'prereqs':[],'dependents':[],'inspirations':[],'module_members':[]}
 elif path.endswith('/stats'):data={'raw':{'pending':0,'retry':0},'modules':{'total':7,'dismissed':0},'radar':{},'quests':{}}
 else:data={'items':[],'alerts':[]}
 rt.fulfill(status=status,json=data)
paths=[('/radar?view=modules#radar','灵感模块'),('/radar#radar','创业点子'),('/radar#quests','任务看板'),('/m?tab=ideas','灵感模块'),('/m?tab=business','创业点子'),('/m?tab=quests','任务看板')]
if args.out:args.out.mkdir(parents=True,exist_ok=True)
with sync_playwright() as pw:
 binary=os.environ.get('CHROMIUM_BIN');browser=pw.chromium.launch(executable_path=binary,args=['--no-sandbox'] if binary else [])
 for width in [1363,390,320]:
  ctx=browser.new_context(viewport={'width':width,'height':850},has_touch=width<450,reduced_motion='reduce');ctx.route('**/*',route)
  for path,title in paths:
   reset();p=ctx.new_page(); p.set_default_timeout(8000);p.on('pageerror',lambda e:ERR.append(str(e)));p.goto(origin+path);mq=p.get_by_test_id('market-quadrant');mq.wait_for();mq.get_by_role('heading',name=title+' · 红蓝海象限').wait_for()
   dots=mq.locator('.mq-dot');dots.first.wait_for();assert dots.count()==4,(path,dots.count())
   extent=p.evaluate("({doc:document.documentElement.scrollWidth,body:document.body.scrollWidth,w:innerWidth})");assert extent['doc']<=width+1, (path,extent)
   if args.out:p.screenshot(path=str(args.out/(str(width)+'-'+('m-' if path.startswith('/m?') else '')+title+'.png')))
   # One cluster, actual coordinates split all four quadrants; exercise keyboard focus, zoom and inspecting a member.
   dot=mq.get_by_role('button',name='查看聚类 2 项')
   if width>450:
    dot.hover();p.locator('.mq-preview').get_by_text('年营收上限',exact=False).first.wait_for()
   dot.click();p.get_by_label('聚类成员').get_by_role('button').first.click();assert '人民币' in mq.inner_text()
   mq.get_by_label('评估详情',exact=True).wait_for();mq.get_by_role('button',name='放大').click();p.wait_for_function("document.querySelector('.mq-scroll').scrollWidth>document.querySelector('.mq-scroll').clientWidth")
   mq.get_by_role('button',name='打开原详情').click()
   if path.startswith('/m?'):p.locator('.ant-drawer-open').first.wait_for()
   elif title=='任务看板':p.locator('.ant-drawer-open').first.wait_for()
   elif title=='灵感模块':p.locator('.qm-split').wait_for()
   else:p.locator('.ip-detail').wait_for()
   print(width,path,'PASS chart/4zones/cluster/open/original/zoom/no horizontal overflow',flush=True);p.close()
  p=ctx.new_page();p.goto(origin+'/radar#quests');mq=p.get_by_test_id('market-quadrant');mq.locator('.mq-dot').first.wait_for();mq.get_by_role('button',name='分界设置').click();mq.locator('input[name="annual"]').fill('700000');mq.get_by_role('button',name='保存分界').click();p.wait_for_function("document.querySelector('.mq-mark-y.mid')?.textContent.includes('70万')")
  mq.get_by_role('searchbox').fill('测试任务6');mq.locator('.mq-row').click();mq.get_by_role('button',name='人工修订').click();form=mq.locator('.mq-form');form.locator('[name=status]').select_option('assessed');form.locator('[name=annual]').fill('750000');form.locator('[name=saturation]').fill('30');form.locator('[name=sources]').fill('http://example.org/not-https');form.locator('[name=basis]').fill('本地 fixture，不是生产事实');form.get_by_role('button',name='保存人工评估').click();mq.get_by_role('alert').wait_for();form.locator('[name=sources]').fill('https://example.org/recheck');form.get_by_role('button',name='保存人工评估').click();mq.locator('.mq-dot').wait_for();p.reload();mq.locator('.mq-dot').first.wait_for();mq.get_by_role('searchbox').fill('测试任务6');mq.locator('.mq-row').click();assert '75万' in mq.get_by_label('评估详情',exact=True).inner_text()
  p.goto(origin+'/m?tab=quests');p.get_by_role('group',name='任务分线').get_by_role('button',name='支线').click();mq.locator('.mq-row').first.wait_for();assert mq.locator('.mq-row').count()==3;mq.locator('.mq-row').first.click();mq.get_by_role('button',name='打开原详情').click();p.get_by_role('button',name='批准入池').wait_for();p.goto(origin+'/m?tab=quests');p.get_by_role('button',name='原列表').click();p.wait_for_function("document.querySelectorAll('.mob-card').length===3")
  p.goto(origin+'/m?tab=quests');mq.locator('.mq-row').first.wait_for();mq.get_by_role('searchbox').fill('测试任务0');mq.locator('.mq-row').click();mq.get_by_role('button',name='打开原详情').click();p.locator('.ant-drawer-open').first.wait_for();assert not p.get_by_role('button',name='批准入池').is_visible()
  mode['forbid']=True;p.goto(origin+'/radar#radar');mq.get_by_text('未读到主人修订',exact=False).wait_for();assert mq.get_by_role('button',name='分界设置').is_disabled();p.get_by_role('button',name='原列表').click();p.locator('.ip-detail').wait_for();mode['forbid']=False;p.close();ctx.close()
  print(width,'PASS thresholds + strict HTTPS + save/reload + mobile scope + pending-only approval + owner 403 fallback',flush=True)
 browser.close()
assert not ERR,ERR;print('PASS 18 routing/viewports and 3 correction workflows (fake local API); zero page exceptions.')
