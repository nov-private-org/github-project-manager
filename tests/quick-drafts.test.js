'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const qd = require('../quick-drafts');
const styles = require('../scripts/draft-styles.json').platforms;

test('五平台风格卡齐备且含低门槛原始形态', () => {
  assert.deepEqual(Object.keys(qd.NAMES).sort(), ['bilibili', 'douyin', 'twitter', 'xianyu', 'xiaohongshu']);
  for (const p of qd.ALLOWED) assert.equal(styles[p].length, 3, p + ' 应有 3 张风格卡');
  assert.match(styles.douyin[0].name, /一张截图/);
  assert.match(styles.douyin[1].name, /录屏/);
  assert.match(styles.xiaohongshu[0].name, /单图截图/);
  assert.match(styles.bilibili[0].name, /纯文字/);
  assert.match(styles.bilibili[1].name, /屏录/);
});

test('promptFor 注入通用铁律、平台规则、风格卡与原始形态优先', () => {
  const msgs = qd.promptFor('bilibili', '健身 APP 周末 Swift 原型');
  const sys = msgs[0].content;
  assert.match(sys, /B站/);
  assert.match(sys, /一张截图/);
  assert.match(sys, /不默认要求精致视频/);
  assert.match(sys, /纯文字动态/);
  assert.match(msgs[1].content, /健身 APP 周末 Swift 原型/);
});

test('usable 拒绝空/重复/编造营销词文案', () => {
  assert.equal(qd.usable(['一张截图配一句钩子讲清训练记录怎么用', '第二步把动作库点开就能看到组数', '最后说清限制：还没上架 App Store'], 'douyin'), true);
  assert.equal(qd.usable(['短', '短', '短'], 'douyin'), false);
  assert.equal(qd.usable(['一条文案', '一条文案', '一条文案'], 'douyin'), false);
  assert.equal(qd.usable(['今天上线免费下载', '营收破万', '包售后'], 'douyin'), false);
});

const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const drafts=require('../drafts');
const topic='声声探，支持解析出合集和博主作品，快来试试吧';
const response={texts:['一张截图配一句钩子讲清训练记录怎么用','第二步把动作库点开就能看到组数','最后说清限制：还没上架 App Store'],model:'demo'};
function fixture(t){
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'gpm-quick-'));
  t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
  return {home,read:()=>JSON.parse(fs.readFileSync(path.join(home,'drafts','daily',drafts.fileOf('quick',drafts.today())),'utf8'))};
}
test('顺序生成，实时状态、部分成功、单平台重试保留其他版本',async t=>{
  const {home,read}=fixture(t);
  let resolve;
  const wait=new Promise(r=>{resolve=r});
  let i=0;
  const task=qd.start({home,topic,platforms:['douyin','xiaohongshu'],write:()=>++i===1?wait:undefined});
  assert.equal(qd.status(read()).current,'douyin');
  assert.deepEqual(qd.status(read()).waiting,['xiaohongshu']);
  assert.throws(()=>qd.start({home,topic}),/进行/);
  resolve(response);
  await task.done;
  const doc=read();
  assert.equal(qd.status(doc),undefined);
  assert.equal(doc.methods.douyin,'AI');
  assert.equal(doc.methods.xiaohongshu,'模板');
  assert.match(doc.problems.xiaohongshu,/合格/);
  assert.throws(()=>qd.start({home,topic,retry:'douyin'}),/变化/);
  await qd.start({home,topic,retry:'xiaohongshu',write:()=>({...response,texts:response.texts.map(s=>'新文案'+s)})}).done;
  assert.deepEqual(read().platforms.douyin,doc.platforms.douyin);
  assert.equal(read().methods.xiaohongshu,'AI');
});
test('停止显示过期进度，额度不足只保留原文，不循环填充句子',async t=>{
  const {home,read}=fixture(t);
  await qd.start({home,topic,write:()=>{throw Error('quota')}}).done;
  for(const p of qd.ALLOWED){
    assert.equal(read().problems[p],'免费模型未开启或额度不足');
    assert.equal(read().platforms[p].split(topic).length,2);
  }
  assert.equal(qd.status({progress:{started:Date.now()-105000}}),undefined);
});

test('叙述思路只注入指定结构，原片、例句和作者不进入提示词', async () => {
  const stories=require('../scripts/draft-stories.json');
  assert.equal(new Set(stories.map(s=>s.id)).size,6);
  for(const s of stories){
    assert.equal(s.steps.length,3);
    assert.equal(s.example.length,3);
    assert.match(s.url,/^https:\/\/www\.(douyin|bilibili)\.com\/video\//);
    const prompts=qd.promptFor('bilibili',topic,s.id);
    assert.ok(prompts[0].content.includes(s.steps.join(' → ')));
    assert.deepEqual(prompts[1],qd.promptFor('bilibili',topic)[1]);
    for(const value of [s.url,s.author,...s.example])assert.ok(!JSON.stringify(prompts).includes(value));
  }
  assert.throws(()=>qd.storyById('custom instructions'),{status:400});
  assert.throws(()=>qd.storyById({id:'demo'}),{status:400});
  assert.equal(qd.storyById(undefined),undefined);
  let calls=0;
  const result=await qd.compose('douyin',topic,messages=>{
    calls++;
    assert.match(messages[0].content,/先看结果/);
    return response;
  },'demo');
  assert.equal(calls,1);
  assert.equal(result.versions.length,3);
});
