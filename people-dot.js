'use strict';

function publicLink(value) {
  if (typeof value !== 'string' || value.length > 500) return false;
  try {
    const u = new URL(value);
    return u.protocol === 'https:' && !u.username && !u.password && !u.port &&
      /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(u.hostname) && !/\.(local|localhost|internal)$/i.test(u.hostname);
  } catch { return false; }
}

async function readPilot(gh) {
  const file = await gh('GET','/repos/nov-private-org/competitor-flow/contents/people.json?ref=codex%2Fdot-people');
  if (file.type !== 'file' || file.size > 32000 || file.encoding !== 'base64') throw Error('回传文件异常');
  const {id,name,report} = JSON.parse(Buffer.from(file.content,'base64').toString());
  if (id !== 'qingque-01' || name !== '青雀') throw Error('任务不匹配');
  if (report === null) return {report:null};
  const {result,sources,usage} = report;
  if (typeof result !== 'string' || !result.trim() || result.length > 6000 ||
      typeof usage !== 'string' || !usage.trim() || usage.length > 300 ||
      !Array.isArray(sources) || !sources.length || sources.length > 3 || !sources.every(publicLink))
    throw Error('报告格式异常');
  return {report:{result,sources,usage}};
}
module.exports = {readPilot};
