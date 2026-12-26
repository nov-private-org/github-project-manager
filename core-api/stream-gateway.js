'use strict';

// A2 is independent of video and the local CLI. Reuse the existing configured free
// gateway and its budget, not the video writer's unlimited mode or routing groups.
const {gatewayModels} = require('../daily-drafts');
const FREE_API_BASES = Object.freeze({
  modelscope: 'https://api-inference.modelscope.cn/v1',
  zhipu: 'https://open.bigmodel.cn/api/paas/v4',
  qianfan: 'https://qianfan.baidubce.com/v2',
  siliconflow: 'https://api.siliconflow.cn/v1',
});
const positiveLimit = n => Number.isSafeInteger(n) && n > 0;
const explicitModel = m => typeof m === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,120}$/.test(m) &&
  !/^(?:default|auto|router|group|all|best)$/i.test(m);
const allowed = (config, model) => config?.free === true &&
  Array.isArray(config.freeModels) && config.freeModels.includes(model);

function retryAfterMs(value, now) {
  const raw = String(value ?? '').trim();
  if (/^\d+(?:\.\d+)?$/.test(raw)) {
    const delay = Number(raw) * 1000;
    if (Number.isFinite(delay) && Number.isSafeInteger(Math.ceil(now + delay)))
      return Math.max(1000, Math.ceil(delay));
  }
  const date = Date.parse(raw);
  return Number.isFinite(date) && date > now ? Math.max(1000, date - now) : 60000;
}

// Pure reservation used by the existing persisted usage.json wrapper; no in-memory
// extra quota and no reset on damaged records. The caller commits the returned state
// synchronously before any network call.
function reserveCounters(data, day, limits, counters) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const current = data[day] === undefined ? {} : data[day];
  if (!current || typeof current !== 'object' || Array.isArray(current)) return null;
  const used = {...current};
  for (const id of new Set([...Object.keys(limits), ...counters])) {
    if (used[id] !== undefined && (!Number.isSafeInteger(used[id]) || used[id] < 0)) return null;
  }
  for (const [id,limit] of Object.entries(limits))
    if (!positiveLimit(limit) || (used[id] || 0) >= limit) return null;
  for (const id of new Set(counters)) {
    if ((used[id] || 0) >= Number.MAX_SAFE_INTEGER) return null;
    used[id] = (used[id] || 0) + 1;
  }
  return {[day]:used};
}
// A2, video and the daily writer use the same physical endpoint. A 429
// applies to that endpoint, regardless of feature or model alias.
function endpointId(id) { return id === 'workbuddy-ai' ? 'magpie' : id; }
function createCooldownGate({read=()=>({}),write=()=>{},now=Date.now}={}) {
  const memory = new Map();
  function checkedStored(id) {
    const stored=read();
    if (!stored || typeof stored !== 'object' || Array.isArray(stored) ||
        (stored[id] !== undefined && (!Number.isSafeInteger(stored[id]) || stored[id] < 0)))
      throw unavailable([id+'：冷却状态损坏，暂不发起请求']);
    return stored;
  }
  return {
    activeUntil(route) {
      const id=endpointId(route), stored=checkedStored(id);
      const at=Math.max(stored[id]||0,memory.get(id)||0);
      return at>now()?at:null;
    },
    mark429(route, header) {
      const id=endpointId(route), stored=checkedStored(id), t=now();
      const at=Math.max(stored[id]||0,memory.get(id)||0,t+retryAfterMs(header,t));
      memory.set(id,at);
      // Read and merge on every mark, never overwrite other concurrent endpoints
      // with a snapshot taken before awaiting a model response.
      write({...stored,[id]:at});
      return at;
    },
  };
}
function unavailable(reasons, retryAt = null) {
  const e = Object.assign(new Error('自动蒸馏模型暂不可用：' + (reasons.join('；') || '未配置明确免费模型和正数调用额度')), {
    status: 503, appCode: 'STREAM_GATEWAY_UNAVAILABLE',
  });
  if (retryAt) e.retryAt = retryAt;
  return e;
}

function routesFor(config, gateway, resolveDoubao = () => null) {
  const {writer, streamDistill, providers = []} = config || {};
  // Optional independent cap narrows the existing authorization. Missing override is
  // compatible with the already enabled writer; explicit 0/invalid configuration fails closed.
  if (streamDistill != null && (streamDistill.free !== true || !positiveLimit(streamDistill.dailyLimit) ||
    (streamDistill.freeModels !== undefined && !Array.isArray(streamDistill.freeModels)))) return [];
  const permits = model => !streamDistill?.freeModels || streamDistill.freeModels.includes(model);
  const streamLimit = streamDistill?.dailyLimit;
  const routes = [];
  if (positiveLimit(writer?.dailyLimit)) {
    for (const model of gatewayModels) {
      if (allowed(writer, model) && permits(model)) routes.push({
        id: 'magpie', provider: gateway, model,
        budgetId: 'daily-magpie', budget: writer.dailyLimit, streamLimit,
        options: model === gatewayModels[0] ? {reasoningEffort: 'none'} : {},
      });
    }
  }
  // Preserve previously configured free API providers as separate fallback routes.
  // No implicit dailyLimit, local CLI, arbitrary endpoint, routing-group or paid model.
  const preferred = process.env.GPM_GROUP_MODEL || 'deepseek-ai/DeepSeek-V4.1-Flash-1017';
  const safeProviders = providers.filter(p => p?.enabled === true && p.apiKey && p.free === true &&
    positiveLimit(p.dailyLimit) && FREE_API_BASES[p.id] === String(p.baseUrl || '').replace(/\/+$/, '') &&
    !p.cli && Array.isArray(p.freeModels) && Array.isArray(p.models));
  safeProviders.sort((a,b) => (a.id === 'modelscope' ? -1 : 0) - (b.id === 'modelscope' ? -1 : 0));
  for (const p of safeProviders) {
    const candidates = [p.id === 'modelscope' ? preferred : null, p.defaultModel, ...p.freeModels];
    const model = candidates.find(m => explicitModel(m) && allowed(p,m) && p.models.includes(m) && permits(m));
    if (model) routes.push({id: p.id, provider: {baseUrl:p.baseUrl,apiKey:p.apiKey}, model, budgetId: p.id, budget: p.dailyLimit,
      streamLimit, options: {noThinking: true, modelscope: p.id === 'modelscope'}});
  }
  // The pre-existing auto-probed CLI's implicit 9999 limit is NOT authorization.
  // It can be enabled only by an explicitly stored free model/positive limit.
  const doubao = streamDistill?.doubao || providers.find(p => p?.id === 'cli-doubao' && p.cli === 'doubao');
  if (doubao?.enabled === true && doubao.free === true && positiveLimit(doubao.dailyLimit) &&
    Array.isArray(doubao.freeModels)) {
    const model = [doubao.defaultModel, ...doubao.freeModels].find(m => explicitModel(m) && allowed(doubao,m) && permits(m));
    if (model && resolveDoubao()) routes.push({id: 'cli-doubao', provider: {cli: 'doubao'}, model,
      budgetId: 'cli-doubao', budget: doubao.dailyLimit, streamLimit, options: {}});
  }
  return routes;
}

function createStreamChat({readConfig, gateway, reserve, chat, readQuota = () => ({}),
  readCooldowns = () => ({}), saveCooldowns = () => {}, resolveDoubao = () => null, now = Date.now,
  cooldown = createCooldownGate({read:readCooldowns,write:saveCooldowns,now}), readAPIQuota = async()=>false, readCLIQuota=async()=>false, prepareBinding=async()=>null, meterUsage=require('../video-usage').meter} = {}) {
  const reason = (id, msg) => id + '：' + msg;
  return async function streamChat(messages, opts = {}) {
    const config = readConfig() || {};
    const binding=await prepareBinding(messages,opts);
    try{
    if((opts.boundManual||opts.external429)&&!binding)throw unavailable(['文字蒸馏绑定已变化，请刷新']);
    const defaults=routesFor(config,gateway,resolveDoubao);
    // The approved bound members pin the endpoint/model list. Never silently
    // escape a bound group or use an alternate Magpie alias after its 429.
    const routes=binding?binding.models.map(model=>defaults.find(r=>r.id==='magpie'&&r.model===model)).filter(Boolean):defaults;
    const reasons = [];
    let earliestRetry = null;
    if (!routes.length) throw unavailable([reason('配置', '未授权免费模型或每日额度为0/缺失')]);
    for (const route of routes) {
      const {id, provider, model, budgetId, budget, streamLimit, options} = route;
      const expires = await cooldown.activeUntil(id);
      if (expires) {
        earliestRetry = earliestRetry === null ? expires : Math.min(earliestRetry,expires);
        reasons.push(reason(id, '限流冷却中'));
        continue;
      }
      let before;
      if(binding){
        before=await binding.before(model);
        if(!before){reasons.push(reason(id,'绑定模型免费资格已变化'));continue;}
      }else if (id === 'magpie') {
        let quota={};try{quota=await readQuota(config.writer)||{};}catch{}
        const balance = model===gatewayModels[0]?quota.tokens?.remaining:quota.credits?.remaining;
        if(!Number.isFinite(balance)||balance<=0){
          reasons.push(reason(id, balance===0?'当前免费额度已耗尽':'免费额度未核实'));continue;
        }
      } else if(id==='cli-doubao'){
        if(!await readCLIQuota(route)){reasons.push(reason(id,'免费CLI额度未核实'));continue;}
      } else if(!await readAPIQuota(route)){
        reasons.push(reason(id,'免费API额度未核实'));continue;
      }
      const limits = {[budgetId]: budget};
      if (positiveLimit(streamLimit)) limits['stream-organize'] = streamLimit;
      // Reserve in the same persisted UTC-day ledger as existing writer/API calls,
      // and additionally record per-route + aggregate A2 attempts. All attempts count.
      const counters=opts.boundManual?[budgetId,'distill-magpie',...(positiveLimit(streamLimit)?['stream-organize']:[])]:[budgetId,'stream-'+id,'stream-organize',...(binding?['distill-magpie']:[])];
      if (!await reserve(limits,counters,id)) {
        reasons.push(reason(id, '共享或独立调用额度已达上限')); continue;
      }
      let text,error,rateLimited=false,usage,reportedModel,after;
      const started=Date.now();
      const account=response=>{
        usage=meterUsage(response,model,started);
        if(typeof response?.model==='string'&&/^[a-z0-9._/-]{1,100}$/i.test(response.model))reportedModel=response.model;
      };
      try {
        text = await chat(provider, model, messages, {
          ...options, temperature: 0, maxTokens: opts.maxTokens, timeout: opts.timeout, ...(binding?{account}:{}),
        });
      }catch(e){error=e;}
      if(error){
        if (Number(error?.upstream || error?.status) === 429 || (id === 'cli-doubao' && /(?:HTTP|status(?: code)?)[ :]+429\b/i.test(String(error?.message || '')))) {
          rateLimited=true;
          const at = await cooldown.mark429(id,error.retryAfter);
          earliestRetry = earliestRetry === null ? at : Math.min(earliestRetry,at);
          binding?.limited(model,at);
          reasons.push(reason(id, 'HTTP 429，按 Retry-After 冷却'));
        } else reasons.push(reason(id, Number(error?.upstream) ? 'HTTP '+Number(error.upstream) :
          error?.name === 'TimeoutError' ? '请求超时' : '网关暂不可连接'));
      }
      if(binding){
        try{after=await binding.after(model,before,{rateLimited,usage,failed:!!error});}
        catch(e){if(earliestRetry)e.retryAt=earliestRetry;throw e;}
      }
      if(error){if(binding)break;continue;}
      if(typeof text !== 'string' || !text.trim() || (opts.acceptText && !opts.acceptText(text))){
        reasons.push(reason(id,'模型输出未通过结构校验'));continue;
      }
      if(opts.external429){
        const equivalent=reportedModel===model||model.startsWith('workbuddy-ai/')&&reportedModel===model.slice('workbuddy-ai/'.length);
        if(!equivalent||!Number.isFinite(usage?.total)||usage.total<=0||usage.credits!=null&&usage.credits!==0)
          throw unavailable(['单次接管缺少实际免费计量或返回模型与授权不一致，暂停且不重试']);
      }
      binding?.succeeded(model);
      return {text,provider:id,model,...(binding?{group:binding.group,usage,
        ...(binding.trial?{trial:true,before,after}:{}),...(reportedModel?{reportedModel}:{})}:{})};
    }
    throw unavailable([...new Set(reasons)], earliestRetry);
    }finally{binding?.close();}
  };
}

module.exports = {createStreamChat, routesFor, retryAfterMs, reserveCounters, createCooldownGate, endpointId};
