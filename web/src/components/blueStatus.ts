export type Turn={
  id:string;startedAt:number;updatedAt:number;completedAt:number|null;
  status:'running'|'completed'|'interrupted'|'unknown'|'failed';
  actions:number;steps:{at:number;message:string}[];result:string;
};
type Command={id:string;turnId:string;state:string;reason:string;outcome?:string;created:number;expires:number};
export type Run={
  questId:string;threadId:string;verificationTurn?:string;slot:number;slug:string;title:string;brief:string;
  status:Turn['status'];stalled?:boolean;total:number;turns:Turn[];
  tokens:{input:number;cached:number;output:number}|null;command:Command|null;
};
export type Limits={minutes:number;actions:number;reserve:number};
export type Board={
  heartbeat:string|null;online:boolean;desktop:string;now:number;limits:Limits;items:Run[];
  quota:{at:number;periods:{minutes:number;remaining:number;reset?:number}[]}|null;
};
export const endpoint='/api/v2/blue-runs';
export const lab='http://127.0.0.1:5186/#/';
export const states={running:'运行中',completed:'待验收',interrupted:'已中断',unknown:'待核实',failed:'失败'};
const reasons:Record<string,string>={manual:'手动停止',time:'到达时限',actions:'达到工具次数上限',quota:'触及额度保留线'};
const receipts:Record<string,string>={queued:'等待本机接收',sending:'正在核对会话',requested:'已点击停止，等待回执',expired:'未收到中断确认，指令已过期',confirmed:'Codex 已确认中断',finished:'本轮自行结束',failed:'停止未成功'};
export const faults:Record<string,string>={
  permission:'本机没有辅助功能权限',offline:'本机 Codex 未连接',hidden:'请在 Mac 上展开蓝海工作流列表',
  idle:'桌面端未显示运行状态',focus:'无法核对当前聊天标题',control:'未找到唯一的停止按钮',unavailable:'桌面控件不可用',
  timeout:'桌面端未及时响应',changed:'轮次或会话已变化',checking:'正在确认控制权限',
};
const format=new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
export function stamp(s?:number|null){return s?format.format(s*1000):'—';}
export function duration(s:number){
  const seconds=Math.max(0,Math.floor(s));
  return seconds<60?seconds+' 秒':Math.floor(seconds/60)+' 分 '+String(seconds%60).padStart(2,'0')+' 秒';
}
export function elapsed(t:Turn|undefined,now:number){return t?Math.max(0,(t.completedAt||now)-t.startedAt):0;}
export function latest(r:Run){return r.turns.at(-1);}
export function verifiedStop(r:Run){
  return r.status==='interrupted'&&!!r.verificationTurn&&r.verificationTurn===latest(r)?.id&&r.turns.some(t=>t.status==='completed');
}
export function pending(r:Run){
  return r.command?.turnId===latest(r)?.id&&['queued','sending','requested'].includes(r.command?.state||'');
}
export function status(r:Run,online=true){
  if(verifiedStop(r))return '验停通过';
  if(r.status==='running'){
    if(!online)return '需核对';
    if(pending(r))return '停止中';
    if(r.command?.turnId===latest(r)?.id&&['failed','expired'].includes(r.command?.state||''))return '未确认';
    if(r.stalled)return '久未更新';
  }
  return states[r.status];
}
export function receipt(c:Command){
  const problem=c.state==='failed'?faults[c.outcome||'']||'请在 Codex 中核对':'';
  return [reasons[c.reason],receipts[c.state],problem].filter(Boolean).join(' · ');
}
export function detail(r:Run){
  const t=latest(r);
  if(!t)return '暂未读到这条会话的执行记录';
  if(verifiedStop(r))return '网页验停已确认中断，前轮交付保留。'+(r.turns.filter(v=>v.status==='completed').at(-1)?.result||'');
  if(r.status==='interrupted')return '本轮已中断。'+(t.steps.at(-1)?.message||'上一轮交付仍可查看。');
  return (t.result||t.steps.at(-1)?.message||'已开始，尚未发出第一条进度说明').replace(/\s+/g,' ');
}
export function answer(r:Run,query:string,now:number,online:boolean){
  const t=latest(r);
  if(!t)return '本机暂未返回进度，稍后刷新或打开对应的 Codex 会话。';
  if(/耗|额度|成本|费用|[Tt]oken|用量|多久|时长/.test(query)){
    const tokens=r.tokens;
    return '本轮'+duration(elapsed(t,now))+'，工具调用 '+t.actions+' 次。'+(tokens?
      '会话累计输入 '+tokens.input.toLocaleString()+' 个 token，其中缓存 '+tokens.cached.toLocaleString()+' 个，输出 '+tokens.output.toLocaleString()+' 个。':'未读到 token 统计。')+'账户余量是共享值，不能据此推算单项费用。';
  }
  if(/怎么做|如何做|步骤|过程|方法|为什么|做法/.test(query)){
    const notes=t.steps.length?t.steps:r.turns.filter(x=>x.steps.length).at(-1)?.steps;
    return notes?.length?notes.slice(-4).map(s=>stamp(s.at).slice(-8)+'  '+s.message).join('\n\n'):'还没有公开的执行说明。';
  }
  if(/交付|结果|成果|验证|完成了什么/.test(query)){
    const done=r.turns.filter(v=>v.status==='completed'&&v.result).at(-1);
    return done?(done===t?'':'本轮尚未交付。最近一次交付\n\n')+done.result:'还没收到确认完成的交付说明。';
  }
  if(/卡|风险|问题|未完成|阻塞|困难/.test(query)){
    const clues=[...t.steps.map(s=>s.message),t.result].flatMap(s=>s.split(/[。\n]/)).filter(s=>/尚未|未覆盖|未接入|待确认|仍需|受阻|未实测|暂不支持|无法|待验证|未验证/.test(s));
    return [r.command?receipt(r.command):'',r.stalled?'超过两分钟没有进度更新。':'',clues.slice(-3).join('。\n')||'本轮公开说明中没有找到明确的待解决项，仍需人工验收。'].filter(Boolean).join('\n');
  }
  return '第 '+r.total+' 轮 · '+status(r,online)+' · '+duration(elapsed(t,now))+'\n\n'+detail(r);
}
