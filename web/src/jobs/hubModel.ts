import type { Job } from './rules';
import type { ResumeProps } from './simple-resume/types';
import { migrateResume } from './simple-resume/resumeMigrate.ts';
import { has, rankEvidence, parse, type Resume } from '../blue/apps/resume/model.ts';

export const cities = ['北京', '上海', '广州', '深圳', '杭州'];
export const directions = ['AI Agent', 'AI 前端', 'AI Native', '前端', '后端', '全栈', 'AI 应用'];
export type Listing = Job & {
  company: string;
  roles: string[];
  topics: string[];
  team: string;
  experience: string;
  checkedAt: number;
  focus?: string;
  stale: boolean;
  direct: boolean;
  postId?: string;
  proof?: 'status' | 'id' | 'detail';
  dateType?: 'published';
  firstPosted?: string;
  review?: string;
  priorityUntil?: number;
  detailAt?: number;
  importedAt?: number;
  check?: 'matched' | 'unknown';
};
export type Scope = {
  name: string;
  pages: number;
  scanned?: number;
  total?: number;
  received?: number;
  overlap?: number;
  pending: boolean;
  verifying?: { checked: number; total: number };
  failed: boolean;
  at: number;
};
export type Board = {
  jobs: Listing[];
  refreshing?: boolean;
  coverage?: Scope[];
  at: number;
  due: boolean;
  retryAt: number;
  failed: string[];
  companies: string[];
};
export type Version = { id: string; doc: ResumeProps; job?: Listing; updated: number };
export const baseId = 'base';
export const libraryKey = 'gpm.jobs.versions.v1';
export const emptyBase = (): Version => ({
  id: baseId,
  doc: migrateResume({ name: '基础简历' }),
  updated: 0,
});

export function rankReason(job: Listing, now: number) {
  if (job.source === 'manual-import') return '手工导入 · 待核验';
  return job.review || (!job.priorityUntil || job.priorityUntil <= now ? '待复核' : '');
}
export function currentListing(job: Listing, now: number) {
  if (job.source === 'manual-import') return !job.end || job.end >= new Date(now + 8 * 3600000).toISOString().slice(0, 10);
  return now < Math.min(job.checkedAt + 86400000, job.hideAt || Infinity);
}
export function filterJobs(rows: Listing[], city: string, role: string, company: string, text: string) {
  const tokens = text
    .toLowerCase()
    .replace(/全站/g, '全栈')
    .replace(/ai[- ]?前端/g, 'ai 前端')
    .replace(/ai[- ]?native/g, 'ai native')
    .replace(/ai[- ]?agent/g, 'ai agent')
    .split(/[\s，,、]+/)
    .filter(Boolean);
  return rows.filter((j) => {
    if (city && !j.city.split(' / ').includes(city)) return false;
    if (role && !j.roles.includes(role)) return false;
    if (company && j.company !== company) return false;
    const body = [j.company, j.city, j.title, j.team, ...j.roles, ...j.skills, ...j.topics]
      .join(' ')
      .toLowerCase();
    return tokens.every((t) => body.includes(t));
  });
}
// Alternate employers so a single high-volume source cannot occupy the whole first screen.
export function mixEmployers(rows: Listing[]) {
  const count = new Map<string, number>();
  return rows
    .map((row) => {
      const n = count.get(row.company) || 0;
      count.set(row.company, n + 1);
      return { row, n };
    })
    .sort((a, b) => a.n - b.n)
    .map((x) => x.row);
}

export function roleTerms(job: Listing) {
  return [
    ...new Set([
      ...job.skills,
      ...job.topics,
      ...job.roles.flatMap((r) => (r === 'AI Agent' ? ['Agent'] : r === 'AI 前端' ? ['前端'] : [r])),
    ]),
  ].slice(0, 26);
}

export function evidence(doc: ResumeProps) {
  const text: string[] = [];
  for (const id of doc.sectionOrder || []) {
    if (doc.hiddenSections?.includes(id)) continue;
    if (id === 'skills') text.push(...doc.skills.map((x) => x.value));
    else if (id === 'workHistory')
      for (const x of doc.workHistory)
        text.push(
          x.role || '',
          x.hideTechStack ? '' : x.techStack || '',
          ...(x.bullets || []).map((b) => b.value),
        );
    else if (id === 'projectExperience')
      for (const x of doc.projectExperience)
        text.push(
          x.name || '',
          x.introduction || '',
          ...[...(x.mainWork || []), ...(x.results || [])].map((b) => b.value),
        );
    else if (id === 'education')
      text.push(
        doc.education.school || '',
        doc.education.degree || '',
        doc.education.major || '',
        doc.education.description || '',
      );
    else
      for (const item of doc.customSections?.find((s) => 'custom:' + s.id === id)?.items || [])
        text.push(item.value || '', item.title || '', item.description || '');
  }
  return text.join('\n').trim();
}
export function compare(doc: ResumeProps, job: Listing) {
  const body = evidence(doc);
  const terms = roleTerms(job);
  const hits = terms.filter((t) => has(body, t));
  return { hits, missing: terms.filter((t) => !hits.includes(t)) };
}
export function makeVersion(base: ResumeProps, job: Listing): Version {
  const doc = structuredClone(base);
  const terms = roleTerms(job);
  const ranked = (points: { value: string }[] = []) => rankEvidence(points, terms, (x) => x.value);
  doc.name = job.company + ' · ' + job.title;
  doc.contact.career = job.title;
  doc.skills = ranked(doc.skills);
  for (const work of doc.workHistory) work.bullets = ranked(work.bullets);
  for (const project of doc.projectExperience) {
    project.mainWork = ranked(project.mainWork);
    project.results = ranked(project.results);
  }
  doc.projectExperience = rankEvidence(doc.projectExperience, terms, (p) =>
    [p.name, p.introduction, ...[...(p.mainWork || []), ...(p.results || [])].map((x) => x.value)].join(' '),
  );
  return { doc, job, id: job.id, updated: Date.now() };
}

const points = (text: string) =>
  text
    .split(/\r?\n/)
    .filter((t) => t.trim())
    .map((value) => ({ value }));
export function fromWorkshop(old: Resume): ResumeProps {
  const customSections = [
    { id: 'bio', title: '个人简介', displayMode: 'plain', items: points(old.bio) },
    { id: 'link', title: '个人网站', displayMode: 'plain', items: points(old.link) },
  ].filter((s) => s.items.length);
  const groups = (text: string) =>
    text
      .split(/\n\s*\n/)
      .filter((b) => b.trim())
      .map((block) => block.trim().split('\n'));
  return migrateResume({
    name: old.label,
    contact: { name: old.name, career: old.role, email: old.email, phone: old.phone, location: old.city },
    skills: points(old.skills.replace(/[、，,]/g, '\n')),
    education: { description: old.education },
    workHistory: groups(old.work).map(([company, ...body]) => ({
      company,
      bullets: points(body.join('\n')),
    })),
    projectExperience: groups(old.projects).map(([name, ...body]) => ({
      name,
      mainWork: points(body.join('\n')),
    })),
    customSections,
    theme: { heading2Color: old.color },
  });
}

export function importDoc(raw: string): ResumeProps[] {
  if (raw.length > 2_000_000) throw Error('简历文件不能超过 2 MB');
  const value = JSON.parse(raw.trim().replace(/^\uFEFF/, ''));
  if (Array.isArray(value) && value[0]?.label) {
    const clean = parse(raw).filter((item) => !item.sample);
    if (!clean.length) throw Error('这份备份里只有示例简历');
    return clean.map(fromWorkshop);
  }
  const list = Array.isArray(value) ? value : [value];
  if (!list.length || list.length > 100) throw Error('简历数量无效');
  return list.map((d) => {
    if (
      !d ||
      !d.contact ||
      typeof d.contact !== 'object' ||
      Array.isArray(d.contact) ||
      !['skills', 'workHistory', 'projectExperience', 'experience', 'education'].some((k) => k in d)
    )
      throw Error('不是 Simple Resume 简历');
    const doc = migrateResume(d);
    const valid = (r: object, keys: string[]) =>
      keys.every((k) => !(k in r) || typeof (r as Record<string, unknown>)[k] === 'string');
    if (
      !valid(doc.contact, ['name', 'age', 'phone', 'email', 'career', 'address', 'location']) ||
      !valid(doc.education, ['degree', 'major', 'school', 'startDate', 'endDate', 'description']) ||
      doc.workHistory.some((x) => !valid(x, ['company', 'role', 'dateRange', 'techStack'])) ||
      doc.projectExperience.some((x) => !valid(x, ['name', 'dateRange', 'introduction']))
    )
      throw Error('简历内容格式错误');
    for (const key of ['heading1Color', 'heading2Color', 'heading3Color'] as const) {
      if (doc.theme && !/^#[a-fA-F0-9]{3,8}$/.test(doc.theme[key] || '')) delete doc.theme[key];
    }
    return doc;
  });
}
export function readLibrary(): { list: Version[]; blocked: boolean } {
  try {
    const raw = localStorage.getItem(libraryKey);
    if (!raw) return { list: [emptyBase()], blocked: false };
    const list = JSON.parse(raw);
    if (
      !Array.isArray(list) ||
      list[0]?.id !== baseId ||
      !list.every((x) => typeof x?.id === 'string' && x.doc && (x.id === baseId || x.job?.id === x.id))
    )
      throw Error();
    return { list: list.map((x) => ({ ...x, doc: importDoc(JSON.stringify(x.doc))[0] })), blocked: false };
  } catch {
    return { list: [emptyBase()], blocked: true };
  }
}
