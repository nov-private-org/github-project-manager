/* ===== GitHub：项目索引 + 建 issue ===== */

export async function ghApi(token, method, pathname, body) {
  const res = await fetch('https://api.github.com' + pathname, {
    method,
    headers: {
      Authorization: 'Bearer ' + token,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'idea-pipe-worker',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const e = new Error((data && data.message) || ('GitHub HTTP ' + res.status));
    e.status = res.status;
    throw e;
  }
  return data;
}

/* 一次调用覆盖个人+组织仓（affiliation 三件套），按最近 push 排序取前 100 */
export async function fetchRepoIndex(token) {
  const repos = await ghApi(token, 'GET', '/user/repos?per_page=100&sort=pushed&affiliation=owner,collaborator,organization_member');
  return repos.map(r => ({
    full_name: r.full_name,
    description: r.description || '',
    topics: r.topics || [],
    fork: !!r.fork,
    archived: !!r.archived,
    private: !!r.private,
    pushed_at: r.pushed_at || '',
  }));
}

export async function createIssue(token, repo, title, body) {
  return ghApi(token, 'POST', `/repos/${repo}/issues`, { title, body });
}

/* 真删 issue：owner/admin 权限可用，204 成功 */
export async function deleteIssue(token, repo, number) {
  return ghApi(token, 'DELETE', `/repos/${repo}/issues/${number}`);
}

/* 软撤回：关闭（not_planned）+ 留言说明 */
export async function closeIssue(token, repo, number, comment) {
  await ghApi(token, 'POST', `/repos/${repo}/issues/${number}/comments`, { body: comment });
  return ghApi(token, 'PATCH', `/repos/${repo}/issues/${number}`, { state: 'closed', state_reason: 'not_planned' });
}
