import {blank,has,tailor,termsFor} from '../apps/resume/model.ts';

export const roles=[
  {name:'数据分析',terms:'SQL, Tableau, Python',jd:'Build weekly dashboards in Tableau and write SQL. Python is a plus.'},
  {name:'客户成功',terms:'onboarding, training, CRM',jd:'Own client onboarding, run training sessions and keep CRM records up to date.'}
];
export const facts=[
  'Prepared the weekly operations report.',
  'Built a Tableau dashboard using SQL to track weekly orders.',
  'Led onboarding and training for eight new clients.'
];

export function previewRole(index:number){
  const role=roles[index];
  const copy=tailor({...blank(),jd:role.jd,terms:role.terms,work:['Project team',...facts].join('\n')},
    '演示',role.name,role.jd);
  return {lines:copy.work.split('\n').slice(1),missing:termsFor(copy).filter(t=>!has(copy.work,t))};
}
