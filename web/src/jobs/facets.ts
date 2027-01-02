export type Vacancy = {
  title:string; company:string; city:string; url:string; sourceName:string;
  size?:string; group?:string; ownership?:string; industry?:string; staff?:string;
  direction?:string; signals?:string[]; pay?:string; note?:string; backend?:string;
};
export const unknown='未披露';
const industries:[string,RegExp][]=[
  ['电商',/电商|电子商务/],['互联网',/互联网/],['制造业',/制造|机械|工业|仪器|通用设备|专用设备|自动化|电器|零部件/],
  ['软件与 IT',/软件|IT服务|计算机服务/],['电子与通信',/电子(?!商务)|通信|硬件|芯片|半导体|集成电路/],
  ['AI 与数据',/人工智能|大数据/],['金融',/金融|证券|保险|投资/],['游戏',/游戏/],['医疗',/医疗|制药/],
  ['能源',/新能源|电力|储能/],['人力服务',/人力资源/],
];
function scale(size=''){
  const n=Number(size.match(/^\d+/)?.[0]);
  if(!size||!Number.isFinite(n))return unknown;
  return n<100?'不足 100 人':n<500?'100–499 人':n<1000?'500–999 人':n<10000?'千人规模':'万人以上';
}
export function describe(j:Vacancy){
  const company=j.company;
  const platform=j.sourceName.includes('BOSS')?'BOSS 直聘':j.sourceName.includes('官网')?'企业官网':j.sourceName;
  const industry=industries.filter(([,r])=>r.test(j.industry||'')).map(([s])=>s);
  const owner=j.ownership==='民营'?'民营 / 私企':j.ownership==='外商独资'?'外企独资':j.ownership;
  const city=['广州','深圳','上海','杭州','北京','成都','武汉','苏州','西安','南京','重庆'].filter(c=>j.city.includes(c));
  const roles=[...new Set([...(j.signals||[]),...(j.direction?[j.direction]:[])])];
  const group=j.group||(/^(腾讯|蚂蚁集团|网易|美团|携程|小红书|字节跳动|阿里巴巴|阿里云|京东|百度|华为|小米|快手|滴滴)/.test(company)?'大厂':'未标注');
  return {
    '招聘平台':[platform],
    '岗位方向':roles.length?roles:['其他 / 待识别'],
    '公司性质':[owner||unknown],
    '人员规模':[scale(j.size)],
    '企业标签':[group],
    '所属行业':industry.length?industry:[j.industry?'其他行业':unknown],
    '用工方式':[j.staff||'待核实'],
    '工作城市':city.length?city:['其他地区'],
  };
}
export type Tags=ReturnType<typeof describe>;
export type Key=keyof Tags;
export type Picks=Partial<Record<Key,string[]>>;
export function refine<T extends {tags:Tags}>(items:T[],keys:Key[],picks:Picks){
  const counts=new Map(keys.map(k=>[k,new Map<string,number>()]));
  const rows=items.filter(({tags})=>{
    const misses=keys.filter(k=>picks[k]?.length&&!tags[k].some(t=>picks[k]?.includes(t)));
    for(const k of keys){
      if(misses.length && (misses.length>1||misses[0]!==k))continue;
      const bucket=counts.get(k)!;
      for(const t of ['',...tags[k]])bucket.set(t,(bucket.get(t)||0)+1);
    }
    return !misses.length;
  });
  return {rows,counts};
}
