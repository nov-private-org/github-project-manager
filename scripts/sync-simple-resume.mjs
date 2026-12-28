// Import only the user's standalone preview/editor. Never copy the hosted app, its account code or data.
import { readFileSync, writeFileSync, mkdirSync, existsSync, renameSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const source = process.argv.slice(2).find((x) => !x.startsWith('--'));
const from = resolve(source || resolve(root, '../simple-resume'), 'src');
const to = resolve(root, 'web/src/jobs/simple-resume');
const files = {
  'types/index.ts': 'types.ts',
  'util/resumeMigrate.ts': 'resumeMigrate.ts',
  'util/resumePath.ts': 'resumePath.ts',
  'components/Resume/index.tsx': 'Editor.tsx',
  'components/Resume/index.module.css': 'index.module.css',
  'assets/email.svg': 'email.svg',
  'assets/phone.svg': 'phone.svg',
};
const available = existsSync(from);
if (!available && (source || !Object.values(files).every((name) => existsSync(resolve(to, name))))) {
  throw Error('Simple Resume source and local component unavailable');
}
if (process.argv.includes('--watch-files')) {
  console.log(JSON.stringify(available ? Object.keys(files).map((f) => resolve(from, f)) : []));
  process.exit(0);
}
if (!available) {
  console.log('Simple Resume · standalone checkout using the integrated copy');
  process.exit(0);
}
const output = Object.entries(files).map(([input, name]) => {
  let source = readFileSync(resolve(from, input), 'utf8');
  if (!source.trim()) throw Error('Empty Simple Resume file: ' + input);
  if (name.endsWith('.css') && /@import|url\s*\(/i.test(source)) throw Error('New CSS resource needs review');
  if (name.endsWith('.svg') && /<script|<foreignObject|\s(?:href|xlink:href|on\w+)=/i.test(source))
    throw Error('New SVG resource needs review');
  if (/\.tsx?$/.test(name)) {
    source = source
      .replace(/(['"])@\/types\1/g, "'./types'")
      .replace(/(['"])@\/util\/resumeMigrate\1/g, "'./resumeMigrate'")
      .replace(/(['"])@\/assets\/(email|phone)\.svg\1/g, "'./$2.svg'")
      .replace(/import\s*\{\s*useAppearance\s*\}\s*from\s*['"]@\/context\/AppearanceContext['"];?/, '')
      .replace(
        /const\s*\{\s*mode:\s*appAppearance\s*\}\s*=\s*useAppearance\(\);?/,
        "const appAppearance: string = 'light';",
      );
    const allowed = new Set([
      'react',
      './types',
      './resumeMigrate',
      './resumePath',
      './index.module.css',
      './email.svg',
      './phone.svg',
    ]);
    const imports = source.matchAll(/\b(?:from|import)\s*['"]([^'"]+)['"]/g);
    if (
      [...imports].some(([, specifier]) => !allowed.has(specifier)) ||
      /\b(?:localStorage|sessionStorage|indexedDB|fetch|XMLHttpRequest|useAppearance|WebSocket|EventSource|sendBeacon)\b|\b(?:import|require)\s*\(/.test(
        source,
      )
    ) {
      throw Error('New dependencies need review in ' + input);
    }
    source = '// Simple Resume · ' + input + ' · sync with scripts/sync-simple-resume.mjs\n' + source;
  }
  return [name, source];
});
mkdirSync(to, { recursive: true });
const changed = output.filter(
  ([name, data]) => !existsSync(resolve(to, name)) || data !== readFileSync(resolve(to, name), 'utf8'),
);
if (process.argv.includes('--check') && changed.length) throw Error('Simple Resume copy is out of date');
for (const [name, data] of changed) {
  const path = resolve(to, name);
  const next = path + '.sync-' + process.pid;
  writeFileSync(next, data);
  renameSync(next, path);
}
if (changed.length) console.log('Simple Resume · updated ' + changed.length + ' component files');
