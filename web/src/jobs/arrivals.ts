const storage = 'gpm.jobs.seen-priority.v1';
export function previousPicks(): Set<string> | null {
  try {
    const records = JSON.parse(localStorage.getItem(storage) || 'null');
    return Array.isArray(records) ? new Set(records.filter((id) => typeof id === 'string')) : null;
  } catch {
    return null;
  }
}
export function markPicks(ids: string[]) {
  try {
    localStorage.setItem(
      storage,
      JSON.stringify([...new Set([...ids, ...(previousPicks() || [])])].slice(0, 5000)),
    );
  } catch {
    /* The current list stays available without a visit history. */
  }
}
export function newPicks(ids: string[], earlier: Set<string> | null) {
  return new Set(earlier ? ids.filter((id) => !earlier.has(id)) : []);
}
