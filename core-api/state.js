'use strict';

// 由 triage_status + module_id 推导原始消息的处理状态（API 统一输出 handling_state）
function handlingState(triageStatus, moduleId) {
  if (triageStatus === 'landed') return 'landed';
  if (triageStatus === 'draft_pending' || triageStatus === 'in_progress') return 'in_tasks';
  if (triageStatus === 'collected') return 'collected';
  if (triageStatus === 'dismissed') return 'dismissed';
  if (moduleId) return 'grouped';
  return 'unprocessed';
}

module.exports = { handlingState };
