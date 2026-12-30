export const storageKey = 'bol:media21:v1';
export const platforms = ['小红书', '闲鱼', '抖音', 'B 站'];
export const units = ['阅读', '浏览', '播放', '播放'];
export const stages = ['待记录', '生根', '发芽', '开花', '结果'];
export type Counts = {f: number | null; v: number | null};
export type Account = {dates: string[]; first: string; daily: Record<string, Counts>};
export type Garden = Account[];

const day = 86400000;
export function beijingDay(now = Date.now()) {
  return new Date(now + 8 * 3600000).toISOString().slice(0, 10);
}
export function emptyGarden(): Garden {
  return platforms.map(() => ({dates: ['', '', '', ''], first: '', daily: {}}));
}
function validDate(value: unknown, today: string) {
  return typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value) && value <= today &&
    value >= '0001-01-01' && Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value;
}
function validCount(n: unknown) {
  return n === null || (typeof n === 'number' && Number.isSafeInteger(n) && n >= 0);
}
function validate(a: Account, today: string) {
  if (!Array.isArray(a?.dates) || a.dates.length !== 4 ||
      ![...a.dates, a.first].every(d => d === '' || validDate(d, today))) {
    throw Error('请核对里程碑日期，最晚可记到今天。');
  }
  const [start, , bloom] = a.dates;
  if (start && [...a.dates.slice(1), a.first].some(d => d && d < start)) {
    throw Error('首次发布或上架不能晚于后续事件。');
  }
  if (a.first && bloom && a.first > bloom) throw Error('首次带粉或询价不能晚于第二次。');
  if (!a.daily || typeof a.daily !== 'object' || Array.isArray(a.daily)) throw Error('每日记录格式不正确。');
  for (const [date, counts] of Object.entries(a.daily)) {
    if (!validDate(date, today)) throw Error('请选择今天或更早的记录日期。');
    if (!validCount(counts?.f) || !validCount(counts?.v)) throw Error('粉丝和流量请填非负整数，未知可留空。');
  }
}
export function readGarden(raw: string | null, today = beijingDay()): Garden {
  if (raw === null) return emptyGarden();
  const data = JSON.parse(raw);
  if (!Array.isArray(data) || data.length !== platforms.length) throw Error('四个平台的记录格式不正确。');
  data.forEach(a => validate(a, today));
  return data;
}

export function saveAccount(store: Pick<Storage, 'getItem' | 'setItem'>, index: number, original: Account,
  changes: Account, today = beijingDay()) {
  validate(changes, today);
  const current = readGarden(store.getItem(storageKey), today);
  if (JSON.stringify(current[index]) !== JSON.stringify(original)) {
    throw Error('这个账号的记录刚刚有更新，请取消后重新打开。');
  }
  current[index] = changes;
  try {
    store.setItem(storageKey, JSON.stringify(current));
  } catch {
    throw Error('保存失败，请检查浏览器的存储权限和可用空间。输入已保留。');
  }
  return current;
}

export function progress(a: Account, today: string) {
  const yesterday = new Date(Date.parse(today) - day).toISOString().slice(0, 10);
  const {f = null, v = null} = a.daily[today] ?? {};
  const prev = a.daily[yesterday];
  const delta = f != null && prev?.f != null ? f - prev.f : null;
  const moreViews = v != null && prev?.v != null && v > prev.v;
  const days = a.dates[0] ? (Date.parse(today) - Date.parse(a.dates[0])) / day : null;
  // Direct evidence of a later milestone counts even if the earlier dates are unknown.
  const stage = a.dates.reduce((last, d, i) => d && d <= today ? i + 1 : last, 0);
  let image = 'life' + stage;
  if (stage === 3 && f != null && v != null) {
    const height = [100, 1000, 10000].filter(t => f >= t).length;
    const flowers = 1 + [100, 1000].filter(t => v >= t).length;
    image = 'g' + height + flowers;
  }
  return {stage, days, f, v, delta, moreViews, image};
}
