// A single writer (the board server) owns the review and render queue.
// Only the authenticated review route can record a human decision.
const fs=require('node:fs');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const drafts=require('./drafts');
const line='video-transcriber';
const sizes={twitter:[1152,768],xiaohongshu:[864,1152],douyin:[720,1280],xianyu:[1024,1024],bilibili:[864,1152]};
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status})};
const stamp=()=>new Date().toISOString();
function scope(dir,date,p) {
  if(!drafts.validDay(date)||date>drafts.today()||!Object.hasOwn(sizes,p)) fail('无效稿件');
  return path.join(dir,'reviews',date+'-'+p+'.json');
}
function read(file) {
  return fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):null;
}
function save(file,data) {
  fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});
  const tmp=file+'.tmp';
  fs.writeFileSync(tmp,JSON.stringify(data),{mode:0o600});
  fs.renameSync(tmp,file);
}
function savePng(dir,data) {
  if(typeof data!=='string'||data.length>7000000) fail('图片过大');
  const b=Buffer.from(data,'base64');
  if(b.length<45 || b.length>5000000 || b.subarray(0,16).toString('hex')!=='89504e470d0a1a0a0000000d49484452' ||
     b.subarray(-8).toString('hex')!=='49454e44ae426082' ||
     [16,20].some(i=>!b.readUInt32BE(i)||b.readUInt32BE(i)>8192)) fail('请使用有效 PNG 图片，最大 5 MB');
  const name=drafts.digest(b)+'.png';
  if(!fs.existsSync(path.join(dir,name))) fs.writeFileSync(path.join(dir,name),b,{mode:0o600});
  return name;
}
function inspect(issue,p,text,index) {
  const blockers=[],warnings=[];
  const facts=issue.facts[p]||[];
  const topic=require('./scripts/video-topics.json').find(t=>t.title===issue.topic);
  const evidence=[...facts,topic?.title,topic?.result,topic?.limit,...(topic?.steps||[])].join(' ');
  if(text.trim().length<16||text.length>2000) blockers.push('正文需在 16 至 2000 字以内');
  if(topic && !new RegExp(topic.match,'i').test(text)) warnings.push('没有找到本期功能关键词，请核对是否偏题');
  if(!facts.length) warnings.push('仅有既有功能资料，不能声称刚刚上线');
  if(p==='twitter'&&text.length>140) warnings.push('长帖请确认账号字数限制');
  if(p==='douyin'&&(!/画面|镜头|录屏/.test(text)||!/口播|旁白/.test(text))) warnings.push('建议补齐镜头说明和口播台词');
  if(/我以前|我曾经|亲测|朋友说|反馈|收入|赚了|销量|付费|免费|售后|永久|包安装/.test(text)) warnings.push('请逐项核实个人经历、用户反馈和商业承诺');
  if(/百分之百|100%|绝对安全|零风险|全网第一|保证收益|永不失效/.test(text)) blockers.push('删去无法证实的绝对承诺');
  if(/(?:gh[pousr]_|github_pat_|sk-)[\w-]{12,}|Bearer\s+\S{10,}/i.test(text)) blockers.push('疑似包含密钥，请移除');
  const nums=[...new Set(text.match(/\d+(?:\.\d+)*(?:%|万|元|秒|分钟|小时|天|倍|人|粉|次|条)/g)||[])].filter(n=>!evidence.includes(n));
  if(nums.length) warnings.push('素材未提及这些数字，请本人核实或删改：'+nums.join('、'));
  if(/赋能|抓手|闭环|在当今AI|首先.*其次/.test(text)) warnings.push('含有模板化措辞，建议换成具体动作');
  const compact=s=>s.replace(/[\s\p{P}]/gu,'');
  const a=compact(text);
  const grams=s=>new Set(Array.from({length:Math.max(0,s.length-4)},(_,i)=>s.slice(i,i+5)));
  const words=grams(a);
  if(words.size && Object.values(issue.platforms).flat().some(v=>{
    if(v===issue.platforms[p][index]) return false;
    const other=grams(compact(v.text));
    return [...words].filter(w=>other.has(w)).length/Math.max(words.size,other.size)>.65;
  })) warnings.push('与其他版本高度相似，建议改换开头和讲述角度');
  return {blockers,warnings};
}
function plan(issue,p,text) {
  const topic=require('./scripts/video-topics.json').find(t=>t.title===issue.topic);
  const angles=[
    [/合集/,'两段胶片被金色夹子从一排胶片中挑出'],
    [/链接/,'多条不同颜色的丝带相汇变成有序的胶片卷'],
    [/原声/,'金属秒表与音频波形相连，一束光标注某个瞬间'],
    [/打包/,'整齐的纸页折叠进入一个小巧的档案盒'],
    [/总结/,'厚厚一沓纸页变成三张精简的彩色便签'],
    [/视频名/,'放大镜从两个不同颜色的档案夹中找出一帧胶片'],
    [/字幕/,'透明胶片下方逐渐展开整齐的纸带'],
    [/飞书/,'白色纸飞机从胶片卷上方飞向多人协作桌面']
  ];
  const scene=angles.find(([pattern])=>pattern.test(issue.topic))?.[1]||'胶片转化为纸页';
  const cover={kind:'local',prompt:'编辑摄影，笔记本电脑旁，'+scene+'，深青色背景，明亮自然侧光，主体醒目，上方留白，无文字、数字、水印或软件界面'};
  const demo={kind:'upload',prompt:'真实操作 · '+(topic?.steps.slice(1).join('，')||issue.topic)+'。请遮住隐私'};
  const after={kind:'upload',prompt:/合集/.test(issue.topic)&&/修复|修了|挤|编号/.test(text)?
    '真实对照 · 同一合集修复前后的集号和标题排版':'真实结果 · '+(topic?.result||issue.topic)};
  return p==='twitter'?[demo]:p==='douyin'?[cover]:[cover,demo,after];
}
function current(dir,date,p) {
  const file=scope(dir,date,p);
  const daily=path.join(dir,'daily');
  const raw=read(path.join(daily,drafts.fileOf(line,date)));
  if(!raw||raw.line!==line||raw.date!==date) fail('找不到这期稿件',404);
  const issue=drafts.withPolish(daily,drafts.validate(raw));
  if(!issue.models[p]) fail('请等待 AI 润色');
  const source=drafts.digest(JSON.stringify([issue.platforms[p],issue.facts[p],issue.topic]));
  const prior=read(file);
  return {issue,file,source,state:prior?.source===source?prior:null};
}
function summary(dir,issue) {
  const result={};
  for(const p of Object.keys(issue.models||{})){
    const saved=read(scope(dir,issue.date,p));
    if(saved && saved.source===drafts.digest(JSON.stringify([issue.platforms[p],issue.facts[p],issue.topic]))) result[p]=saved;
  }
  return result;
}
const frames={square:[1024,1024],landscape:[1152,768],portrait:[864,1152],vertical:[720,1280],wide:[1280,720]};
function studioDirections(list){
  if(!Array.isArray(list))return [];
  return list.filter(d=>typeof d?.id==='string'&&/^[a-z0-9][a-z0-9_-]{0,47}$/.test(d.id)&&
    d.id!=='custom'&&typeof d.name==='string'&&d.name.trim()&&d.name.length<=80)
    .slice(0,100).map(({id,name})=>({id,name}));
}
function makeSlot(item,directions){
  const {kind,prompt}=item||{};
  if(!['local','upload','cloud'].includes(kind)||typeof prompt!=='string'||!prompt.trim()||
    prompt.length>600||/[\n\r\0]/.test(prompt)) fail('请填写单行配图说明，最多 600 字');
  const slot={id:randomUUID(),kind,prompt:prompt.trim(),status:kind==='upload'?'waiting':'queued'};
  if(kind==='local'){
    const {direction='custom',frame='auto',count=1}=item;
    const template=directions.find(d=>d.id===direction);
    if(!template&&direction!=='custom')fail('所选风格暂不可用，请刷新生图台列表');
    if(typeof frame!=='string'||(frame!=='auto'&&!Object.hasOwn(frames,frame)))fail('画幅无效');
    if(!Number.isInteger(count)||count<1||count>3)fail('请选择 1 至 3 张候选');
    Object.assign(slot,{direction,style:template?.name||'自定义',frame,count,remaining:count});
  }
  return slot;
}
function candidates(slot){
  const list=slot.candidates||[];
  if(!slot.image||list.some(c=>c.image===slot.image))return list;
  const {image,kind,prompt,direction,frame,style}=slot;
  return [...list,{image,kind,prompt,direction,frame,style}];
}
function review(dir,input,directions=[]) {
  const {date,platform:p,index,text,action}=input;
  const {file,source,state,issue}=current(dir,date,p);
  if(!Number.isInteger(index)||!issue.platforms[p][index]||typeof text!=='string'||text.length>2000) fail('请选择文案');
  const checks=inspect(issue,p,text,index);
  const result=s=>({checks,plan:plan(issue,p,text),state:s,revision:s?.revision||''});
  if(action==='inspect') return result(state);
  if((state?.revision||'')!==input.revision) fail('审核记录已更新，请刷新后再试',409);
  let next=state;
  if(action==='verify'){
    if(input.confirmed!==true||checks.blockers.length) fail('请解决质检问题并亲自核对原始素材');
    if(!Array.isArray(input.slots)||input.slots.length>5) fail('每篇最多 5 张配图');
    const slots=input.slots.map(item=>makeSlot(item,directions));
    next={date,platform:p,source,index,text,slots,verifiedAt:stamp(),checks};
  } else {
    if(!state||index!==state.index||text!==state.text) fail('正文或版本已变化，请重新核验',409);
    if(action==='reset') {
      // Keep a private copy of prior human decisions and asset references.
      save(path.join(dir,'review-history',state.revision+'.json'),state);
      fs.unlinkSync(file);
      return result(null);
    }
    if(state.approvedAt) fail('请先撤销终审');
    if(action==='approve') {
      if(input.confirmed!==true||checks.blockers.length||state.slots.some(s=>s.status!=='ready'||!s.image||!s.acceptedAt))
        fail('每张配图都需要亲自检查');
      next.approvedAt=stamp();
    } else {
      const slot=state.slots.find(s=>s.id===input.slot);
      if(!slot) fail('配图不存在');
      if(action==='upload'&&slot.kind==='upload'){
        slot.candidates=candidates(slot).slice(-8);
        slot.image=savePng(dir,input.data);
        slot.status='ready';
        delete slot.acceptedAt;
      } else if(action==='accept'&&['ready','failed','waiting'].includes(slot.status)) {
        const list=candidates(slot);
        const pick=list.find(c=>c.image===(input.image||slot.image));
        if(!pick)fail('请先选一张可用的候选图');
        state.slots[state.slots.indexOf(slot)]={...pick,id:slot.id,status:'ready',candidates:list,acceptedAt:stamp()};
      } else if(action==='reselect'&&slot.acceptedAt&&slot.status==='ready'){
        delete slot.acceptedAt;
      } else if(action==='redo'&&['ready','failed','waiting'].includes(slot.status)){
        if(!input.plan&&slot.kind==='cloud')fail('请重新选择免费生图来源');
        const replacement=makeSlot(input.plan??slot,directions);
        replacement.candidates=candidates(slot).slice(-8);
        state.slots[state.slots.indexOf(slot)]=replacement;
      } else fail('当前操作不可用');
    }
  }
  if(action==='verify'&&state) save(path.join(dir,'review-history',state.revision+'.json'),state);
  next.revision=randomUUID();
  save(file,next);
  return result(next);
}

function claim(dir,kind) {
  const folder=path.join(dir,'reviews');
  if(!fs.existsSync(folder)) return null;
  for(const name of fs.readdirSync(folder).filter(n=>n.endsWith('.json')).sort()){
    const file=path.join(folder,name),state=read(file);
    if(!state?.verifiedAt||state.approvedAt) continue;
    for(const slot of state.slots) {
      if(slot.kind!==kind) continue;
      if(slot.status==='running'&&Date.now()-Date.parse(slot.startedAt)>30*60000){
        slot.status='failed';slot.error='任务超时，请检查生图台后重试';
        state.revision=randomUUID();save(file,state);
      }
      if(slot.status!=='queued') continue;
      if(!current(dir,state.date,state.platform).state) continue;
      slot.startedAt=stamp();slot.status='running';
      state.revision=randomUUID();save(file,state);
      const [width,height]=frames[slot.frame]||sizes[state.platform];
      return {date:state.date,platform:state.platform,id:slot.id,prompt:slot.prompt,width,height,direction:slot.direction||'custom'};
    }
  }
  return null;
}
function finish(dir,kind,input) {
  const {file,state}=current(dir,input.date,input.platform);
  const slot=state?.slots.find(s=>s.id===input.id&&s.kind===kind);
  if(!slot||slot.status!=='running'||state.approvedAt) fail('任务已取消或过期',409);
  if(input.data){
    slot.image=savePng(dir,input.data);
    slot.candidates=candidates(slot).slice(-9);
    slot.remaining=Math.max(0,(slot.remaining||1)-1);
    slot.status=slot.remaining?'queued':'ready';
    if(slot.remaining){
      slot.id=randomUUID();
      delete slot.image;
      delete slot.startedAt;
    }
  } else {
    slot.status='failed';slot.error=kind==='local'?'本地生图失败，请检查生图台':'免费生图失败或额度不足，未调用付费服务';
  }
  state.revision=randomUUID();save(file,state);
}
module.exports={studioDirections,review,summary,claim,finish,inspect};
