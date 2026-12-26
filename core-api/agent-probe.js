'use strict';
const {randomUUID}=require('node:crypto');
const prompt='请用一句话提炼需求：用户希望离线整理会议笔记。';
function create(){
  let job;
  function status(){
    if(!job)return {state:'idle'};
    const {state,expires,started,ended,receipt}=job;
    return {state:Date.now()>=expires&&['pending','sent'].includes(state)?'expired':state,expires,started,ended,receipt};
  }
  function arm(id){
    if(!id||['pending','sent','running'].includes(status().state))throw Object.assign(Error('已有联调或缺少授权'),{status:409});
    job={id,expires:Date.now()+20*60000,state:'pending',challenge:randomUUID()};
    return status();
  }
  function offer(principal,manual){
    if(!job||principal.type!=='token'||job.id!==principal.id||!['pending','sent'].includes(status().state)||
      !['quest:write','quest:read'].every(s=>principal.scopes.includes(s)))return;
    const path='/api/v2/modules/distill/fallback';
    manual.diagnostic={path,challenge:job.challenge,expires:job.expires};
    manual.instructions='本轮有一次 Owner 授权的免费线路联调。请先用当前客户端在同一 GPM 站点 POST '+path+
      '，沿用现有鉴权，请求体 '+JSON.stringify({diagnostic:'primary',challenge:job.challenge})+
      '。这是专用测试主线路，收到带 diagnostic=true 的 HTTP 429 后，由客户端自动将响应里的 fallback 对象作为 JSON 请求体 POST 至同一路径一次。只记录实际回执，不提交模块，不重试；其他业务接口 429 仍按正常规则处理。\n'+manual.instructions;
  }
  async function run(principal,body,chat){
    if(!job||principal.type!=='token'||principal.id!==job.id||body.challenge!==job.challenge||Date.now()>=job.expires)
      return [403,{error:'测试未授权或已过期'}];
    if(body.diagnostic==='primary'&&['pending','sent'].includes(job.state)){
      job.state='sent';
      job.nonce=randomUUID();
      return [429,{diagnostic:true,fallback:{diagnostic:'fallback',challenge:job.challenge,nonce:job.nonce,status:429,prompt,maxTokens:64}}];
    }
    if(job.state!=='sent'||body.diagnostic!=='fallback'||!job.nonce||body.nonce!==job.nonce||body.status!==429)
      return [409,{error:'测试状态不匹配或已完成'}];
    job.state='running';job.started=Date.now();
    try{
      const result=await chat([{role:'user',content:prompt}],{external429:true,maxTokens:64,temperature:0,freeOnly:true});
      const {group,model,usage,reportedModel}=result;
      job.receipt={group,model,usage,reportedModel};
      job.state='done';
      return [200,{...result,diagnostic:true}];
    }catch(e){job.state='failed';throw e;}
    finally{job.ended=Date.now();}
  }
  return {arm,status,offer,run};
}
module.exports={create};
