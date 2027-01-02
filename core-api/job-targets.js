'use strict';

const cities = ['广州', '深圳', '上海', '杭州'];
const sources = ['zhipin.com','liepin.com','zhaopin.com','careers.tencent.com','hr.163.com','job.xiaohongshu.com'];
const blocked = /外包|外派|派遣|驻场|驻点|驻厂|驻客|客户现场|技术支持|人力资源|劳务|人员派驻|按项目调配|全国出差|猎头|微服务|独立设计数据库|\bjava(?!script)|springboot/i;
function source(link) {
  try {
    const u = new URL(link);
    return u.protocol === 'https:' && !u.username && !u.password && !u.port &&
      sources.some(host => u.hostname === host || u.hostname.endsWith('.'+host));
  } catch { return false; }
}

// Only reviewed summaries belong here. Never infer a salary from a similar vacancy.
function targets(snapshot) {
  const jobs = [], seen = new Set();
  for (const row of snapshot.jobs) {
    const { company, title, city, pay, url, evidence, note, backend, direction, sourceName, experience, size } = row;
    if (!cities.includes(city) || !source(url) || (evidence && !source(evidence)) ||
        !company || !title || !note || !direction || !['未明示','基础了解','需确认'].includes(backend) ||
        blocked.test([company,title,note].join(' '))) continue;
    const range = /^(\d+)-(\d+)K(?:·\d+薪)?$/i.exec(pay);
    if (pay !== '' && (!range || +range[1] < 20 || +range[1] > +range[2])) continue;
    const key = new URL(url).href.replace('://m.zhipin.com/', '://www.zhipin.com/');
    const identity = key.includes('/zhaopin/') ? [company, title, city].join('|') : key;
    if (seen.has(identity)) continue;
    seen.add(identity);
    jobs.push({company,title,city,pay,url,evidence,note,backend,direction,sourceName,experience,size,
      tier: !range ? '待核薪' : +range[1] >= 25 ? '主投' : '兼容'});
  }
  return { date:snapshot.date, stats:snapshot.stats, jobs };
}
module.exports = { targets };
