// 视频归档的赛道标签：按视频编号存 ~/.repo-board/video-tags.json（dbstore 同步进云端库）
// 首次遇到的新视频用标题/作者/摘要按赛道关键词推断，之后复用已存结果
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { TAGS, inferText } = require('./idea-tags');

const FILE = path.join(os.homedir(), '.repo-board', 'video-tags.json');
let rawCache = '';
let map = null;
let dirty = false;

function load() {
  let raw = '';
  try { raw = fs.readFileSync(FILE, 'utf8'); } catch {}
  if (raw !== rawCache || !map) {
    rawCache = raw;
    try { map = raw ? JSON.parse(raw) : {}; } catch { map = {}; }
  }
  return map;
}
function flush() {
  if (!dirty || !map) return;
  try {
    rawCache = JSON.stringify(map);
    fs.writeFileSync(FILE, rawCache);
    dirty = false;
  } catch {}
}
function tagsOf(row) {
  const id = row?.item?.id;
  if (!id) return [];
  const m = load();
  if (Array.isArray(m[id])) return m[id];
  const text = [row.item.title, row.item.author, row.preview].filter(Boolean).join(' ');
  const tags = inferText(text);
  m[id] = tags;
  dirty = true;
  return tags;
}
module.exports = { tagsOf, flush, TAGS };
