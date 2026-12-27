'use strict';
const {session}=require('./local-codex');
const history=require('./blue-history');
const relay=require('./blue-delivery');

function instruction(job,pair){
  return [
    '【GPM 派单 '+job.id+'】',
    '目标会话为 '+pair.title+'。只做下方这一项，完成或遇阻即停，简述结果与验证。',
    '蓝海已合入 GPM。该产品位于 ../github-project-manager/web/src/blue/apps/'+pair.slug+'。旧工作台仅存档。',
    '本次只授权该产品的本地工作，不启动其他会话，不动其他产品、仓库配置、部署、凭据或付费服务，不对外联系。发布与共享文件修改交由主会话处理。',
    '本轮要求',
    relay.safeText(job.text),
  ].join('\n');
}
async function readBudget(rpc){
  const {account}=await rpc.call('account/read',{refreshToken:false});
  if(account?.type!=='chatgpt')return null;
  const data=await rpc.call('account/rateLimits/read',{excludeResetCreditDetails:true});
  return history.quota(data.rateLimitsByLimitId?.codex||data.rateLimits,history.clock());
}
const open=()=>session(history.workspace,{experimentalApi:true});
const list=(rpc,threadId)=>rpc.call('thread/queue/list',{threadId,limit:80});

// The desktop owns the writer. Never resume/fork the thread, edit its transcript or type into the UI.
async function processOne({pair,job,item,limits,save,read,onQuota,closed,desktop},
  {connect=open,identify=history.resolveRecord,budget=readBudget,now=history.clock}={}){
  const threadId=pair.threadId;
  const received=item.turns.find(t=>t.deliveryId===job.id);
  if(received)return save(job,'received',{turnId:received.id});
  if(job.state==='waiting'&&job.expires<=now())return save(job,'expired');
  if(job.state==='waiting'&&(!relay.idle(item,job.after)||desktop!=='available'))return save(job,'blocked',{reason:'changed'});
  if(job.state==='offering'&&now()-job.created<10)return;
  if(job.state==='queued'&&job.expires>now())return;
  const rpc=connect();
  let committed=false;
  try{
    await rpc.init();
    await identify(rpc,pair);
    const q=await list(rpc,threadId);
    if(job.state!=='waiting'){
      // Recover after a relay restart without repeating a possibly delivered submission.
      const ours=q.data.find(s=>s.clientUserMessageId===job.id&&(!job.submission||job.submission===s.id));
      if(ours){
        if(job.state==='offering'&&job.expires>now())return save(job,'queued',{submission:ours.id});
        const answer=await rpc.call('thread/queue/delete',{threadId,queuedSubmissionId:ours.id});
        if(answer.deleted)return save(job,job.state==='withdrawing'?'withdrawn':'expired');
      }
      const latest=await read(pair);
      const t=latest.turns.find(t=>t.deliveryId===job.id);
      if(t)return save(job,'received',{turnId:t.id});
      if(now()>=job.expires+5)return save(job,'unknown',{reason:'unconfirmed'});
      return;
    }
    if(q.data.length)return save(job,'blocked',{reason:'busy'});
    const quota=await budget(rpc);
    if(quota)onQuota(quota);
    if(!relay.hasBudget(quota,limits.reserve,now()))return save(job,'blocked',{reason:quota?'quota':'account'});
    const prompt=instruction(job,pair);
    const {data}=await rpc.call('thread/turns/list',{threadId,sortDirection:'desc',limit:1,itemsView:'notLoaded'});
    if(data[0]?.id!==job.after||data[0].completedAt==null||!relay.idle(await read(pair),job.after))return save(job,'blocked',{reason:'changed'});
    if(closed()||job.expires<=now())return save(job,'expired');
    // Claim once. The plaintext is cleared in the same update that grants the lease.
    const lease=await save(job,'offering');
    if(!lease)return;
    committed=true;
    if(closed()||job.expires<=now())return save(lease,'expired');
    if(!relay.idle(await read(pair),job.after)||(await list(rpc,threadId)).data.length)return save(lease,'blocked',{reason:'changed'});
    const {queuedSubmission:ack}=await rpc.call('thread/queue/add',{
      threadId,clientUserMessageId:job.id,input:[{type:'text',text:prompt,text_elements:[]}]});
    if(!ack?.id||ack.clientUserMessageId!==job.id)return;
    await save(lease,'queued',{submission:ack.id});
    const after=await budget(rpc);
    if(after)onQuota(after);
  }catch{
    if(!committed&&job.state==='waiting')return save(job,'blocked',{reason:'unavailable'});
    // An interrupted write has unknown delivery status. Reconcile by ID, never replay.
  }finally{rpc.close();}
}
module.exports={processOne,instruction,readBudget};
