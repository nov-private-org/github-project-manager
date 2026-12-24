import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildAgentPrompt } from '../web/src/components/agentPrompt.ts';

const TOKEN = 'gpm_live_' + 'A'.repeat(43);

test('接入提示词：真实 Token 自包含且无占位符、包含对应 scope 接口、排除未授权接口', () => {
  const triage = buildAgentPrompt({
    baseUrl: 'https://gpm.quads.ltd/',
    token: TOKEN,
    scopes: ['inspiration:read', 'quest:read', 'quest:write'],
  });
  assert.ok(triage.includes(`Authorization: Bearer ${TOKEN}`));
  assert.ok(!triage.includes('你的Token'), '真实 Token 模式不应出现你的Token占位符');
  assert.ok(triage.includes('https://gpm.quads.ltd/api/v2/inspirations/unprocessed?limit=20'));
  assert.ok(triage.includes('/api/v2/inspirations/'));
  assert.ok(triage.includes('/api/v2/triage'));
  assert.ok(triage.includes('/api/v2/quests?claimable_only=true'));
  assert.ok(!triage.includes('/api/v2/quests/claim'), '无 quest:execute 不应包含 claim 接口');
  assert.ok(!triage.includes('/api/v2/quests/progress'));
  assert.ok(!triage.includes('/api/v2/quests/submit'));
  for (const s of ['collect_only', 'dismiss', 'create_quests', 'project', 'instruction', 'deliverable_type', 'deliverable_desc', 'acceptance', 'pending_approval', 'untrusted_fields']) {
    assert.ok(triage.includes(s), `缺少关键词 ${s}`);
  }
  assert.ok(triage.includes('现在先拉 3 条未处理灵感并汇报你的分类/拆解计划'));

  const exec = buildAgentPrompt({ baseUrl: 'https://gpm.quads.ltd', token: TOKEN, scopes: ['quest:read', 'quest:execute'] });
  assert.ok(exec.includes('/api/v2/quests/claim'));
  assert.ok(exec.includes('/api/v2/quests/progress'));
  assert.ok(exec.includes('/api/v2/quests/submit'));
  assert.ok(exec.includes('claim_token') && exec.includes('lease_expires_at'));
  assert.ok(!exec.includes('/api/v2/inspirations/unprocessed'));
  assert.ok(!exec.includes('/api/v2/triage'));
  assert.ok(exec.includes('现在查询可领取任务并汇报你准备领哪一条'));

  const both = buildAgentPrompt({ baseUrl: 'https://gpm.quads.ltd', token: TOKEN, scopes: ['inspiration:read', 'quest:write', 'quest:execute'] });
  assert.ok(both.includes('先拉未处理灵感提交草稿，不要自行批准，汇报给我等我下一步指令'));

  const hist = buildAgentPrompt({ baseUrl: 'https://gpm.quads.ltd', token: '你的Token', scopes: ['quest:read'] });
  assert.ok(hist.includes('Authorization: Bearer 你的Token'));
  assert.ok(hist.includes('/api/v2/quests?claimable_only=true'));
  assert.ok(!hist.includes('/api/v2/triage') && !hist.includes('/api/v2/quests/claim') && !hist.includes('/api/v2/inspirations/unprocessed'));
});
