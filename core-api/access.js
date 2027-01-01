'use strict';
// 单一事实来源：/api/v2 路由 → 权限矩阵。
// 每个路由必须在此登记；未登记路径默认 404，Token 永远不会因为"新路由忘了写 needScope"而放行。
// 权限是逐路由独立判定：radar scopes 与普通 scopes 只在各自路由生效，同一个 Token 可组合持有。
// owner 网页会话（principal.type==='owner'）按既有约定可访问全部路由；Token 不能获得 owner 权限。

const ANY_ORDINARY = ['inspiration:read', 'quest:read', 'quest:write', 'quest:execute'];

// path 以 :param 结尾的条目由 pathToRegExp 生成精确段落匹配。
const ROUTES = Object.freeze([
  {id: 'blue.runs', methods: ['GET'], path: '/api/v2/blue-runs', ownerOnly: true},
  {id: 'blue.assign', methods: ['POST'], path: '/api/v2/blue-runs/assign', ownerOnly: true},
  {id: 'blue.withdraw', methods: ['POST'], path: '/api/v2/blue-runs/withdraw', ownerOnly: true},
  {id: 'blue.stop', methods: ['POST'], path: '/api/v2/blue-runs/stop', ownerOnly: true},
  {id: 'blue.limits', methods: ['POST'], path: '/api/v2/blue-runs/limits', ownerOnly: true},
  {id: 'tech.cues', methods: ['GET','POST'], path: '/api/v2/tech-cues', ownerOnly: true},
  {id: 'rental.screen', methods: ['POST'], path: '/api/v2/rental/screen', anyOf: [...ANY_ORDINARY, 'radar:read', 'radar:write']},
  {id: 'agent.instructions', methods: ['GET'], path: '/api/v2/agent/instructions', anyOf: ['inspiration:read', 'quest:read', 'quest:write', 'quest:execute', 'radar:read', 'radar:write']},
  {id: 'owner.profile', methods: ['GET', 'PUT'], path: '/api/v2/owner/profile', ownerOnly: true},
  {id: 'market-quadrant.queue', methods: ['GET'], path: '/api/v2/market-quadrant/queue', anyOf: ['quest:write','radar:write']},
  {id: 'market-quadrant.estimate', methods: ['POST'], path: '/api/v2/market-quadrant/estimate', anyOf: ['quest:write','radar:write']},
  {id: 'owner.market-quadrant', methods: ['GET', 'PUT'], path: '/api/v2/owner/market-quadrant', ownerOnly: true},
  {id: 'owner.profile.history', methods: ['GET'], path: '/api/v2/owner/profile/history', ownerOnly: true},
  {id: 'owner.radar.ranking', methods: ['GET'], path: '/api/v2/owner/radar-ranking', ownerOnly: true},
  {id: 'owner.trades', methods: ['GET','POST'], path: '/api/v2/owner/trades', ownerOnly: true},
  {id: 'owner.trades.summary', methods: ['GET'], path: '/api/v2/owner/trades/summary', ownerOnly: true},
  {id: 'owner.history.approve', methods: ['POST'], path: '/api/v2/owner/history/approve', ownerOnly: true},
  {id: 'radar.profile', methods: ['GET'], path: '/api/v2/radar/profile', anyOf: ['radar:read']},
  {id: 'radar.history.lookup', methods: ['POST'], path: '/api/v2/radar/history/lookup', anyOf: ['radar:read']},
  {id: 'radar.sample', methods: ['POST'], path: '/api/v2/radar/sample', anyOf: ['radar:read']},
  {id: 'radar.plan', methods: ['GET'], path: '/api/v2/radar/plan', anyOf: ['radar:read']},
  {id: 'radar.inbox.submit', methods: ['POST'], path: '/api/v2/radar/inbox', anyOf: ['radar:write']},
  {id: 'radar.inbox.read', methods: ['GET'], path: '/api/v2/radar/inbox/:case_id', anyOf: ['radar:read']},

  // Technology research is independent of entrepreneurship. Neither radar
  // scope grants these routes on its own; submission requires both scopes.
  {id: 'tech-intelligence.plan', methods: ['GET'], path: '/api/v2/tech-intelligence/plan', anyOf: ['inspiration:read']},
  {id: 'tech-intelligence.sources', methods: ['GET'], path: '/api/v2/tech-intelligence/sources', anyOf: ['inspiration:read']},
  {id: 'tech-intelligence.runs.list', methods: ['GET'], path: '/api/v2/tech-intelligence/runs', anyOf: ['inspiration:read']},
  {id: 'tech-intelligence.runs.create', methods: ['POST'], path: '/api/v2/tech-intelligence/runs', allOf: ['inspiration:read','quest:write']},
  {id: 'tech-intelligence.runs.seat', methods: ['POST'], path: '/api/v2/tech-intelligence/runs/:id/seat', allOf: ['inspiration:read','quest:write']},
  {id: 'tech-intelligence.list', methods: ['GET'], path: '/api/v2/tech-intelligence', anyOf: ['inspiration:read']},
  {id: 'tech-intelligence.submit', methods: ['POST'], path: '/api/v2/tech-intelligence', allOf: ['inspiration:read','quest:write']},
  {id: 'tech-intelligence.history', methods: ['GET'], path: '/api/v2/tech-intelligence/:id/history', anyOf: ['inspiration:read']},
  {id: 'tech-intelligence.detail', methods: ['GET'], path: '/api/v2/tech-intelligence/:id', anyOf: ['inspiration:read']},

  {id: 'tokens', methods: ['GET', 'POST'], path: '/api/v2/tokens', ownerOnly: true},
  {id: 'tokens.revoke', methods: ['POST'], path: '/api/v2/tokens/revoke', ownerOnly: true},

  {id: 'research.plan', methods: ['GET'], path: '/api/v2/research/plan', anyOf: ['inspiration:read']},
  {id: 'research.cases.list', methods: ['GET'], path: '/api/v2/research/cases', anyOf: ['inspiration:read']},
  {id: 'research.cases.import', methods: ['POST'], path: '/api/v2/research/cases', anyOf: ['quest:write']},
  {id: 'research.observations', methods: ['GET'], path: '/api/v2/research/cases/:case_id/observations', anyOf: ['inspiration:read']},

  {id: 'inspirations.sync', methods: ['POST'], path: '/api/v2/inspirations/sync', ownerOnly: true},
  {id: 'inspirations.unprocessed', methods: ['GET'], path: '/api/v2/inspirations/unprocessed', anyOf: ['inspiration:read']},
  {id: 'model.history', methods: ['GET'], path: '/api/v2/owner/model-history', ownerOnly:true},
  {id: 'inbox.sample', methods: ['POST'], path: '/api/v2/owner/inbox-sample', ownerOnly:true},
  {id: 'inbox.processing', methods: ['GET','POST'], path: '/api/v2/owner/inbox-processing', ownerOnly:true},
  {id: 'inbox.draft', methods: ['POST'], path: '/api/v2/owner/inbox-draft', ownerOnly:true},
  {id: 'inspirations.detail', methods: ['GET'], path: '/api/v2/inspirations/:id', anyOf: ['inspiration:read']},

  {id: 'stats', methods: ['GET'], path: '/api/v2/stats', anyOf: ['inspiration:read']},
  {id: 'modules.list', methods: ['GET'], path: '/api/v2/modules', anyOf: ['inspiration:read', 'quest:read']},
  {id: 'modules.recluster', methods: ['POST'], path: '/api/v2/modules/recluster', ownerOnly: true},
  {id: 'modules.ai-organize', methods: ['POST'], path: '/api/v2/modules/ai-organize', anyOf: ['quest:write']},
  {id: 'modules.stream-organize', methods: ['GET'], path: '/api/v2/modules/stream-organize', anyOf: ['inspiration:read', 'quest:read']},
  {id: 'modules.stream-organize.run', methods: ['POST'], path: '/api/v2/modules/stream-organize', anyOf: ['quest:write']},
  {id: 'modules.distill.input', methods: ['GET'], path: '/api/v2/modules/distill', anyOf: ['inspiration:read', 'quest:read', 'quest:write']},
  {id: 'modules.distill.fallback', methods: ['POST'], path: '/api/v2/modules/distill/fallback', allOf: ['quest:read', 'quest:write']},
  {id: 'modules.distill.source', methods: ['GET'], path: '/api/v2/modules/distill/source', anyOf: ['inspiration:read', 'quest:read', 'quest:write']},
  {id: 'modules.distill.submit', methods: ['POST'], path: '/api/v2/modules/distill', anyOf: ['quest:write']},
  {id: 'modules.group', methods: ['POST'], path: '/api/v2/modules/group', anyOf: ['quest:write']},
  {id: 'modules.classify', methods: ['POST'], path: '/api/v2/modules/classify', anyOf: ['quest:write']},
  {id: 'modules.status', methods: ['POST'], path: '/api/v2/modules/status', ownerOnly: true},
  {id: 'modules.detail', methods: ['GET'], path: '/api/v2/modules/:id', anyOf: ['inspiration:read', 'quest:read']},
  {id: 'taxonomy', methods: ['GET'], path: '/api/v2/taxonomy', anyOf: ANY_ORDINARY},

  {id: 'triage', methods: ['POST'], path: '/api/v2/triage', anyOf: ['quest:write']},
  {id: 'desire', methods: ['GET','POST'], path: '/api/v2/desire', ownerOnly: true},
  {id: 'quests.create', methods: ['POST'], path: '/api/v2/quests/create', ownerOnly: true},
  {id: 'quests.priority', methods: ['GET'], path: '/api/v2/quests/priority', ownerOnly: true},
  {id: 'quests.priority.run', methods: ['POST'], path: '/api/v2/quests/priority', ownerOnly: true},
  {id: 'quests.approve', methods: ['POST'], path: '/api/v2/quests/approve', ownerOnly: true},
  {id: 'quests.review', methods: ['POST'], path: '/api/v2/quests/review', ownerOnly: true},
  {id: 'quests.edit', methods: ['POST'], path: '/api/v2/quests/edit', ownerOnly: true},
  {id: 'quests.codex', methods: ['POST'], path: '/api/v2/quests/codex', ownerOnly: true},
  {id: 'quests.manage', methods: ['POST'], path: '/api/v2/quests/manage', ownerOnly: true},
  {id: 'quests.list', methods: ['GET'], path: '/api/v2/quests', anyOf: ['quest:read']},
  {id: 'quests.claim', methods: ['POST'], path: '/api/v2/quests/claim', anyOf: ['quest:execute']},
  {id: 'quests.progress', methods: ['POST'], path: '/api/v2/quests/progress', anyOf: ['quest:execute']},
  {id: 'quests.submit', methods: ['POST'], path: '/api/v2/quests/submit', anyOf: ['quest:execute']},
  {id: 'quests.detail', methods: ['GET'], path: '/api/v2/quests/:id', anyOf: ['quest:read']},
]);

function escapeRe(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
function pathToRegExp(path) {
  const parts = String(path).split('/').map(seg => seg.startsWith(':') ? '[^/]+' : escapeRe(seg));
  return new RegExp('^' + parts.join('/') + '$');
}
const MATCHERS = new Map(ROUTES.map(r => [r.id, r.path.includes(':') ? pathToRegExp(r.path) : r.path]));
function matchesPath(route, pathname) {
  const m = MATCHERS.get(route.id);
  return typeof m === 'string' ? m === pathname : m.test(pathname);
}
function policyForAnyMethod(pathname) {
  return ROUTES.filter(r => matchesPath(r, pathname));
}
function findPolicy(method, pathname) {
  const candidates = policyForAnyMethod(pathname);
  if (!candidates.length) return {route: null, pathKnown: false};
  const route = candidates.find(r => r.methods.includes(method));
  return {route: route || null, pathKnown: true};
}
function requiredText(route) {
  if (route.ownerOnly) return 'owner 网页会话';
  if (route.allOf) return route.allOf.join(' + ');
  return (route.anyOf || []).join(' 或 ');
}
// 返回 {ok:true,route} 或 {ok:false,status,error}。
function authorize(principal, method, pathname) {
  const {route, pathKnown} = findPolicy(method, pathname);
  if (!route) return pathKnown
    ? {ok: false, status: 405, error: 'Method Not Allowed'}
    : {ok: false, status: 404, error: '接口不存在'};
  if (principal?.type === 'owner') return {ok: true, route};
  if (route.ownerOnly) return {ok: false, status: 403, error: '该管理接口仅限 owner 网页会话调用，禁止 Token 调用'};
  const scopes = Array.isArray(principal?.scopes) ? principal.scopes : [];
  const ok = route.allOf ? route.allOf.every(s => scopes.includes(s)) : (route.anyOf || []).some(s => scopes.includes(s));
  if (!ok) return {ok: false, status: 403, error: `缺少所需 scope: ${requiredText(route)}`};
  return {ok: true, route};
}
// 给静态检查用：http.js 中所有 /api/v2/... 字面量必须落在已登记路径上。
function pathLiteralsCovered(literal) {
  const p = String(literal).split('?')[0];
  return ROUTES.some(r => r.path === p || r.path.startsWith(p) || p.startsWith(r.path));
}
module.exports = {ROUTES, ANY_ORDINARY, authorize, findPolicy, policyForAnyMethod, requiredText, pathLiteralsCovered};
