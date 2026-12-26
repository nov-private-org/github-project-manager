'use strict';

// Wrap a single free-model text request. Never forward provider headers or credentials.
async function distill(primary, prompt, {token=process.env.GPM_TOKEN, send=fetch, maxTokens=2048}={}) {
  let response;
  try {
    response=await primary(prompt);
    if(response?.status!==429)return response;
  } catch(e) {
    if((e?.status??e?.response?.status)!==429)throw e;
  }
  if(!token)throw Error('主模型 429，未设置 GPM_TOKEN');
  const r=await send('https://gpm.quads.ltd/api/v2/modules/distill/fallback',{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(220000),
    headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
    body:JSON.stringify({status:429,prompt,maxTokens})
  });
  if(!r.ok)throw Error('主模型 429，GPM 接管失败 HTTP '+r.status);
  const result=await r.json();
  const sameModel=typeof result.model==='string'&&(result.reportedModel===result.model||
    result.model.startsWith('workbuddy-ai/')&&result.reportedModel===result.model.slice('workbuddy-ai/'.length));
  if(!result.text||!result.group||!sameModel||!Number.isFinite(result.usage?.total)||result.usage.total<=0||
      result.usage.credits!=null&&result.usage.credits!==0)
    throw Error('GPM 未返回已核实际免费计量及匹配模型的蒸馏回执，暂停且不重试');
  return result;
}
module.exports={distill};
