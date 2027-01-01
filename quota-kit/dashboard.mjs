// Project only safe summary fields. Never forward a settings response to clients.
const fmt=n=>Number.isFinite(n)?n.toLocaleString('zh-CN',{maximumFractionDigits:3}):'未知';
const time=t=>t?new Date(t).toLocaleString('zh-CN',{hour12:false}):'未知';
// Catalogue qualification, active binding, and audited observations are independent.
export function creditGuard(q,stale=false,now=Date.now()){
  const c=q?.credits;
  const valid=!stale&&q?.synced&&Number.isFinite(q.asOf)&&q.asOf<=now&&now-q.asOf<300000&&
    Number.isFinite(c?.remaining)&&Number.isFinite(c?.limit)&&c.limit>0&&c.remaining>=0&&c.remaining<=c.limit;
  if(!valid)return {state:'unknown',label:'共享积分读数待核；当前不能确认本地放行条件'};
  const reserve=c.limit/2, blocked=c.remaining<=reserve;
  return {state:blocked?'blocked':'open',reserve,label:blocked?
    '当前 '+fmt(c.remaining)+' / '+fmt(c.limit)+'，不高于 50% 保留线 '+fmt(reserve)+'；GPM 会在本地拦截，不发上游推理请求':
    '当前 '+fmt(c.remaining)+' / '+fmt(c.limit)+'，高于 50% 保留线 '+fmt(reserve)+'；仍须核对模型、账本、限流与 tokens'};
}
export function verifiedSuccess(r){
  return r?.kind==='magpie'&&r.status===200&&Number.isFinite(r.total)&&r.total>0&&Number.isFinite(r.credits)&&r.credits>=0;
}
export function receiptLabel(r){
  if(!r)return '未实测（当前应用最近 30 条无记录）';
  if(verifiedSuccess(r))return '已核成功 · '+fmt(r.total)+' tokens · '+fmt(r.credits)+' 积分';
  if(r.status===200)return 'HTTP 200 · 对账未核实，不代表成功或零扣点';
  return (r.status?'HTTP '+r.status:'请求失败')+(r.kind==='unverified'?' · 对账未核实':'');
}
export function modelStatus(context,model){
  const row=context?.catalog?.find(m=>m.id===model);
  const eligibility=row?.free===true?'free':row?.free===false?'not-free':'unknown';
  const policy=context?.policy;
  const binding=!context?.routeKnown?'unknown':policy?.id&&policy.members?.includes(model)?
    (policy.paused?'paused':policy.free===true?'bound':'unknown'):'unbound';
  const records=(context?.log||[]).filter(r=>r.model===model&&['magpie','unverified'].includes(r.kind)).sort((a,b)=>b.at-a.at);
  const latest=records[0], success=records.find(verifiedSuccess);
  const qualification=eligibility==='free'?'目录零价（模型费率 0，正常无需模型积分）':eligibility==='not-free'?'目录非免费 / 零价资格未核实，不进入免费线路':'目录资格待核';
  const bound=binding==='bound'?'已绑定 '+policy.id:binding==='paused'?'已绑定 '+policy.id+' · 已暂停':binding==='unbound'?'未绑定当前免费组':'绑定状态待核';
  const observation=context?.routeKnown?receiptLabel(latest)+(latest?' · '+time(latest.at):''):'当前应用实测记录待核';
  const prior=success&&latest!==success?'最近已核成功 '+time(success.at)+' · '+fmt(success.credits)+' 积分':!success&&latest?'未找到已核成功样本':'';
  return {eligibility,binding,qualification,bound,observation,prior,coolUntil:context?.cool?.[model]};
}
export function modelRows(q,context){
  const rows=[...(q?.models||[])];
  for(const model of context?.policy?.members||[]){
    if(typeof model==='string'&&!rows.some(m=>m.model===model))rows.push({model});
  }
  return rows;
}
// Match the existing one-shot free-text route: 4096 output + serialized prompt "1",
// plus the stricter general 6000-token buffer in pool-budget.gate.
const probeNeed=4096+JSON.stringify([{role:'user',content:'1'}]).length;
export function modelProbeGuard(m){
  if(!m||m.missing!==0)return {state:'unknown',label:'模型 token 读数待核'};
  if(m.limit===null)return {state:'not-limited',label:'此模型未记录 token 窗口上限，不能据此估算余额'};
  if(!Number.isFinite(m?.limit)||m.limit<=0||!Number.isFinite(m.remaining)||m.remaining<0||m.remaining>m.limit||m.missing!==0)
    return {state:'unknown',label:'模型 token 读数待核'};
  const headroom=m.remaining-m.limit/2;
  const blocked=m.remaining<=0||m.remaining<6000||headroom<=0||headroom<6000||headroom<=probeNeed;
  return {state:blocked?'blocked':'open',headroom,need:probeNeed,label:blocked?
    '本机短测保留线保护：token 安全余量 '+fmt(headroom)+'，不能满足 4096 最大输出（另有输入）及 6000 通用缓冲；本地拦截，不发上游请求':
    '仅 token 保留线允许尝试（最大输出 4096 + 输入；仍需核实其余门禁，不代表实测成功）'};
}
export function quotaDisplayBlocked(status,guard,meter,now=Date.now()){
  if(status.eligibility!=='free')return status.eligibility==='not-free'?'非免费 / 未核实':'资格待核';
  if(status.binding!=='bound')return status.binding==='paused'?'已暂停':status.binding==='unbound'?'未绑定':'绑定待核';
  if(guard.state!=='open')return guard.state==='blocked'?'本地保护中':'额度待核';
  if(Math.max(meter?.until||0,status.coolUntil||0)>now)return '限流冷却中';
  const token=modelProbeGuard(meter).state;
  if(token==='blocked')return 'Token 本地保护中';
  if(token==='unknown')return 'Token 读数待核';
  if(token==='not-limited')return 'Token 上限未知';
  return null;
}
export function summary({quota:q,trends:t,used,modelContext:context,stale=false,now=Date.now()}){
  const guard=creditGuard(q,stale,now);
  const c=q?.credits;
  const items=[{group:'workbuddy',title:'账号积分',name:'WorkBuddy AI · 积分',
    metric:guard.state==='unknown'?(Number.isFinite(c?.remaining)&&Number.isFinite(c?.limit)?fmt(c.remaining)+' / '+fmt(c.limit)+' 点 · 仅历史余额':'余额待核'):undefined,
    remaining:guard.state==='unknown'?null:c?.remaining,limit:guard.state==='unknown'?null:c?.limit,
    detail:'账号共享积分 ≠ 免费模型费率（目录零价不等于实际回执）\n'+guard.label+'\n本地 50% 保留线是预防保护，不是模型计费规则\n更新 '+time(q?.asOf)},
    {group:'gpm',name:'GPM · 今日共享请求',remaining:null,limit:null,metric:fmt(used)+' 次',
      detail:'按 UTC 日统计，不设每日次数上限。免费模型的 tokens 和积分各保留 50%，任一不足即暂停。'}];
  for(const m of modelRows(q,context)){
    if(m.model.endsWith('/hy4.1-flash'))continue;
    const status=modelStatus(context,m.model), blocked=quotaDisplayBlocked(status,guard,m,now);
    const ok=!blocked&&q?.synced&&!m.missing&&Number.isFinite(m.limit)&&Number.isFinite(m.remaining);
    const id=m.model.split('/').pop();
    const title=({'deepseek-v4.1-flash':'DeepSeek V4.1 Flash','kimi-k3.2-flash':'Kimi K3.2 Flash'})[id]||id;
    items.push({group:'workbuddy',title,name:'WorkBuddy · '+id,estimate:true,
      metric:blocked||undefined,remaining:ok?m.remaining:null,limit:ok?m.limit:null,
      detail:[status.qualification,status.bound+' · 共享窗口成功/请求 '+fmt(m.ok)+' / '+fmt(m.calls),[status.observation,status.prior].filter(Boolean).join('；'),
        ok?'估余 '+fmt(m.remaining)+' / '+fmt(m.limit)+' tokens · '+m.hours+' 小时窗口 · 重置 '+time(m.resetsAt):
        blocked==='Token 本地保护中'?modelProbeGuard(m).label:blocked?'历史窗口不代表可用额度':'记录不完整，暂停估算'].filter(Boolean).join('\n')});
  }
  function history(group,title,name,r,unit,aggregate=false){
    const ok=t?.synced&&r&&!r.partial&&!r.missing;
    const estimate=ok&&r.samples>0&&!r.unconfirmed&&!aggregate;
    const detail=[];
    if(!ok)detail.push('记录不完整或未同步，暂停估算');
    if(r){
      detail.push('近 '+r.hours+' 小时已用 '+fmt(r.used)+' '+unit);
      if(estimate){
        detail.push('估余 '+fmt(r.remaining)+' / '+fmt(r.reference)+' '+unit+
          ' · '+r.samples+' 个限流样本'+(r.samples<3?'，低置信度':''));
        detail.push('保留一半后约可用 '+fmt(r.safe)+' '+unit);
        if(r.heavyMinutes!=null)detail.push('按上次限流前负载，约 '+fmt(r.heavyMinutes)+' 分钟到保留线');
      }else if(aggregate)detail.push('未标注模型，不与其他明细相加');
      else if(r.peak&&!r.samples)detail.push('历史峰值 '+fmt(r.peak)+'，距峰值 '+fmt(r.remaining)+'，不代表余额');
      else if(!r.attempts)detail.push('暂无成功样本');
      if(r.last429)detail.push('最近限流 '+time(r.last429));
      if(r.expected)detail.push((r.explicit?'服务端重置 ':'预计恢复 ')+time(r.expected));
      else if(r.recovered)detail.push('限流后首次成功 '+time(r.recovered));
      else if(r.reset)detail.push('上次重置 '+time(r.reset));
      else if(!r.samples)detail.push('恢复时间未知');
    }
    const metric=!estimate&&ok&&Number.isFinite(r.used)?fmt(r.used)+' '+unit:undefined;
    items.push({group,title,name,metric,remaining:estimate?r.remaining:null,limit:estimate?r.reference:null,estimate:true,detail:detail.join('\n')});
  }
  history('workbuddy','混元 HY4.1 Flash','WorkBuddy · HY4.1 Flash',t?.hy,'tokens');
  const hy=items.at(-1), hyStatus=modelStatus(context,'workbuddy-ai/hy4.1-flash');
  const hyMeter=q?.models?.find(m=>m.model==='workbuddy-ai/hy4.1-flash');
  const hyBlocked=quotaDisplayBlocked(hyStatus,guard,hyMeter,now);
  hy.detail=[hyStatus.qualification,hyStatus.bound+' · 共享窗口成功/请求 '+fmt(hyMeter?.ok)+' / '+fmt(hyMeter?.calls),[hyStatus.observation,hyStatus.prior].filter(Boolean).join('；'),
    hyBlocked==='Token 本地保护中'?modelProbeGuard(hyMeter).label:hyBlocked?'历史窗口不代表可用额度 · '+hy.detail:hy.detail].filter(Boolean).join('\n');
  if(hyBlocked){hy.metric=hyBlocked;hy.remaining=null;hy.limit=null;}
  const receipt=t?.receipt;
  items.push({group:'doubao',title:'豆包 AI · 个人账号',name:'豆包 AI · 个人账号',remaining:null,limit:null,
    metric:receipt?fmt(receipt.after)+' 点 · 快照':undefined,
    detail:receipt?'官方账单快照 · '+time(receipt.at)+'\n签到赠额 '+fmt(receipt.before)+' → '+fmt(receipt.after)+' 点（非实时）\nDeepSeek V4.1 Flash · '+(receipt.free?'本单免费':'按量扣点')+' · 账单列示 '+fmt(receipt.listed):'暂无已核实的账号余额'});
  history('doubao','原生 CLI · 所有模型','豆包原生 CLI · 所有模型',t?.native,'个任务',true);
  if(t?.sessions&&t.synced){
    items.at(-1).detail+='\n最近 24 小时有记录的会话 '+fmt(t.sessions.recent)+' 个（不计入任务）';
    if(t.sessions.latest>(t.native?.latest||0)+60000)items.at(-1).detail+='\n会话更新晚于任务日志，统计可能遗漏';
  }
  history('doubao','DeepSeek V4.1 Flash · Mira','豆包 CLI · DeepSeek V4.1 Flash · Mira',t?.mira,'个任务');
  history('doubao','DeepSeek V4.1 Flash · GPM','豆包 CLI · DeepSeek V4.1 Flash · GPM',t?.cli,'个任务');
  const cli=items.at(-1);
  cli.detail=(context?.installed===false?'当前服务器未安装，不能测试本机 CLI':context?.installed===true?'当前服务器已安装'+(context.doubao?' · 已启用':' · 未启用'):'当前服务器安装状态待核')+'\n'+cli.detail;
  if(context?.installed!==true||!context.doubao){cli.remaining=null;cli.limit=null;cli.metric=context?.installed===false?'未安装':context?.installed===true?'未启用':'状态待核';}
  return items;
}

// Provider selection is a view filter, never a routing change.
export function channelItems(data,group){
  return summary(data).filter(item=>item.group===group);
}
