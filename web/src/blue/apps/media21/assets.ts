const files = import.meta.glob<string>('./media/*', {eager: true, query: '?url', import: 'default'});
export function asset(name: string) {
  return files['./media/' + name];
}
