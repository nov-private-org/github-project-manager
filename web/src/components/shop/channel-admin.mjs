// Server-only admin helpers for the five chosen shop channels. Credentials are
// written only to ~/.repo-board/shop-search.json (0600) and never returned raw.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {platformConfig,platformSearch} from './search-platforms.mjs';
import {candidates} from './search-results.mjs';

const fault=(message,status=400)=>Object.assign(Error(message),{status});
const cleanObj=v=>{
  if(!v||typeof v!=='object'||Array.isArray(v))return {};
  return Object.fromEntries(Object.entries(v).filter(([k])=>!['__proto__','constructor','prototype'].includes(k)));
};
function readSaved(confDir){
  try{return cleanObj(JSON.parse(fs.readFileSync(path.join(confDir,'shop-search.json'),'utf8')))}catch{return {}}
}
function writeSaved(confDir,data){
  fs.mkdirSync(confDir,{recursive:true,mode:0o700});
  const file=path.join(confDir,'shop-search.json');
  const tmp=file+'.'+process.pid+'.tmp';
  fs.writeFileSync(tmp,JSON.stringify(data,null,2),{mode:0o600});
  fs.renameSync(tmp,file);
  fs.chmodSync(file,0o600);
}

export const CHANNEL_SPECS=[
  {
    id:'jd',name:'京东联盟',light:'green',level:'容易',label:'京东联盟商品搜索',
    scope:'关键词搜索京东联盟商品，返回商品标题、联盟标价和京东 SKU 直链。不含个人定向券、PLUS 立减后的实付。',
    applyLinks:[
      {label:'京东联盟（注册/推广位）',url:'https://union.jd.com/'},
      {label:'京东开放平台（建应用拿 AppKey）',url:'https://open.jd.com/'},
    ],
    fields:[
      {key:'KEY',label:'AppKey（应用密钥）',hint:'京东开放平台应用的 AppKey',secret:false},
      {key:'SECRET',label:'AppSecret',hint:'京东开放平台应用的 AppSecret',secret:true},
    ],
    steps:[
      '打开京东联盟（union.jd.com），用本人京东账号登录并完成实名认证。',
      '在京东联盟后台「我的推广 / 推广位管理」创建一个推广位（个人可选社交/导购推广形式，按当前页面提示填写推广渠道，如已有备案网站可填网站）。',
      '进入京东开放平台（open.jd.com），创建应用并申请「京东联盟开放接口」相关权限包，找到方法 jd.union.open.goods.query。',
      '应用审核通过后，在应用详情复制 AppKey 和 AppSecret 填到下方；在京东联盟推广位管理里确认推广位已生效。',
      '填好后打开下方「启用此渠道」开关，点「保存配置」，再点「测试连通」验证。',
    ],
    note:'官方 API 调用本身 ¥0，有日调用配额。返回的是联盟商品标价/促销价，最终到手价仍需点商品链接核对规格、券和运费。',
  },
  {
    id:'pdd',name:'多多进宝（拼多多）',light:'green',level:'容易',label:'多多进宝商品搜索',
    scope:'关键词搜索多多进宝商品，取单买价（不把拼团价冒充单买价），返回 mobile.yangkeduo.com 商品直链。',
    applyLinks:[
      {label:'多多进宝（注册推手/PID）',url:'https://jinbao.pinduoduo.com/'},
      {label:'拼多多开放平台（建应用）',url:'https://open.pinduoduo.com/'},
    ],
    fields:[
      {key:'KEY',label:'client_id（应用 Key）',hint:'拼多多开放平台应用 client_id',secret:false},
      {key:'SECRET',label:'client_secret（应用密钥）',hint:'拼多多开放平台应用 client_secret',secret:true},
      {key:'PID',label:'推广位 PID',hint:'多多进宝推广位 PID，格式 123456_789012',secret:false},
    ],
    steps:[
      '打开多多进宝（jinbao.pinduoduo.com），注册/登录多多进宝推手账号并完成实名认证。',
      '在多多进宝「推广管理 / 推广位管理」新建一个推广位，记下推广位 PID（形如 123456_789012，下划线前是媒体 ID、后是推广位 ID）。',
      '进入拼多多开放平台（open.pinduoduo.com），用同一主体账号创建「多多客/联盟」类型应用，申请 pdd.ddk.goods.search（商品搜索）接口权限。',
      '应用创建后复制 client_id 和 client_secret；若控制台提示需绑定多多客授权或回调地址，按开放平台指引完成绑定。',
      '把 client_id 填到 KEY、client_secret 填到 SECRET、PID 填到 PID，开启「启用此渠道」并保存，然后测试连通。',
    ],
    note:'官方 API 调用本身 ¥0，有调用配额。拼多多多规格链接可能展示起价，程序会对非单买条件打提示，不直接计入全网最低。',
  },
  {
    id:'tb',name:'淘宝联盟（淘宝/天猫）',light:'yellow',level:'中等',label:'淘宝联盟物料搜索',
    scope:'关键词搜索淘宝联盟公开物料，返回商品标题、促销标价和淘宝/天猫商品链接；同页多规格需人工核对所选档。',
    applyLinks:[
      {label:'淘宝联盟（媒体备案/推广位）',url:'https://pub.alimama.com/'},
      {label:'淘宝开放平台（AppKey）',url:'https://open.taobao.com/'},
    ],
    fields:[
      {key:'KEY',label:'AppKey',hint:'淘宝开放平台应用 AppKey',secret:false},
      {key:'SECRET',label:'AppSecret',hint:'淘宝开放平台应用 AppSecret',secret:true},
      {key:'ADZONE_ID',label:'推广位 ADZONE_ID',hint:'淘宝联盟推广位 ID，纯数字（不是 PID 全串）',secret:false},
    ],
    steps:[
      '打开淘宝联盟（pub.alimama.com），登录并完成淘宝客实名认证与阿里妈妈账号绑定。',
      '进入「推广管理 → 媒体管理」完成媒体/推广渠道备案（个人推广者按页面提示选择导购或网站/APP 等渠道类型，备案需审核通过）。',
      '在「推广位管理」新建推广位，展开推广位详情找到纯数字的 adzone_id（不要填 mm_ 开头整串 PID）。',
      '进入淘宝开放平台（open.taobao.com），创建应用并申请淘宝客物料搜索权限（方法 taobao.tbk.dg.material.optional.upgrade，具体权限包名以开放平台当前列表为准）。',
      '复制 AppKey / AppSecret，连同纯数字 adzone_id 一起填入下方，开启「启用此渠道」并保存后测试。',
    ],
    note:'官方 API 调用本身 ¥0。联盟接口返回的是商品促销标价，不证明多规格页面里你选的那一档就是这个价格，也不含个人券后实付。',
  },
  {
    id:'ali',name:'1688 分销关键词接口',light:'yellow',level:'中等',label:'1688 采源宝分销搜索',
    scope:'关键词搜索 1688 采源宝分销商品，返回批发价与一件/多件起订量提示。与已上线的「1688 固定品类免登录读价」互相独立。',
    applyLinks:[
      {label:'1688 开放平台',url:'https://open.1688.com/'},
      {label:'1688 采源宝',url:'https://cai.1688.com/'},
    ],
    fields:[
      {key:'KEY',label:'AppKey',hint:'1688 开放平台应用 AppKey（字母数字，2～64 位）',secret:false},
      {key:'SECRET',label:'AppSecret',hint:'1688 开放平台应用 AppSecret',secret:true},
      {key:'TOKEN',label:'access_token（授权令牌）',hint:'分销买家授权 token；过期后需在此重新粘贴',secret:true},
    ],
    steps:[
      '在 1688 注册买家账号，进入 1688 开放平台（open.1688.com）完成开发者入驻（个人/企业按当前准入规则）。',
      '创建应用并申请 1688 采源宝分销/CPS 相关接口权限（接口路径 alibaba.cps.op.searchCybOffers）。',
      '按开放平台 OAuth 授权流程用分销买家账号授权获取 access_token（注意有效期，过期后平台会返回拒绝，届时重新授权粘贴即可）。',
      '将 AppKey、AppSecret、access_token 分别填入下方字段，开启「启用此渠道」并保存测试。',
    ],
    note:'官方 API 调用本身 ¥0。1688 多为批发起价，起订量大于 1 时程序会自动抹掉展示价并标注起订件数；access_token 过期需要重新授权粘贴。',
  },
];
const specFor=id=>CHANNEL_SPECS.find(s=>s.id===id);
const prefixOf=id=>'SHOP_'+id.toUpperCase()+'_';

export function channelStatuses(env={}){
  const pc=platformConfig(env);
  return CHANNEL_SPECS.map(spec=>{
    const p=pc.find(x=>x.id===spec.id)||{status:'missing',kind:'direct',label:spec.label};
    const prefix=prefixOf(spec.id);
    const fields=spec.fields.map(f=>{
      const value=String(env[prefix+f.key]??'').trim();
      const set=!!value;
      const masked=!set?'':f.secret?'已保存（密文不回显）':value.length>4?'已保存 ····'+value.slice(-4):'已保存';
      return {key:f.key,label:f.label,hint:f.hint,secret:f.secret,set,masked};
    });
    const missing=spec.fields.filter(f=>!String(env[prefix+f.key]??'').trim()).map(f=>f.label);
    const enabled=String(env[prefix+'ENABLED']??'')==='1';
    return {
      id:spec.id,name:spec.name,light:spec.light,level:spec.level,label:spec.label,scope:spec.scope,
      applyLinks:spec.applyLinks,steps:spec.steps,note:spec.note,fields,
      status:p.status,kind:p.kind,enabled,missing,
    };
  });
}

function validateField(spec,key,value){
  const field=spec.fields.find(f=>f.key===key);
  if(!field)throw fault('不支持的字段：'+key);
  if(value.length>512||/[\p{Cc}\p{Cf}]/u.test(value))throw fault(field.label+' 长度超限或含控制字符。');
  if(/\s/.test(value))throw fault(field.label+' 内部不能包含空格或换行。');
  if(key==='PID'&&!/^\d{1,20}_\d{1,20}$/.test(value))throw fault('多多进宝 PID 格式应为「数字_数字」，例如 123456_789012，不要填 mm_ 或链接。');
  if(key==='ADZONE_ID'&&!/^\d{3,20}$/.test(value))throw fault('淘宝联盟 ADZONE_ID 应为 3～20 位纯数字（只填数字部分，不是 mm_ 开头的 PID）。');
  if(key==='KEY'&&spec.id==='ali'&&!/^[\w-]{2,64}$/.test(value))throw fault('1688 AppKey 应为 2～64 位字母、数字、下划线或短横线。');
  if(value.length<3)throw fault(field.label+' 太短，请检查是否复制完整。');
}

export function saveChannel(input,{confDir,env=process.env}={}){
  if(!confDir)throw fault('缺少配置目录。',500);
  if(!input||typeof input!=='object'||Array.isArray(input)||
    Object.keys(input).some(k=>!['platform','fields','enabled','clear'].includes(k)))
    throw fault('请求格式有误。');
  const spec=specFor(input.platform);
  if(!spec)throw fault('只支持京东、拼多多、淘宝联盟和 1688 分销四个官方接口。');
  if(input.fields!==undefined&&(!input.fields||typeof input.fields!=='object'||Array.isArray(input.fields)||
    Object.keys(input.fields).some(k=>!spec.fields.some(f=>f.key===k))))
    throw fault('包含不支持的凭据字段。');
  if(input.clear!==undefined&&(!Array.isArray(input.clear)||input.clear.some(k=>!spec.fields.some(f=>f.key===k))))
    throw fault('clear 字段有误。');
  if(input.enabled!==undefined&&typeof input.enabled!=='boolean')throw fault('enabled 应为布尔值。');

  const prefix=prefixOf(spec.id);
  const next={...readSaved(confDir)};
  for(const f of spec.fields){
    const envKey=prefix+f.key;
    if(input.clear?.includes(f.key))delete next[envKey];
    const raw=input.fields?.[f.key];
    if(typeof raw==='string'){
      const t=raw.trim();
      if(t){validateField(spec,f.key,t);next[envKey]=t}
    }else if(raw!==undefined)throw fault(f.label+' 必须是字符串。');
  }
  if(typeof input.enabled==='boolean')next[prefix+'ENABLED']=input.enabled?'1':'0';
  writeSaved(confDir,next);
  return {ok:true,channels:channelStatuses({...env,...next})};
}

function validQuery(raw){
  const q=String(raw??'绿联硬盘盒').normalize('NFKC').replace(/ +/g,' ').trim();
  if(q.length<2||q.length>60||!/^[\p{L}\p{N} .+()-]+$/u.test(q)||!/\p{L}/u.test(q)||
    /\d{7}|www\.|(?:[A-Za-z0-9-]+\.)+(?:cn|com|org|net)\b|https?/i.test(q))
    throw fault('测试词请只填 2～60 字商品名或规格（例如「绿联硬盘盒」），不要含网址或长号码。');
  return q;
}
const maxBytes=800000;
async function bounded(response){
  const length=Number(response.headers.get('content-length'));
  if(!response.body||Number.isFinite(length)&&length>maxBytes)throw Error('format');
  const reader=response.body.getReader(),decoder=new TextDecoder();
  let total=0,out='';
  for(;;){
    const {done,value}=await reader.read();
    if(done)break;
    total+=value.byteLength;
    if(total>maxBytes){await reader.cancel();throw Error('format')}
    out+=decoder.decode(value,{stream:true});
  }
  return out+decoder.decode();
}
function makePost(fetcher){
  return async function post(url,data,headers={},timeout=10000){
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),timeout);
    try{
      const r=await fetcher(url,{method:'POST',body:data,headers,signal:controller.signal,redirect:'error',credentials:'omit'});
      if(!r.ok){
        if(r.status===429)throw Error('limited');
        if([401,402,403].includes(r.status))throw Error('rejected');
        throw Error('unavailable');
      }
      return await bounded(r);
    }catch(e){
      if(e?.name==='AbortError'||e?.name==='TimeoutError')throw Error('timeout');
      throw e;
    }finally{clearTimeout(timer)}
  };
}
function redactSecrets(value,env){
  let s=JSON.stringify(value);
  for(const [k,v] of Object.entries(env||{})){
    if(k.startsWith('SHOP_')&&/(?:_KEY|_SECRET|_TOKEN)$/.test(k)&&typeof v==='string'&&v.trim().length>=3)
      s=s.split(v.trim()).join('[已隐藏]');
  }
  return JSON.parse(s);
}
const failureText={
  limited:'平台返回限流（429 或配额耗尽），请等 1 分钟后再试，或去开放平台查看接口日配额。',
  rejected:'平台拒绝了请求（401/403 或业务错误码）。常见原因：密钥不对、签名不匹配、应用还没开通该接口权限、推广位未绑定或 access_token 过期。',
  timeout:'平台接口响应超时（10 秒），请检查服务器外网连通性后重试。',
  unavailable:'平台接口暂时不可用或返回非 200 HTTP 状态。',
  format:'平台返回内容格式异常，未能解析出商品列表。',
  invalid:'接口参数格式被本地校验拦截，请检查 AppKey 等字段是否复制正确。',
};

export async function testChannel(input,{env=process.env,fetcher=globalThis.fetch,hash,clock=Date.now}={}){
  const spec=specFor(input?.platform);
  if(!spec)throw fault('请选择要测试的官方渠道。');
  const q=validQuery(input.query);
  const pcfg=platformConfig(env).find(x=>x.id===spec.id);
  if(pcfg.kind==='partner')
    return {ok:false,platform:spec.id,status:'partner',message:'该环境配置了合作方网关 PARTNER_URL，官方直连字段不会生效。请清除对应 PARTNER_URL 后再测。'};
  if(pcfg.status!=='ready'){
    const prefix=prefixOf(spec.id);
    const missing=spec.fields.filter(f=>!String(env[prefix+f.key]??'').trim()).map(f=>f.label);
    const message=pcfg.status==='missing'?'尚未填齐必填字段，缺少：'+missing.join('、')+'。填齐并保存后再测。':
      pcfg.status==='blocked'?'凭据已填，但「启用此渠道」开关未打开。请打开开关并点保存，再测试。':'渠道配置状态异常（'+pcfg.status+'）。';
    return {ok:false,platform:spec.id,status:pcfg.status,message};
  }
  const start=clock();
  const md5=hash||(s=>createHash('md5').update(s,'utf8').digest('hex'));
  try{
    const rows=await platformSearch(pcfg,q,env,makePost(fetcher),md5,clock());
    const items=candidates(q,spec.id,rows,[spec.id]);
    const ms=Math.max(0,clock()-start);
    return redactSecrets({
      ok:true,platform:spec.id,status:'ok',ms,received:Array.isArray(rows)?rows.length:0,matched:items.length,
      message:'接口已连通并返回数据。标价仅为页面/联盟线索价，请到商品页核对规格。',
      samples:items.slice(0,3).map(x=>({title:x.title,priceText:x.price===null?'价格待核（见起订/条件说明）':'¥'+(x.price/100).toFixed(2),url:x.url,checks:x.checks})),
    },env);
  }catch(e){
    const code=e?.message;
    const key=['limited','rejected','timeout','unavailable','format','invalid'].includes(code)?code:'unavailable';
    return redactSecrets({ok:false,platform:spec.id,status:key,ms:Math.max(0,clock()-start),message:failureText[key],detail:typeof e?.detail==='string'?e.detail:''},env);
  }
}
