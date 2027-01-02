// 灵感收件箱的落地纪律：判断规则库 + 24 小时唯一验证动作 + 同时活跃上限。
// 只追加/覆盖 ~/.repo-board/idea-verify.json 里的手动状态，不改写收件箱快照。
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const RULES = [
  { id: 'R1', title: '规则会奖励什么', rule: '设计规则前先问它会奖励谁做什么；能拿走剩余的人，就可能制造剩余。', source: '灵感 #7', use: '分润、定价、活动规则' },
  { id: 'R2', title: '高价背后的动机', rule: '高价可能传递身份；价格变化要拆供给、品质、季节、渠道分别查。', source: '灵感 #9', use: '定价与降价分析' },
  { id: 'R3', title: '软件还是实体', rule: '企业授权、个人订阅、实体交付是三种决策；比较同一需求下用户实际付费和续费的理由，不用“国内人不付费”直接下结论。', source: '灵感 #10', use: '出海 / 国内变现调研' },
  { id: 'R4', title: '信任与授权', rule: '把“获得信任”“有无授权”“结果能否核查”分开看；转包故事追问谁拿预算、谁垫钱、谁承担交付。', source: '灵感 #6', use: '合作、转包、渠道判断' },
  { id: 'R5', title: '情绪不能当证据', rule: '短剧靠荒诞反转制造痛快感；它说明你在意公平，不能回答真实案件会怎么处理。', source: '灵感 #11', use: '情绪类素材不进入判断' },
  { id: 'R6', title: '长期方向与结束条件', rule: '长期方向和今天的结束条件写在一起：今天到一段能回看的演示就停。', source: '灵感 #14', use: '任务收尾' },
];
const HOURS = 24;
const CAP = 3;
const STATES = ['待验证', '已验证', '已归档'];
const FILE = path.join(os.homedir(), '.repo-board', 'idea-verify.json');

function load() {
  try {
    const data = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    return data && typeof data === 'object' ? data : {};
  } catch { return {}; }
}
function save(data) {
  try { fs.mkdirSync(path.dirname(FILE), { recursive: true, mode: 0o700 }); fs.writeFileSync(FILE, JSON.stringify(data), { mode: 0o600 }); return true; } catch { return false; }
}

function attach(data, owner) {
  const store = load();
  const states = store[owner || 'owner'] || {};
  const now = Date.now();
  let active = 0;
  for (const idea of data?.ideas || []) {
    const saved = states[idea.key];
    let state, at, note;
    if (saved && STATES.includes(saved.state)) {
      ({ state, at, note } = saved);
    } else if (idea.outcomes?.length) {
      state = '已验证';
    } else {
      state = '待验证';
    }
    const due = (idea.at || now) + HOURS * 3600 * 1000;
    if (state === '待验证') active += 1;
    idea.verify = { state, due, overdue: state === '待验证' && now > due, at, note };
  }
  data.rules = RULES;
  data.verifyConfig = { hours: HOURS, cap: CAP, active };
  return data;
}

function setState(owner, key, state, note) {
  if (!key || !STATES.includes(state)) return false;
  const store = load();
  const bucket = store[owner || 'owner'] || {};
  bucket[key] = { state, at: Date.now(), note: String(note || '').slice(0, 200) };
  store[owner || 'owner'] = bucket;
  return save(store);
}

module.exports = { attach, setState, RULES, STATES };
