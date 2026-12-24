'use strict';
const fs = require('node:fs');
const { createCoreApi } = require('./http');
const { DEFAULT_INBOX_DB } = require('./inbox-sync');

let shared = null;

function shouldAutoStart() {
  if (process.env.GPM_CORE_API_ENABLE === '1') return true;
  if (process.env.GPM_CORE_API_ENABLE === '0') return false;
  return fs.existsSync(process.env.GPM_INBOX_DB || DEFAULT_INBOX_DB);
}

function getShared() {
  if (!shared) {
    shared = createCoreApi({ enableTimers: shouldAutoStart() });
  }
  return shared;
}

module.exports = { createCoreApi, getShared, shouldAutoStart };
