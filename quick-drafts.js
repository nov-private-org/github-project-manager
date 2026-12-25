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

function promptFor(platform, topic) {
  const guide = fs.readFileSync(path.join(__dirname, 'docs', '平台文案模板.md'), 'utf8');
  const sections = guide.split(/^## /m);
  const common = sections.find(s => s.startsWith('通用铁律')) || '';
  const rules = sections.find(s => s.startsWith(NAMES[platform])) || '';
  const cards = STYLES[platform] || [];
  return [
    { role: 'system', content: [
      `请给独立开发者写三条不同角度、可直接发的原创中文${NAMES[platform]}文案。只返回 JSON 对象 {"texts":["","",""]}，按给定风格卡顺序。`,
      common, rules,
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

async function generate({ topic, platforms, home, chatWithFallback, parseJsonLoose, logger = console }) {
  const cleanTopic = String(topic || '').trim().slice(0, 120);
  if (cleanTopic.length < 4) throw Object.assign(new Error('请写清楚要备稿的产品或想法（至少 4 个字）'), { status: 400 });
  const picked = [...new Set(Array.isArray(platforms) ? platforms.map(String) : ALLOWED)]
    .filter(p => ALLOWED.includes(p));
  if (!picked.length) throw Object.assign(new Error('至少选一个平台'), { status: 400 });
  if (typeof chatWithFallback !== 'function') throw Object.assign(new Error('模型网关不可用'), { status: 503 });

  const dir = path.join(home, 'drafts', 'daily');
  const date = drafts.today();
  const versions = {};
  const methods = {};
  const models = {};
  for (const platform of picked) {
    const messages = promptFor(platform, cleanTopic);
    let res = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        res = await chatWithFallback(messages, {
          maxTokens: 1800, temperature: 0.3, timeout: 90000, noThinking: true,
          providerId: 'modelscope', model: process.env.GPM_GROUP_MODEL || 'deepseek-ai/DeepSeek-V4.1-Flash-1017',
          strictProvider: true,
        });
        break;
      } catch (e) {
        if (attempt === 0 && /指定的供应商不可调用|没有可调用的模型/.test(String(e.message || e))) {
          await new Promise(r => setTimeout(r, 2000));
          continue;
        }
        logger.warn?.('[quick-drafts] 模型失败:', platform, String(e.message || e).slice(0, 140));
      }
    }
    const json = res && parseJsonLoose ? parseJsonLoose(res.text) : null;
    const texts = json && Array.isArray(json.texts) ? json.texts : null;
    if (!texts || !usable(texts, platform)) {
      // 模型不可用时用事实模板兜底，保证仍有原始形态可发
      versions[platform] = (STYLES[platform] || []).map(c => ({ style: c.name, text: String(c.template || '').replace(/\{(\w+)\}/g, cleanTopic) }));
      methods[platform] = '模板';
      continue;
    }
    versions[platform] = (STYLES[platform] || []).map((c, i) => ({ style: c.name, text: texts[i].trim() }));
    methods[platform] = 'AI';
    models[platform] = res.model || '';
  }

  const doc = { line: 'quick', date, topic: cleanTopic.slice(0, 48), platforms: versions, methods, models, sources: [] };
  const target = path.join(dir, drafts.fileOf('quick', date));
  try { fs.unlinkSync(target); } catch { /* 首次 */ }
  drafts.install(dir, doc, []);
  return { ok: true, line: 'quick', date, platforms: picked, methods, models };
}

module.exports = { generate, ALLOWED, NAMES, promptFor, usable };
