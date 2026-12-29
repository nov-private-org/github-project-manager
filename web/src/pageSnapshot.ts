// One bounded in-memory entry per view. Private data never goes to browser storage.
export function pageSnapshot<T>(ttl = 60000) {
  let entry: { key: string; data: T; at: number } | undefined;
  return {
    read(key = '', age = ttl) {
      if (entry?.key === key && Date.now() - entry.at < Math.min(age, ttl)) return entry.data;
    },
    save(data: T, key = '') {
      entry = { key, data, at: Date.now() };
      return data;
    },
    clear() { entry = undefined; },
  };
}
