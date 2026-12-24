'use strict';

/* 灵感分类体系：一级=方向（做产品/做自媒体/了解世界/待定），二级=细分类型 */
const CATEGORIES = Object.freeze({
  '做产品': ['调解 APP', 'AI 工具', '效率工具', '内容社区', '电商渠道', '商业模式', '其他产品'],
  '做自媒体': ['卖课与知识付费', '短视频起号', '直播与陪伴', '选题文案', '其他自媒体'],
  '了解世界': ['新闻信息', '行业与趋势', '人性与认知', '政策与地缘', '其他见闻'],
  '待定': ['未分类', '情绪与噪音', '纯收藏'],
});
const DIRECTIONS = Object.freeze(Object.keys(CATEGORIES));
const ALL_CATEGORIES = Object.freeze(DIRECTIONS.flatMap(d => CATEGORIES[d].map(c => `${d} / ${c}`)));

/* 关键词规则按优先级排列：命中即归类，未命中留「待定 / 未分类」让人或 AI 再判 */
const RULES = [
  ['做产品', '调解 APP', ['宿舍', '合租', '租客', '租住', '调解', '蟑螂', '垃圾不丢', '抽烟', '洗衣机', '厨房', '房东', '噪音', '邻里']],
  ['做产品', 'AI 工具', ['声卡', '降噪', '提词器', '直播伴侣', 'ai陪伴', 'ai 陪伴', '模型', 'agent', '转写', '语音', '插件', '工作流', '自动整理', '语音转文字']],
  ['做产品', '效率工具', ['工具', '软件', '小程序', 'app', '自动化', '看板', '管理器', '清理', 'vpn', '机场', '平替']],
  ['做产品', '内容社区', ['社区', '论坛', '帖子', '评论', '交流平台']],
  ['做产品', '电商渠道', ['卖货', '电商', '淘宝', '跨境', '供货', '批发', '渠道合作', '进货', '卖壁纸']],
  ['做产品', '商业模式', ['蓝海', '红海', '利润', '变现', '客户群体', '定位', '竞品', '创业', '付费意愿', '第一桶金', '生意', '赚钱', '测评', '商单', '产业链', '灰色', '开源', '对标', '同行']],
  ['做自媒体', '卖课与知识付费', ['卖课', '知识付费', '课程', '教学', '培训', 'AI教学', 'ai教学', '付费内容']],
  ['做自媒体', '短视频起号', ['起号', '抖音', '短视频', 'xqc', '推流', '流量', '剪辑', 'B站', 'b站', '小红书', '怎么火', 'title', '粉丝']],
  ['做自媒体', '直播与陪伴', ['直播', '情绪价值', '陪伴', '话术', '观众', '主播', '连麦', '糖爹']],
  ['做自媒体', '选题文案', ['选题', '文案', '标题', '脚本', '内容形式', '内容输出']],
  ['了解世界', '新闻信息', ['新闻', '资讯', '盘前', '日报', '消息', '热点', '事件']],
  ['了解世界', '行业与趋势', ['行业', '趋势', '未来', '普及', '消失', '兴起', '硬件', '软件行业', '市场', '行情', '价格', '工资', '就业', '面试', '招java', '各行各业']],
  ['了解世界', '政策与地缘', ['政策', '法规', '法律', '国务院', '法院', '国家', '服务器', '亚洲服', '美服', '关税', '民意']],
  ['了解世界', '人性与认知', ['人性', '认知', '阶层', '资本', '韭菜', '傻子', '世界观', '地球on', '游戏', '精神控制', '宗教', '哲学', '道德', '演讲', '恐惧', '自信', '感悟', '学习', '记忆', '背诵', '良心', '混乱', '讨厌', '身份']],
];

function autoClassify(text = '') {
  const t = String(text || '').toLowerCase();
  for (const [direction, category, words] of RULES) {
    for (const w of words) {
      if (t.includes(w.toLowerCase())) return { direction, category, matched: w };
    }
  }
  return { direction: '待定', category: '未分类', matched: '' };
}

function isValidCategory(direction, category) {
  return !!CATEGORIES[direction] && CATEGORIES[direction].includes(category);
}

/* 中文 2-gram + 英文/数字词，用于关键词检索打分 */
function tokens(text = '') {
  const t = String(text || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ');
  const out = new Set();
  for (const w of t.split(/\s+/).filter(Boolean)) {
    if (/^[a-z0-9]{2,}$/.test(w)) out.add(w);
    const cjk = w.replace(/[^a-z0-9\u4e00-\u9fff]/g, '');
    for (let i = 0; i < cjk.length - 1; i++) {
      const bi = cjk.slice(i, i + 2);
      if (!/^[的地得是我你他这那了在不也都就人个]/.test(bi)) out.add(bi);
    }
    if (cjk.length >= 3) out.add(cjk);
  }
  return [...out];
}

function score(text, queryTokens) {
  if (!queryTokens.length) return 0;
  const t = String(text || '').toLowerCase();
  let s = 0;
  for (const tok of queryTokens) if (t.includes(tok)) s += tok.length > 2 ? 3 : 1;
  return s;
}

module.exports = { DIRECTIONS, CATEGORIES, ALL_CATEGORIES, autoClassify, isValidCategory, tokens, score };
