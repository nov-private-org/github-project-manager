export type Job = {
  id: string;
  title: string;
  url: string;
  city: string;
  band: number;
  end: string;
  start: string;
  work: string;
  skills: string[];
  source: 'official' | 'direct' | 'headhunter';
  activeAt?: string;
  verified?: boolean;
};
export function visible(job: Job, channel: string, today: string, now: number) {
  if (job.end < today || job.start > today) return false;
  if (job.source === 'official') return channel === 'official';
  if (!job.verified) return false;
  const elapsed = now - Date.parse(job.activeAt || '');
  return channel === job.source && elapsed >= 0 && elapsed < 14 * 86400000;
}
export function matches(job: Job, query: string) {
  const text = [
    job.title,
    job.city,
    job.id,
    '渣打银行 Standard Chartered',
    job.skills.includes('Risk') ? '风控 风险' : '',
    job.work,
    job.work.includes('Hybrid') ? '混合办公' : '',
    'Band' + job.band,
    ...job.skills,
  ]
    .join(' ')
    .toLowerCase();
  return query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word));
}
export function matchingSkills(job: Job, resume: string) {
  const words = new Set(resume.toLowerCase().match(/[a-z0-9+#]+/g));
  return job.skills.filter((s) =>
    s
      .toLowerCase()
      .split(' ')
      .every((k) => words.has(k)),
  );
}
