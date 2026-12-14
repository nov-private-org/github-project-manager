// Only curated facts reach the writer. Commit messages are untrusted and used for matching only.
const fs = require('node:fs');
const path = require('node:path');
const drafts = require('./drafts');
const topics = require('./scripts/video-topics.json');
const {platforms} = require('./scripts/draft-styles.json');
const line = 'video-transcriber';
const repo = 'cloud-prg/video-transcriber';
const snapshot = 'e8d90e2cc173294d3335bf883e36a6390cbbe992';
const names = {twitter:'X/Twitter',xiaohongshu:'小红书',douyin:'抖音口播',xianyu:'闲鱼卖货'};
const dayMs = 86400000;
const dayBefore = (day,n)=>new Date(Date.parse(day)-n*dayMs).toISOString().slice(0,10);

function selectTopic(dir,date,commits) {
  const recent = new Map();
  for (let i=1;i<=30;i++) {
    const file=path.join(dir,drafts.fileOf(line,dayBefore(date,i)));
    if (!fs.existsSync(file)) continue;
    const {topic,alternate}=JSON.parse(fs.readFileSync(file,'utf8'));
    if (!recent.has(topic)) recent.set(topic,{age:i,alternate});
  }
  const age=t=>recent.get(t.title)?.age??Infinity;
  const pool=topics.filter(t=>age(t)>3).sort((a,b)=>age(b)-age(a));
  const select=topic=>({topic,alternate:recent.has(topic.title)&&!recent.get(topic.title).alternate});
  for (const row of commits) {
    const at=new Date(row.commit?.committer?.date);
    if (!Number.isFinite(+at) || !/^[a-f0-9]{40}$/.test(row.sha)) continue;
    const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'}).format(at);
    if (day<dayBefore(date,6) || day>date) continue;
    const subject=String(row.commit.message).split('\n')[0];
    if (/^(docs|merge|revert|chore|test)\b/i.test(subject)) continue;
    const topic=pool.find(t=>(age(t)>7 || day>dayBefore(date,age(t))) && new RegExp(t.match,'i').test(subject));
    if (topic) return {...select(topic),source:{date:day,name:'选题参考 · 近期相关提交',url:'https://github.com/'+repo+'/commit/'+row.sha}};
  }
  return select(pool[0]);
}

function render(topic,template) {
  const [one,two,three]=topic.steps;
  const fields={...topic,one,two,three};
  return template.replace(/\{(\w+)\}/g,(_,key)=>{
    if (typeof fields[key]!=='string') throw Error('未知模板字段 '+key);
    return fields[key];
  });
}

function promptFor(platform,topic,guide) {
  const sections=guide.split(/^## /m);
  const common=sections.find(s=>s.startsWith('通用铁律'));
  const rules=sections.find(s=>s.startsWith(names[platform]));
  if (!common || !rules) throw Error('平台模板缺失');
  return [
    {role:'system',content:[
      '为独立开发者本人写三条不同切入点的原创中文动态。仅返回 JSON 对象 {"texts":["","",""]}，按风格卡顺序。',
      common,rules,JSON.stringify(platforms[platform].map(card=>card.style)),
      '最高优先级：只使用给定产品事实。案例和风格中的数字、人物、情绪、营收、价格、免费、耗时、售后、开源与发布日期均不得当成事实。不要声称今天上线。不要写参考人名或内部备注。',
      '标题正文放在一起。'+(platform==='twitter'?'每条不超过 140 字符。':'每条不超过 900 字。')
    ].join('\n')},
    {role:'user',content:JSON.stringify({product:'我开发的视频转文字浏览器插件',title:topic.title,
      steps:topic.steps,result:topic.result,limit:topic.limit,who:topic.who})}
  ];
}

async function generate({home,date,readCommits,write}) {
  const dir=path.join(home,'drafts','daily');
  if (!drafts.validDay(date)) throw Error('稿件日期无效');
  if (fs.existsSync(path.join(dir,drafts.fileOf(line,date)))) return;
  let commits=[];
  try { commits=await readCommits(repo); }
  catch { console.warn('备稿：项目提交暂不可用，将从已核实的功能中选题'); }
  const {topic,source,alternate}=selectTopic(dir,date,commits);
  const issue={line,date,topic:topic.title,alternate,platforms:{},methods:{},sources:[
    {date:'2026-12-12',name:'功能核对 · 视频转文字插件说明',url:'https://github.com/'+repo+'/blob/'+snapshot+'/README.md'},
    {date:'2026-12-12',name:'操作核对 · 插件面板',url:'https://github.com/'+repo+'/blob/'+snapshot+'/extension/panel.html'},
    ...(source?[source]:[])
  ]};
  const guide=fs.readFileSync(path.join(__dirname,'docs','平台文案模板.md'),'utf8');
  const seen=new Set();
  for (const [platform,cards] of Object.entries(platforms)) {
    let texts=cards.map(card=>render(topic,alternate?card.alternate:card.template));
    issue.methods[platform]='模板';
    if (write) {
      try {
        const result=await write(promptFor(platform,topic,guide));
        const list=result?.texts;
        const keys=Array.isArray(list)?list.map(s=>typeof s==='string'?s.replace(/\s/g,''):''):[];
        if (keys.length===3 && new Set(keys).size===3 && keys.every(k=>k.length>=16 &&
            !seen.has(k) && !/赋能|抓手|闭环|首先.*其次|在当今AI|说白了|本质上|换句话说|免费|营收|包安装|永久|元|https?:|今日上线|今天上线/.test(k)) &&
            list.every(s=>s.length<=(platform==='twitter'?140:900))) {
          texts=list.map(s=>s.trim());
          issue.methods[platform]='模型';
        }
      } catch { console.warn('备稿：'+platform+' 模型不可用，使用模板'); }
    }
    issue.platforms[platform]=cards.map((card,i)=>{
      seen.add(texts[i].replace(/\s/g,''));
      return {style:card.name,text:texts[i]};
    });
  }
  drafts.install(dir,issue,[]);
  return issue;
}

function start({home,readCommits,write}) {
  let busy=false,finished='';
  const hour=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Shanghai',hour:'2-digit',hourCycle:'h23'});
  async function tick() {
    const date=drafts.today();
    if (busy || finished===date || Number(hour.format(new Date()))<9) return;
    const file=path.join(home,'daily-drafts.json');
    if (!fs.existsSync(file)) return;
    busy=true;
    try {
      if (JSON.parse(fs.readFileSync(file,'utf8')).enabled!==true) return;
      const issue=await generate({home,date,readCommits,write});
      finished=date;
      console.log('每日备稿',date,issue?'已生成四平台三稿':'已有稿件');
    } catch (e) { console.error('每日备稿失败，将重试',e.code||e.name); }
    finally { busy=false; }
  }
  tick();
  setInterval(tick,60000).unref();
}
module.exports={generate,start};
