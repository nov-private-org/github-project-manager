import raw from './cities.json?raw';
import { evidence, places } from './regions';
import type { Spot } from './find';
const countries: Spot[] = Object.entries(places).map(([country, p]) => ({
  key: country,
  country,
  title: p.name,
  point: p.center,
  info: p.en,
}));
const country = new Map(countries.map((p) => [p.key, p]));
const cities: Spot[] = (JSON.parse(raw) as [string, string, string, number, number, string][]).map(
  ([title, en, code, x, y, state], i) => ({
    key: 'c' + i,
    country: code,
    point: [x, y],
    title: title || en,
    info: [en, state, places[code]?.name || code].filter(Boolean).join(' · '),
    city: true,
  }),
);
const aliases = new Map<string, Spot>();
for (const p of cities) {
  if (p.title.length >= 2 && !aliases.has(p.title)) aliases.set(p.title, p);
  const en = p.info.split(' · ')[0].toLowerCase();
  if (en.length >= 4 && !aliases.has(en)) aliases.set(en, p);
}
const names = new Map<string, Spot[]>();
for (const word of aliases.keys()) {
  const head = word.slice(0, 2);
  const list = names.get(head) || [];
  list.push(aliases.get(word)!);
  names.set(head, list);
}
const locationCache = new Map<string, Spot[]>();
export function locate(body: string) {
  const cached = locationCache.get(body);
  if (cached) return cached;
  const text = body
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/北京时间/g, '')
    .toLowerCase();
  const found = new Map<string, Spot>();
  for (let i = 0; i < text.length - 1; i++) {
    for (const s of names.get(text.slice(i, i + 2)) || []) {
      const en = s.info.split(' · ')[0].toLowerCase();
      if (
        text.startsWith(s.title, i) ||
        (!/[a-z]/.test(text[i - 1] || '') && text.startsWith(en, i) && !/[a-z]/.test(text[i + en.length] || ''))
      )
        found.set(s.key, s);
    }
  }
  const ids = new Set([...found.values()].map((s) => s.country));
  for (const code of Object.keys(evidence(body)))
    if (!ids.has(code) && country.has(code)) found.set(code, country.get(code)!);
  const result = [...found.values()];
  if (locationCache.size >= 1200) locationCache.clear();
  locationCache.set(body, result);
  return result;
}
