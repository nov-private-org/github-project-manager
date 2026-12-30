'use strict';
/* 随手备稿：给一句话产品/想法，按所选平台生成「极简原始形态」文案（一张截图+钩子 / 纯文字 / 一镜到底屏录）
   不依赖 GitHub 提交或精致视频，只用用户给的事实，不编造价格、营收、下载、用户反馈。 */

const fs = require('node:fs');
const path = require('node:path');
const drafts = require('./drafts');
const { platforms: STYLES } = require('./scripts/draft-styles.json');

const ALLOWED = ['douyin', 'xiaohongshu', 'xianyu', 'twitter', 'bilibili'];
const NAMES = { douyin: '抖音', xiaohongshu: '小红书', xianyu: '闲鱼', twitter: 'X/Twitter', bilibili: 'B站' };
const key = s => String(s || '').replace(/\s/g, '');

const stories = require('./scripts/draft-stories.json');
function storyById(id) {
  if (id === undefined || id === '') return;
  const story = stories.find(s => s.id === id);
  if (!story) throw Object.assign(Error('请选择已有叙述思路'), {status:400});
  return story;
}

function promptFor(platform, topic, storyId) {
  const story = storyById(storyId);
  const guide = fs.readFileSync(path.join(__dirname, 'docs', '平台文案模板.md'), 'utf8');
  const sections = guide.split(/^## /m);
  const common = sections.find(s => s.startsWith('通用铁律')) || '';
  const rules = sections.find(s => s.startsWith(NAMES[platform])) || '';
  const cards = STYLES[platform] || [];
  return [
    { role: 'system', content: [
      `请给独立开发者写三条不同角度、可直接发的原创中文${NAMES[platform]}文案。只返回 JSON 对象 {"texts":["","",""]}，按给定风格卡顺序。`,
      common, rules,
      ...(story ? ['三稿叙述思路：'+story.name+'。按「'+story.steps.join(' → ')+'」组织已有事实，分别从不同角度切入。缺少依据的步骤直接省略，不杜撰亲身经历、对话或效果。保持平台格式，不输出步骤名。'] : []),
      '风格卡：' + JSON.stringify(cards.map(c => ({ name: c.name, style: c.style }))),
      '铁律：只用用户给的事实改写，绝不编造日期、价格、营收、下载量、用户反馈、免费、开源或售后；不写链接、不写参考人名或内部备注。优先最省事的原始形态（一张截图+一句钩子、纯文字短帖、15秒不剪辑屏录），不默认要求精致视频或出镜；钩子先于制作精度，让人有看下去的欲望。三份的开场、重点、收尾必须不同。',
      platform === 'twitter' ? '每条 110 字以内。' : platform === 'douyin' ? '极简卡只给画面+配图文字+一句话，不写运镜分镜；口播卡才分行写画面和台词。' : platform === 'bilibili' ? '纯文字动态写成可直接发的短帖；屏录卡只写录哪几步与三行字幕，不写运镜转场。' : '每条不超过 500 字。',
    ].join('\n') },
    { role: 'user', content: JSON.stringify({ 产品与想法: topic, 平台: NAMES[platform], 风格卡顺序: cards.map(c => c.name) }) },
  ];
}

function usable(list, platform) {
  if (!Array.isArray(list) || list.length !== 3) return false;
  return list.every(s => typeof s === 'string' && s.length <= (platform === 'twitter' ? 140 : 900) && key(s).length >= 12 &&
    !/赋能|抓手|闭环|首先.*其次|在当今AI|说白了|本质上|换句话说|免费|营收|包安装|永久|\d元|https?:|今日上线|今天上线|包教|包售后/.test(key(s))) &&
    new Set(list.map(key)).size === 3;
}

const active=new Map();
// Both legacy daily runs and the shared editor use the same free gateway and quality checks.
async function compose(platform, source, write, storyId) {
  let timer;
  try {
    const result=await Promise.race([write(promptFor(platform,source,storyId), texts=>usable(texts,platform)),
      new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),90000)})]);
    if(!usable(result?.texts,platform)||require('./draft-feedback').sensitive(JSON.stringify(result.texts)))
      return {error:'没有得到三份合格文案'};
    const versions=STYLES[platform].map((card,i)=>({style:card.name,text:result.texts[i].trim()}));
    return {versions,model:result.model||'AI'};
  } catch(e) {
    return {error:e.message==='timeout'?'等待超过 90 秒':e.message==='quota'?'免费模型未开启或今日次数已用完':'模型调用失败'};
  } finally { clearTimeout(timer); }
}
const fail=(msg,status=400)=>{throw Object.assign(Error(msg),{status})};
function start({topic,platforms,home,write,retry,date=drafts.today()}){
  if(!drafts.validDay(date)||date!==drafts.today())fail('请切换到今天再生成');
  if(active.has(date))fail('本次生成还在进行，请等待完成',409);
  const dir=path.join(home,'drafts','daily');
  const target=path.join(dir,drafts.fileOf('quick',date));
  const prior=fs.existsSync(target)?drafts.validate(JSON.parse(fs.readFileSync(target,'utf8'))):null;
  if(status(prior))fail('已有任务在生成，请稍后刷新',409);
  const source=String(retry?(prior?.sourceText||prior?.topic||''):topic||'').trim();
  if(source.length<4||source.length>120)fail('请填写 4 到 120 字的想法');
  if(require('./draft-feedback').sensitive(source))fail('请移除敏感信息');
  const picked=retry?[retry]:[...new Set(Array.isArray(platforms)?platforms:ALLOWED)];
  if(!picked.length||picked.some(p=>!ALLOWED.includes(p)))fail('请选择有效平台');
  if(retry&&(!prior?.platforms[retry]||prior.methods?.[retry]==='AI'||source!==topic))fail('稿件已变化，请刷新查看',409);
  const doc=retry?prior:{line:'quick',date,topic:source.slice(0,48),platforms:{},methods:{},models:{},sources:[]};
  doc.sourceText=source;
  doc.problems??={};
  doc.models??={};
  doc.batch??=require('node:crypto').randomUUID();
  for(const p of picked){
    doc.platforms[p]=NAMES[p]+' · '+source;
    doc.methods[p]='模板';
    delete doc.problems[p];
  }
  const save=()=>{
    drafts.validate(doc);
    fs.mkdirSync(dir,{recursive:true,mode:0o700});
    const tmp=target+'.tmp';
    fs.writeFileSync(tmp,JSON.stringify(doc),{mode:0o600});
    fs.renameSync(tmp,target);
  };
  if(prior&&!retry){
    const backup=path.join(home,'drafts','quick-history');
    fs.mkdirSync(backup,{recursive:true,mode:0o700});
    fs.writeFileSync(path.join(backup,date+'-'+require('node:crypto').randomUUID()+'.json'),JSON.stringify(prior),{mode:0o600});
  }
  const progress={waiting:[...picked],current:''};
  active.set(date,progress);
  const done=(async()=>{
    for(const p of picked){
      progress.current=progress.waiting.shift();
      progress.started=Date.now();
      doc.progress=progress;
      save();
      try{
        const result=await compose(p,source,write);
        if(result.error)doc.problems[p]=result.error;
        else{
          const {versions}=result;
          drafts.validate({...doc,platforms:{...doc.platforms,[p]:versions}});
          doc.platforms[p]=versions;doc.methods[p]='AI';doc.models[p]=result.model||'AI';
        }
      }catch(e){
        doc.problems[p]='没有得到三份合格文案';
      }
      if(JSON.parse(fs.readFileSync(target,'utf8')).batch!==doc.batch)return;
    }
    delete doc.progress;
    save();
  })().finally(()=>active.delete(date));
  done.catch(()=>console.warn('随手备稿已停止，请检查存储服务'));
  return {date,batch:doc.batch,done};
}
function status(doc){
  const task=doc?.progress;
  if(task&&Date.now()-task.started<100000)return {...task,elapsed:Math.max(0,Math.floor((Date.now()-task.started)/1000))};
}
module.exports={storyById,start,status,ALLOWED,NAMES,promptFor,usable,compose};
