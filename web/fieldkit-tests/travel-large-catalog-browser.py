"""V2 isolated large-catalog /travel UI: 2197/3203/3260 synthetic rows, optional licensed real directory, no external or production access."""
import json, math, os, re
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

origin=os.environ['GPM_TRAVEL_TEST_URL'].rstrip('/')
assert urlparse(origin).hostname in ('127.0.0.1','localhost')
total_fixture=int(os.environ.get('GPM_TRAVEL_FIXTURE_SIZE','3260'));assert total_fixture in (2197,3203,3260)
extra=total_fixture>=3203;national=total_fixture==3260
screens=os.environ.get('GPM_TRAVEL_SCREENSHOTS')
if screens:Path(screens).mkdir(parents=True,exist_ok=True)
def node(code,name,parent,level):return dict(code=code,name=name,parentCode=parent,level=level)
nodes=[node('350000','福建省',None,'province'),node('350900','宁德市','350000','city'),node('350902','蕉城区','350900','district'),node('350982','福鼎市','350900','district'),node('350981','福安市','350900','district'),node('350926','柘荣县','350900','district'),node('350100','福州市','350000','city'),
 node('110000','北京市',None,'province'),node('110101','东城区','110000','district'),node('110105','朝阳区','110000','district'),
 node('440000','广东省',None,'province'),node('440100','广州市','440000','city'),node('440106','天河区','440100','district'),node('440300','深圳市','440000','city'),node('440305','南山区','440300','district'),node('530000','云南省',None,'province'),node('530800','普洱市','530000','city'),node('530802','思茅区','530800','district'),node('530100','昆明市','530000','city'),node('130000','河北省',None,'province'),node('130100','石家庄市','130000','city'),node('130102','长安区','130100','district'),node('620000','甘肃省',None,'province'),node('620100','兰州市','620000','city'),node('620102','城关区','620100','district')]
def row(id,place,source,province=None,city=None,district=None,regionRaw=None,country='中国',category='attraction',seasons=None,months=None):
 return dict(id=id,sourceId=source,place=place,region='合成地区',regionRaw=regionRaw,country=country,category=category,seasons=seasons or [],months=months or [],provinceCode=province,cityCode=city,districtCode=district,
  summary='合成压力测试，非真实景点',seasonBasis='合成验证' if seasons else None,sourceUrl='https://example.org/fixture',provider={'fujian-official':'合成福建来源','beijing-official':'合成北京来源','guangdong-official':'合成广东来源','yunnan-official':'合成云南来源','hebei-official':'合成河北来源','gansu-official':'合成甘肃来源'}.get(source,'合成旧来源'),
  publishedDate='2026-09-02',snapshotDate='2026-08-31',announcementDate=None,grade='3A',assessmentYear=2020 if source=='guangdong-official' else None,
  eventDate=None,sourceUpdatedAt=None,observedAt='2026-12-31T10:00:00Z',currentStatus='unknown',isLive=False,event='reference',license='合成',licenseUrl=None,evidence='source-read')
rows=[]
for i in range(554):
 city='350900' if i<354 else '350100';district='350982' if i<200 else '350902' if i<354 else None
 rows.append(row(f'fj-{i:03d}',f'合成福建景点{i:03d}','fujian-official','350000',city,district,seasons=['spring'] if i==0 else [],months=[3] if i==0 else []))
rows[0]['indexStatus']='retained'
for i in range(205):rows.append(row(f'bj-{i:03d}',f'合成北京景点{i:03d}','beijing-official','110000',None,'110101' if i<100 else '110105'))
for i in range(754):rows.append(row(f'gd-{i:03d}',f'合成广东景点{i:03d}','guangdong-official','440000','440100' if i<400 else '440300' if i<752 else None,None,'合成横琴' if i>=752 else '合成广州原地区' if i<400 else '合成深圳原地区'))
for i in range(671):
 r=row(f'yn-{i:03d}',f'合成云南景点{i:03d}','yunnan-official','530000','530800' if i<200 else '530100','530802' if i==0 else None,'合成云南原州市')
 r.update(publishedDate=None,snapshotDate=None,declaredSnapshotDate='2024-12-31',snapshotDateConflict=True,assessmentMonth='2025-01' if i<17 else '2024-11',assessmentYear=2025 if i<17 else 2024,assessmentAfterDeclaredSnapshot=i<17,sourceLocator='合成PDF第1页/序号')
 rows.append(r)
if extra:
 for i in range(526):
  r=row(f'he-{i:03d}',f'合成河北景点{i:03d}','hebei-official','130000','130100' if i<521 else None,'130102' if i<472 else None,'合成河北源地区')
  r.update(publishedDate='2024-05-27',snapshotDate=None,assessmentYear=None);rows.append(r)
 for i in range(480):
  r=row(f'gs-{i:03d}',f'合成甘肃景点{i:03d}','gansu-official','620000','620100' if i<478 else None,'620102' if i<445 else None,'合成甘肃源地区')
  r.update(publishedDate='2024-07-16',snapshotDate='2024-06-30',assessmentYear=None);rows.append(r)
for i in range(13):rows.append(row(f'old-{i:02d}',f'合成旧资料{i:02d}','curated',country='国家/地区未知' if i<10 else '新西兰',category='notice'))
assert len(rows)==(3203 if extra else 2197)
def run(id,source,status,msg,collected=0):return dict(id=id,mode='collect',sourceId=source,status=status,started='2026-12-31T10:00:00Z',total=1,attempted=1,settled=1,succeeded=0,collected=collected,newCount=0,recheckedCount=0,message=msg,retained=True,retainedCount=554)
def src(id,name,collectable=True,**other):return dict(id=id,provider=name,url='https://example.org/source',license='合成',cadence='合成',checkedAt='2026-12-31T10:00:00Z',collectable=collectable,**other)
sources=[src('curated','合成不采集',False),src('fujian-official','合成福建来源',latestRun=run('rf','fujian-official','version_changed','合成源版本冲突，旧记录保留')),
 src('beijing-official','合成北京来源',nextAllowedAt='2099-01-01T00:00:00Z',latestRun=run('rb','beijing-official','capacity_exceeded','合成容量门禁，整批未写')),
 src('guangdong-official','合成广东来源'),src('yunnan-official','合成云南来源',count=671,snapshotDateConflict=True,declaredSnapshotDate='2024-12-31',dateConflictCount=17,snapshotDateWarning='标题与明细冲突，合成验证'),src('synthetic-disabled','合成未批准来源',False)]
if extra:sources.extend([src('hebei-official','合成河北来源',count=526,publishedDate='2024-05-27'),src('gansu-official','合成甘肃来源',count=480,publishedDate='2024-07-16',snapshotDate='2024-06-30')])
legacy=src('wikidata-cn','合成旧版合法来源');legacy.pop('collectable');sources.append(legacy)
reg=dict(version='synthetic-v2',sourceUrl='https://example.org/regions',observedAt='2026-12-31',sourceAsOf='2025-12-31',license='CC0',nodes=nodes)
if os.environ.get('GPM_TRAVEL_REGION_CATALOG'):
 reg=json.loads(Path(os.environ['GPM_TRAVEL_REGION_CATALOG']).read_text());assert len(reg['nodes'])==3212
if national:
 assert len(reg['nodes'])==3212,'national fixture requires licensed actual directory'
 provinces=sorted((n for n in reg['nodes'] if n['level']=='province'),key=lambda n:n['code']);assert len(provinces)==34
 for i in range(57):
  province=provinces[i%34]
  r=row(f'nat-{i:03d}',f'合成全国景点{i:03d}','national-reference',province['code'],category='scenery')
  r.update(provider='合成全国参考',locations=[dict(provinceCode=province['code'],cityCode=None,districtCode=None,province=province['name'],city=None,district=None)],publishedDate=None,snapshotDate=None,assessmentYear=None,grade=None)
  rows.append(r)
 dual=next(r for r in rows if r['id']=='nat-034')
 dual.update(place='合成跨省景区',provinceCode=None,cityCode=None,districtCode=None,locations=[
  dict(provinceCode='140000',cityCode='141000',districtCode='141028',province='山西省',city='临汾市',district='吉县'),
  dict(provinceCode='610000',cityCode='610600',districtCode='610630',province='陕西省',city='延安市',district='宜川县')])
 lookup={r['id']:r for r in rows}
 for i,rid in enumerate(['fj-001','bj-001','gd-001','yn-001']):
  lookup[rid]['supportingSources']=[dict(id=f'support-{i}',sourceUrl=f'https://example.org/support/{i}',sourceLocator='合成交叉核对原文',sourceDigest='fixture',provider='合成独立官方公告',kind='官方参考',grade=None,publishedDate='2026-01-05',announcementDate=None,snapshotDate=None,awardDate=None,assessmentYear=None,observedAt='2026-12-31',summary='合成同地点参考，不新增地点',locations=[])]
 def ev(id,season,months,year=2026,scope='place'):
  return dict(id=id,season=season,months=months,year=year,scope=scope,placeName='合成对应地点',subPlace='合成子地点' if scope=='sub-place' else None,eventStart=None,eventEndConfirmed=None,publishedDate=None,observedAt='2026-12-31',sourceUrl=f'https://example.org/season/{id}',sourceLocator='合成原文位置',associationSourceUrl='https://example.org/association',summary='合成历史线索，不是当前开放',periodNote='合成历史推荐或活动证据',evidenceType='synthetic',currentOpen=None,nextSeasonEventConfirmed=False,bodySHA=None)
 for rid,item in [('fj-001',ev('a','summer',[8])),('fj-002',ev('b','autumn',[],2020)),('fj-003',ev('c','spring',[3])),('bj-001',ev('d','winter',[1])),('bj-002',ev('e','autumn',[10])),('gd-001',ev('f','summer',[7],2024)),('yn-001',ev('g','autumn',[9,10])),('nat-034',ev('h','summer',[8],scope='sub-place')),('nat-034',ev('i','autumn',[10])),('nat-000',ev('j','spring',[3]))]:
  lookup[rid].setdefault('seasonEvidence',[]).append(item)
 sources.append(src('national-reference','合成全国静态参考',False,count=61))
 assert sum(len(r.get('seasonEvidence',[])) for r in rows)==10
assert len(rows)==total_fixture and len({r['id'] for r in rows})==total_fixture
def key(r):
 values=[x.get('provinceCode') for x in (r.get('locations') or [r]) if x.get('provinceCode')]
 if values:return sorted(values)[0]
 return 'unknown' if r['country'] in ('中国','国家/地区未知') else 'overseas'
def by_province(code):return sum(any(x.get('provinceCode')==code for x in (r.get('locations') or [r])) for r in rows)
groups={}
for r in rows:groups.setdefault(key(r),[]).append(r)
order=sorted(groups,key=lambda k:(not k.isdigit(),k));expected=[groups[k][i] for i in range(max(map(len,groups.values()))) for k in order if i<len(groups[k])]
assert len(expected)==total_fixture and len({r['id'] for r in expected})==total_fixture
snapshot=dict(version=1,active=None,error=None,nextAllowedAt=None,coverage=f'合成压力测试，{total_fixture}条，非真实覆盖',rows=rows,sources=sources,runs=[],limits=dict(current=total_fixture,total=5000,perSource=1000,imports=1000),regions=reg)
if national:snapshot.update(coverageStats=dict(coveredProvinceCount=34,nationalReferenceFacts=61,nationalMergedCount=4,nationalStandaloneCount=57,seasonEvidenceCount=10,seasonFactsReviewed=10),unlinkedSeasonEvidence=[])
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM','/usr/bin/chromium'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
 for width,height,touch in [(1440,900,False),(390,844,True)]:
  ctx=browser.new_context(viewport=dict(width=width,height=height),has_touch=touch,is_mobile=touch,reduced_motion='reduce')
  errs=[];external=[];posts=[];responses=[];console=[]
  def route(r):
   u=urlparse(r.request.url)
   if not r.request.url.startswith(origin+'/'):external.append(r.request.url);r.abort()
   elif u.path=='/api/travel/runs':
    if r.request.method=='GET':r.fulfill(status=200,json=snapshot)
    elif r.request.method=='POST':posts.append(r.request.post_data_json);r.fulfill(status=200,json={'ok':True})
    else:r.abort()
   else:r.continue_()
  ctx.route('**/*',route)
  page=ctx.new_page();page.set_default_timeout(15000)
  page.on('pageerror',lambda e:errs.append(str(e)))
  page.on('console',lambda m:console.append(m.text) if m.type=='error' else None)
  page.on('response',lambda r:responses.append((urlparse(r.url).path,r.status)) if r.status>=400 else None)
  def act(loc):
   loc.scroll_into_view_if_needed()
   if touch:loc.tap()
   else:loc.click()
  def options(label):
   box=page.get_by_role('listbox',name=label,exact=True);box.wait_for()
   return box.get_by_role('option')
  def choose(label,pattern):
   act(page.get_by_role('button',name=label,exact=True))
   opts=options(label);matches=[i for i,t in enumerate(opts.all_inner_texts()) if re.search(pattern,t)]
   assert len(matches)==1,(label,pattern,opts.all_inner_texts())
   act(opts.nth(matches[0]))
  cards=page.locator('.travel-record')
  count=page.locator('.travel-result-count')
  def check(n,total,lo,hi,first=None):
   assert cards.count()==n,(cards.count(),n,count.inner_text())
   txt=count.inner_text();assert f'{total} 条符合筛选' in txt and f'本资料视图共 {total_fixture} 条' in txt and f'显示 {lo}–{hi} 条' in txt,txt
   if first:assert cards.locator('h3').first.inner_text()==first
   # Check DOM itself, not just hidden visibility.
   assert cards.count()<=48
  p_lab='省 / 直辖市';c_lab='地级市 / 直属县区';d_lab='区县 / 县级市'
  def clear():act(page.get_by_role('button',name='清空筛选'))
  def footer_next():act(page.locator('.travel-pagination-footer .ant-pagination-next button'))
  page.goto(origin+'/travel')
  page.get_by_role('heading',name='四季旅游',exact=True).wait_for()
  page.get_by_text('合成福建景点000',exact=True).wait_for()
  assert page.url==origin+'/travel'
  check(24,total_fixture,1,24,expected[0]['place'])
  assert '本轮未取到' in cards.filter(has_text='合成福建景点000').inner_text()
  if national:
   assert '本资料视图已收录 34/34 个省级地区' in page.locator('.travel-coverage-count').inner_text()
   first_names=cards.locator('h3').all_inner_texts();lookup_name={r['place']:r for r in rows};assert len({key(lookup_name[name]) for name in first_names})==24,first_names
   assert first_names==[r['place'] for r in expected[:24]]
   assert page.get_by_text('独立参考记录 57 条',exact=False).count()==1
  assert page.get_by_text('官方源更新 · 待核对',exact=True).count()==1
  assert page.get_by_text('资料容量门禁 · 整批未写',exact=True).count()==1
  assert page.locator('.travel-main .ant-alert').count()==0
  ynsource=page.locator('.travel-source-info').filter(has_text='合成云南来源')
  assert '名录日期冲突' in ynsource.inner_text() and '17 条评定年月冲突' in ynsource.inner_text()
  assert '原名录 671 条（非当前收录数）' in ynsource.inner_text()
  assert page.get_by_text(re.compile(f'资料库存储：{total_fixture}')).count()==1
  if screens:page.screenshot(path=str(Path(screens)/f'large-default-{total_fixture}-{width}.png'),full_page=False)
  season=page.locator('.travel-season.travel-spring');act(season);check(3 if national else 1,3 if national else 1,1,3 if national else 1,'合成福建景点000');assert season.get_attribute('aria-pressed')=='true';act(season);check(24,total_fixture,1,24);assert season.get_attribute('aria-pressed')=='false'
  footer_next();check(24,total_fixture,25,48,expected[24]['place'])
  y=page.locator('.travel-results-toolbar').evaluate('(e)=>e.getBoundingClientRect().top')
  assert -2<=y<=height/3,('pagination did not return to results top',y,height)
  choose('每页资料数量',r'^每页 48 条$');check(48,total_fixture,1,48,expected[0]['place'])
  footer_next();check(48,total_fixture,49,96,expected[48]['place'])
  # Navigate to real last page; count confirms no hidden truncation.
  paginator=page.locator('.travel-pagination-footer .ant-pagination-simple-pager input')
  last_page=math.ceil(total_fixture/48);first_last=(last_page-1)*48+1
  paginator.fill(str(last_page));paginator.press('Enter')
  check(total_fixture-first_last+1,total_fixture,first_last,total_fixture)
  assert cards.locator('h3').last.inner_text()==expected[-1]['place']
  choose(p_lab,rf'^广东省 · {by_province("440000")}条资料 / {by_province("440000")}条景点线索$');check(48,by_province('440000'),1,48,'合成广东景点000')
  choose(c_lab,r'^广州市 · 400条资料 / 400条景点线索$');check(48,400,1,48)
  choose(d_lab,r'^天河区 · 0条（待补）$');check(0,0,0,0)
  page.get_by_text('当前筛选没有符合条件的资料',exact=True).wait_for()
  if screens:page.screenshot(path=str(Path(screens)/f'large-empty-{total_fixture}-{width}.png'),full_page=False)
  choose(d_lab,r'^区县未核 · 400条资料 / 400条景点线索$');check(48,400,1,48)
  choose(c_lab,r'^下级行政区未核');page.get_by_label('搜索旅行资料').fill('合成横琴');check(2,2,1,2)
  assert all('名录原始地区：合成横琴' in t for t in cards.all_inner_texts())
  page.get_by_label('搜索旅行资料').fill('')
  choose(p_lab,r'^福建省');assert page.get_by_role('button',name=d_lab,exact=True).is_disabled();check(48,by_province('350000'),1,48)
  choose(c_lab,r'^宁德市');choose(d_lab,r'^福鼎市');check(48,200,1,48)
  clear();check(48,total_fixture,1,48)
  page.get_by_label('搜索旅行资料').fill('合成广东景点753');check(1,1,1,1,'合成广东景点753')
  assert '评定年份（历史）' in cards.first.inner_text() and '2020 年' in cards.first.inner_text()
  if screens:page.screenshot(path=str(Path(screens)/f'large-search-{total_fixture}-{width}.png'),full_page=False)
  page.get_by_label('搜索旅行资料').fill('合成云南景点000');check(1,1,1,1);txt=cards.first.inner_text()
  assert '评定年月（历史）' in txt and '2025-01（原表精度：月）' in txt and '名录日期冲突' in txt and '该条评定年月晚于标题声明截止日' in txt and '实际名录截至' in txt and '2025-01-01' not in txt,txt
  if screens:page.screenshot(path=str(Path(screens)/f'large-conflict-{total_fixture}-{width}.png'),full_page=False)
  page.get_by_label('搜索旅行资料').fill('合成云南景点017');check(1,1,1,1);txt=cards.first.inner_text()
  assert '名录日期冲突' in txt and '该条评定年月晚于标题声明截止日' not in txt
  clear();choose(p_lab,rf'^云南省 · {by_province("530000")}条资料 / {by_province("530000")}条景点线索$');check(48,by_province('530000'),1,48)
  choose(c_lab,r'^普洱市');choose(d_lab,r'^思茅区 · 1条资料 / 1条景点线索$');check(1,1,1,1)
  if extra:
   choose(p_lab,rf'^河北省 · {by_province("130000")}条资料 / {by_province("130000")}条景点线索$');check(48,by_province('130000'),1,48)
   choose(c_lab,r'^石家庄市');choose(d_lab,r'^长安区 · 472条资料 / 472条景点线索$');check(48,472,1,48)
   choose(p_lab,rf'^甘肃省 · {by_province("620000")}条资料 / {by_province("620000")}条景点线索$');check(48,by_province('620000'),1,48)
   choose(c_lab,r'^兰州市');choose(d_lab,r'^城关区 · 445条资料 / 445条景点线索$');check(48,445,1,48)
  clear();page.get_by_label('搜索旅行资料').fill('合成不存在XYZ');check(0,0,0,0)
  clear();check(48,total_fixture,1,48)
  if national:
   # Same row appears exactly once nationally and under either verified path.
   page.get_by_label('搜索旅行资料').fill('合成跨省景区');check(1,1,1,1,'合成跨省景区')
   assert '山西省 · 临汾市 · 吉县' in cards.first.inner_text() and '陕西省 · 延安市 · 宜川县' in cards.first.inner_text()
   choose(p_lab,r'^山西省');choose(c_lab,r'^临汾市');choose(d_lab,r'^吉县');check(1,1,1,1)
   choose(p_lab,r'^陕西省');assert page.get_by_role('button',name=d_lab,exact=True).is_disabled()
   choose(c_lab,r'^延安市');choose(d_lab,r'^宜川县');check(1,1,1,1)
   choose(p_lab,r'^福建省');check(0,0,0,0)
   clear();page.get_by_label('搜索旅行资料').fill('合成跨省景区')
   # Historical badge actually filters; contradictory season+month cannot cross event.
   act(page.get_by_role('button',name='筛选夏季线索',exact=True));check(1,1,1,1)
   assert page.locator('.travel-season.travel-summer').get_attribute('aria-pressed')=='true'
   choose('月份',r'^10月$');check(0,0,0,0)
   choose('月份',r'^8月$');check(1,1,1,1)
   details=cards.first.locator('.travel-historical-evidence details').first;act(details.locator('summary'))
   assert '仅所列子地点' in details.inner_text()
   assert details.get_by_role('link',name='历史季节原始证据').get_attribute('href')=='https://example.org/season/h'
   if screens:page.screenshot(path=str(Path(screens)/f'national-season-{width}.png'),full_page=False)
   clear();page.get_by_label('搜索旅行资料').fill('合成福建景点002');check(1,1,1,1)
   act(page.get_by_role('button',name='筛选秋季线索',exact=True));check(1,1,1,1)
   assert '月份未核' in cards.first.inner_text() and '适游季未知' in cards.first.inner_text()
   choose('月份',r'^10月$');check(0,0,0,0)
   clear();page.get_by_label('搜索旅行资料').fill('合成福建景点001');check(1,1,1,1)
   support=cards.first.locator('details').filter(has_text='交叉核对来源');act(support.locator('summary'))
   assert support.get_by_role('link',name='合成独立官方公告').get_attribute('href')=='https://example.org/support/0'
   clear();check(48,total_fixture,1,48)
    # Dynamic sources are driven by server capability. A cooling source must
  # remain selected/disabled, never switch automatically or issue a request.
  pick='选择核对来源';btn=page.get_by_role('button',name=re.compile('核对所选来源'))
  assert btn.is_disabled() and posts==[]
  act(page.get_by_role('button',name=pick,exact=True));opts=options(pick);texts=opts.all_inner_texts()
  assert any('合成广东来源' in t for t in texts) and any('合成云南来源' in t for t in texts) and any('合成旧版合法来源' in t for t in texts)
  if extra:assert any('合成河北来源' in t for t in texts) and any('合成甘肃来源' in t for t in texts)
  assert not any('合成未批准来源' in t or '合成不采集' in t or '合成全国静态参考' in t for t in texts)
  beijing=[i for i,t in enumerate(texts) if '合成北京来源' in t][0];act(opts.nth(beijing))
  assert btn.is_disabled() and posts==[]
  choose(pick,r'^合成广东来源$');assert not btn.is_disabled() and posts==[]
  act(btn);page.wait_for_function(f'document.querySelector(".travel-result-count")?.innerText.includes("{total_fixture}")')
  assert posts==[dict(action='collect',sourceId='guangdong-official')],posts
  assert page.locator('.travel-main').evaluate('(e)=>e.scrollWidth<=e.clientWidth+1')
  assert page.evaluate('document.documentElement.scrollWidth<=window.innerWidth+1')
  assert not errs,errs;assert not external,external
  assert all(path=='/api/task-pools' and status==401 for path,status in responses),responses
  print(f'PASS {width}×{height} {"touch" if touch else "mouse"}: {total_fixture} synthetic rows, DOM<=48, 24/48/last-page, filter total, pagination scroll, reset/unknown/empty, source conflict/capacity/year, default province rotation and national union/season when present, one mocked explicit Guangdong POST, no external/pageerror/overflow; console_errors={len(console)}')
  ctx.close()
 browser.close()
