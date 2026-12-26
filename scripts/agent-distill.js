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
  if(!result.text||!result.model||!result.group)throw Error('GPM 未返回蒸馏回执');
  return result;
}
module.exports={distill};
