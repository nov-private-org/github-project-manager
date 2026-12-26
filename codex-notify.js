// Forecasts come from public posts. Only verified account snapshots can confirm a refill.
const {createHash}=require('node:crypto');
const {execFile}=require('node:child_process');
const run=require('node:util').promisify(execFile);
const tracker='https://codex-reset.com.cn/en';
const board='https://gpm.quads.ltd/admin/models?view=quota';
const postURL=/^https:\/\/x\.com\/thsottiaux\/status\/(\d{16,21})$/;
const date=t=>new Date(t*1000).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const idFor=s=>createHash('sha256').update('codex:'+s).digest('hex').slice(0,32);

function bulletin(html){
  const section=html.match(/<section class="signal-bulletin"[^>]*data-signal-url="([^"]+)"([\s\S]*?)<\/section>/);
  if(!section||!postURL.test(section[1])||!section[2].includes('Codex reset expected'))return;
  const at=Date.parse(section[2].match(/signal-deadline[\s\S]*?<time datetime="([^"]+)"/)?.[1])/1000;
  const published=Date.parse(section[2].match(/signal-source[\s\S]*?<time datetime="([^"]+)"/)?.[1])/1000;
  if(Number.isFinite(at)&&Number.isFinite(published))return {url:section[1],at,published};
}
async function readBulletin(){
  const {stdout}=await run('curl',['-fsS','--max-time','12','--max-filesize','2000000',tracker],
    {timeout:15000,maxBuffer:2000000});
  return bulletin(stdout);
}
function isPreview(text){
  return /\b(?:resets?\s+(?:landing|lands|coming|will|tomorrow|scheduled|by|before|at|soon)|(?:will|going to|planning to)\s+reset|resetting\s+(?:limits|usage|tomorrow|codex))\b/i.test(text)
    && !/\b(?:button|maybe|cancelled|canceled|won't|not|no reset|banked)\b|\?/i.test(text);
}
function refill(old,q){
  if(!old||old.plan!==q.plan||q.at<=old.at)return false;
  const advanced=q.reset>old.reset+60;
  if(advanced&&q.at>=old.reset)return true;
  return q.used<old.used && (advanced||q.used===0&&Math.abs(q.reset-old.reset)<=5);
}
function valid(q,now){
  return q?.verified===true&&typeof q.plan==='string'&&Number.isFinite(q.used)&&q.used>=0&&q.used<=100&&
    Number.isInteger(q.at)&&q.at<=now+60&&q.at>=now-1800&&Number.isInteger(q.reset)&&q.reset>q.at;
}
const authors=new Set(['thsottiaux','poteto','Khazix0918','DarioAmodei','elonmusk']);
function updates(snapshot,state,now,enqueue){
  state.xSince??=now;
  const seen=state.xSent||{};
  for(const [key,expiry] of Object.entries(seen))if(expiry<=now)delete seen[key];
  for(const source of snapshot?.sources||[]){
    if(source.kind!=='X')continue;
    for(const p of source.rows||[]){
      const match=/^https:\/\/x\.com\/(\w+)\/status\/(\d{16,21})$/.exec(p.url);
      if(!match||!authors.has(match[1])||source.origin!=='https://x.com/'+match[1])continue;
      if(!Number.isInteger(p.at)||p.at<=state.xSince||p.at<=now-86400||p.at>now)continue;
      const key='post-'+match[2];
      if(seen[key]||!p.title)continue;
      const english=!/[一-鿿]/.test(p.title)&&/[a-z]{2}/i.test(p.title);
      if(english&&!p.zh&&now-p.at<180)continue;
      const body=p.zh||(english?'译文暂不可用 · ':'')+p.title;
      enqueue(key,source.name+' · X 新动态\n'+body+'\n'+p.url,p.at+86400);
    }
  }
  state.xSent=seen;
}
async function check({load,save,deliver,watch},snapshot,notice,now){
  const state=load()||{since:now,sent:[],pending:[]};
  const enqueue=(id,message,expires)=>{
    if(!state.xSent?.[id]&&!state.sent.includes(id)&&!state.pending.some(x=>x.id===id))
      state.pending.push({id,message,expires});
  };
  const before=JSON.stringify(state);
  const posts=snapshot?.sources?.find(s=>s.name==='Tibo')?.rows||[];
  const previews=posts.filter(p=>isPreview(p.title)).map(p=>({url:p.url,published:p.at,
    at:snapshot.signal?.url===p.url?snapshot.signal.at:null}));
  if(notice)previews.unshift(notice);
  for(const p of previews){
    const id=p.url?.match(postURL)?.[1];
    if(!id||!(p.published>=state.since&&p.published<=now+60&&p.published>=now-86400))continue;
    if(p.at&&p.at<=now)continue;
    const when=p.at?'预计最晚于北京时间 '+date(p.at)+' 重置。':'请查看原帖核对预计时间。';
    const zh=posts.find(row=>row.url===p.url)?.zh;
    enqueue('post-'+id,'Tibo 发布 Codex 额度重置预告\n'+(zh?zh+'\n':'')+when+'个人账号是否到账，稍后单独通知。\n'+p.url,p.at||p.published+86400);
  }
  if(watch)updates(snapshot,state,now,enqueue);
  const q=snapshot?.quota;
  if(valid(q,now)&&(!state.last||q.at>state.last.at)){
    if(refill(state.last,q)){
      const remaining=Number((100-q.used).toFixed(1));
      enqueue('reset-'+q.at,'Codex 周额度已重置\n北京时间 '+date(q.at)+' 核实，剩余 '+remaining+'%。\n下次常规重置 '+date(q.reset)+'（北京时间）\n'+board,now+86400);
    }
    state.last={at:q.at,plan:q.plan,used:q.used,reset:q.reset};
  }
  state.pending=state.pending.filter(p=>p.expires>now);
  if(!state.initialized||before!==JSON.stringify(state)){
    state.initialized=true;
    save(state);
  }
  for(const item of [...state.pending]){
    try{await deliver(item.message,idFor(item.id));}
    catch{console.warn('Codex 额度提醒未确认，将重试');continue;}
    if(watch&&item.id.startsWith('post-'))state.xSent[item.id]=now+86400;
    state.sent=[...state.sent,item.id].slice(-120);
    state.pending=state.pending.filter(p=>p.id!==item.id);
    save(state);
  }
}
function start(options){
  if(options.watch){
    let next=0;
    return options.watch.start({snapshot:options.snapshot,notify:async snapshot=>{
      const now=Math.floor(Date.now()/1000);
      let notice;
      if(now>=next){
        next=now+115;
        notice=await readBulletin().catch(()=>null);
      }
      await check(options,snapshot,notice,now);
    }});
  }
  let busy=false;
  async function tick(){
    if(busy)return;
    busy=true;
    try{
      const notice=await readBulletin().catch(()=>null);
      await check(options,options.snapshot(),notice,Math.floor(Date.now()/1000));
    }catch{console.warn('Codex 提醒检查失败，下一轮重试');}
    finally{busy=false;}
  }
  void tick();
  return setInterval(tick,120000).unref();
}
module.exports={check,start,bulletin,readBulletin,refill,isPreview};
