import trade from './trade.json';
export const labels = [
  '食品及活畜',
  '饮料与烟草',
  '非食用原料（不含燃料）',
  '矿物燃料及相关产品',
  '动植物油脂',
  '化学品',
  '按材料分类的制成品',
  '机械和运输设备',
  '杂项制成品',
  '其他未分类交易',
];
export const dataset: Record<string, { id: number; M?: Record<string, number>; X?: Record<string, number> }> =
  trade;
export const money = (n: number) =>
  n >= 1e12
    ? (n / 1e12).toFixed(2) + ' 万亿'
    : n >= 1e8
      ? (n / 1e8).toLocaleString('zh-CN', { maximumFractionDigits: 1 }) + ' 亿'
      : (n / 10000).toLocaleString('zh-CN', { maximumFractionDigits: 1 }) + ' 万';
