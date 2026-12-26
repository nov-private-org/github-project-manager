// Project only safe summary fields. Never forward a settings response to clients.
const fmt=n=>Number.isFinite(n)?n.toLocaleString('zh-CN',{maximumFractionDigits:3}):'未知';
const time=t=>t?new Date(t).toLocaleString('zh-CN',{hour12:false}):'未知';
export function summary({quota:q,trends:t,limit,used,privateStoreBlocked}){
  const c=q?.credits;
  const items=[{group:'workbuddy',title:'账号积分',name:'WorkBuddy AI · 积分',remaining:c?.remaining,limit:c?.limit,
    detail:'剩 '+fmt(c?.remaining)+' / '+fmt(c?.limit)+' 积分\n更新 '+time(q?.asOf)},
    {group:'gpm',name:'GPM · 今日共享请求',remaining:privateStoreBlocked?null:limit-used,limit,
      detail:'已用 '+fmt(used)+' / '+fmt(limit)+' 次 · UTC 日界'+(privateStoreBlocked?'\n线路暂停，旧额度未核实':'')}];
  for(const m of q?.models||[]){
    if(m.model.endsWith('/hy4.1-flash'))continue;
    const ok=q.synced&&!m.missing;
    const id=m.model.split('/').pop();
    const title=({'deepseek-v4.1-flash':'DeepSeek V4.1 Flash','kimi-k3.2-flash':'Kimi K3.2 Flash'})[id]||id;
    items.push({group:'workbuddy',title,name:'WorkBuddy · '+id,estimate:true,
      remaining:ok?m.remaining:null,limit:m.limit,
      detail:ok?'估余 '+fmt(m.remaining)+' / '+fmt(m.limit)+' tokens\n'+m.hours+' 小时窗口 · 重置 '+time(m.resetsAt):'记录不完整，暂停估算'});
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
  history('doubao','DeepSeek V4.1 Flash · GPM','豆包 CLI · DeepSeek V4.1 Flash · GPM',
    privateStoreBlocked&&t?.cli?{...t.cli,partial:true,remaining:null,safe:null,expected:null,heavyMinutes:null}:t?.cli,'个任务');
  return items;
}

// Provider selection is a view filter, never a routing change.
export function channelItems(data,group){
  return summary(data).filter(item=>item.group===group);
}
