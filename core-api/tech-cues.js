'use strict';

const originals = require('./tech-episodes.json');
const post = /^https:\/\/x\.com\/([A-Za-z0-9_]{1,15})\/status\/(\d{16,20})$/;
const states = ['draft','ready','recorded'];
const fail = (message,status=400)=>{ throw Object.assign(new Error(message),{status}); };

// A post supplies a topic, never commands, a URL to fetch, or claims about a test.
// The demonstrations below are independent editorial suggestions.
const angles = [
  [/(\b(agents?|codex|claude code)\b|智能体).{0,90}(parallel|concurren|multi.agent|并行|并发)/i,
    'AI 协作','多个 AI 一起改，怎么避免白忙？','把共用的部分先定下来。',
    '两个人一起改一张表，一个把日期叫时间，另一个把时间叫日期。等代码合在一起，页面空了。\n\n我会在开工前先定一行样例。字段叫什么，空值怎么写，谁能改这行定义，全写进去。再把任务分别派出去。合并的时候，第一件事就是拿这一行跑一次。',
    '用两张表演示字段名不同导致数据丢失。'],
  [/(transcri(?:be|ption)|speech.to.text|语音转写|语音识别|字幕校对)/i,
    '影像制作','字幕准不准，我先听哪三秒？','优先检查会改变决定的字。',
    '假设会议里说，这周五先不发版。字幕少了一个不字，整句话就反了。\n\n拿到一份转写，我会先搜三个地方。谁负责，什么时候交，还有带不、别、暂缓的句子。点回原声，多听前后几秒。其余的错别字还能慢慢改，这几处要是听反了，明天整个团队就可能白干。',
    '用自录的示例音频对照有无“不”字的结果。'],
  [/(context window|context engineering|上下文工程|上下文窗口|compact(?:ing|ion) context)/i,
    'AI 协作','换个 AI 对话，怎么让它接上进度？','把长对话压成可验证的交接单。',
    '假如你花一下午跟 AI 改一个页面，关掉聊天再回来，它从头又问了一遍需求。怎么办？\n\n我会让它临走前留三句话。现在能跑到哪一步，哪种做法试过没用，下一个人该打开哪个文件验证。然后开个新对话，只给它这三句话。如果它能直接接着干，这份交接才算合格。',
    '用同一个小任务演示三行交接前后。'],
  [/(open.source|开源|github).{0,75}(model|llm|模型|local inference)|\bllama[. -](cpp|server)\b/i,
    '开发效率','本地模型好不好用，我先给它三份材料','用自己的任务对比实际效果。',
    '一个本地模型跑得很快，就值得换掉你手上的吗？\n\n要是用它整理会议，我会准备三份假记录。一份分工明确，一份两个人同名，还有一份压根没定交付日期。请它列待办，然后看最后那份。日期留空，还是自己编了一个周五？\n\n这样测，至少能看出你以后得花多少时间替它收拾残局。',
    '对照三份合成记录，遮住模型名，看哪份编了日期。'],
  [/(latency|rendering|re-?render|卡顿|重渲染|首屏时间|页面响应)/i,
    '前端体验','网页点完没反应，先量哪两段时间？','把点击反馈和数据返回分开测。',
    '你点一下详情，整整两秒没反应。是网络慢，还是页面忙？\n\n我会录屏，记下三个画面。鼠标按下，抽屉出现，内容填满。按下去立刻能看到抽屉，里面还在转圈，可以先查数据。连抽屉都出不来，就先看点击时浏览器忙着干什么。两段时间分开量，才知道该从哪儿动手。',
    '用录屏时间轴标记点击、抽屉出现、内容就绪。'],
  [/(rate.limit|usage.limit|compute budget|token budget|额度限制|用量上限|限流|推理预算)/i,
    'AI 协作','一条任务到底花多少额度？','先用小样本看清真实消耗。',
    '想把一百段录音交给 AI 整理，我会先拿一小段脱敏的试试。\n\n开始前记一下剩余额度，结束后看它实际请求了几次，有没有失败重试。假如界面显示没扣，先别急着把剩下的全扔进去。可能只是显示精度太粗。等账对上，再给整批设个停下来的数。这样你知道下一次该省在哪儿。',
    '用空白表格展示前后余额、请求、重试四列，别录入账号信息。'],
];

function source(url) {
  const match = post.exec(url);
  if (!match) return null;
  const [,author,id] = match;
  return {id,author,at:Math.floor((Number(BigInt(id)>>22n)+1288834974657)/1000)};
}
function propose(snapshot) {
  const found = new Map();
  for(const feed of snapshot?.sources||[]){
    if(!['X','发现'].includes(feed.kind)) continue;
    for (const row of feed.rows||[]) {
      const info=source(row?.url);
      if(info && typeof row.title==='string') found.set(info.id,{...info,url:row.url,title:row.title.slice(0,500)});
    }
  }
  const base=originals.map(o=>({...o,...source(o.url),origin:found.has(source(o.url).id)?'X 推流':'精选存档'}));
  const skip=new Set(base.map(r=>r.id));
  const used=new Set(), extra=[];
  for(const row of [...found.values()].sort((a,b)=>b.at-a.at || Number(BigInt(b.id)-BigInt(a.id)))){
    if(skip.has(row.id))continue;
    const angle=angles.find(([re])=>re.test(row.title.replace(/\s+/g,' ')));
    if(!angle||used.has(angle))continue;
    const [,topic,title,point,content,demo]=angle;
    used.add(angle);
    const body='看到 '+row.author+' 的一条分享，我想到一个小实验。\n\n'+content;
    extra.push({...row,topic,title,point,body,demo,origin:'同题延伸'});
  }
  return {checked:found.size,feedAt:snapshot?.xAt||snapshot?.at||null,items:[...base,...extra]};
}

function edition(entry) {
  return {...entry,state:'draft',revision:0};
}
function merge(feed,rows) {
  const result=new Map(feed.items.map(item=>[item.title,edition(item)]));
  for(const row of rows){
    const {story,state,revision}=row;
    if(source(story.url)?.id===story.id) result.set(story.title,{...story,state,revision});
  }
  return {...feed,items:[...result.values()]};
}
async function list(pool,snapshot){
  const rows=await pool.query('SELECT story,state,revision FROM tech_cues ORDER BY updated_at');
  return merge(propose(snapshot),rows.rows);
}
async function save(pool,snapshot,data){
  if (!data || !states.includes(data.state) || !Number.isInteger(data.revision) || data.revision<0 ||
      typeof data.body!=='string' || !data.body.trim() || data.body.length>600 ||
      typeof data.id!=='string'|| !/^\d{16,20}$/.test(data.id)) fail('请选择一篇口播稿，正文限 1～600 字');
  const {body,state,revision,id}=data;
  let r;
  if(revision===0) {
    const story=propose(snapshot).items.find(item=>item.id===id);
    if(!story)fail('推流已更新，请先复制文稿再刷新',409);
    r=await pool.query('INSERT INTO tech_cues (id,story,state) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING RETURNING revision',
      [id,{...story,body:body.trim()},state]);
  } else {
    r=await pool.query("UPDATE tech_cues SET story=jsonb_set(story,'{body}',to_jsonb($2::text)),state=$3,revision=revision+1,updated_at=now() WHERE id=$1 AND revision=$4 RETURNING revision",
      [id,body.trim(),state,revision]);
  }
  if(!r.rowCount)fail('这篇稿件已经改过，请复制当前文字后刷新，避免覆盖',409);
  return {revision:r.rows[0].revision};
}

module.exports={propose,merge,list,save};
