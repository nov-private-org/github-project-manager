// Local extraction only. Labels describe the text, not the author's motives.
const intents = [
  ['教程', /教程|步骤|操作指南|工作流|how to|step.by.step|whenever you/i],
  ['提问', /[?？]\s*$/],
  ['实测', /实测|试了|测了|复现|尝试|benchmark|i tested|trying today/i],
  ['发布', /上线|推出|发布|现已|introducing|launch(ed|ing)|you can now|now available/i],
  ['观点', /我认为|我觉得|我相信|i (think|believe|argued)/i],
];
const concepts = [
  ['性能', /卡顿|很卡|掉帧|延迟|太慢|性能|优化速度|latency|\bslow (?:render|page|app|performance|query)|stutter|jank|\bfps\b|performance/i],
  ['视频', /视频|动画|动效|成片|运镜|镜头|video|animat|motion design/i],
  ['运镜', /僵硬|很僵|生硬|不自然|转场|剪辑节奏|镜头|运镜|分镜|摄影机|camera|transition|\beasing/i],
  ['声音', /音效|配音|声音|音频|sound|audio|voiceover/i],
  ['Agent', /智能体|代理编程|\bagents?\b|claude code|codex/i],
  ['纠错', /纠正|纠错|反复犯|重复犯|correcting|same mistake/i],
  ['滚动', /滚动|滚轮|滑动|scroll/i],
  ['筛选', /筛选|过滤|filtering/i],
  ['渲染', /渲染|render/i],
  ['前端', /前端|网页|页面|浏览器|frontend|front.end|browser|\b(react|vue|css|vite)\b/i],
  ['后端', /后端|接口|数据库|backend|back.end|serverless|\bapi\b|sqlite|postgres/i],
  ['推理', /推理|inference|gguf|llama|quantiz/i],
  ['额度', /配额|额度|重置|rate limits?|quota|usage limit/i],
  ['部署', /部署|deploy|冷启动|cold start/i],
];
function labels(text) {
  return concepts.filter(([,re])=>re.test(text)).map(([name])=>name);
}
function excerpt(text, topics=[], words=[]) {
  const sentences = text.split(/(?<=[。！？])|(?<=[.!?])\s+|\n+/).map(s=>s.trim()).filter(Boolean);
  let best = '', high = -1;
  for (const sentence of sentences) {
    const tags = labels(sentence);
    const score = topics.filter(t=>tags.includes(t)).length*4 +
      words.filter(w=>sentence.toLowerCase().includes(w)).length*2 + Number(sentence.length>=12);
    if(score>high){best=sentence; high=score;}
  }
  const chars = Array.from(best);
  return chars.length>96 ? chars.slice(0,96).join('')+'…' : best;
}
function analyze(row) {
  const raw = row.title || '';
  const text = (row.zh || raw).replace(/https?:\/\/\S+/g,'').trim();
  const combined = raw.replace(/https?:\/\/\S+/g,'')+'\n'+text;
  const summary = excerpt(text);
  return {intent:intents.find(([,re])=>re.test(combined.trim()))?.[0] || (text.length<6?'短讯':'分享'),
    summary:summary || '仅链接或媒体', subjects:labels(combined)};
}
const {detail}=require('./briefing-specials');
function canonical(url){
  return typeof url==='string'?url.replace(/^(https:\/\/www\.v2ex\.com\/t\/\d+)#reply\d+$/,'$1'):url;
}
function enrich(feed) {
  const terms=new Map();
  for(const s of feed.sources)for(const r of s.rows){
    if(r.timingText!==undefined)terms.set(canonical(r.url),r.timingText);
  }
  const authors = new Map();
  const sources = feed.sources.map(s=>{
    const social=['X','发现'].includes(s.kind);
    const seen=new Set();
    const rows = s.rows.flatMap(original=>{
      const url=canonical(original.url);
      if(url&&seen.has(url))return [];
      seen.add(url);
      const row={...original,url,timingText:terms.get(url)};
      const details = analyze(row);
      for(const topic of social?details.subjects:[]){
        if(!authors.has(topic)) authors.set(topic,new Set());
        authors.get(topic).add(s.origin.toLowerCase());
      }
      return {...row,...details,...detail(row,s)};
    });
    return {...s,rows};
  });
  const shared = Array.from(authors,([topic,set])=>({topic,count:set.size}))
    .filter(t=>t.count>=2).sort((a,b)=>b.count-a.count);
  return {...feed,sources,shared,hot:feed.hot?.map(canonical)};
}

// Editorial references stay separate from the subscription timeline and notifications.
const references = [
  ['aidenybai','1861442057598062653','案例','前端滚动卡顿排查。作者演示 Pinterest 页面滚动时 React 组件大量重复渲染。可对照检查视口外的组件有没有跟着更新。'],
  ['aidenybai','1862529226727121366','案例','前端点击性能排查。作者追问为何在 X 点一次赞会触发整个页面重新渲染。'],
  ['aidenybai','1857092326394359979','发布','React Scan 可用于定位前端页面性能问题，找出渲染慢的 React 组件。'],
  ['ChromiumDev','2117647994304819595','教程','前端性能。Chrome 开发者团队讨论筛选大数据集时怎样保持页面响应。'],
  ['Khazix0918','2133770464149623120','教程','GPT-6.3 Astra 制作复盘。先用 Blender Workbench 渲染 960×540 预览，保留正式帧率、时长和摄影机运动，检查运镜、构图和视频节奏。'],
  ['Khazix0918','2132275712455540912','案例','GPT-6.3 Astra 圆明园视频。用时间倒流连接残垣和复原后的建筑，镜头从书房转向福海上空。'],
  ['Timojoy713','2134323971453825513','实测','作者用 Claude 复现圆明园工作流，制作了 3D 古建视频。原帖引用了制作步骤。'],
  ['thsottiaux','2135894450614550969','发布','Tibo 介绍为动画、游戏、视频生成声音，并以重置按钮为音效示例。'],
  ['poteto','2134680206749352047','建议','反复纠正 Agent 时，作者建议让它把检查提前（shift left）。'],
].map(([author,id,intent,note])=>({author,url:'https://x.com/'+author+'/status/'+id,
  at:Math.floor((Number(BigInt(id)>>22n)+1288834974657)/1000),intent,note}));

function search(feed, query) {
  const q = query.trim().toLowerCase().slice(0,240);
  if(!q) return [];
  const wanted = labels(q);
  const terms = [...new Set(q.match(/[a-z][a-z0-9.+#-]*|[\p{Script=Han}]{2,}/gu)||[])];
  const words = terms.flatMap(t=>/^[a-z]/.test(t)?[t]:Array.from(t.slice(1),(_,i)=>t.slice(i,i+2)))
    .filter(w=>!['怎么','如何','什么','没有','有没','博主','有什','可以','解决','问题','时候','一下','感觉','非常','技术','实践','我在','刚好','提到','关于','我的','想找','相关','动态','推文','ai'].includes(w));
  const docs = new Map();
  for(const s of feed.sources){
    if(!['X','发现'].includes(s.kind)) continue;
    for(const r of s.rows) docs.set(r.url,{...r,author:s.name});
  }
  for(const ref of references) docs.set(ref.url,{...docs.get(ref.url),...ref});
  const names = terms.filter(t=>/^[a-z]/.test(t)&&!['ai','agent','agents','api','video','performance'].includes(t));
  const matches = [];
  for(const r of docs.values()){
    const text = [r.author,r.title,r.zh,r.note].join(' ').replace(/https?:\/\/\S+/g,'').toLowerCase();
    const tags = labels(text);
    const hits = words.filter(w=>text.includes(w));
    const common = wanted.filter(t=>tags.includes(t));
    if(common.length!==wanted.length) continue;
    if(names.some(t=>!text.includes(t))) continue;
    if(!wanted.length && !hits.length && !(terms.includes('ai') && /\bai\b|人工智能/i.test(text))) continue;
    const score = hits.length*2 + (text.includes(q)?6:0) + (r.note?2:0) + (['实测','教程'].includes(r.intent)?2:0);
    const summary = excerpt((r.zh||r.title||'').replace(/https?:\/\/\S+/g,''),common,hits) || r.summary;
    matches.push({...r,summary,reason:common.join(' · ') || hits.slice(0,3).join(' · ') || 'AI',score});
  }
  return matches.sort((a,b)=>b.score-a.score||b.at-a.at).slice(0,12);
}
module.exports={analyze,enrich,search};
