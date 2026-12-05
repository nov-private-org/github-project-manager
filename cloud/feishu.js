/* ===== 飞书：验签/解密/tenant token/回消息/交互卡片 ===== */

const FS = 'https://open.feishu.cn/open-apis';

/* 签名校验：hex(sha256(timestamp + nonce + encrypt_key + 原始body字节)) 对 X-Lark-Signature */
export async function verifySignature(req, rawBody, encryptKey) {
  const ts = req.headers.get('X-Lark-Request-Timestamp') || '';
  const nonce = req.headers.get('X-Lark-Request-Nonce') || '';
  const sig = req.headers.get('X-Lark-Signature') || '';
  if (!ts || !nonce || !sig) return false;
  const data = new Uint8Array([...new TextEncoder().encode(ts + nonce + encryptKey), ...new TextEncoder().encode(rawBody)]);
  const digest = await crypto.subtle.digest('SHA-256', data);
  const hex = [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
  return hex === sig;
}

/* 解密：AES-256-CBC，key=sha256(encrypt_key)，blob 前16字节为 IV，PKCS7 */
export async function decryptEvent(encryptKey, encryptStr) {
  const keyBytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(encryptKey));
  const blob = Uint8Array.from(atob(encryptStr), c => c.charCodeAt(0));
  const iv = blob.slice(0, 16);
  const ct = blob.slice(16);
  const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'AES-CBC' }, false, ['decrypt']);
  const plain = await crypto.subtle.decrypt({ name: 'AES-CBC', iv }, key, ct);
  return new TextDecoder().decode(plain);
}

/* tenant_access_token：2 小时有效，KV 缓存带提前量 */
export async function tenantToken(env, kv) {
  const cached = kv ? await kv.get('fs_token', 'json') : null;
  if (cached && cached.expires_at > Date.now() + 120000) return cached.token;
  const res = await fetch(FS + '/auth/v3/tenant_access_token/internal', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ app_id: env.FEISHU_APP_ID, app_secret: env.FEISHU_APP_SECRET }),
  });
  const d = await res.json();
  if (!d.tenant_access_token) throw new Error('飞书 token 获取失败：' + JSON.stringify(d).slice(0, 200));
  if (kv) await kv.put('fs_token', JSON.stringify({ token: d.tenant_access_token, expires_at: Date.now() + (d.expire || 7200) * 1000 }), { expirationTtl: 7200 });
  return d.tenant_access_token;
}

export async function fsApi(token, method, path, body) {
  const res = await fetch(FS + path, {
    method,
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const d = await res.json().catch(() => null);
  if (!d || d.code !== 0) {
    const e = new Error('飞书 API 错误：' + JSON.stringify(d).slice(0, 300));
    e.feishu = d;
    throw e;
  }
  return d.data;
}

export async function replyCard(token, messageId, card) {
  return fsApi(token, 'POST', `/im/v1/messages/${messageId}/reply`, { msg_type: 'interactive', content: JSON.stringify(card) });
}

export async function replyText(token, messageId, text) {
  return fsApi(token, 'POST', `/im/v1/messages/${messageId}/reply`, { msg_type: 'text', content: JSON.stringify({ text }) });
}

/* ===== 卡片模板 ===== */
export function draftCard(o) {
  /* o: {id, idea, target, confidence, reason, issue_title, issue_body, alternatives[], canPr} */
  const confPct = Math.round((o.confidence || 0) * 100);
  const bodyPrev = String(o.issue_body || '').slice(0, 500) + (String(o.issue_body || '').length > 500 ? '\n…（完整版建卡后可见）' : '');
  const elements = [
    { tag: 'markdown', content: `**💡 想法**：${o.idea}` },
    { tag: 'markdown', content: o.target
      ? `**归管项目**：\`${o.target}\`（置信度 ${confPct}%）\n${o.reason}`
      : `**没找到对口项目**（置信度 0%），你可以换一个说法、或先建个新项目` },
    { tag: 'hr' },
    { tag: 'markdown', content: `**📋 Issue 草稿：${o.issue_title}**\n\n${bodyPrev}` },
  ];
  const actions = [];
  if (o.target) {
    actions.push({ tag: 'button', text: { tag: 'plain_text', content: '✅ 仅建 issue' }, type: 'primary', value: { a: 'mk_issue', id: o.id, repo: o.target } });
    if (o.canPr) actions.push({ tag: 'button', text: { tag: 'plain_text', content: '🚀 建 issue + 生成 PR' }, type: 'danger', value: { a: 'mk_pr', id: o.id, repo: o.target } });
  }
  for (const alt of (o.alternatives || [])) {
    actions.push({ tag: 'button', text: { tag: 'plain_text', content: '🔀 改派 ' + alt.split('/')[1] }, type: 'default', value: { a: 'alt', id: o.id, repo: alt } });
  }
  actions.push({ tag: 'button', text: { tag: 'plain_text', content: '🗑 丢弃' }, type: 'default', value: { a: 'drop', id: o.id } });
  elements.push({ tag: 'action', actions });
  return {
    config: { wide_screen_mode: true },
    header: { title: { tag: 'plain_text', content: '想法归档 · 待你定夺' }, template: 'blue' },
    elements,
  };
}

export function resultCard(o) {
  /* o: {kind:'issue'|'pr'|'drop'|'error', idea, repo, issueUrl, sessionUrl, msg} */
  if (o.kind === 'drop') {
    return { config: { wide_screen_mode: true }, header: { title: { tag: 'plain_text', content: '已丢弃' }, template: 'grey' }, elements: [{ tag: 'markdown', content: `想法「${o.idea}」已丢弃，不会产生任何后续。` }] };
  }
  if (o.kind === 'undone') {
    const how = o.hardDeleted ? '已从 GitHub 彻底删除' : '已关闭作废（权限不够真删，关闭+留言代替）';
    const extra = o.sessionUrl ? '\n⚠️ Devin 会话一旦派发无法远程撤回，请到会话页手动归档：' + o.sessionUrl : '';
    return { config: { wide_screen_mode: true }, header: { title: { tag: 'plain_text', content: '↩️ 已撤回' }, template: 'grey' }, elements: [{ tag: 'markdown', content: `issue 已撤回：${how}${extra}` }] };
  }
  if (o.kind === 'error') {
    return { config: { wide_screen_mode: true }, header: { title: { tag: 'plain_text', content: '执行失败' }, template: 'red' }, elements: [{ tag: 'markdown', content: `❌ ${o.msg}` }] };
  }
  const lines = [`**项目**：\`${o.repo}\``];
  if (o.issueUrl) lines.push(`**Issue**：${o.issueUrl}`);
  if (o.sessionUrl) lines.push(`**Devin 会话**：${o.sessionUrl}\nPR 生成中，完成后会在仓库里出现，可自行合并。`);
  const elements = [{ tag: 'markdown', content: `**💡 ${o.idea}**\n\n` + lines.join('\n') }];
  if (o.undoId) {
    elements.push({ tag: 'markdown', content: `*点错了？6 小时内可撤回（优先真删 issue，权限不足则关闭作废）*` });
    elements.push({ tag: 'action', actions: [{ tag: 'button', text: { tag: 'plain_text', content: '↩️ 撤回这条 issue' }, type: 'default', value: { a: 'undo', id: o.undoId } }] });
  }
  return {
    config: { wide_screen_mode: true },
    header: { title: { tag: 'plain_text', content: o.kind === 'pr' ? '🚀 已建 issue 并派发 PR' : '✅ 已建 issue' }, template: 'green' },
    elements,
  };
}
