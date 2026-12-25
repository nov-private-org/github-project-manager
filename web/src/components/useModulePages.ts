import { useCallback, useEffect, useRef, useState } from 'react';
import { v2Req, type ModuleItem } from '../v2';

export type ModuleSource = 'all' | 'daily' | 'radar';
type Page = { items: ModuleItem[]; next_cursor?: string | null };
type Snapshot = { source: ModuleSource | null; items: ModuleItem[]; cursor: string | null; pages: number; loading: boolean; error: string };
const empty = (source: ModuleSource | null): Snapshot => ({ source, items: [], cursor: null, pages: 0, loading: false, error: '' });

/** Cursors are scoped to source; refresh the already loaded page range atomically. */
export function useModulePages(source: ModuleSource | null) {
  const [state, setState] = useState<Snapshot>(() => empty(source));
  const snapshot = useRef(state);
  const serial = useRef(0);
  const activeSource = useRef(source);
  const publish = useCallback((s: Snapshot) => { snapshot.current = s; setState(s); }, []);

  const request = useCallback(async (append: boolean, silent: boolean) => {
    if (!source || activeSource.current !== source) return;
    const old = snapshot.current.source === source ? snapshot.current : empty(source);
    // Repeated load-more and background refresh must not reuse a busy cursor.
    if ((append || silent) && old.loading) return;
    if (append && !old.cursor) return;
    const epoch = ++serial.current;
    publish({ ...old, loading: true, error: '' });
    try {
      const rows = new Map((append ? old.items : []).map(row => [row.id, row]));
      let cursor = append ? old.cursor : null;
      let pages = append ? old.pages : 0;
      const limit = append ? 1 : Math.max(1, old.pages);
      for (let i = 0; i < limit; i++) {
        const q = new URLSearchParams({ limit: '100', source });
        if (cursor) q.set('cursor', cursor);
        const page = await v2Req<Page>('/api/v2/modules?' + q.toString());
        if (serial.current !== epoch) return;
        for (const row of page.items || []) rows.set(row.id, row);
        pages++;
        const next = page.next_cursor || null;
        if (next && next === cursor) throw new Error('分页游标未前进，请刷新后重试');
        cursor = next;
        if (!cursor) break;
      }
      publish({ source, items: [...rows.values()], cursor, pages, loading: false, error: '' });
    } catch (e) {
      // A failed page (including 429) must not replace already visible rows.
      if (serial.current === epoch) publish({ ...old, loading: false, error: e instanceof Error ? e.message : '加载失败' });
    }
  }, [source, publish]);

  useEffect(() => {
    activeSource.current = source;
    publish(empty(source));
    void request(false, false);
    return () => { ++serial.current; activeSource.current = null; };
  }, [source, publish, request]);

  const load = useCallback((silent = false) => request(false, silent), [request]);
  const loadMore = useCallback(() => request(true, false), [request]);
  const current = state.source === source ? state : empty(source);
  return { items: current.items, hasMore: !!current.cursor, loading: current.loading, error: current.error, load, loadMore };
}

export function includeLocatedModule(items: ModuleItem[], located: ModuleItem | null, source: ModuleSource | null) {
  // A direct detail request can find a module outside the loaded page range.
  if (!located || !source || (source === 'radar' && !located.radar_case_id)
      || (source === 'daily' && !!located.radar_case_id) || items.some(row => row.id === located.id)) return items;
  return [located, ...items];
}
