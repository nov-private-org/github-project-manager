'use strict';
const { createPool, migrate } = require('./db');
const { createService, SCOPES } = require('./service');
const { createInboxSync, DEFAULT_INBOX_DB } = require('./inbox-sync');
const classify = require('./classify');
const caseRadar = require('./case-radar');
const radarInbox = require('./radar-inbox');
const aiOrganize = require('./ai-organize');
const sourceDelivery = require('./distill-source');
const processing = require('./inbox-processing');
const streamOrganize = require('./stream-organize');
const priority = require('./priority');
const agentInstructions = require('./agent-instructions');
const { authorize } = require('./access');

function sendJson(res, code, obj, headers = {}) {
  if (res.writableEnded) return;
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(JSON.stringify(obj));
}

async function readJsonBody(req, maxBytes = 2 * 1024 * 1024) {
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > maxBytes) { const e = new Error('请求体过大'); e.status = 413; throw e; }
    chunks.push(c);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  if (!text) return {};
  try { return JSON.parse(text); } catch { const e = new Error('请求体不是合法 JSON'); e.status = 400; throw e; }
}

function createCoreApi(options = {}) {
  const pool = options.pool || createPool(options.connectionString);
  const ownPool = !options.pool;
  const logger = options.logger || console;
  const enableTimers = !!options.enableTimers;
  const service = createService(pool);
  const inbox = createInboxSync({ pool, inboxDbPath: options.inboxDbPath || process.env.GPM_INBOX_DB || DEFAULT_INBOX_DB });
  const sourceReader=sourceDelivery.makeReader({inboxDbPath:options.inboxDbPath||process.env.GPM_INBOX_DB||DEFAULT_INBOX_DB,loadArchive:options.loadDistillArchive});
  const rateBuckets = new Map();
  const dot=enableTimers && processing.device==='mac'?require('./inbox-dot').manager():null;
  let blueMonitor;
  let timer1 = null, timer2 = null, timer3 = null, started = false;
  let aiDeps = options.ai || {};
  const probe=require('./agent-probe').create();
  let priorityRunning = false;
  let priorityStatusState = { running: false, done: 0, total: 0 };

  async function ensureReady() { await migrate(pool); }
  const priorityStatus = () => ({ ...priorityStatusState });

  function checkRate(tokenId) {
    const now = Date.now();
    let b = rateBuckets.get(tokenId);
    if (!b || now - b.start >= 60000) { b = { start: now, count: 0 }; rateBuckets.set(tokenId, b); }
    b.count += 1;
    if (rateBuckets.size > 5000) {
      for (const [k, v] of rateBuckets) if (now - v.start >= 60000) rateBuckets.delete(k);
    }
    if (b.count > 60) {
      const retryAfter = Math.max(1, Math.ceil((b.start + 60000 - now) / 1000));
      return { ok: false, retryAfter };
    }
    return { ok: true };
  }

  async function handle(req, res, url, access = {}) {
    try {
      await ensureReady();
      const authz = String(req.headers.authorization || '');
      const bm = authz.match(/^Bearer\s+(\S+)$/i);
      let principal;
      if (bm) {
        const tokenRow = await service.authenticateToken(bm[1]);
        if (!tokenRow) return sendJson(res, 401, { error: '无效、已过期或已吊销的 Bearer Token' });
        const rl = checkRate(tokenRow.id);
        if (!rl.ok) return sendJson(res, 429, { error: 'Token 调用频率超限（60 次/分钟）' }, { 'Retry-After': String(rl.retryAfter) });
        service.touchLastUsed(tokenRow.id);
        principal = { type: 'token', id: tokenRow.id, name: tokenRow.name, scopes: tokenRow.scopes || [] };
      } else {
        if (!access.ownerSession) return sendJson(res, 401, { error: '需要 owner 会话或 Authorization: Bearer Token' });
        if (req.headers['x-repo-board'] !== '1') return sendJson(res, 403, { error: '缺少 x-repo-board: 1 请求头（拒绝跨站调用）' });
        principal = { type: 'owner', id: 'owner', name: access.actor || 'owner', scopes: [...SCOPES] };
      }

      const p = url.pathname;
      const method = req.method || 'GET';
      const needOwner = () => {
        if (principal.type !== 'owner') { const e = new Error('该管理接口仅限 owner 网页会话调用，禁止 Token 调用'); e.status = 403; throw e; }
      };
      const needScope = scope => {
        if (principal.type === 'token' && !principal.scopes.includes(scope)) {
          const e = new Error(`缺少所需 scope: ${scope}`); e.status = 403; throw e;
        }
      };
      const isWrite = method === 'POST' || method === 'PUT' || method === 'PATCH';
      // Central deny-by-default gate (core-api/access.js is the single source of truth for /api/v2).
      // Each route is authorized against its own required scope; a token carrying both radar and
      // ordinary scopes keeps both capabilities. Inline needScope/needOwner checks below are
      // defense-in-depth and must agree with the table.
      const decision = authorize(principal, method, p);
      if (!decision.ok) return sendJson(res, decision.status, { error: decision.error });
      const body = isWrite ? await readJsonBody(req) : {};

      if (p === '/api/v2/blue-runs' || p === '/api/v2/blue-runs/stop' || p === '/api/v2/blue-runs/limits' ||
          p === '/api/v2/blue-runs/assign' || p === '/api/v2/blue-runs/withdraw') {
        needOwner();
        const board = require('./blue-board');
        if (!access.trustedBoard) return sendJson(res, 403, {error:'需登录工作台或从本机访问'});
        if (!isWrite) {
          const current = blueMonitor?.snapshot();
          return sendJson(res, 200, current || await board.list(pool));
        }
        const origin = req.headers.origin || '';
        const local = /^127\.0\.0\.1(:\d+)?$|^localhost(:\d+)?$/.test(req.headers.host || '');
        if (!origin || origin !== (local ? 'http://' : 'https://') + req.headers.host ||
            (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin') ||
            !/^application\/json\b/i.test(req.headers['content-type'] || '')) {
          return sendJson(res, 403, {error:'请在工作台页面内操作'});
        }
        const delivery = require('./blue-delivery');
        const result = p.endsWith('/assign') ? await delivery.assign(pool,body) :
          p.endsWith('/withdraw') ? await delivery.withdraw(pool,body) :
          p.endsWith('/stop') ? await board.stop(pool, body) : await board.limits(pool, body);
        blueMonitor?.refresh();
        return sendJson(res, 200, result);
      }
      if (p === '/api/v2/tech-cues') {
        needOwner();
        const cues = require('./tech-cues');
        const snapshot = access.briefing?.();
        return sendJson(res, 200, isWrite ? await cues.save(pool, snapshot, body) : await cues.list(pool, snapshot));
      }

      if (p === '/api/v2/rental/screen' && method === 'POST') {
        const result = require('./rental').screen(body);
        return sendJson(res, result.ok ? 200 : 400, result);
      }

      // An owner session alone is not a proof that the remote site gate
      // loaded its access settings. Require the verified board context for
      // the new private profile, history and trade-management surface.
      if (p.startsWith('/api/v2/owner/') && access.trustedBoard !== true) {
        return sendJson(res, 403, {error:'需登录工作台或从本机访问'});
      }

      // Full profile and revision history are owner-only. Only the expressly
      // allowlisted projection is available to radar:read, never to write-only
      // or ordinary tokens. All responses are no-store (sendJson).
      if(p==='/api/v2/market-quadrant/queue'||p==='/api/v2/market-quadrant/estimate'){
        if(principal.type==='owner'&&access.trustedBoard!==true)return sendJson(res,403,{error:'需登录工作台或从本机访问'});
        const ai=require('./market-quadrant-ai');
        return sendJson(res,200,method==='GET'?await ai.queue(pool,principal,{kind:url.searchParams.get('kind'),source:url.searchParams.get('source'),limit:url.searchParams.get('limit'),id:url.searchParams.get('id')}):await ai.submit(pool,principal,body));
      }
      if (p === '/api/v2/owner/market-quadrant') {
        needOwner();
        const market = require('./market-quadrant');
        return sendJson(res, 200, method === 'GET' ? await market.list(pool) : await market.save(pool,body,{actor:principal.name}));
      }
      if (p === '/api/v2/owner/profile') {
        needOwner();
        const profiles = require('./owner-profile');
        if (method === 'GET') return sendJson(res, 200, (await profiles.getProfile(pool)) || {revision:0,version:1,profile:null,digest:null});
        if (!body || typeof body !== 'object' || Array.isArray(body) ||
            Object.keys(body).some(k => !['expectedRevision','version','profile'].includes(k)) ||
            !Number.isInteger(body.expectedRevision) || body.expectedRevision < 0) {
          return sendJson(res, 400, {error:'仅接收 expectedRevision、version 和 profile；expectedRevision 必须为非负整数'});
        }
        return sendJson(res, 200, await profiles.putProfile(pool, {version:body.version,profile:body.profile}, {expectedRevision:body.expectedRevision,actor:principal.name}));
      }
      if (p === '/api/v2/owner/profile/history') {
        needOwner();
        return sendJson(res, 200, {items:await require('./owner-profile').history(pool)});
      }
      if (p === '/api/v2/owner/radar-ranking') {
        needOwner();
        return sendJson(res, 200, await radarInbox.ownerRanking(pool, {limit:url.searchParams.get('limit')}));
      }
      if (p === '/api/v2/owner/trades') {
        needOwner();
        const trade=require('./owner-trade');
        return sendJson(res, 200, method==='POST'?await trade.record(pool,body,{actor:principal.name}):await trade.list(pool));
      }
      if (p === '/api/v2/owner/trades/summary') {
        needOwner();
        return sendJson(res, 200, await require('./owner-trade').summary(pool));
      }
      if (p === '/api/v2/owner/history/approve') {
        needOwner();
        return sendJson(res, 200, await require('./owner-history-index').approveMaterialChange(pool,body,{isOwner:true}));
      }
      if (p === '/api/v2/radar/profile') {
        needScope('radar:read');
        const profiles = require('./owner-profile');
        return sendJson(res, 200, {owner_profile:profiles.projectProfile(await profiles.getProfile(pool))});
      }
      if (p === '/api/v2/radar/history/lookup') {
        needScope('radar:read');
        return sendJson(res,200,await require('./owner-history-index').lookup(pool,body));
      }

      // Long-lived background handbook for external Agents, tailored to this Token's scopes.
      if (p === '/api/v2/agent/instructions' && method === 'GET') {
        const hostHeader = String(req.headers.host || '').trim();
        const safeHost = /^[a-z0-9.-]+(:\d+)?$/i.test(hostHeader) ? hostHeader : 'gpm.quads.ltd';
        const publicBase = (process.env.GPM_PUBLIC_URL || ('https://' + safeHost)).replace(/\/$/, '');
        const workflow = url.searchParams.get('workflow') || 'all';
        if(workflow==='technology'){
          needScope('inspiration:read');
          if(principal.type==='owner'&&access.trustedBoard!==true)return sendJson(res,403,{error:'需登录工作台或从本机访问'});
          const profiles=require('./owner-profile');
          const ownerProfile=profiles.projectProfile(await profiles.getProfile(pool));
          return sendJson(res,200,agentInstructions.buildAgentInstructions({baseUrl:publicBase,
            scopes:principal.scopes||[],tokenName:principal.name,workflow,ownerProfile}));
        }
        // Restrict profile read to radar readers and requested radar workflow.
        // Do not even load private data for distill/rental/ordinary tokens.
        let ownerProfile;
        if (principal.scopes.includes('radar:read') && !['distill','rental'].includes(workflow)) {
          const profiles = require('./owner-profile');
          ownerProfile = profiles.projectProfile(await profiles.getProfile(pool));
        }
        const manual=agentInstructions.buildAgentInstructions({
          baseUrl: publicBase,
          scopes: principal.scopes || [],
          tokenName: principal.name,
          workflow, ownerProfile,
        });
        if (!manual.workflows.rental) probe.offer(principal,manual);
        return sendJson(res,200,manual);
      }

      // Dedicated Technology Intelligence Radar. Access is independent of
      // entrepreneurship scopes; all writes are validated in the store and
      // can only create human-review task drafts.
      if(p==='/api/v2/tech-intelligence'||p.startsWith('/api/v2/tech-intelligence/')){
        needScope('inspiration:read');
        if(principal.type==='owner'&&access.trustedBoard!==true)return sendJson(res,403,{error:'需登录工作台或从本机访问'});
        if(p==='/api/v2/tech-intelligence/plan'&&method==='GET'){
          const profiles=require('./owner-profile');
          const ownerProfile=profiles.projectProfile(await profiles.getProfile(pool));
          const host=String(req.headers.host||'').trim();
          const safeHost=/^[a-z0-9.-]+(:\d+)?$/i.test(host)?host:undefined;
          return sendJson(res,200,agentInstructions.buildTechnologyPlan({
            baseUrl:process.env.GPM_PUBLIC_URL||(safeHost?'https://'+safeHost:undefined),ownerProfile,
            canWrite:principal.type==='owner'||principal.scopes.includes('quest:write'),
          }));
        }
        if(p==='/api/v2/tech-intelligence/runs'){
          const runs=require('./tech-intel-runs');
          if(method==='GET')return sendJson(res,200,await runs.listRuns(pool,{limit:url.searchParams.get('limit')}));
          if(method==='POST'){needScope('quest:write');return sendJson(res,200,await runs.createRun(pool,body,principal));}
        }
        const seatMatch=p.match(/^\/api\/v2\/tech-intelligence\/runs\/([^/]+)\/seat$/);
        if(seatMatch&&method==='POST'){
          needScope('quest:write');
          return sendJson(res,200,await require('./tech-intel-runs').recordSeat(pool,decodeURIComponent(seatMatch[1]),body,principal));
        }
        const tech=require('./tech-intel-store');
        if(p==='/api/v2/tech-intelligence/sources'&&method==='GET')return sendJson(res,200,await tech.sources(pool));
        if(p==='/api/v2/tech-intelligence'){
          if(method==='GET')return sendJson(res,200,await tech.list(pool,{limit:url.searchParams.get('limit'),cursor:url.searchParams.get('cursor')}));
          if(method==='POST'){
            needScope('quest:write');
            return sendJson(res,200,await tech.submit(pool,body,principal));
          }
        }
        const h=p.match(/^\/api\/v2\/tech-intelligence\/([^/]+)\/history$/);
        if(h&&method==='GET')return sendJson(res,200,await tech.history(pool,decodeURIComponent(h[1]),{limit:url.searchParams.get('limit'),cursor:url.searchParams.get('cursor')}));
        const d=p.match(/^\/api\/v2\/tech-intelligence\/([^/]+)$/);
        if(d&&method==='GET')return sendJson(res,200,await tech.detail(pool,decodeURIComponent(d[1])));
      }

      // Dedicated radar scopes never grant general inbox/task access.
      if (p === '/api/v2/radar/sample' && method === 'POST') {
        needScope('radar:read');
        return sendJson(res, 200, require('./market-sample').summarize(body));
      }
      if (p === '/api/v2/radar/plan' && method === 'GET') {
        needScope('radar:read');
        const profiles = require('./owner-profile');
        const ownerProfile = profiles.projectProfile(await profiles.getProfile(pool));
        return sendJson(res, 200, radarInbox.plan(url.searchParams.get('topic') || undefined, {canWrite:principal.type==='owner'||principal.scopes.includes('radar:write'), ownerProfile}));
      }
      if (p === '/api/v2/radar/inbox' && method === 'POST') {
        needScope('radar:write');
        return sendJson(res, 200, await radarInbox.submit(pool, body, principal));
      }
      const radarMatch = p.match(/^\/api\/v2\/radar\/inbox\/([^/]+)$/);
      if (radarMatch && method === 'GET') {
        needScope('radar:read');
        return sendJson(res, 200, await radarInbox.readSubmission(pool, decodeURIComponent(radarMatch[1]), principal));
      }
      // No global exclusion: every route independently checks its required scope.

      // Token management (owner session only)
      if (p === '/api/v2/tokens') {
        needOwner();
        if (method === 'GET') return sendJson(res, 200, { tokens: await service.listTokens() });
        if (method === 'POST') return sendJson(res, 200, await service.createToken(body));
        return sendJson(res, 405, { error: 'Method Not Allowed' });
      }
      if (p === '/api/v2/tokens/revoke' && method === 'POST') {
        needOwner();
        return sendJson(res, 200, { ok: true, token: await service.revokeToken(body.id) });
      }

      // Case discovery / verification: reuse existing scopes and never auto-create quests.
      if (p === '/api/v2/research/plan' && method === 'GET') {
        needScope('inspiration:read');
        return sendJson(res, 200, caseRadar.plan(url.searchParams.get('topic') || undefined));
      }
      if (p === '/api/v2/research/cases') {
        if (method === 'GET') {
          needScope('inspiration:read');
          return sendJson(res, 200, await caseRadar.listCases(pool, {limit: url.searchParams.get('limit'), offset: url.searchParams.get('offset'), includePrivate: principal.type==='owner'}));
        }
        if (method === 'POST') {
          needScope('quest:write');
          return sendJson(res, 200, await caseRadar.importCases(pool, body, {allowPrivate: principal.type==='owner'}));
        }
        return sendJson(res, 405, { error: 'Method Not Allowed' });
      }

      const researchHistory = p.match(/^\/api\/v2\/research\/cases\/([^/]+)\/observations$/);
      if (researchHistory && method === 'GET') {
        needScope('inspiration:read');
        return sendJson(res, 200, await caseRadar.listObservations(pool, decodeURIComponent(researchHistory[1]), {limit:url.searchParams.get('limit'),offset:url.searchParams.get('offset'),includePrivate:principal.type==='owner'}));
      }

      // Inspirations
      if (p === '/api/v2/inspirations/sync' && method === 'POST') {
        needOwner();
        if(processing.device==='mac')return sendJson(res,200,{ok:true,synced:0,shared:true});
        let synced = 0, batches = 0;
        for (; batches < 10; batches++) {
          const r = await inbox.syncOnce({ limit: 200 });
          synced += r.synced || 0;
          if (!r.synced || r.skipped || r.synced < 200) break;
        }
        return sendJson(res, 200, { ok: true, synced, batches });
      }
      if (p === '/api/v2/inspirations/unprocessed' && method === 'GET') {
        needScope('inspiration:read');
        const q = url.searchParams;
        const withReceipt = principal.type === 'owner' && q.get('receipt') === '1' && !q.get('cursor');
        const [page, receipt] = await Promise.all([
          service.listInspirations({
            limit: q.get('limit'), cursor: q.get('cursor'), triageStatus: q.get('triage_status') || 'unprocessed',
            ungrouped: q.get('ungrouped'), moduleId: q.get('module_id'), videoOnly: q.get('video_only') === '1', isOwner: principal.type==='owner',
          }),
          withReceipt ? processing.read(pool).then(({receipt:r})=>r && {...r,delayed:Date.now()-r.checkedAt>900000}) : undefined,
        ]);
        return sendJson(res, 200, withReceipt ? { ...page, receipt } : page);
      }
      if (p === '/api/v2/owner/model-history' && method==='GET') {
        needOwner();
        return sendJson(res,200,await require('./model-history').list(pool,aiDeps.readHistory));
      }
      if (p === '/api/v2/owner/inbox-processing') {
        needOwner();
        const state = await processing.control(pool, req, method === 'POST' ? body : null);
        if(dot && method==='POST') {
          const reason=dot.reconcile(state);
          if(reason)state.blocked=reason;
        }
        return sendJson(res, 200, state);
      }
      if (p === '/api/v2/owner/inbox-sample' && method==='POST') {
        needOwner();
        if(!processing.local(req)||req.headers.origin!=='http://'+req.headers.host)
          return sendJson(res,403,{error:'仅限 Mac 本机'});
        return sendJson(res,200,await require('./inbox-sample').run(pool,service,aiDeps.distillChat));
      }
      if (p === '/api/v2/owner/inbox-draft') {
        needOwner();
        if (!processing.local(req) || req.headers.origin !== 'http://' + req.headers.host) return sendJson(res, 403, {error:'请在本机打开 GPM'});
        return sendJson(res, 200, await require('./inbox-draft').draft(pool, service, body));
      }
      const inspMatch = p.match(/^\/api\/v2\/inspirations\/([^/]+)$/);
      if (inspMatch && method === 'GET') {
        needScope('inspiration:read');
        const id = decodeURIComponent(inspMatch[1]);
        const data = await service.getInspiration(id, principal.type==='owner');
        if (principal.type==='owner') data.conversions = await processing.history(pool, id);
        return sendJson(res, 200, data);
      }

      // Stats & modules (module-first agent flow)
      if (p === '/api/v2/stats' && method === 'GET') {
        if (principal.type === 'token' && !principal.scopes.includes('inspiration:read')) {
          const e = new Error('缺少所需 scope: inspiration:read'); e.status = 403; throw e;
        }
        return sendJson(res, 200, await service.getStats({includeRadar:principal.type==='owner'}));
      }
      if (p === '/api/v2/modules' && method === 'GET') {
        const hasRead = principal.type === 'owner' || principal.scopes.includes('inspiration:read') || principal.scopes.includes('quest:read');
        if (!hasRead) { const e = new Error('缺少所需 scope: inspiration:read 或 quest:read'); e.status = 403; throw e; }
        const q = url.searchParams;
        return sendJson(res, 200, await service.listModules({ status: q.get('status') || undefined, source: q.get('source') || (principal.type==='owner'?'all':'daily'), limit: q.get('limit'), cursor: q.get('cursor'), isOwner:principal.type==='owner' }));
      }
      if (p === '/api/v2/modules/recluster' && method === 'POST') {
        needOwner();
        return sendJson(res, 200, await service.reclusterModules(body, principal.name));
      }
      if (p === '/api/v2/modules/ai-organize' && method === 'POST') {
        needScope('quest:write');
        const revision=await processing.guard(pool);
        return sendJson(res, 200, await aiOrganize.organize({
          pool,
          chatWithFallback: async (messages,opts)=>{
            if(opts?.visionImages?.length)throw Error('图片等待离线识字');
            const beforeSend=()=>processing.guard(pool,revision);
            await beforeSend();
            return (aiDeps.distillChat||aiDeps.chatWithFallback)(messages,{...opts,purpose:'modules',freeOnly:true,beforeSend});
          },
          parseJsonLoose: aiDeps.parseJsonLoose,
          body, logger,
        }));
      }
      /* 时间连续想法流 → AI 意图识别 → 灵感模块 → 任务沉淀；默认后台异步执行 */
      if (p === '/api/v2/modules/stream-organize' && method === 'GET') {
        needScope('quest:read');
        return sendJson(res, 200, streamOrganize.status());
      }
      if (p === '/api/v2/modules/stream-organize' && method === 'POST') {
        needScope('quest:write');
        await processing.guard(pool);
        const deps = { pool, service, chatWithFallback: aiDeps.distillChat || aiDeps.chatWithFallback, parseJsonLoose: aiDeps.parseJsonLoose, body, logger };
        if (body.async === false) return sendJson(res, 200, await streamOrganize.run(deps));
        if (streamOrganize.status().running) return sendJson(res, 200, { ok: true, running: true, skipped: 'already-running' });
        void streamOrganize.run(deps).catch(e => logger.warn('[stream-organize] 后台运行失败:', e.message));
        return sendJson(res, 200, { ok: true, running: true });
      }
      if (p === '/api/v2/modules/distill/fallback' && method === 'POST') {
        needScope('quest:read');
        needScope('quest:write');
        if(body?.diagnostic){
          const [code,response]=await probe.run(principal,body,aiDeps.distillChat);
          return sendJson(res,code,response);
        }
        const {status, prompt, maxTokens = 2048} = body || {};
        if (status !== 429 || typeof prompt !== 'string' || !prompt.trim() || Buffer.byteLength(prompt) > 65536 ||
            !Number.isInteger(maxTokens) || maxTokens < 1 || maxTokens > 8192) {
          return sendJson(res, 400, {error: '仅接受限流后的单条文字蒸馏请求'});
        }
        if (!aiDeps.distillChat) return sendJson(res, 503, {error: '未配置蒸馏网关'});
        const {probeGroup} = body;
        if (probeGroup !== undefined) {
          needOwner();
          if (typeof probeGroup !== 'string' || !probeGroup || maxTokens > 128 || Buffer.byteLength(prompt) > 512)
            return sendJson(res, 400, {error: '单次试跑仅限小样本'});
        }
        const revision=await processing.guard(pool);
        const result = await aiDeps.distillChat([{role: 'user', content: prompt}], {external429:true,freeOnly:true,
          purpose:probeGroup?'probe':'distill',beforeSend:()=>processing.guard(pool,revision),probeGroup,maxTokens,temperature:0});
        return sendJson(res, 200, result);
      }
      if (p === '/api/v2/modules/distill' && method === 'GET') {
        const canRead = principal.type === 'owner' || ['inspiration:read', 'quest:read', 'quest:write'].some(s => principal.scopes.includes(s));
        if (!canRead) { const e = new Error('缺少所需 scope: inspiration:read 或 quest:read 或 quest:write'); e.status = 403; throw e; }
        const mode=url.searchParams.get('ready_only');
        if(mode!==null&&!['1','true','0','false'].includes(mode))return sendJson(res,400,{error:'ready_only 须为1/0或true/false'});
        const targetParams=url.searchParams.getAll('target_ids'), readyOnly=mode==='1'||mode==='true';
        if(targetParams.length&&(targetParams.length!==1||!readyOnly||url.searchParams.getAll('ready_only').length!==1))
          return sendJson(res,400,{error:'target_ids 只能在 ready_only=1 中出现一次'});
        const targetIds=targetParams.length?targetParams[0].split(','):null;
        return sendJson(res, 200, await aiOrganize.buildDistillInput({ pool, principal, readyOnly,targetIds,sourceReader }));
      }
      if (p === '/api/v2/modules/distill/source' && method === 'GET') {
        const page=await aiOrganize.readDistillSource({pool,principal,params:url.searchParams});
        res.once('finish',page.markDelivered);
        return sendJson(res,200,page.response);
      }
      if (p === '/api/v2/modules/distill' && method === 'POST') {
        needScope('quest:write');
        return sendJson(res, 200, await aiOrganize.submitExternalGroups({ pool, body, logger, principal, backupDir:options.distillBackupDir }));
      }
      if (p === '/api/v2/modules/group' && method === 'POST') {
        needScope('quest:write');
        const actorLabel = principal.type === 'owner' ? 'owner' : 'agent:' + principal.name;
        return sendJson(res, 200, await service.groupModules(body, actorLabel, principal.type === 'owner'));
      }
      if (p === '/api/v2/taxonomy' && method === 'GET') {
        if(principal.type==='token'&&!principal.scopes.some(s=>SCOPES.includes(s)&&!s.startsWith('radar:'))) return sendJson(res,403,{error:'需要普通灵感或任务权限'});
        return sendJson(res, 200, { directions: classify.DIRECTIONS, categories: classify.CATEGORIES });
      }
      if (p === '/api/v2/modules/classify' && method === 'POST') {
        needScope('quest:write');
        const actorLabel = principal.type === 'owner' ? 'owner' : 'agent:' + principal.name;
        return sendJson(res, 200, await service.classifyModules(body, actorLabel, principal.type==='owner'));
      }
      if (p === '/api/v2/modules/status' && method === 'POST') {
        needOwner();
        return sendJson(res, 200, await service.setModuleStatus(body, principal.name));
      }
      const moduleMatch = p.match(/^\/api\/v2\/modules\/([^/]+)$/);
      if (moduleMatch && method === 'GET') {
        const hasRead = principal.type === 'owner' || principal.scopes.includes('inspiration:read') || principal.scopes.includes('quest:read');
        if (!hasRead) { const e = new Error('缺少所需 scope: inspiration:read 或 quest:read'); e.status = 403; throw e; }
        return sendJson(res, 200, await service.getModuleDetail(decodeURIComponent(moduleMatch[1]), principal.type==='owner'));
      }

      // Triage & quests
      if (p === '/api/v2/triage' && method === 'POST') {
        needScope('quest:write');
        return sendJson(res, 200, await service.triage(body, principal.name, principal.type === 'owner'));
      }
      if (p === '/api/v2/desire' && (method === 'GET' || method === 'POST')) {
        needOwner();
        return sendJson(res, 200, method === 'GET' ? await service.listDesire() : await service.linkDesire(body, principal.name));
      }
      if (p === '/api/v2/quests/create' && method === 'POST') {
        needOwner();
        return sendJson(res, 200, { ok: true, quest: await service.createManualQuest(body, principal.name) });
      }
      if (p === '/api/v2/quests/priority' && method === 'GET') {
        needOwner();
        return sendJson(res, 200, priorityStatus());
      }
      if (p === '/api/v2/quests/priority' && method === 'POST') {
        needOwner();
        const ids = Array.isArray(body.ids) ? body.ids.slice(0, 20).map(String) : [];
        if (!priorityRunning) {
          priorityRunning = true;
          priorityStatusState = { running: true, done: 0, total: ids.length };
          void (async () => {
            try {
              let list = ids.length
                ? (await pool.query(`SELECT q.id, q.title, q.project, q.instruction, q.acceptance FROM quests q WHERE q.id = ANY($1::text[]) AND NOT EXISTS(SELECT 1 FROM idea_modules m WHERE m.id=q.module_id AND m.clustered_by='technology')`, [ids])).rows
                : (await pool.query(`SELECT q.id, q.title, q.project, q.instruction, q.acceptance FROM quests q WHERE q.status='pending_approval' AND NOT EXISTS(SELECT 1 FROM idea_modules m WHERE m.id=q.module_id AND m.clustered_by='technology') ORDER BY q.created_at DESC LIMIT 30`)).rows;
              for (const q of list) {
                await priority.evaluate({ pool, quest: q, chatWithFallback: aiDeps.chatWithFallback, parseJsonLoose: aiDeps.parseJsonLoose, logger });
                priorityStatusState.done++;
              }
              priorityStatusState = { running: false, done: priorityStatusState.done, total: list.length, at: new Date().toISOString() };
            } catch (e) {
              priorityStatusState = { running: false, error: String(e.message || e).slice(0, 200), at: new Date().toISOString() };
              logger.warn('[priority] 调研失败:', e.message);
            } finally { priorityRunning = false; }
          })();
        }
        return sendJson(res, 200, { ok: true, running: true });
      }
      if (p === '/api/v2/quests/approve' && method === 'POST') {
        needOwner();
        return sendJson(res, 200, await service.approve(body, principal.name));
      }
      if (p === '/api/v2/quests/review' && method === 'POST') {
        needOwner();
        return sendJson(res, 200, await service.review(body, principal.name));
      }
      if (p === '/api/v2/quests/edit' && method === 'POST') {
        needOwner();
        return sendJson(res, 200, await service.saveQuest(body, principal.name));
      }
      if (p === '/api/v2/quests/codex' && method === 'POST') {
        needOwner();
        const local = require('./local-codex');
        if (!local.allowed(req)) return sendJson(res, 403, { error: '仅限本机看板启动' });
        return sendJson(res, 202, await local.launch(service, body));
      }
      if (p === '/api/v2/quests/manage' && method === 'POST') {
        needOwner();
        const result = await service.manage(body, principal.name);
        if (body.decision === 'cancel') require('./local-codex').cancel(body.ids);
        return sendJson(res, 200, result);
      }
      if (p === '/api/v2/quests' && method === 'GET') {
        needScope('quest:read');
        const q = url.searchParams;
        return sendJson(res, 200, await service.listQuests({
          quest_type: q.get('quest_type'), status: q.get('status'), arc_id: q.get('arc_id'), project: q.get('project'),
          claimable_only: q.get('claimable_only'), inspiration_id: q.get('inspiration_id'),
          module_id: q.get('module_id'), limit: q.get('limit'), offset: q.get('offset'),
        }));
      }
      if (p === '/api/v2/quests/claim' && method === 'POST') {
        needScope('quest:execute');
        return sendJson(res, 200, await service.claim(body, principal.name));
      }
      if (p === '/api/v2/quests/progress' && method === 'POST') {
        needScope('quest:execute');
        return sendJson(res, 200, await service.progress(body, principal.name));
      }
      if (p === '/api/v2/quests/submit' && method === 'POST') {
        needScope('quest:execute');
        return sendJson(res, 200, await service.submit(body, principal.name));
      }
      const questMatch = p.match(/^\/api\/v2\/quests\/([^/]+)$/);
      if (questMatch && method === 'GET') {
        needScope('quest:read');
        return sendJson(res, 200, await service.getQuestDetail(decodeURIComponent(questMatch[1]), principal.type === 'owner'));
      }

      return sendJson(res, 404, { error: '接口不存在' });
    } catch (e) {
      const code = e && Number.isInteger(e.status) ? e.status : (e && e.code === '23505' ? 409 : 500);
      if (code >= 500) logger.warn('[core-api] 请求异常:', e && e.stack ? e.stack.split('\n')[0] : e);
      const msg = code >= 500 ? '服务器内部错误，请查看服务日志' : (e.message || '请求失败');
      const payload = { error: String(msg) };
      if (e && e.appCode) payload.code = String(e.appCode);
      return sendJson(res, code, payload);
    }
  }

  async function start() {
    if (started) return;
    started = true;
    try { await ensureReady(); } catch (e) { started = false; throw e; }
    if (options.desktopMonitor) blueMonitor = require('./blue-monitor').start(pool, logger);
    const runSync = async () => {
      try {
        const cloud=processing.device==='cloud';
        const blocked=aiDeps.pauseReason?.() || (process.env.GPM_STREAM_AUTO==='0'?'定时整理已停用':aiDeps.inboxBlocked?.()||'');
        const dotStatus=dot?.reconcile(await processing.read(pool));
        await processing.heartbeat(pool,blocked,cloud?await inbox.receipt():null,dotStatus);
        if(cloud && !(await inbox.syncOnce({limit:200})).skipped)
          await require('./image-ocr').refresh(pool,inbox.inboxDbPath);
      } catch(e) { logger.warn('[inbox-sync] 同步或离线识字失败:',e.message); }
    };
    const runReap = () => processing.device==='cloud' && service.reapExpiredLeases().catch(e => logger.warn('[quest-reaper] 回收失败:', e.message));
    if (enableTimers) {
      timer1 = setInterval(runSync, 60000); timer1.unref();
      timer2 = setInterval(runReap, 60000); timer2.unref();
      const boot = setTimeout(() => { void runSync(); void runReap(); }, 1500);
      boot.unref();
      // 自动整理：按时间连续想法流做意图识别并沉淀任务，Owner 只看任务看板
      if (process.env.GPM_STREAM_AUTO !== '0') {
        const interval = Math.max(60000, Number(process.env.GPM_STREAM_AUTO_INTERVAL_MS) || 600000);
        const runAuto = () => streamOrganize.autoTick({ pool, service, aiDeps: { ...aiDeps, chatWithFallback: aiDeps.distillChat || aiDeps.chatWithFallback }, logger });
        timer3 = setInterval(runAuto, interval); timer3.unref();
        const kick = setTimeout(runAuto, 20000); kick.unref();
      }
    }
  }

  async function stop() {
    dot?.stop();
    blueMonitor?.close();
    if (timer1) clearInterval(timer1);
    if (timer2) clearInterval(timer2);
    if (timer3) clearInterval(timer3);
    timer1 = timer2 = timer3 = null;
    started = false;
    if (ownPool) await pool.end().catch(() => {});
  }

  return {
    pool, service, inbox, streamOrganize, handle, start, stop, ensureReady,
    probe,
    setAI(deps = {}) { aiDeps = { ...aiDeps, ...deps }; },
    mergeInboxStatus: inbox.mergeInboxStatus, resolveAttachment: inbox.resolveAttachment,
    enrichInboxStatus: status => service.enrichInboxStatus(status),
    syncInbox: opts => inbox.syncOnce(opts), inboxDbPath: inbox.inboxDbPath,
  };
}

module.exports = { createCoreApi, sendJson };
