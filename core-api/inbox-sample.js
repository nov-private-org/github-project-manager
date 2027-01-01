'use strict';
const processing=require('./inbox-processing');
const id='gpm-inbox-sample-v1';
const sample='周末把分散的阅读清单按主题归类，合并重复文章，保留原始链接。';
const prompt='将以下灵感整理为一条中文待审任务，不执行。只输出 JSON 对象，字段 title、instruction、deliverable_desc、acceptance 均为简短非空字符串，每项不超过30字。灵感：'+sample;
async function run(pool,service,chat){
  // Claim only at the last gate before dispatch. No user-supplied text or automatic retries.
  const requestId=require('node:crypto').randomUUID();
  let receipt,claimed=false;
  const beforeSend=async()=>{
    const r=await pool.query(`INSERT INTO inspirations(id,external_key,title,detail,triage_status)
      VALUES($1,$1,'脱敏试跑 · 阅读清单',$2,'collected') ON CONFLICT DO NOTHING RETURNING id`,[id,sample]);
    if(!r.rows.length)throw Object.assign(Error('试跑已领取，不重复发送'),{status:409});
    claimed=true;
  };
  let reply,task;
  try{
    reply=await chat([{role:'user',content:prompt}],{external429:true,freeOnly:true,probeGroup:'free-only',
      inboxRequest:requestId,purpose:'sample',auditFree:true,maxTokens:384,temperature:0,beforeSend,inboxReceipt:r=>{receipt=r;}});
    if(!claimed||!receipt?.verified||reply.usage?.credits!==0)throw Error('未通过单笔对账');
    const data=JSON.parse(reply.text.trim().replace(/^```(?:json)?\s*|\s*```$/gi,''));
    const fields=['title','instruction','deliverable_desc','acceptance'];
    if(!fields.every(k=>typeof data[k]==='string'&&data[k].trim()&&data[k].length<=180))throw Error('草稿格式未通过');
    const draft=Object.fromEntries(fields.map(k=>[k,data[k].trim()]));
    draft.title='[脱敏试跑] '+draft.title;
    const r=await service.triage({inspiration_id:id,action:'create_quests',idempotency_key:id,
      quests:[{...draft,quest_type:'side',project:'创业雷达',require_human_review:true,deliverable_type:'doc'}]},
      'system:inbox-sample',true);
    task=r.results[0].quests[0];
    if(task.status!=='pending_approval'||!task.require_human_review)throw Error('待审状态未确认');
    return {id,status:task.status,title:task.title,model:reply.model,usage:reply.usage,before:reply.before,after:reply.after};
  }finally{
    if(claimed)await processing.record(pool,[id],'脱敏试跑',reply||receipt,
      task?.status==='pending_approval'?'待审核':receipt?.verified?'制单未完成':'对账未确认',requestId);
  }
}
module.exports={run,id};
