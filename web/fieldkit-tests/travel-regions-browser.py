"""Isolated actual /travel UI + synthetic response for region behavior; no production/external requests."""
import json, os, re
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

origin=os.environ['GPM_TRAVEL_TEST_URL'].rstrip('/')
assert urlparse(origin).hostname in ('127.0.0.1','localhost')
screens=os.environ.get('GPM_TRAVEL_SCREENSHOTS')
if screens: Path(screens).mkdir(parents=True,exist_ok=True)
def node(code,name,parent,level): return dict(code=code,name=name,parentCode=parent,level=level)
def row(id,place,province=None,city=None,district=None,country='中国',category='attraction',seasons=None,months=None):
 return dict(id=id,sourceId='fujian-official',place=place,region='合成地区原文',country=country,category=category,seasons=seasons or [],months=months or [],
             provinceCode=province,cityCode=city,districtCode=district,summary='合成测试，非真实景点',seasonBasis='合成验证' if seasons else None,sourceUrl='https://example.org/fixture',
             provider='合成验证来源',publishedDate='2026-01-05',snapshotDate='2025-12-31',announcementDate='2025-06-01',grade='3A',
             eventDate=None,sourceUpdatedAt=None,observedAt='2026-12-31T10:00:00Z',currentStatus='unknown',isLive=False,event='reference',
             license='合成',licenseUrl=None,evidence='user-import')
nodes=[node('350000','福建省',None,'province'),node('350900','宁德市','350000','city'),node('350902','蕉城区','350900','district'),node('350982','福鼎市','350900','district'),node('350981','福安市','350900','district'),node('350926','柘荣县','350900','district'),node('350100','福州市','350000','city'),
 node('110000','北京市',None,'province'),node('110101','东城区','110000','district'),
 node('460000','海南省',None,'province'),node('469001','五指山市','460000','district')]
rows=[row('a','合成蕉城景点','350000','350900','350902',seasons=['spring'],months=[3]),row('b','合成福鼎景观','350000','350900','350982',category='nature',seasons=['autumn'],months=[10]),row('c','合成宁德未核区县','350000','350900',category='food'),row('d','合成北京景点','110000',None,'110101'),row('e','合成直属县景点','460000',None,'469001'),row('f','合成中国区划未核'),row('g','合成新西兰公告',country='新西兰',category='notice'),row('h','合成国家未核',country='国家/地区未知')]
sources=[dict(id='fujian-official',provider='合成验证来源',url='https://example.org/source',license='合成',cadence='合成',checkedAt='2026-12-31T10:00:00Z',latestRun=dict(id='r',mode='collect',sourceId='fujian-official',status='complete',started='2026-12-31T10:00:00Z',total=1,attempted=1,settled=1,succeeded=1,collected=8,newCount=0,recheckedCount=8,message='合成重核'))]
sources.append(dict(id='wikidata-cn',provider='Wikidata · 合成历史来源',url='https://example.org/wd',license='合成',cadence='合成',checkedAt=None))
old=row('old','合成历史没有编码')
legacy=dict(id='legacy-wd',mode='collect',status='unavailable',started='2026-12-29T10:00:00Z',total=1,attempted=1,settled=1,succeeded=0,collected=0,message='合成早期未带sourceId的WD失败',observations=[])
future=dict(id='future-source',mode='collect',sourceId='future-unknown-source',status='unavailable',started='2026-12-28T10:00:00Z',total=1,attempted=1,settled=1,succeeded=0,collected=0,message='合成真正未知的来源',observations=[])
snapshot=dict(version=1,active=None,error=None,nextAllowedAt=None,coverage='合成测试，不代表全国覆盖',rows=rows,sources=sources,regions=dict(version='synthetic-only',sourceUrl='https://example.org/regions',observedAt='2026-12-31',sourceAsOf='2025-12-31',license='CC0',nodes=nodes),runs=[dict(id='old',mode='import',status='complete',started='2026-12-30T10:00:00Z',total=1,attempted=1,settled=1,succeeded=1,collected=1,message='合成历史',observations=[old]),legacy,future])
def assert_cards(page,*names):
 cards=page.locator('.travel-record')
 assert cards.count()==len(names),(cards.count(),names,cards.all_inner_texts())
 assert set(cards.locator('h3').all_inner_texts())==set(names)
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM','/usr/bin/chromium'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
 for width,height,touch in [(1440,900,False),(390,844,True)]:
  context=browser.new_context(viewport=dict(width=width,height=height),has_touch=touch,is_mobile=touch,reduced_motion='reduce')
  errors=[];external=[];posts=[];responses=[]
  def route(r):
   u=urlparse(r.request.url)
   if not r.request.url.startswith(origin+'/'):
    external.append(r.request.url);r.abort()
   elif u.path=='/api/travel/runs':
    if r.request.method!='GET': posts.append(r.request.method);r.abort()
    else:r.fulfill(status=200,json=snapshot)
   else:r.continue_()
  context.route('**/*',route)
  page=context.new_page();page.set_default_timeout(15000)
  page.on('pageerror',lambda e:errors.append(str(e)))
  page.on('response',lambda r:responses.append((urlparse(r.url).path,r.status)) if r.status>=400 else None)
  def act(loc):
   loc.scroll_into_view_if_needed()
   if touch:loc.tap()
   else:loc.click()
  def choose(label,pattern):
   act(page.get_by_role('button',name=label,exact=True))
   box=page.get_by_role('listbox',name=label,exact=True);box.wait_for()
   options=box.get_by_role('option');indices=[i for i,t in enumerate(options.all_inner_texts()) if re.search(pattern,t)]
   assert len(indices)==1,(label,pattern,options.all_inner_texts())
   act(options.nth(indices[0]))
  def clear(): act(page.get_by_role('button',name='清空筛选'))
  p_label='省 / 直辖市';c_label='地级市 / 直属县区';d_label='区县 / 县级市'
  page.goto(origin+'/travel')
  page.get_by_role('heading',name='四季旅游',exact=True).wait_for()
  page.get_by_text('合成蕉城景点',exact=True).wait_for()
  assert page.url==origin+'/travel'
  assert '最近运行：核对 8 条 · 新入库 0 · 已有重核 8' in page.locator('.travel-source-info').filter(has_text='合成验证来源').inner_text()
  assert '数据基准日 2025-12-31' in page.locator('.travel-region-section').inner_text()
  assert '许可 CC0' in page.locator('.travel-region-section').inner_text()
  assert '3 个省级 / 2 个地级 / 6 个县级（共 11 节点）' in page.locator('.travel-region-section').inner_text()
  assert_cards(page,*[r['place'] for r in rows])
  assert page.get_by_role('button',name=c_label,exact=True).is_disabled()
  choose(p_label,r'^福建省 · 3条资料 / 2条景点线索$')
  choose(c_label,r'^宁德市 · 3条资料 / 2条景点线索$')
  choose(d_label,r'^福鼎市 · 1条资料 / 1条景点线索$')
  assert_cards(page,'合成福鼎景观')
  assert '历史等级' in page.locator('.travel-record').inner_text()
  assert '当前等级未知' in page.locator('.travel-record').inner_text()
  choose('月份',r'^10月$');choose('类别',r'^自然景观$');choose('季节线索',r'^秋季$')
  assert_cards(page,'合成福鼎景观')
  if screens: page.screenshot(path=str(Path(screens)/f'region-selected-{width}.png'),full_page=False)
  choose('月份',r'^3月$')
  page.get_by_text('当前筛选没有符合条件的资料',exact=True).wait_for();assert_cards(page)
  clear()
  choose(p_label,r'^福建省');choose(c_label,r'^宁德市');choose(d_label,r'^柘荣县 · 0条（待补）$');assert_cards(page)
  if screens: page.screenshot(path=str(Path(screens)/f'region-empty-{width}.png'),full_page=False)
  act(page.get_by_role('button',name='返回上一级'));assert_cards(page,'合成蕉城景点','合成福鼎景观','合成宁德未核区县')
  choose(d_label,r'^福安市 · 0条（待补）$');assert_cards(page)
  choose(p_label,r'^北京市');assert_cards(page,'合成北京景点');assert page.get_by_role('button',name=d_label,exact=True).is_disabled()
  choose(c_label,r'^直属县区（无地级市）');choose(d_label,r'^东城区');assert_cards(page,'合成北京景点')
  choose(p_label,r'^海南省');choose(c_label,r'^直属县区（无地级市）');choose(d_label,r'^五指山市');assert_cards(page,'合成直属县景点')
  choose(p_label,r'^行政区未核');assert_cards(page,'合成中国区划未核','合成国家未核')
  choose(p_label,r'^海外资料');assert_cards(page,'合成新西兰公告')
  clear();assert_cards(page,*[r['place'] for r in rows])
  # Keyboard path uses role=option and Escape returns focus, independently of mouse/tap.
  if not touch:
   trigger=page.get_by_role('button',name=p_label,exact=True);trigger.focus();trigger.press('ArrowDown')
   page.get_by_role('listbox',name=p_label).wait_for()
   page.locator(':focus').press('End');assert '行政区未核' in page.locator(':focus').inner_text()
   page.locator(':focus').press('Escape')
   assert trigger.evaluate('(e)=>document.activeElement===e')
  choose('采集历史',r'^导入\s*·')
  assert_cards(page,'合成历史没有编码');choose(p_label,r'^福建省 · 0条（待补）$');assert_cards(page)
  choose('采集历史',r'^Wikidata.*来源不可用$');assert_cards(page)
  choose('采集历史',r'^来源未核.*来源不可用$');assert_cards(page)
  choose('采集历史',r'^当前资料库$');assert_cards(page,*[r['place'] for r in rows])
  assert page.locator('.travel-main').evaluate('(e)=>e.scrollWidth <= e.clientWidth+1')
  assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth+1')
  assert not errors,errors;assert not external,external;assert not posts,posts
  assert all(path=='/api/task-pools' and status==401 for path,status in responses),responses
  print(f'PASS {width}×{height} {"touch" if touch else "mouse+keyboard"} /travel synthetic region contract, hierarchy counts, zero, unknown, direct, filter linkage, clear/back and history; no external/POST/overflow/page errors.')
  context.close()
 browser.close()
