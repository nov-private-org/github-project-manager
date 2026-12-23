// 灵感赛道标签：种子数据 + 云端库中的覆盖/新增条目；未收录的新灵感按关键词自动归类
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const TAGS = ['AI与技术', '自媒体与流量', '商业与变现', '产品与创业', '电商与渠道', '出海与海外',
  '世界与认知', '人性与情感', '成长与学习', '政策与规则', '投资与金融'];

const RULES = {
  'AI与技术': [/AI/i, /Agent/i, /模型/, /GPT/i, /提示词/, /编程/, /代码/, /技术/, /智能/, /显卡/, /算法/, /FDE/i, /转写/, /自动化/, /工作流/, /工程化/, /虚拟人/, /皮套/, /游戏/],
  '自媒体与流量': [/自媒体/, /博主/, /主播/, /直播/, /粉丝/, /起号/, /涨粉/, /流量/, /内容/, /账号/, /视频/, /抖音/, /B站|哔哩哔哩/, /油管|YouTube/i, /卖课/, /课程/, /观众/, /作品/, /爆火/, /走红/],
  '商业与变现': [/赚钱/, /变现/, /付费/, /收入/, /利润/, /成本/, /售价/, /定价/, /客户/, /获客/, /商业/, /生意/, /咨询/, /打赏/, /订单/, /暴利/, /销售/, /税后/],
  '产品与创业': [/产品/, /创业/, /工具/, /网站/, /平台/, /游戏/, /应用/, /App/i, /硬件/, /玩具/, /做一个/, /构想/, /点子/, /赛道/, /需求/],
  '电商与渠道': [/电商/, /淘宝/, /闲鱼/, /Shopify/i, /跨境/, /渠道/, /建站/, /外贸/, /供应链/, /批发/, /收款/, /小作坊/, /店铺/],
  '出海与海外': [/海外/, /出海/, /跨境/, /外贸/, /国外/, /美国/, /日本/, /东南亚/, /泰国/, /全球/, /跨国/, /YouTube|油管/i, /美国大厂/],
  '世界与认知': [/世界/, /社会/, /历史/, /文明/, /国家/, /贫富/, /阶层/, /教育/, /观念/, /思想/, /道德/, /制度/, /政策/, /宇宙/, /认知/, /履历/, /身份/, /文化/],
  '人性与情感': [/人性/, /心理/, /情感/, /情绪/, /陪伴/, /关系/, /婚姻/, /恋爱/, /敏感/, /信任/, /魅力/, /颜值/, /焦虑/, /反感/, /精神/],
  '成长与学习': [/学习/, /成长/, /能力/, /方法/, /效率/, /职业/, /岗位/, /职场/, /就业/, /表达/, /判断力/, /经验/, /认知升级/],
  '政策与规则': [/政策/, /法律/, /合规/, /监管/, /诈骗/, /边界/, /社保/, /法规/, /合法/, /造假/, /制度/],
  '投资与金融': [/投资/, /金融/, /股票/, /理财/, /杠杆/, /基金/, /财经/, /财务/, /资产/, /回款/, /美元/],
};

const SEED_FILE = path.join(__dirname, 'idea-tags.seed.json');
const FILE = path.join(os.homedir(), '.repo-board', 'idea-tags.json');
let seed = null;
let lastRaw = '';
let overrides = null;

function loadSeed() {
  if (seed) return seed;
  try { seed = JSON.parse(fs.readFileSync(SEED_FILE, 'utf8')); } catch { seed = {}; }
  return seed;
}
function loadOverrides() {
  let raw = '';
  try { raw = fs.readFileSync(FILE, 'utf8'); } catch {}
  if (raw !== lastRaw || !overrides) {
    lastRaw = raw;
    try { overrides = raw ? JSON.parse(raw) : {}; } catch { overrides = {}; }
  }
  return overrides;
}
function saveOverrides(data) {
  overrides = data;
  try {
    lastRaw = JSON.stringify(data);
    fs.writeFileSync(FILE, lastRaw);
  } catch {}
}
function inferText(text) {
  const s = String(text || '');
  return TAGS.filter(t => RULES[t].some(re => re.test(s))).slice(0, 3);
}
function infer(idea) {
  return inferText([idea.title, idea.lesson, String(idea.detail || '').slice(0, 600)].filter(Boolean).join(' '));
}
function attach(data) {
  if (!data?.ideas?.length) return data;
  const seedMap = loadSeed();
  const over = loadOverrides();
  let dirty = false;
  for (const idea of data.ideas) {
    let tags = over[idea.key] || seedMap[idea.key];
    if (!tags) {
      tags = infer(idea);
      over[idea.key] = tags;
      dirty = true;
    }
    idea.tags = tags;
  }
  if (dirty) saveOverrides(over);
  return data;
}
module.exports = { attach, TAGS, infer, inferText };
