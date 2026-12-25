import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { buildAgentInstructions } = require('../core-api/agent-instructions.js');

const MIXED = ['inspiration:read', 'quest:read', 'quest:write', 'quest:execute', 'radar:read', 'radar:write'];

test('完整混合 Token：背景手册含蒸馏工作流、创业雷达、质检与人工审核边界，且不含明文 Token', () => {
  const r = buildAgentInstructions({ baseUrl: 'https://gpm.quads.ltd/', scopes: MIXED, tokenName: 'Mac-Agent' });
  assert.equal(r.ok, true);
  assert.equal(r.base_url, 'https://gpm.quads.ltd');
  assert.ok(r.workflows.distill && r.workflows.radar && r.workflows.triage && r.workflows.execute);
  const s = r.instructions;
  for (const kw of ['/api/v2/agent/instructions', '/api/v2/stats', '/api/v2/modules/distill', '禁止调用服务端内置', 'Prompt v2 三阶段', '素材解读卡', 'external-v2', '/api/v2/modules/<module_id>', 'image_insight', 'video_summaries', '不删除原始素材', '/api/v2/radar/plan', '/api/v2/radar/inbox', 'blue_ocean', 'idempotency_key', 'pilot', 'explain/pass', '同一位买家', 'pending_approval', '两个都跑', '## 一次跑两个工作流', '支持并发', '同时开两个子任务并行执行', '合并汇报', '618', '双11', '双12', '春节', '五一劳动节', '端午节', '中秋节', '国庆节', '实体商品 / 硬件 / 本地服务', '数字软件 / SaaS / 工具 / 插件 / 模板', '自媒体 / 内容 / IP / 知识付费', '专业服务 / 咨询 / 代运营 / 定制交付', '底层逻辑（先学公式，不要背行业清单）', '通用公式', '证据阶梯', '不是题库答案', '不要机械套 618', 'X/Twitter', '闲鱼', '小红书', '抖音', '观察池', '提前 30–60 天']) {
    assert.ok(s.includes(kw), '缺少关键词: ' + kw);
  }
  assert.ok(!s.includes('gpm_live_'), '手册不得夹带明文 Token');
  assert.ok(s.includes('Authorization: Bearer <Token>'));
});

test('纯雷达 Token：只输出雷达工作流，不引导调用普通 stats/modules/triage 接口', () => {
  const r = buildAgentInstructions({ scopes: ['radar:read', 'radar:write'], tokenName: '雷达席' });
  const s = r.instructions;
  assert.ok(r.workflows.radar && !r.workflows.distill);
  assert.ok(s.includes('/api/v2/radar/plan') && s.includes('/api/v2/radar/inbox') && s.includes('blue_ocean'));
  assert.ok(!s.includes('/api/v2/stats'));
  assert.ok(!s.includes('/api/v2/modules'));
  assert.ok(!s.includes('/api/v2/triage'));
  assert.ok(!s.includes('/api/v2/modules/ai-organize'));
  assert.ok(!s.includes('工作流 A'));
});

test('只读/单权限按实际授权裁剪；workflow 参数可单独取手册', () => {
  const ro = buildAgentInstructions({ scopes: ['inspiration:read'], tokenName: '只读' });
  assert.ok(ro.instructions.includes('/api/v2/stats'));
  assert.ok(ro.instructions.includes('没有 quest:write'));
  assert.ok(!ro.instructions.includes('POST https://gpm.quads.ltd/api/v2/modules/distill'));
  assert.ok(!ro.instructions.includes('POST https://gpm.quads.ltd/api/v2/modules/ai-organize'));
  assert.ok(!ro.instructions.includes('/api/v2/radar'));

  const onlyRadar = buildAgentInstructions({ scopes: ['radar:read'], workflow: 'radar', tokenName: '雷达只读' });
  assert.ok(onlyRadar.instructions.includes('仅有 radar:read'));
  assert.ok(!onlyRadar.instructions.includes('POST https://gpm.quads.ltd/api/v2/radar/inbox'));

  const writeOnly = buildAgentInstructions({ scopes: ['quest:write'], workflow: 'distill' });
  assert.ok(writeOnly.instructions.includes('POST https://gpm.quads.ltd/api/v2/modules/distill'));
  assert.ok(writeOnly.instructions.includes('GET https://gpm.quads.ltd/api/v2/modules/distill'));
  assert.ok(writeOnly.instructions.includes('没有 inspiration:read'));
  assert.ok(!writeOnly.instructions.includes('GET https://gpm.quads.ltd/api/v2/stats'));
});

test('v6保留新岗位/自动重试而不自动建雷达草稿；待验证入箱要求当前plan明确支持', () => {
  const r = buildAgentInstructions({ scopes: MIXED });
  assert.equal(r.version, '2026-12-25.v6');
  assert.match(r.instructions, /收件阅读员.*自动重试/);
  assert.match(r.instructions, /入箱禁止自动建任务/);
  assert.match(r.instructions, /supports_observation=true/);
  assert.match(r.instructions, /Owner 核读原始证据/);
  assert.doesNotMatch(r.instructions, /自动转成可执行|TrustMRR/);
  const { plan } = require('../core-api/radar-inbox');
  const p = plan('测试');
  assert.equal(p.supports_observation, true);
  assert.ok(p.shape.observation);
  assert.doesNotMatch(p.prompt,/TrustMRR/);
});
