import type { Listing } from './hubModel';

export type EvidenceFilters = {
  salary: string;
  salaryFloor: number | null;
  experience: string;
  years: number | null;
  work: string;
  source: string;
  updated: string;
};
export const blankEvidenceFilters: EvidenceFilters = {
  salary: '', salaryFloor: null, experience: '', years: null, work: '', source: '', updated: '',
};

export const stated = (value?: string) =>
  !!value?.trim() && !/^(?:未知|未公开|未披露|未注明|待核验|待确认|待定|不详|面议|薪资面议|薪资未知|n\/?a|unknown|not disclosed|negotiable|—|-)$/i.test(value.trim());

// Never infer a location mode from the city, job title, employer or lack of information.
export function workMode(value?: string) {
  if (!stated(value) || /(?:不支持|不能|不可|非|无|not |no )\s*(?:远程|混合|remote|hybrid)/i.test(value!)) return 'unknown';
  if (/\bhybrid\b|混合办公|混合/i.test(value!)) return 'hybrid';
  const remote = /\bremote\b|远程/i.test(value!);
  const onsite = /on[ -]?site|in[ -]?office|现场|坐班|到岗|驻场|办公室/i.test(value!);
  return remote === onsite ? 'unknown' : remote ? 'remote' : 'onsite';
}

// A salary threshold can only use explicit CNY/RMB, monthly period and a lower bound.
// Other currencies, annual/13-salary offers, "up to", unknown and ambiguous text stay unknown.
export function monthlyCnyFloor(value?: string) {
  if (!stated(value)) return null;
  const text = value!.normalize('NFKC').trim().replace(/,/g, '');
  const match = text.match(/^(?:CNY|RMB|人民币)\s*(\d+(?:\.\d+)?)\s*([kK万千])?\s*(?:(?:[-–—~至])\s*(\d+(?:\.\d+)?)\s*([kK万千])?)?\s*(?:起)?\s*(?:\/\s*(?:月|month)|每月)$/i);
  if (!match) return null;
  const scale = (unit = '') => unit === '万' ? 10000 : /^(?:k|千)$/i.test(unit) ? 1000 : 1;
  const lo = Number(match[1]) * scale(match[2] || match[4]);
  const hi = match[3] ? Number(match[3]) * scale(match[4] || match[2]) : lo;
  return Number.isFinite(lo) && Number.isFinite(hi) && lo >= 0 && hi >= lo ? lo : null;
}

// Only clearly stated single ranges/minimum years. No estimate from seniority or title.
export function minimumYears(value?: string) {
  if (!stated(value)) return null;
  const text = value!.normalize('NFKC').trim();
  if (/^(?:经验不限|不限|不限经验|无经验要求|no experience required)$/i.test(text)) return 0;
  const match = text.match(/^(\d+(?:\.\d+)?)\s*(?:(?:[-–—~至])\s*(\d+(?:\.\d+)?)\s*)?(?:\+\s*)?(?:年|years?)\s*(?:以上|及以上|经验|工作经验|以上经验|及以上工作经验|\+)?$/i);
  if (!match) return null;
  const lo = Number(match[1]), hi = match[2] ? Number(match[2]) : lo;
  return Number.isFinite(lo) && lo <= hi && hi <= 100 ? lo : null;
}
export function sourceLabel(job: Listing) {
  return job.sourceName?.trim() || '来源未注明';
}

export function matchesEvidence(job: Listing, f: EvidenceFilters, now: number) {
  if (f.salary && (stated(job.pay) ? 'known' : 'unknown') !== f.salary) return false;
  if (f.salaryFloor !== null) {
    const low = monthlyCnyFloor(job.pay);
    if (low === null || low < f.salaryFloor) return false;
  }
  if (f.experience && (stated(job.experience) ? 'known' : 'unknown') !== f.experience) return false;
  if (f.years !== null) {
    const min = minimumYears(job.experience);
    if (min === null || min > f.years) return false;
  }
  if (f.work && f.work !== workMode(job.work)) return false;
  if (f.source && f.source !== sourceLabel(job)) return false;
  if (f.updated) {
    if (f.updated === 'unknown') return !job.start;
    const date = Date.parse(job.start + 'T00:00:00+08:00');
    const today = Math.floor((now + 8 * 3600000) / 86400000);
    const age = today - Math.floor((date + 8 * 3600000) / 86400000);
    if (!Number.isFinite(age) || age < 0 || age >= Number(f.updated)) return false;
  }
  return true;
}
