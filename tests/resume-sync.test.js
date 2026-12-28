'use strict';
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { test } = require('node:test');
const { EventEmitter } = require('node:events');

function fixture(t) {
  const tmp = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'gpm-editor-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const root = path.join(tmp, 'gpm');
  const src = path.join(tmp, 'simple-resume', 'src');
  const to = path.join(root, 'web/src/jobs/simple-resume');
  function store(dest, data) {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, data);
  }
  const script = path.join(root, 'scripts/sync-simple-resume.mjs');
  store(script, fs.readFileSync(path.resolve(__dirname, '../scripts/sync-simple-resume.mjs')));
  const file = (key) => path.join(src, key);
  const use = (data) => store(file('components/Resume/index.tsx'), data);
  const read = (name) => fs.readFileSync(path.join(to, name), 'utf8');
  const run = (...args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', cwd: tmp });
  store(file('types/index.ts'), 'export type Name=string');
  store(file('util/resumeMigrate.ts'), 'export const migrateResume = a => a');
  store(file('util/resumePath.ts'), 'export const setValue=()=>{}');
  store(file('assets/email.svg'), '<svg/>');
  store(file('assets/phone.svg'), '<svg/>');
  store(file('components/Resume/index.module.css'), '.root{color:blue}');
  store(file('pages/private.txt'), 'not a component');
  use('import type {Name} from "@/types"\nexport const name:Name="revision 1"');
  return { root, src, to, use, file, run, read, store };
}

test('workspace sync imports only the editor and recognizes a changed revision or standalone build', (t) => {
  const { run, src, to, read, use } = fixture(t);
  assert.equal(run().status, 0);
  assert.match(read('Editor.tsx'), /from '\.\/types'/);
  assert.equal(fs.readdirSync(to).length, 7);
  assert.ok(!JSON.parse(run('--watch-files').stdout).some((p) => p.endsWith('private.txt')));
  assert.equal(run('--check').status, 0);
  use('export const title="revision 2"');
  assert.notEqual(run('--check').status, 0);
  assert.match(read('Editor.tsx'), /revision 1/);
  assert.equal(run().status, 0);
  assert.match(read('Editor.tsx'), /revision 2/);
  fs.renameSync(src, src + '-offline');
  assert.equal(run().status, 0);
  assert.match(read('Editor.tsx'), /revision 2/);
  assert.notEqual(run(path.dirname(src)).status, 0);
});
test('new service imports or incomplete edits cannot overwrite the last good component', (t) => {
  const { run, use, read, store, file } = fixture(t);
  assert.equal(run().status, 0);
  store(file('types/index.ts'), 'export type Name=number');
  for (const text of [
    "import x from '../app/account'",
    "fetch('/api/private')",
    'localStorage.getItem("cv")',
    '',
  ]) {
    use(text);
    assert.notEqual(run().status, 0);
    assert.match(read('Editor.tsx'), /revision 1/);
    assert.match(read('types.ts'), /string/);
  }
  use('export const title="safe"');
  store(file('components/Resume/index.module.css'), '@import "other"');
  assert.notEqual(run().status, 0);
  assert.match(read('index.module.css'), /blue/);
});
const modules = path.resolve(__dirname, '../web/node_modules');
test(
  'Vite watches upstream editor changes without exposing the private app or opening a port',
  { skip: !fs.existsSync(path.join(modules, 'vite')) },
  async (t) => {
    const { root, run, file, read, use, store } = fixture(t);
    const config = path.join(root, 'web/vite.config.ts');
    store(config, fs.readFileSync(path.resolve(__dirname, '../web/vite.config.ts')));
    store(path.join(root, 'web/package.json'), '{"type":"module"}');
    fs.symlinkSync(modules, path.join(root, 'web/node_modules'), 'dir');
    const { loadConfigFromFile } = await import('../web/node_modules/vite/dist/node/index.js');
    const result = await loadConfigFromFile({ command: 'serve', mode: 'development' }, config);
    const plugin = result.config.plugins.find((p) => p.name === 'simple-resume-source');
    plugin.buildStart();
    const watcher = new EventEmitter(),
      problems = [];
    let paths = [];
    watcher.add = (files) => {
      paths = files;
    };
    plugin.configureServer({ watcher, config: { logger: { error: (m) => problems.push(m) } } });
    assert.deepEqual(paths, JSON.parse(run('--watch-files').stdout));
    use('export const title="live edit"');
    watcher.emit('change', file('pages/private.txt'));
    assert.match(read('Editor.tsx'), /revision 1/);
    watcher.emit('change', file('components/Resume/index.tsx'));
    assert.match(read('Editor.tsx'), /live edit/);
    store(file('components/Resume/index.module.css'), '.root{color:green}');
    watcher.emit('add', file('components/Resume/index.module.css'));
    assert.match(read('index.module.css'), /green/);
    assert.deepEqual(problems, []);
  },
);
