'use strict';
const {randomUUID}=require('node:crypto');
const fs=require('node:fs');
const path=require('node:path');
const history=require('./blue-history');
const board=require('./blue-board');
const {session}=require('./local-codex');
const {desktop,interrupt}=require('./desktop-stop');
const {clock}=history;
const relay=require('./blue-delivery');
const {processOne}=require('./blue-queue');

async function balance(){
  const rpc=session(history.workspace);
  try{
    await rpc.init();
    const data=await rpc.call('account/rateLimits/read',{excludeResetCreditDetails:true});
    return history.quota(data.rateLimitsByLimitId?.codex||data.rateLimits,clock());
  }finally{rpc.close();}
}
function start(pool,logger=console){
  let pairs;
  try{pairs=history.registration();}catch{logger.warn('蓝海配对文件不可用');return;}
  if(!pairs.length)return;
  const handled=path.join(history.home,'handled.json');
  let seen={};
  try{seen=JSON.parse(fs.readFileSync(handled,'utf8'));}catch{}
  let readers=new Map(),items=[],limits=board.defaults,commands={},localNotes={};
  let desktopState='checking',quota=null,lastBalance=0,opening=false,refreshing=false;
  let lastOpen=0,lastSync=0,lastProbe=0,closed=false,busy=false,syncing=false,scanning=false;
  let previous='',checked=0,deliveries={},draining=false;
  const pendingJobs=()=>Object.values(deliveries).some(job=>relay.pending.has(job.state));
  function acceptQuota(q){if(q&&(!quota||q.at>=quota.at))quota=q;}
  function measure(){
    if(refreshing)return;
    refreshing=true;lastBalance=clock();
    balance().then(q=>{if(q&&(!quota||q.at>=quota.at))quota=q;}).catch(()=>{}).finally(()=>{refreshing=false;});
  }
  async function open(){
    if(opening)return;
    opening=true;lastOpen=clock();
    try{
      const fresh=await history.openReaders(pairs);
      if(!closed)readers=fresh;
    }catch{logger.warn('蓝海配对只读会话不可用');}
    finally{opening=false;}
  }
  function probe(){
    lastProbe=clock();
    desktop('probe').then(state=>{desktopState=state;});
  }
  async function read(pair){
    const get=readers.get(pair.threadId);
    const state=get?await get().catch(()=>null):null;
    if(!state)return {...pair,status:'unknown',turns:[],total:0,tokens:null};
    if(state.quota&&(!quota||state.quota.at>quota.at))quota=state.quota;
    const latest=state.turns.at(-1);
    const status=latest?.status||'unknown';
    return {...pair,turns:state.turns,total:state.total,tokens:state.tokens,status,
      stalled:status==='running'&&clock()-latest.updatedAt>120};
  }
  // Scanning and enforcing the last known limits are independent of the database tunnel.
  async function scan(){
    if(closed||scanning)return;
    scanning=true;
    try{
      if(!lastOpen)await open();
      else if(readers.size<pairs.length&&clock()-lastOpen>60)void open();
      items=await Promise.all(pairs.map(read));
      checked=clock();
      const active=items.some(i=>i.status==='running');
      if(!lastProbe||checked-lastProbe>(active?30:300))probe();
      if(!lastBalance||((active||pendingJobs())&&checked-Math.max(lastBalance,quota?.at||0)>60))measure();
      if(!busy)void dispatch();
      if(!lastSync||checked-lastSync>=(active||busy||pendingJobs()||Object.keys(localNotes).length?2:8))void sync();
    }finally{scanning=false;}
  }
  async function sync(){
    if(closed||syncing||!checked||clock()-checked>10)return;
    syncing=true;
    try{
      const data=JSON.stringify({items,desktop:desktopState,quota,dispatch:1});
      const result=await pool.query({
        text:'UPDATE blue_run_board SET heartbeat=now()'+(data===previous?'':',snapshot=$1::jsonb')+' WHERE id=1 RETURNING limits,commands,deliveries',
        values:data===previous?[]:[data],query_timeout:5000,
      });
      const row=result.rows[0];
      previous=data;lastSync=clock();
      limits=board.limitsOf(row.limits);commands=row.commands;deliveries=row.deliveries||{};
      if(!draining&&pendingJobs())void drain().catch(()=>logger.warn('蓝海派单状态待核对'));
      for(const [key,note] of Object.entries(localNotes)){
        if(commands[key]?.id===note.id&&commands[key].state===note.state){delete localNotes[key];continue;}
        const current=items.find(i=>i.questId===key)?.turns.at(-1)?.id;
        if(current!==note.turnId||note.expires+120<clock())delete localNotes[key];
        else await board.record(pool,key,note);
      }
      if(!busy)void dispatch();
    }catch{ /* Never advance the last successful sync on an outage. */ }
    finally{syncing=false;}
  }
  async function drain(){
    if(draining||closed)return;
    draining=true;
    try{
      for(const pair of pairs){
        if(closed)return;
        const key=pair.questId,job=deliveries[key],item=items.find(i=>i.questId===key);
        if(!item||!job||!relay.pending.has(job.state))continue;
        const save=async(before,state,details)=>{
          const after=await relay.transition(pool,key,before,state,details);
          if(after&&deliveries[key]?.id===before.id)deliveries[key]=after;
          return after;
        };
        await processOne({job,pair,item,limits,save,read,onQuota:acceptQuota,closed:()=>closed,desktop:desktopState});
      }
    }finally{draining=false;}
  }
  async function dispatch(){
    if(closed||busy||!checked)return;
    busy=true;
    try{
      for(const item of items){
        if(closed||item.status!=='running')continue;
        const t=item.turns.at(-1),key=item.questId;
        const pair=pairs.find(p=>p.questId===key);
        const queued=commands[key];
        const manual=queued?.state==='queued'&&queued.turnId===t.id&&queued.expires>clock();
        const automatic=board.guard(t,limits,quota,clock());
        if(!manual&&(!automatic||seen[key]===t.id||queued?.turnId===t.id))continue;
        const cmd=manual?queued:{id:randomUUID(),turnId:t.id,reason:automatic,created:clock(),expires:clock()+60};
        if(manual&&!await board.claim(pool,key,cmd).catch(()=>false))continue;
        if(manual)commands[key]={...cmd,state:'sending'};
        seen[key]=t.id;
        fs.writeFileSync(handled+'.new',JSON.stringify(seen),{mode:0o600});
        fs.renameSync(handled+'.new',handled);
        const live=async()=>{
          if(closed||cmd.expires<=clock())return false;
          const latest=(await read(pair)).turns.at(-1);
          return latest?.id===cmd.turnId&&latest.status==='running';
        };
        const outcome=await interrupt(pair,t.id,live).catch(()=>'unavailable');
        const note={...cmd,state:outcome==='requested'?'requested':'failed',outcome};
        localNotes[key]=note;
        void board.record(pool,key,note).catch(()=>{});
      }
    }catch{logger.warn('蓝海单次停止请求未能确认');}
    finally{busy=false;}
  }
  function tick(){void scan().catch(()=>logger.warn('蓝海进度读取失败'));}
  tick();
  const timer=setInterval(tick,2000);timer.unref();
  // A local browser need not round-trip through the database to refresh its live view.
  return {
    close(){closed=true;clearInterval(timer);},
    refresh(){void sync();},
    snapshot(){
      if(!checked||closed||!lastSync||clock()-lastSync>30)return null;
      const effective={...commands};
      for(const [id,note] of Object.entries(localNotes)){
        if(!effective[id]||effective[id].created<=note.created) effective[id]=note;
      }
      return board.response({heartbeat:new Date(checked*1000),limits,deliveries,commands:effective,snapshot:{items,desktop:desktopState,quota,dispatch:1}});
    },
  };
}
module.exports={start,balance};
