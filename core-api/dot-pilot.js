'use strict';
const {randomUUID, randomBytes, createHmac, createHash, timingSafeEqual} = require('node:crypto');
const {lookup} = require('node:dns').promises;
const https = require('node:https');
const {BlockList} = require('node:net');
const eventName = 'gpm.pilot.ready';
const sample = '周末想把散落的阅读清单按主题合并，去掉重复条目，保留每篇文章的原始链接。';
const fields = ['title','instruction','deliverable_desc','acceptance'];
const schema = keys => ({type:'object',properties:Object.fromEntries(keys.map(k=>[k,{type:'string'}])),
  additionalProperties:false,required:keys});
const tools = [
  {name:'read_pilot',description:'读取事件对应的一条脱敏测试灵感，不访问真实收件箱。',inputSchema:schema(['ticket']),
    annotations:{readOnlyHint:true,openWorldHint:false}},
  {name:'submit_pilot',description:'提交标题、说明、交付物和验收标准，仅创建一条待人工审批的任务。',inputSchema:schema(['ticket',...fields]),
    annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true,openWorldHint:false}}
];
const blocked = new BlockList();
for (const range of ['0.0.0.0/8','10.0.0.0/8','100.64.0.0/10','127.0.0.0/8','169.254.0.0/16',
  '172.16.0.0/12','192.0.0.0/24','192.0.2.0/24','192.88.99.0/24','192.168.0.0/16','198.18.0.0/15',
  '198.51.100.0/24','203.0.113.0/24','224.0.0.0/3']) {
  const [address,bits]=range.split('/');
  blocked.addSubnet(address,Number(bits));
}
function check(ok) { if (!ok) throw Error('试跑条件未满足'); }
function callback(raw) {
  const u=new URL(raw);
  check(u.protocol==='https:' && !u.username && !u.password && !u.port && !u.hash &&
    /(^|\.)(openai\.com|chatgpt\.com)$/.test(u.hostname));
  return u;
}
async function post(sub, body) {
  const u=callback(sub.url);
  const {address}=await lookup(u.hostname,{family:4});
  check(!blocked.check(address));
  const id=body.eventId || 'verify_'+randomUUID();
  const timestamp=String(Math.floor(Date.now()/1000));
  const raw=JSON.stringify(body);
  const signature=createHmac('sha256',Buffer.from(sub.secret.slice(6),'base64'))
    .update([id,timestamp,raw].join('.')).digest('base64');
  return new Promise((resolve,reject)=>{
    const req=https.request(u,{method:'POST',agent:false,family:4,lookup:(_h,_o,cb)=>cb(null,address,4),
      signal:AbortSignal.timeout(10000),headers:{'content-type':'application/json','webhook-id':id,
        'webhook-timestamp':timestamp,'webhook-signature':'v1,'+signature,'X-MCP-Subscription-Id':sub.id}},res=>{
      let data='';
      res.on('error',reject);
      res.on('data',chunk=>{data+=chunk;if(data.length>16384)res.destroy(Error('响应过长'));});
      res.on('end',()=>{
        if (res.statusCode<200 || res.statusCode>=300) return reject(Error('投递未确认'));
        try { resolve(body.challenge ? JSON.parse(data).challenge : res.statusCode); } catch { reject(Error('验证失败')); }
      });
    });
    req.on('error',reject);
    req.end(raw);
  });
}

async function submit(pool, input) {
  const id='gpm-dot-pilot-v1';
  const quest=Object.fromEntries(fields.map(k=>[k,input[k].trim()]));
  quest.title='[Dot 试跑] '+quest.title;
  const result=await require('./service').createService(pool).triage({
    inspiration_id:id,action:'create_quests',idempotency_key:id,
    quests:[{...quest,quest_type:'side',project:'创业雷达',require_human_review:true,deliverable_type:'doc'}]
  },'system:dot-pilot',true);
  const q=result.results[0].quests[0];
  check(q.status==='pending_approval' && q.require_human_review);
  return {task:q.id,status:q.status};
}

function create(db,pool,deliver=post) {
  db.exec('CREATE TABLE IF NOT EXISTS pilot (k TEXT PRIMARY KEY,v TEXT NOT NULL)');
  const get=k=>JSON.parse(db.prepare('SELECT v FROM pilot WHERE k=?').get(k)?.v || 'null');
  const put=(k,v)=>db.prepare('INSERT OR REPLACE INTO pilot VALUES (?,?)').run(k,JSON.stringify(v));
  const active=()=>get('subscription')?.expires>Date.now();
  async function send() {
    check(active());
    const event={eventId:'evt_'+randomUUID(),name:eventName,timestamp:new Date().toISOString(),
      data:{ticket:randomUUID()},cursor:null};
    // A second launch, timeout or crash must never silently spend another request.
    db.prepare("INSERT INTO pilot VALUES ('event',?)").run(JSON.stringify(event));
    const status=await deliver(get('subscription'),event);
    put('http',status);
    return status;
  }
  async function handle(method,p={}) {
    if (method==='initialize') return {protocolVersion:['2025-03-26','2025-06-18','2025-11-25'].includes(p.protocolVersion)?p.protocolVersion:'2025-03-26',
      capabilities:{events:{},tools:{}},serverInfo:{name:'GPM Dot Pilot',version:'1.0.0'}};
    if (method==='ping') return {};
    if (method==='tools/list') return {tools};
    if (method==='events/list') return {events:[{name:eventName,description:'仅一条 GPM 脱敏试跑灵感可领取',
      delivery:['webhook'],inputSchema:schema([]),payloadSchema:schema(['ticket'])}]};
    if (method==='events/subscribe'||method==='events/unsubscribe') {
      check(p.name===eventName && !Object.keys(p.arguments||{}).length && p.delivery?.mode==='webhook');
      const url=callback(p.delivery.url).href;
      const old=get('subscription');
      if (method==='events/unsubscribe') {
        if (old?.url===url) put('subscription',null);
        return {};
      }
      check(!old || old.url===url);
      const secret=p.delivery.secret;
      check(typeof secret==='string' && /^whsec_[A-Za-z0-9+/]+={0,2}$/.test(secret));
      const size=Buffer.from(secret.slice(6),'base64').length;
      check(size>=24 && size<=64);
      const ttl=p.ttlMs??3600000;
      check(Number.isSafeInteger(ttl)&&ttl>0);
      const sub={id:'sub_'+createHash('sha256').update(eventName+url).digest('hex'),url,secret,
        expires:Date.now()+Math.min(ttl,3600000)};
      if (!active() || old.secret!==secret || Date.now()-old.verified>300000) {
        const challenge=randomBytes(24).toString('hex');
        const echo=await deliver(sub,{type:'verification',challenge});
        check(typeof echo==='string' && Buffer.byteLength(echo)===challenge.length && timingSafeEqual(Buffer.from(echo),Buffer.from(challenge)));
        sub.verified=Date.now();
      } else sub.verified=old.verified;
      put('subscription',sub);
      return {id:sub.id,refreshBefore:new Date(sub.expires).toISOString(),cursor:null,truncated:false};
    }
    check(method==='tools/call' && active());
    const a=p.arguments, ticket=get('event')?.data.ticket;
    check(ticket && a?.ticket===ticket);
    const tool=tools.find(t=>t.name===p.name);
    check(tool && Object.keys(a).length===tool.inputSchema.required.length);
    let out;
    if (p.name==='read_pilot') {
      put('read',Date.now());
      out={text:sample};
    } else {
      check(get('read') && fields.every(k=>typeof a[k]==='string' && a[k].trim() && a[k].length<=(k==='title'?120:1000)));
      out=get('result') || await submit(pool,a);
      put('result',out);
    }
    return {content:[{type:'text',text:JSON.stringify(out)}]};
  }
  return {handle,send,status:()=>({subscribed:active(),sentAt:get('event')?.timestamp,http:get('http'),readAt:get('read'),result:get('result')})};
}
module.exports={create,sample,fields,callback};
