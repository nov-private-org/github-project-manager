import {createHash} from 'node:crypto';
import {screen} from './rental.js';

// Only detail links from the requested provider are candidates. Never crawl arbitrary result URLs.
export const sources = [
  ['贝壳','ke.com',/\/(?:zufang|chuzu)\/(?:\w+\/)?[A-Z]*\d{6,}(?:\.html)?$/i],
  ['链家','lianjia.com',/\/(?:zufang|chuzu)\/(?:\w+\/)?[A-Z]*\d{6,}(?:\.html)?$/i],
  ['安居客','anjuke.com',/\/(?:g?fangyuan\/\d{6,}|(?:hui|gz)\/rent\/\d{6,}-\d+)$/],
  ['58同城','58.com',/\/(?:hezu|zufang)\/\d+x?\.shtml$/],
  ['房天下','fang.com',/\/(?:zf|chuzu)\/(?:\w+\/)?\d+_\d+\.html$/],
  ['乐有家','leyoujia.com',/\/zf\/detail\/[\w-]+\.html$/],
  ['自如','ziroom.com',/\/(?:x|z|room)\/\d+(?:\.html)?$/],
  ['闲鱼','goofish.com',/^\/item\?id=\d+$/],
  ['小红书','xiaohongshu.com',/\/(?:explore|discovery\/item)\/[\da-f]{16,}$/i],
  ['豆瓣','douban.com',/\/group\/topic\/\d+$/],
  ['Wellcee','wellcee.com',/\/rent-apartment\/\d+$/],
  ['巴乐兔','baletu.com',/\/(?:zhaofang|fangyuan|house)\/[\w-]+\.html$/],
  ['赶集','ganji.com',/\/(?:zufang|fang1)\/\d+[\w.-]*$/],
  ['吉屋','jiwu.com',/\/(?:zufang|zu|rent)\/\d+(?:\.html)?$/],
  ['Q房网','qfang.com',/\/(?:rent|renthouse)\/[\w-]*\d{6,}(?:\.html)?$/],
  ['诸葛找房','zhuge.com',/\/(?:rent|zufang)\/\d+(?:\.html)?$/],
];
export const regions = ['广州增城新塘','惠州'];
const day = ms => new Date(ms + 8*3600000).toISOString().slice(0,10);
const digest = s => createHash('sha256').update(s).digest('hex');
const datePattern = '(20\\d{2}[-年/.]\\d{1,2}[-月/.]\\d{1,2}日?)';
function dateOf(text, verb, today) {
  const raw = text.match(new RegExp(verb+'(?:时间|日期)?[：:\\s]*'+datePattern))?.[1]
    || text.match(new RegExp(datePattern+'\\s*'+verb))?.[1];
  if (!raw) return null;
  const iso = raw.match(/\d+/g).map(x=>x.padStart(2,'0')).join('-');
  const ms = Date.parse(iso);
  return Number.isFinite(ms) && new Date(ms).toISOString().startsWith(iso) && iso<=today ? iso : null;
}

export function parse(row, source, region, today, skipped={}) {
  function drop(reason){
    skipped[reason]=(skipped[reason]||0)+1;
    return null;
  }
  const [platform,domain,path] = source;
  let url;
  try { url = new URL(row?.url); } catch { return drop('链接错误'); }
  if (!['http:','https:'].includes(url.protocol) || url.port || url.username || url.password ||
      !(url.hostname===domain || url.hostname.endsWith('.'+domain))) return drop('跨站或不安全链接');
  const id = url.searchParams.get('id');
  url.hash = url.search = '';
  url.pathname = url.pathname.replace(/\/$/,'');
  if (domain==='goofish.com' && id) url.searchParams.set('id',id);
  if (!path.test(url.pathname+url.search)) return drop('非详情链接');
  url.protocol = 'https:';
  const title = String(row.title||'').slice(0,120).replace(/1\d{10}/g,'[隐藏]');
  const text = (title+'\n'+String(row.text||'').slice(0,6000)).normalize('NFKC');
  const gz = region===regions[0];
  if (gz ? !/新塘/.test(text) || !/广州|增城/.test(text) : !/惠州|惠阳|惠城区|大亚湾|博罗|惠东|仲恺/.test(text)) return drop('地区不符或未知');
  if (/求租|求购|求合租/.test(title)) return drop('求租帖');
  const prices = [...new Set([...text.matchAll(/(?<![\d.])(\d{2,6}(?:\.\d+)?)\s*(?:元|RMB|块)\s*\/\s*月/gi)].map(m=>+m[1]))];
  const rent = prices[0] ?? Number(text.match(/(?:月租|租金)\s*[:¥]?\s*(\d{2,5})(?!\d)/)?.[1]);
  const sqm = Number(text.match(/(\d{1,3}(?:\.\d+)?)\s*(?:m2|平方米|平米|平(?!台))/i)?.[1]);
  if (!rent || !sqm || !/出租|整租|转租|租房|合租|月租/.test(text)) return drop('缺价格、面积或出租证据');
  const layout = text.match(/房屋类型\s*:\s*(\d)室(\d)厅/) || text.match(/([0-9一二三两])\s*[房室]\s*([0-9一二三两])\s*厅/);
  const face = text.match(/(?:房屋朝向|朝向楼层|朝向|朝)\s*:?\s*([东西南北]{1,2})|([东西南北]{1,2})\s*朝向/);
  const direction = face?.[1] || face?.[2];
  const checks = {};
  if (layout) checks.layout = {pass:/[1一]/.test(layout[1]) && /[1一]/.test(layout[2]),evidence:layout[0]};
  if(!layout && /(?:^|[^0-9])(?:[2-9]|两|二|三|四)室/.test(text)) checks.layout={pass:false};
  if (direction) checks.south = {pass:direction==='南',evidence:direction};
  if (/独立阳台|独享阳台/.test(text)) checks.balcony = {pass:true,evidence:'原文独立阳台'};
  if (/无阳台|没有阳台|共用阳台/.test(text)) checks.balcony = {pass:false};
  if (/合租|隔断房/.test(title)) checks.whole = {pass:false};
  if (/自建房|商住两用|酒店式公寓|车位出租/.test(title)) checks.residential = {pass:false};
  if (/已下架|已出租|已租出/.test(title)) checks.available = {pass:false};
  const published = dateOf(text,'发布',today);
  const updated = dateOf(text,'更新',today);
  const date = updated || published;
  const age = date && (Date.parse(today)-Date.parse(date))/86400000;
  const area = gz?'广州新塘':'惠州';
  const [result] = screen({listings:[{area,source:url.href,rent,sqm,checks}]}).results;
  if (age!==null && age>30) result.failed.push('最近明确日期超过30天');
  const risks = [];
  if (/单间|单人房|开间/.test(text)) {
    if (!layout) result.failed.push('单间，缺少独立客厅');
    else risks.push('单间描述与户型冲突');
  }
  if (date && age<=7) risks.push('近7天有明确日期，仍须核实在租');
  if (!updated) risks.push('更新时间未知');
  if (prices.length>1 || [...title.matchAll(/(\d{3,5})元/g)].some(m=>+m[1]!==rent)) risks.push('原文多处报价冲突');
  if (rent<500) risks.push('低于500元，核对是否单间或引流价');
  const community = text.match(/(?:所在小区|小区)\s*:\s*([\u4e00-\u9fa5\w·]{2,24})/)?.[1];
  const photos = new Set();
  for (const value of [row.image,...(Array.isArray(row.images)?row.images:[])].slice(0,10)) {
    try {
      const img = new URL(typeof value==='string'?value:value?.url);
      if (img.protocol==='https:' && !/logo|avatar|icon|default/i.test(img.pathname)) photos.add(digest(img.origin+img.pathname));
    } catch { /* An unparseable thumbnail is not evidence. */ }
  }
  return {platform, area, title, source:url.href, community, rent, sqm, direction,
    layout:layout?.[0], published, updated, age, risks, images:[...photos],
    failed:result.failed, missing:result.missing, status:result.failed.length?'rejected':'pending'};
}

function compare(rows, history) {
  const prior = new Map();
  for (const run of history) for (const item of run.rows) {
    if (!prior.has(item.source)) prior.set(item.source,item);
  }
  const bySource = new Map(), byImage = new Map(), byUnit = new Map();
  for (const item of rows) {
    const old = prior.get(item.source);
    item.change = !old ? '首次发现' : old.rent!==item.rent ? '调价（原'+old.rent+'元）'
      : item.updated!==old.updated ? '更新日期变化' : '再次发现';
    const unit = item.community && [item.area,item.community,item.sqm,item.layout,item.direction].join('|');
    const possible = unit && byUnit.get(unit);
    if (possible && possible.platform!==item.platform && possible.rent!==item.rent) {
      const warning = '同小区同规格跨站价差 '+Math.abs(item.rent-possible.rent)+'元，待核对';
      item.risks.push(warning);
      possible.risks.push(warning);
    }
    if (unit) byUnit.set(unit,item);
    const hits = new Map();
    for (const image of item.images) {
      const other = byImage.get(image);
      if (other) hits.set(other,(hits.get(other)||0)+1);
      else byImage.set(image,item);
    }
    const previous = bySource.get(item.source);
    if (previous) {
      item.duplicateOf = previous.source;
      if (previous.rent!==item.rent) previous.risks.push('同一链接报价冲突');
    } else {
      bySource.set(item.source,item);
      for (const [other,count] of hits) {
        item.risks.push('与'+other.platform+'共用'+count+'张图片链接');
        if (count>=2 && unit && item.community===other.community && item.area===other.area &&
            item.sqm===other.sqm && item.layout===other.layout && item.rent===other.rent) {
          item.duplicateOf = other.source;
          break;
        }
      }
    }
    if (item.duplicateOf) item.status='duplicate';
  }
}

export async function collect({search,provider,history=[],now=Date.now(),progress=()=>{},plan=sources,channels}) {
  const today=day(now);
  const tasks=plan.flatMap(source=>regions.map(region=>({source,region})));
  // Oldest successful query first. A quota cutoff must not starve the tail on subsequent runs.
  const last = new Map();
  for (const run of history.filter(r=>r.provider===provider)) for (const p of run.platforms) for (const q of p.queries) {
    const key=q.domain+q.region;
    if ((!q.error || (q.indexCalls && !q.indexError)) && !last.has(key)) last.set(key,run.started);
  }
  const attempted=new Set(history.filter(r=>r.provider===provider).flatMap(r=>r.platforms.flatMap(p=>
    p.queries.filter(q=>q.indexCalls).map(q=>q.domain+q.region))));
  const when=t=>last.get(t.source[1]+t.region)||(attempted.has(t.source[1]+t.region)?'1':'');
  tasks.sort((a,b)=>when(a).localeCompare(when(b)));
  const reports=[];
  let stop=false;
  const directResults=new Map();
  let retried=false;
  if(channels){
    // Complete all independent direct requests before shared search can throttle.
    const domains=[...plan];
    async function lane(){
      while(domains.length){
        const [,domain]=domains.shift();
        for(const [city,region] of regions.entries()){
          const page=await channels.direct(domain,city);
          directResults.set(domain+region,page);
          progress(directResults.size,'直连');
        }
      }
    }
    await Promise.all(Array.from({length:4},lane));
  }
  async function worker() {
    while (tasks.length) {
      const {source,region}=tasks.shift();
      const [platform,domain]=source;
      const topic=({'douban.com':'租房 转租 site:www.douban.com/group/topic/',
        'xiaohongshu.com':'租房 房东直租 site:www.xiaohongshu.com/explore/',
        'goofish.com':'出租 房东直租 site:www.goofish.com/item',
        'ke.com':'整租 元/月 site:zu.ke.com/zufang/',
        'lianjia.com':'整租 元/月 site:lianjia.com/zufang/'})[domain];
      const query=region+' '+(channels?(topic||'整租 一室一厅 元/月 租房'):'整租 一室一厅 朝南 阳台 900元/月');
      const entry={platform,domain,region,query,skipped:{},requests:0,hits:0,rows:[],modelCalls:0,modelTokens:0,searchCredits:null};
      reports.push(entry);
      if(channels){
        const page=directResults.get(domain+region);
        entry.direct=page.url;
        entry.directCalls=page.calls;
        entry.directError=page.error;
        entry.requests=page.calls;
        entry.hits=page.rows.length;
        for(const hit of page.rows){
          const city=regions.indexOf(region);
          // Only trust city-specific feeds. A Guangzhou-wide feed still needs Xintang in this card.
          const cityFeed=/^(hui|huizhou)\.|^m\.anjuke\.com\/hui\//.test(page.url?.slice(8)||'');
          const locality=city===0?'广州':cityFeed?'惠州':'';
          const item=parse({...hit,text:locality+' 租房 '+hit.text},source,region,today,entry.skipped);
          if(item)entry.rows.push(item);
        }
        if(!entry.rows.length){
          entry.directError ||= '卡片缺少目标地区、详情链接、面积或价格';
          let index=await channels.index(query,domain);
          if(!retried && index.retryIn>0 && index.retryIn<=90000){
            retried=true;
            entry.firstError=index.error;
            const priorCalls=index.calls;
            progress(reports.length-1,'索引限流，等待一次自动重试');
            await channels.wait(index.retryIn);
            index=await channels.index(query,domain);
            index.calls+=priorCalls;
          }
          entry.engine=index.engine;
          entry.indexCalls=index.calls;
          entry.indexError=index.error;
          entry.requests+=index.calls;
          entry.hits+=index.rows.length;
          for(const hit of index.rows.slice(0,12)){
            const item=parse(hit,source,region,today,entry.skipped);
            if(item)entry.rows.push(item);
          }
          if(!entry.rows.length)entry.error=index.error||'索引无可解析详情';
        }
        entry.done=true;
        progress(reports.filter(r=>r.done).length,'筛选与补查');
        continue;
      }
      if (stop) {entry.error='已停止，未请求'; continue;}
      try {
        entry.requests++;
        const hits=await search(query,domain,region);
        if (!Array.isArray(hits)) {entry.requests=0; throw Error('absent');}
        entry.hits=hits.length;
        for (const hit of hits.slice(0,12)) {
          const item=parse(hit,source,region,today,entry.skipped);
          if (item) entry.rows.push(item);
        }
      } catch (e) {
        if (['limited','rejected'].includes(e.message)) stop=true;
        entry.error=e.message==='absent'?'未提供本地区数据':['limited','rejected'].includes(e.message)?'搜索服务限流或拒绝':e.name==='AbortError'||e.message==='timeout'?'请求超时':'检索失败';
      }
      progress(reports.filter(r=>r.done).length+1);
      entry.done=true;
    }
  }
  if(channels)await worker();
  else await Promise.all([worker(),worker()]);
  const rows=reports.flatMap(x=>x.rows);
  rows.sort((a,b)=>(a.age??Infinity)-(b.age??Infinity));
  compare(rows,history);
  const platforms=plan.map(([name])=>{
    const requests=reports.filter(r=>r.platform===name);
    const items=requests.flatMap(r=>r.rows);
    const count=kind=>items.filter(x=>x.status===kind).length;
    return {name,hits:requests.reduce((n,r)=>n+r.hits,0),calls:requests.reduce((n,r)=>n+r.requests,0),
      collected:items.length,rejected:count('rejected'),pending:count('pending'),duplicate:count('duplicate'),
      modelTokens:0,modelCalls:0,searchCredits:null,
      queries:requests.map(({rows,done,platform,...q})=>({...q,collected:rows.length}))};
  });
  return {started:new Date(now).toISOString(),finished:new Date().toISOString(),provider,platforms,rows};
}
