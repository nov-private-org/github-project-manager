import { uiPick } from './ui-pick.ts';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// Restrict updates to the reusable editor. Never expose the sibling repo through Vite's public file server.
function resumeSource(): Plugin {
  const script = fileURLToPath(new URL('../scripts/sync-simple-resume.mjs', import.meta.url));
  const sync = (...args: string[]) => execFileSync(process.execPath, [script, ...args], { encoding: 'utf8' });
  return {
    name: 'simple-resume-source',
    buildStart() {
      sync();
    },
    configureServer(server) {
      const files: string[] = JSON.parse(sync('--watch-files'));
      if (!files.length) return;
      server.watcher.add(files);
      const update = (path: string) => {
        if (!files.includes(path)) return;
        try {
          sync();
        } catch {
          server.config.logger.error('Simple Resume 同步失败，保留上次组件。请检查编辑器依赖。');
        }
      };
      server.watcher.on('change', update).on('add', update);
    },
  };
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [uiPick(), react(), resumeSource()],
  server: {
    port: 5173,
    proxy: {
      '/inbox-attachment': { target: 'http://127.0.0.1:8935', changeOrigin: false },
      '/api': { target: 'http://127.0.0.1:8935', changeOrigin: false },
      '/lab': { target: 'http://127.0.0.1:8935', changeOrigin: false },
    },
  },
});
