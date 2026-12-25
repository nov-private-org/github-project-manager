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
