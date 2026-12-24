/* 灵感分类体系（与 core-api/classify.js 保持一致，页面加载后会用服务端分类表覆盖） */
export const CATEGORIES: Record<string, string[]> = {
  '做产品': ['调解 APP', 'AI 工具', '效率工具', '内容社区', '电商渠道', '商业模式', '其他产品'],
  '做自媒体': ['卖课与知识付费', '短视频起号', '直播与陪伴', '选题文案', '其他自媒体'],
  '了解世界': ['新闻信息', '行业与趋势', '人性与认知', '政策与地缘', '其他见闻'],
  '待定': ['未分类', '情绪与噪音', '纯收藏'],
};
export const DIRECTIONS = Object.keys(CATEGORIES);
