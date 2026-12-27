export const roles=['招聘视角','技术视角'] as const;
export const labels=['没有听到','只说了一部分','有具体证据'] as const;
export const focus=[
 ['目标','说清楚了要解决的问题吗？','问题会影响到谁，为什么应该先解决它？'],
 ['分工','能分辨个人贡献和团队成果吗？','哪些工作由你独立完成？哪一步需要同伴？'],
 ['结果','有能复核的前后对照吗？','前后两组数据来自哪里，是否使用同一批样本？'],
 ['局限','有没有说明结论的边界？','出现什么现象会让你撤回结论或再做一次验证？']
] as const;
export const examples=[
 {key:'backend',name:'后端开发',question:'讲一次你亲手解决的接口性能问题。',
 en:'Walk me through a performance issue that you worked on directly.',
 text:[
 '订单列表加载慢，客服高峰时要反复刷新。',
 '我用慢查询日志定位到循环查询，把逐单读取改成分批读取。',
 '同事准备了回放数据，我们一起核对了返回结果。',
 '接口的 P95 耗时从 820 毫秒降到 310 毫秒。',
 '这只是预发布环境的结果。'
 ],
 english:[
 'Support agents had to refresh the slow order list repeatedly at peak times.',
 'I traced repeated database calls in the slow query log and changed the code to fetch records in batches.',
 'A teammate prepared the replay data, and we checked the returned orders together.',
 'The 95th percentile latency fell from 820 to 310 milliseconds.',
 'We measured this in staging only.'
 ], teaching:'保留前后数字。原回答没有交代请求量和并发条件，先补问怎样回放，不能擅自把预发布结果写成线上收益。',
 samples:[[2,0,2,1,2,3,1,4],[2,0,2,1,1,3,1,4]]},
 {key:'ops',name:'电商运营',question:'一次直播带来多少真实咨询，你是怎样核实的？',
 en:'How did you verify how many qualified enquiries came from a live stream?',
 text:[
 '运营群里有人说，前一晚的直播带来了 60 条咨询。',
 '我把匿名咨询号、来源和时间对齐，去掉重复留言和售后问题。',
 '客服复查了剩下的 21 条，确认其中 12 条明确询价。',
 '有 4 条询价找不到来源。',
 '我们准备下次把自然入口和推广入口分开。'
 ],
 english:[
 'The team counted 60 messages after the previous live stream.',
 'I aligned anonymous enquiry IDs with their sources and timestamps and removed repeats and support requests.',
 'Support reviewed the remaining 21 and confirmed that 12 asked for a price.',
 'We could not trace the source of four of those enquiries.',
 'We plan to separate organic and paid links in the next stream.'
 ],teaching:'区分留言、有效询价和付款。4 条来源不明不能直接归在付费入口，先核销再判断是否追加投放。',
 samples:[[1,0,2,1,2,2,2,3],[1,0,2,1,1,2,2,3]]},
 {key:'trainer',name:'培训交付',question:'你怎样验证一份入职讲义确实帮团队节约时间？',
 en:'How would you check whether a new onboarding guide saves the team time?',
 text:[
 '上个月两名新人在开通测试环境时都需要导师陪同。',
 '我把安装过程拆成五步，把最常出错的配置做成三道练习。',
 '新一批三个人都独立开通了环境。',
 '导师反馈比原来快了不少。',
 '我还没有把准备练习的时间计入。'
 ],
 english:[
 'Last month two new hires needed a mentor to set up the test environment.',
 'I split the installation into five steps and made three exercises on the most common configuration mistakes.',
 'All three people in the next group completed the setup on their own.',
 'The mentor felt that the process was faster.',
 'I have not counted the time spent preparing the exercises.'
 ],teaching:'新一批样本很小。先计入导师授课、材料制作和复核时间，再判断是否真的节省工时。',
 samples:[[2,0,2,1,1,3,1,4],[2,0,2,1,1,2,2,4]]}
];
export type Example=typeof examples[number];
export type Rating={level:number;line:number};
export type Review=Rating[];
export type RecordSheet={format:'lab-practice-1';subject:string;role:number;rows:Review;demonstration:boolean};

export function blankReview(){return focus.map(()=>({level:-1,line:-1}))}
export function ready(o:Rating,count:number){
 return Boolean(o)&&Number.isInteger(o.level)&&Number.isInteger(o.line)&&
 ((o.level===0&&o.line===-1)||(o.level>=1&&o.level<=2&&o.line>=0&&o.line<count));
}
export function sampleRatings(m:Example):Review[]{
 return m.samples.map(items=>focus.map((_,i)=>({level:items[i*2],line:items[i*2+1]})));
}
export function encodeReview(m:Example,role:number,rows:Review,demonstration=false){
 const data:RecordSheet={format:'lab-practice-1',subject:m.key,role,rows,demonstration};
 return JSON.stringify(data,null,2);
}
export function decodeReview(raw:string,m:Example,role:number):Review{
 if(raw.length>6000)throw Error('请导入不超过 6 KB 的独立练习回执。');
 let sheet;
 try{sheet=JSON.parse(raw)}catch{throw Error('请选择练习生成的 JSON 回执。')}
 if(!sheet||sheet.format!=='lab-practice-1'||sheet.subject!==m.key||sheet.role!==role||sheet.demonstration!==false)
  throw Error('案例或角色不匹配，示例回执也不能代替独立反馈。');
 if(!Array.isArray(sheet.rows)||sheet.rows.length!==focus.length||!sheet.rows.every((v:Rating)=>ready(v,m.text.length)))throw Error('回执内容不完整或引文编号不正确。');
 return sheet.rows.map(({line,level}:Rating)=>({line,level}));
}
export function compare(m:Example,pair:Review[]){
 if(pair.length!==2||pair.some(v=>v.length!==focus.length||v.some(x=>!ready(x,m.text.length))))throw Error('请完成两个视角的练习。');
 return focus.map(([title,question,follow],i)=>{
  const [a,b]=pair.map(v=>v[i]);
  return {title,question,follow,indices:[a,b],different:a.level!==b.level||a.line!==b.line,
   probe:a.level<2||b.level<2||a.line!==b.line};
 });
}
export function report(m:Example,pair:Review[],resolutions:string[],demo:boolean){
 const results=compare(m,pair);
 return ['面试表达练习 · '+m.name,'虚构训练材料 · '+(demo?'内置反馈示例':'用户独立标注')+' · 只讨论表达，不作录用判断。',
 m.question,m.en,'原始回答',...m.text.map((t,i)=>(i+1)+'. '+t+'\n   '+m.english[i]),'两次标注与追问',
 ...results.map((r,i)=>[r.title+' · '+(r.different?'意见不同':'一致'),...r.indices.map((x,k)=>roles[k]+'　'+labels[x.level]+(x.line<0?'':' / 原文第 '+(x.line+1)+' 句')),r.probe?'建议追问　'+r.follow:'两边选中了同一句具体证据。','主持人处理　'+(resolutions[i]||(r.probe?'尚未讨论':'保留原文'))].join('\n')),
 '练习提示　'+m.teaching].join('\n\n');
}
