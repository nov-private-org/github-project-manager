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
old=row('old','合成历史没有编码')
sources.append(dict(id='national-reference',provider='合成全国静态参考',collectable=False,url='https://example.org/reference',license='合成',cadence='合成',checkedAt=None))
sources.append(dict(id="wikidata-cn",provider="Wikidata 合成",url="https://example.org/wd",license="CC0",cadence="合成",checkedAt="2026-12-31T10:00:00Z",nextAllowedAt="2099-01-01T00:00:00Z",lastDataAt="2026-12-30T10:00:00Z",latestRun=dict(id="wd",mode="collect",status="unavailable",started="2026-12-31T10:00:00Z",total=1,attempted=1,settled=1,succeeded=0,collected=0,message="合成来源失败",retained=True,retainedCount=2)))
snapshot=dict(version=1,active=None,error=None,nextAllowedAt=None,coverage='合成测试，不代表全国覆盖',rows=rows,sources=sources,regions=dict(version='synthetic-only',sourceUrl='https://example.org/regions',observedAt='2026-12-31',sourceAsOf='2025-12-31',license='CC0',nodes=nodes),runs=[dict(id='old',mode='import',status='complete',started='2026-12-30T10:00:00Z',total=1,attempted=1,settled=1,succeeded=1,collected=1,message='合成历史',observations=[old])])
def assert_cards(page,*names):
 cards=page.locator('.travel-record')
 assert cards.count()==len(names),(cards.count(),names,cards.all_inner_texts())
 assert set(cards.locator('h3').all_inner_texts())==set(names)
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM','/usr/bin/chromium'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
 for width,height,touch in [(1440,900,False),(390,844,True)]:
  context=browser.new_context(viewport=dict(width=width,height=height),has_touch=touch,is_mobile=touch,reduced_motion='reduce')
  errors=[];external=[];posts=[]
  def route(r):
   u=urlparse(r.request.url)
   if not r.request.url.startswith(origin+'/'):external.append(r.request.url);r.abort()
   elif u.path=='/api/travel/runs':
    if r.request.method!='GET':posts.append(r.request.method);r.abort()
    else:r.fulfill(status=200,json=snapshot)
   else:r.continue_()
  context.route('**/*',route)
  page=context.new_page();page.set_default_timeout(15000)
  page.on('pageerror',lambda e:errors.append(str(e)))
  def act(loc):
   loc.scroll_into_view_if_needed()
   if touch:loc.tap()
   else:loc.click()
  page.goto(origin+'/travel')
  page.get_by_role('heading',name='四季旅游',exact=True).wait_for()
  page.get_by_text('合成蕉城景点',exact=True).wait_for()
  assert page.locator('.travel-main > .ant-alert').count()==0 and page.locator('.travel-main .ant-alert').count()==0
  wd=page.locator('.travel-source-info').filter(has_text='Wikidata 合成')
  txt=wd.inner_text()
  for expected in ['来源不可用','合成来源失败','旧资料保留','来源冷却','最近有效来源应答','最近取得数据时间']:assert expected in txt,(expected,txt)
  assert page.get_by_text('历史资料 · 非实时',exact=True).count()==1
  assert page.locator('.travel-record').count()==8
  for season,name in [('spring','合成蕉城景点'),('autumn','合成福鼎景观')]:
   button=page.locator('.travel-season.travel-'+season)
   assert button.evaluate('(e)=>e.tagName')=='BUTTON' and button.get_attribute('aria-pressed')=='false'
   act(button);assert button.get_attribute('aria-pressed')=='true'
   assert '再点取消' in button.inner_text()
   assert_cards(page,name)
   if screens and season=='spring':page.screenshot(path=str(Path(screens)/f'hotfix-selected-{width}.png'),full_page=False)
   act(button);assert button.get_attribute('aria-pressed')=='false' and page.locator('.travel-record').count()==8
  if not touch:
   b=page.locator('.travel-season.travel-spring');b.focus();b.press('Enter');assert_cards(page,'合成蕉城景点')
   b.press('Space');assert page.locator('.travel-record').count()==8 and b.get_attribute('aria-pressed')=='false'
  sel=page.get_by_role('button',name='选择核对来源',exact=True)
  collect=page.get_by_role('button',name=re.compile('核对所选来源'))
  assert collect.is_disabled()
  act(sel);box=page.get_by_role('listbox',name='选择核对来源',exact=True);box.wait_for()
  opts=box.get_by_role('option');texts=opts.all_inner_texts();assert texts==['选择一个获准来源','合成验证来源','Wikidata 合成 · 冷却中'],texts
  act(opts.nth(2));assert collect.is_disabled() and not posts
  act(sel);box=page.get_by_role('listbox',name='选择核对来源',exact=True);box.wait_for();act(box.get_by_role('option').nth(1));assert not collect.is_disabled()
  page.locator('.travel-shell').evaluate('(e)=>e.scrollTop=0')
  if screens:page.screenshot(path=str(Path(screens)/f'hotfix-top-{width}.png'),full_page=False)
  assert page.locator('.travel-main').evaluate('(e)=>e.scrollWidth<=e.clientWidth+1')
  assert page.evaluate('document.documentElement.scrollWidth<=window.innerWidth+1')
  assert not posts and not external and not errors,(posts,external,errors)
  print(f'PASS {width}×{height}: real season button {"tap" if touch else "click+keyboard"} toggles and filters, repeat cancels; no top Alerts, failure/cooling preserved in source, official source select, no overflow/network/POST/pageerror')
  context.close()
 browser.close()
