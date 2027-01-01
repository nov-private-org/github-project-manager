'use strict';
const fs = require('node:fs');
const { createCoreApi } = require('./http');
const { DEFAULT_INBOX_DB } = require('./inbox-sync');

let shared = null;

function shouldAutoStart() {
  if (process.env.GPM_CORE_API_ENABLE === '1') return true;
  if (process.env.GPM_CORE_API_ENABLE === '0') return false;
  return process.platform==='darwin' || fs.existsSync(process.env.GPM_INBOX_DB || DEFAULT_INBOX_DB);
}

function getShared({loadDistillArchive}={}) {
  if (!shared) {
    shared = createCoreApi({ enableTimers: shouldAutoStart(), desktopMonitor: true,loadDistillArchive });
  }
  return shared;
}

function hasLocalMonitor() {
  return process.platform==='darwin' && process.env.GPM_CORE_API_ENABLE!=='0' && fs.existsSync(require('./blue-history').registry);
}

module.exports = { createCoreApi, getShared, shouldAutoStart, hasLocalMonitor };
