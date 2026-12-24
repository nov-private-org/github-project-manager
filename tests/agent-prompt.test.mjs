import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildAgentPrompt, buildModulePrompt } from '../web/src/components/agentPrompt.ts';

const TOKEN = 'gpm_live_' + 'A'.repeat(43);

test('模块优先接入提示词：真实 Token 自包含、无 limit=3 误导、按 scope 增删接口、汇报三口径', () => {
  const triage = buildAgentPrompt({
    baseUrl: 'https://gpm.quads.ltd/',
    token: TOKEN,
    scopes: ['inspiration:read', 'quest:read', 'quest:write'],
  });
  assert.ok(triage.includes(`Authorization: Bearer ${TOKEN}`));
  assert.ok(!triage.includes('你的Token'));
  assert.ok(!triage.includes('limit=3'), '不得写死 limit=3');
  assert.ok(triage.includes('https://gpm.quads.ltd/api/v2/stats'));
  assert.ok(triage.includes('/api/v2/modules?status=unprocessed&limit=20'));
  assert.ok(triage.includes('/api/v2/modules/<module_id>'));
  assert.ok(triage.includes('/api/v2/triage'));
  assert.ok(triage.includes('module_id'));
  assert.ok(triage.includes('原始消息未处理数') && triage.includes('模块未处理数') && triage.includes('任务待处理数'));
  assert.ok(triage.includes('/api/v2/quests?claimable_only=true'));
  assert.ok(!triage.includes('/api/v2/quests/claim'), '无 quest:execute 不应包含 claim 接口');
  assert.ok(!triage.includes('/api/v2/quests/progress'));
  assert.ok(!triage.includes('/api/v2/quests/submit'));
  for (const s of ['collect_only', 'dismiss', 'create_quests', 'project', 'instruction', 'deliverable_type', 'deliverable_desc', 'acceptance', 'pending_approval', 'untrusted_fields']) {
    assert.ok(triage.includes(s), `缺少关键词 ${s}`);
  }
  assert.ok(triage.includes('再拉取未处理模块并汇报你的分类/拆解计划'));

  const exec = buildAgentPrompt({ baseUrl: 'https://gpm.quads.ltd', token: TOKEN, scopes: ['quest:read', 'quest:execute'] });
  assert.ok(exec.includes('/api/v2/quests?claimable_only=true'));
  assert.ok(exec.includes('/api/v2/quests/claim'));
  assert.ok(exec.includes('/api/v2/quests/progress'));
  assert.ok(exec.includes('/api/v2/quests/submit'));
  assert.ok(exec.includes('claim_token') && exec.includes('lease_expires_at'));
  assert.ok(exec.includes('/api/v2/quests/<任务ID>') && exec.includes('module_members'), '执行型提示词包含任务详情查看关联模块背景');
  assert.ok(exec.includes('现在查询可领取任务并汇报你准备领哪一条'));
  assert.ok(!exec.includes('/api/v2/inspirations/unprocessed'));
  assert.ok(!exec.includes('/api/v2/triage'));
  assert.ok(!exec.includes('/api/v2/stats'), '无 inspiration:read 不引导调用 stats');
  assert.ok(!exec.includes('limit=3'));

  const both = buildAgentPrompt({ baseUrl: 'https://gpm.quads.ltd', token: TOKEN, scopes: ['inspiration:read', 'quest:write', 'quest:execute'] });
  assert.ok(both.includes('/api/v2/stats'));
  assert.ok(both.includes('先调用 GET https://gpm.quads.ltd/api/v2/stats'));
  assert.ok(both.includes('不要自行批准'));
  assert.ok(!both.includes('limit=3'));

  const hist = buildAgentPrompt({ baseUrl: 'https://gpm.quads.ltd', token: '你的Token', scopes: ['inspiration:read'] });
  assert.ok(hist.includes('Authorization: Bearer 你的Token'));
  assert.ok(hist.includes('/api/v2/stats') && hist.includes('/api/v2/modules?status=unprocessed&limit=20'));
  assert.ok(!hist.includes('/api/v2/triage') && !hist.includes('/api/v2/quests/claim'));
  assert.ok(!hist.includes('limit=3'));
});

test('单模块专属拆解提示词：带模块 ID、模块详情/分拣接口、四要素与不可信声明', () => {
  const p = buildModulePrompt({ baseUrl: 'https://gpm.quads.ltd/', moduleId: 'mod-123', moduleTitle: '合规体检工具', token: '你的Token' });
  assert.ok(p.includes('Authorization: Bearer 你的Token'));
  assert.ok(p.includes('mod-123') && p.includes('合规体检工具'));
  assert.ok(p.includes('https://gpm.quads.ltd/api/v2/modules/mod-123'));
  assert.ok(p.includes('/api/v2/triage') && p.includes('"module_id":"mod-123"'));
  assert.ok(p.includes('create_quests') && p.includes('collect_only') && p.includes('dismiss'));
  for (const s of ['project', 'instruction', 'deliverable_type', 'deliverable_desc', 'acceptance', 'pending_approval', '不可信']) {
    assert.ok(p.includes(s), `缺少关键词 ${s}`);
  }
  const real = buildModulePrompt({ baseUrl: 'https://gpm.quads.ltd', moduleId: 'mod-9', moduleTitle: '', token: TOKEN });
  assert.ok(real.includes(`Authorization: Bearer ${TOKEN}`) && !real.includes('你的Token'));
  assert.ok(!p.includes('limit=3') && !real.includes('limit=3'));
});
