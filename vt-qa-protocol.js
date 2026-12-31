'use strict';

// Host-local VT question answering. No caller-selected model/provider or
// fallback is permitted. The WorkBuddy shared audit remains authoritative.
const protocol='vt-qa-v1', maxTokens=700, maxInputBytes=24000, maxBodyBytes=1024*1024, maxResponseBytes=256*1024;
const fail=(error,status=400,extra={})=>Object.assign(Error(error),{qaCode:error,status,...extra});
const capabilities=()=>({protocol,free_only:true,tools:false,max_tokens:maxTokens});
const validLimit=n=>Number.isSafeInteger(n)&&n>=1&&n<=maxTokens;
const wellFormed=s=>typeof s==='string'&&Buffer.from(s,'utf8').toString('utf8')===s;
// JSON.parse validates syntax but silently takes the last duplicate key.
// Scan only the already-valid JSON lexical stream; compare decoded property
// keys independently inside each object (including unicode-escaped aliases).
// This rejects ambiguous tool/choice/usage fields without changing JSON grammar.
function uniqueJson(bytes){
  const source=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
  const result=JSON.parse(source),scopes=[];
  for(let i=0;i<source.length;i++){
    const c=source[i];
    if(c==='{')scopes.push(new Set());
    else if(c==='[')scopes.push(null);
    else if(c==='}'||c===']')scopes.pop();
    else if(c==='"'){
      const start=i;
      while(++i<source.length){
        if(source[i]==='\\')i++;
        else if(source[i]==='"')break;
      }
      let j=i+1;
      while(j<source.length&&/[ \r\n\t]/.test(source[j]))j++;
      if(source[j]===':'){
        const key=JSON.parse(source.slice(start,i+1)),seen=scopes.at(-1);
        if(!seen||seen.has(key))throw Error('Ambiguous JSON');
        seen.add(key);
      }
    }
  }
  return result;
}
function parseRequest(bytes){
  if(bytes.length>maxBodyBytes)throw fail('INVALID_REQUEST',413);
  let d;
  try{d=uniqueJson(bytes);}
  catch{throw fail('INVALID_REQUEST');}
  if(!d||Array.isArray(d)||typeof d!=='object'||
     Object.keys(d).sort().join(',')!=='free_only,max_tokens,prompt,system'||
     d.free_only!==true||!validLimit(d.max_tokens)||
     !wellFormed(d.system)||!wellFormed(d.prompt)||!d.prompt.trim()||
     Buffer.byteLength(d.system)+Buffer.byteLength(d.prompt)>maxInputBytes)
    throw fail('INVALID_REQUEST');
  return d;
}
function checkOptions(messages,opts){
  if(opts.boundedQA!==true||opts.freeOnly!==true||opts.external429!==true||
     !validLimit(opts.maxTokens)||opts.probeGroup||opts.visionImages||
     !Array.isArray(messages)||messages.length!==2||
     messages.some((m,i)=>!m||Object.keys(m).sort().join(',')!=='content,role'||
       m.role!==['system','user'][i]||!wellFormed(m.content))||
     !messages[1].content.trim()||
     Buffer.byteLength(messages[0].content)+Buffer.byteLength(messages[1].content)>maxInputBytes)
    throw fail('INVALID_REQUEST');
}
function validateResponse(d,limit){
  const c=d?.choices?.[0],m=c?.message,u=d?.usage;
  if(!validLimit(limit)||!Array.isArray(d?.choices)||d.choices.length!==1||
     c.finish_reason!=='stop'||m?.role!=='assistant'||typeof m.content!=='string'||!m.content.trim()||
     !wellFormed(m.content)||m.tool_calls!=null||m.function_call!=null||
     !Number.isSafeInteger(u?.completion_tokens)||u.completion_tokens<1||u.completion_tokens>limit)
    throw fail('INVALID_RESPONSE',503);
  return m.content.trim();
}
async function readResponse(res){
  if(!res.body)throw fail('INVALID_RESPONSE',503);
  const reader=res.body.getReader(),chunks=[];let size=0;
  try{
    for(;;){
      const {done,value}=await reader.read();
      if(done)break;
      if((size+=value.byteLength)>maxResponseBytes)throw fail('INVALID_RESPONSE',503);
      chunks.push(Buffer.from(value));
    }
    return uniqueJson(Buffer.concat(chunks));
  }catch(e){
    await reader.cancel().catch(()=>{});
    if(e.qaCode)throw e;
    if(e.name==='TimeoutError'||e.name==='AbortError')throw e;
    throw fail('INVALID_RESPONSE',503);
  }finally{reader.releaseLock();}
}
async function chat(provider,model,messages,opts,send=fetch){
  checkOptions(messages,opts);
  if(provider?.baseUrl!=='http://127.0.0.1:3425/v1'||provider.apiKey!=='magpie'||provider.cli||
     !/^workbuddy-ai\/[a-z0-9._-]+$/i.test(model))throw fail('FREE_UNAVAILABLE',503);
  const signal=AbortSignal.any([opts.signal,AbortSignal.timeout(opts.timeout||90000)].filter(Boolean));
  signal.throwIfAborted();
  // Exactly one pinned text request with an explicit upstream output cap.
  // No tools, functions, user IDs, arbitrary options, or group routing.
  const body={model,messages,max_tokens:opts.maxTokens,temperature:0.2};
  if(opts.reasoningEffort==='none')body.reasoning_effort='none';
  opts.onDispatch?.();
  const res=await send(provider.baseUrl+'/chat/completions',{
    method:'POST',redirect:'error',signal,
    headers:{Authorization:'Bearer '+provider.apiKey,'Content-Type':'application/json'},
    body:JSON.stringify(body)
  });
  if(!res.ok){
    await res.body?.cancel().catch(()=>{});
    throw fail('UPSTREAM_FAILED',res.status===429?429:503,{upstream:res.status,retryAfter:res.headers.get('retry-after')});
  }
  const d=await readResponse(res);
  // Preserve the same receipt/accounting flow even when output is malformed.
  opts.account?.(d);
  return validateResponse(d,opts.maxTokens);
}
function verifiedResult(result,limit){
  if(result?.provider!=='magpie'||result.qaVerified!==true||
     !Number.isSafeInteger(result.usage?.output)||result.usage.output<1||result.usage.output>limit||
     result.usage?.credits!==0||typeof result.text!=='string'||!result.text.trim())
    throw fail('INVALID_RESPONSE',503);
  return {text:result.text,protocol,free:true,paid_fallback:false,tools:false,max_tokens:limit,dispatched:true,route:'workbuddy'};
}
module.exports={protocol,maxTokens,maxBodyBytes,capabilities,parseRequest,checkOptions,validateResponse,chat,verifiedResult,fail};
