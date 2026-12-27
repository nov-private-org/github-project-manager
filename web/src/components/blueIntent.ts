// Only paired products are candidates. Keep user wording in the preview even when an alias matched.
type Target={slug:string;slot:number;title:string};
export type Draft={slug:string;text:string};
const aliases:Record<string,string[]>={
 jobs:['猎头','投递跟踪','职位去重','招聘岗位','岗位去重','找工作','招聘号','招聘雷达'],
 resume:['简历','履历','JD匹配','岗位匹配','求职信'],
 campaign:['推广归因','推广','广告投放','投放','获客成本','渠道归因'],
 transcript:['转写','转录','字幕','录音转文字','语音转文字','声声'],
 vote:['投票','选品','意向票'],prompt:['提词','口播滚动','台词滚动'],
 flashcards:['闪卡','单词卡','复习卡','讲义出题','知识卡','间隔复习'],
 privacy:['脱敏','聊天归档','隐私','聊天记录'],
 speech:['口语练习','表达训练','口语训练','面试练习','口述练习','表达练习','面试录音'],
 compare:['作品比较','播放量','点赞排行','作品排行','热门作品','视频对比'],
 minutes:['会议纪要','纪要','文档','会议记录','行动项'],
 budget:['额度','任务预算','预算监控','停止条件','用量监控','token预算'],
 greeting:['贺卡','祝福卡'],inbox:['灵感','收件箱','任务拆分'],
 breakeven:['副业','盈亏','保本','回本'],
 quiz:['默契','情侣问答','双人问答','情侣测评'],valuation:['项目估算','估值','收入天花板','收入上限'],
 choice:['职业选择','工作邀约','机会成本','offer对比','offer比较','选择账本'],
 portfolio:['作品集','项目展示','作品工坊','案例集'],live:['直播','直播间','场次复盘'],
};
const join=/^(?:(?:请|让|跟|把|给|帮|安排|分别|发给|派给|还有|以及|和|与|同|再|产品|会话|号|第|个|组|和给|那边|这边)|[\s@:、&+\/])*$/;
function references(text:string,items:Target[]){
 const candidates:{from:number;to:number;rank:number;slug:string}[]=[];
 for(const r of items){
   const name=r.title.split(' · ')[0].replace(/^\d+\s*/,'');
   for(const [index,word] of [name,r.slug,...(aliases[r.slug]||[])].entries()){
     if(!word)continue;
     const lower=word.toLowerCase();
     for(let from=text.indexOf(lower);from>=0;from=text.indexOf(lower,from+word.length)){
       const to=from+word.length;
       if(/^[a-z]+$/.test(lower)&&(/[a-z0-9_]/.test(text[from-1]||'')||/[a-z0-9_]/.test(text[to]||'')))continue;
       candidates.push({from,to,rank:index<2?2:1,slug:r.slug});
     }
   }
 }
 for(const match of text.matchAll(/(?:^|[\s#@、/＋+&和与给让第派至及把向到])(?:第)?(0?[1-9]|1\d|20)(?=号|组|[、:)）]|\.(?!\d)|\s(?!\s*[元月天行个单万%])|和|与|都|一起|加|做|改|查|跟|及|请|$)/g)){
   const r=items.find(i=>i.slot===Number(match[1]));
   if(!r)continue;
   const from=match.index!+match[0].indexOf(match[1]);
   if(from>0&&!join.test(text.slice(0,from).replace(/\d+/g,''))&&!/[#@第]/.test(text[from-1]))continue;
   candidates.push({from,to:from+match[1].length,rank:3,slug:r.slug});
 }
 const hits:typeof candidates=[];
 for(const hit of candidates.sort((a,b)=>b.rank-a.rank||(b.to-b.from)-(a.to-a.from))){
   if(!hits.some(h=>h.from<hit.to&&hit.from<h.to))hits.push(hit);
 }
 hits.sort((a,b)=>a.from-b.from);
 const first=hits.find(h=>h.rank>=2&&/^(请|帮|先|我|让|给|把|在|将|麻烦|再|然后|优化|修改|完善|改进|修复|检查|新增|为|安排|一下|的|这个|[\s#@])*$/u.test(text.slice(0,h.from)))||hits[0];
 if(!first)return [];
 const group=[first];let end=first.to;
 for(const hit of hits){
   if(hit.from<end)continue;
   if(!join.test(text.slice(end,hit.from)))break;
   group.push(hit);end=hit.to;
 }
 return group;
}
function maskQuotes(s:string){
 return s.replace(/“[^”]*”|「[^」]*」|『[^』]*』|"[^"]*"|《[^》]*》|\([^)]*\)/g,x=>'＿'.repeat(x.length));
}
function parts(raw:string,items:Target[]){
 let text='',end='';const out:string[]=[];
 const pairs:Record<string,string>={'“':'”','「':'」','『':'』','《':'》','"':'"','(' : ')'};
 for(const c of raw.normalize('NFKC')){
   if(end){text+=c;if(c===end)end='';continue}
   if(pairs[c])end=pairs[c];
   if(/[;,。\n！!]/.test(c)){if(text.trim())out.push(text.trim());text='';}else text+=c;
 }
 if(text.trim())out.push(text.trim());
 const names=items.map(i=>i.title.split(' · ')[0].replace(/^\d+\s*/,'')).filter(Boolean);
 return out.flatMap(s=>{
   const input=maskQuotes(s),positions=[0];
   for(const m of input.matchAll(/(?:然后|再|另外|并且|同时)(?:请|让|给|把|安排|派给)|\s+/gu)){
     const pos=m.index!,previous=input.slice(positions.at(-1),pos);
     if(!previous.trim())continue;
     const tail=input.slice(pos+m[0].length);
     const explicit=names.some(n=>tail.startsWith(n));
     if(!/^\s/.test(m[0])||explicit&&references(previous.toLowerCase(),items).length&&!/(?:和|与|给|让|还有|、|以及|跟|把)$/.test(previous))positions.push(pos);
   }
   return positions.map((start,i)=>s.slice(start,positions[i+1]).trim()).filter(Boolean);
 });
}
export function splitIntent(raw:string,items:Target[],fallback?:string){
 const groups=new Map<string,string[]>(), common:string[]=[], skipped:string[]=[];
 let last:string[]=[];
 function add(slug:string,text:string){const list=groups.get(slug)||[];list.push(text);groups.set(slug,list)}
 for(const p of parts(raw.trim(),items)){
   const text=maskQuotes(p).toLowerCase();
   if(/^(?:请|让|把|给|发给|安排|麻烦|先|帮我|\s)*(?:第?\d+\s*名|前\s*\d+|榜首|排名|排行|全部|所有|每个会话|全体|这几个|这几款|这几个会话)/.test(text)&&(!groups.size||references(text,items).length)){skipped.push(p);last=[];continue}
   if(/^(?:其他|其余|其他的|别的).*(?:不动|不做|不用|不改|不管|不处理)/.test(text))continue;
   if(/^(?:所有|全部|统一|共同|两[个者]|三[个者]|每个|每项|大家|以上|都|一起)/.test(text)&&groups.size){
     if(/(?:暂停|停止|取消|排除|除了|不要做|别做)/.test(text))skipped.push(p);
     else common.push(p.replace(/^(?:两[个者]|三[个者]|以上各项|大家|每个会话|所有会话)/,''));
     continue;
   }
   if(/^(?:不要|别|不让|无需|不用|不必|跳过|排除|暂停|停止|取消|暂缓)/.test(text)){
     if(last.length&&/^(不要|别|不用|无需)/.test(text)&&!references(text,items).length)last.forEach(slug=>add(slug,p));
     else skipped.push(p);
     continue;
   }
   if(/^(?:请|麻烦|帮我|先|\s)*(?:停止|取消|暂停|不要|跳过|别让|不用|先别动)/.test(text)){skipped.push(p);last=[];continue}
   const refs=references(text,items);
   if(refs.length){
     const found=[...new Set(refs.map(h=>h.slug))];
     const prefix=text.slice(0,refs[0].from);
     const task=p.slice(refs.at(-1)!.to).replace(/^\s*(号会话|号|组|这边|那边)?[\s:]+/,'').replace(/^(号会话|号|组)/,'').trim();
     if(/(?:不用改|先不做|先别做|别动|不要动|先不动|不用动|暂停执行|取消任务|不需要改|先停|停止执行|不要给|别让|无需处理)/.test(text)
       || (!task&&join.test(prefix))||/^(?:暂停|停止|取消|不要|不做|别做|别改|不用|无需|暂缓|不动)/.test(task)){
       skipped.push(p);last=[];continue;
     }
     last=found;
     if(found.length===1){add(found[0],p);continue}
     if(!join.test(prefix)||!task||/^(?:除|不要|不含)/.test(task)){skipped.push(p);last=[];continue}
     const individual=task.match(/^分别\s*(.+)$/);
     const actions=individual?individual[1].split(/、|以及|和/).map(s=>s.trim()):found.map(()=>task.replace(/^(?:都|一起|统一|各自|均)\s*/,''));
     if(actions.length!==found.length||actions.some(s=>!s)){skipped.push(p);last=[];continue}
     found.forEach((slug,i)=>add(slug,actions[i]));
   }else if(last.length&&!/^(?:请)?(?:派给|让|安排|分给|交给|转给|#|@\S|\d+号)/.test(text))last.forEach(s=>add(s,p));
   else if(fallback&&items.some(r=>r.slug===fallback)&&!/^\d+号/.test(text)){last=[fallback];add(fallback,p)}
   else skipped.push(p);
 }
 const drafts=Array.from(groups,([slug,lines])=>({slug,text:[...new Set([...lines,...common])].join('，')}));
 return {drafts,skipped};
}
