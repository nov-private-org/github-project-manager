// Canonical independent entry. Preserve the former query route for old bookmarks.
export function isJobPage(url: URL) {
  return /^\/jobs\/?$/.test(url.pathname) ||
    (url.pathname === '/' && url.searchParams.get('view') === 'jobs');
}
export function isJobHub(url: URL) {
  return isJobPage(url) && url.searchParams.get('scope') !== 'licensed' &&
    url.searchParams.get('mode') !== 'classic';
}
export function jobHref(section = 'search', params: Record<string, string> = {}) {
  const next = new URLSearchParams(params);
  next.delete('view');
  if (section === 'search') next.delete('tab');
  else next.set('tab', section);
  const search = next.toString();
  return '/jobs' + (search ? '?' + search : '');
}
