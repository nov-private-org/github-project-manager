import { parseSync, Visitor, type Plugin } from 'vite';
import { RolldownMagicString } from 'rolldown';
import { relative } from 'node:path';

// UI Pick reads this attribute from the target or its closest marked parent.
// Keep the extension, notes and clipboard entirely outside the application.
export function uiPick(): Plugin {
  let root = '';
  return {
    name: 'gpm:ui-pick',
    enforce: 'pre',
    apply: (_, env) => env.command === 'serve' || env.mode === 'ui-pick',
    configResolved(config) { root = config.root; },
    transformIndexHtml() {
      return [{ tag: 'meta', attrs: { name: 'gpm-ui-pick', content: 'local' } }];
    },
    transform(code, id) {
      const file = relative(root, id).replaceAll('\\', '/');
      if (!/^src\/[^?]+\.tsx$/.test(file)) return;
      const { program } = parseSync(file, code);
      const output = new RolldownMagicString(code);
      // Visit opening tags in source order. Offsets use UTF-16, as do JS and editor columns.
      let line = 1, start = 0, newline = code.indexOf('\n');
      const passthrough = new Set<string>();
      new Visitor({
        ImportDeclaration(node) {
          if (!['antd', 'react-router', '@ant-design/icons'].includes(node.source.value)) return;
          for (const spec of node.specifiers) passthrough.add(spec.local.name);
        },
        JSXOpeningElement(node) {
          const tag = node.name;
          if (tag.type !== 'JSXIdentifier' || (!/^[a-z]/.test(tag.name) && !passthrough.has(tag.name))) return;
          if (node.attributes.some(a => a.type === 'JSXAttribute' && a.name.type === 'JSXIdentifier' && a.name.name === 'data-ui-source')) return;
          while (newline !== -1 && newline < node.start) {
            line++;
            start = newline + 1;
            newline = code.indexOf('\n', start);
          }
          const location = 'web/' + file + ':' + line + ':' + (node.start - start + 1);
          output.appendLeft(node.typeArguments?.end ?? tag.end, ' data-ui-source=' + JSON.stringify(location));
        },
      }).visit(program);
      return { code: output.toString(), map: output.generateMap({ hires: true, source: file, includeContent: true }).toString() };
    },
  };
}
