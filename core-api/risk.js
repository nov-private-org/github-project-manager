'use strict';

const RISK_PATTERNS = [
  ['rm_rf', /\brm\s+-[a-z]*r[a-z]*f[a-z]*\s+/i],
  ['pipe_shell', /\b(?:curl|wget)\b[^\n|;]*\|\s*(?:sudo\s+)?(?:\/usr\/bin\/)?(?:ba|z|da)?sh\b/i],
  ['auth_json', /auth\.json/i],
  ['env_file', /(?:^|[\s/])\.env(?:\b|[^a-z])/i],
  ['secret_exfil', /(?:exfiltrat|upload|send|post|外发|发送|上传|传出)[\s\S]{0,50}(?:secret|token|api[_-]?key|private[_ -]?key|密钥|令牌|私钥)|(?:secret|token|api[_-]?key|密钥|令牌)[\s\S]{0,30}(?:外发|泄露|发送到|上传到)/i],
  ['drop_table', /\bDROP\s+TABLE\b/i],
  ['delete_repo', /删除仓库|删库|delete[_ -]?repo(?:sitory)?\b|rm\s+-rf\s+\.git\b/i],
  ['internal_url', /https?:\/\/(?:localhost|0\.0\.0\.0|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|169\.254\.\d+\.\d+|172\.(?:1[6-9]|2\d|3[01])\.\d+\.\d+)(?::\d+)?/i],
];

function scanRisk(texts) {
  const joined = (Array.isArray(texts) ? texts : [texts]).filter(Boolean).join('\n');
  const flags = [];
  for (const [flag, re] of RISK_PATTERNS) {
    if (re.test(joined)) flags.push(flag);
  }
  return [...new Set(flags)];
}

function isValidHttpsUrl(value) {
  if (typeof value !== 'string' || value.length > 2048) return false;
  try {
    const u = new URL(value);
    if (u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase();
    if (host === 'localhost' || host === '0.0.0.0' || /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host)) return false;
    return true;
  } catch {
    return false;
  }
}

function validateUrlList(value, field, max = 50) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > max) {
    const e = new Error(`${field} 必须是长度不超过 ${max} 的 https URL 数组`);
    e.status = 400;
    throw e;
  }
  for (const u of value) {
    if (!isValidHttpsUrl(u)) {
      const e = new Error(`${field} 仅允许合法的公网 https: 链接: ${String(u).slice(0, 80)}`);
      e.status = 400;
      throw e;
    }
  }
  return [...new Set(value)];
}

module.exports = { scanRisk, isValidHttpsUrl, validateUrlList };
