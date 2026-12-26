'use strict';
const {createHash}=require('node:crypto');
const canon=v=>v instanceof Date?JSON.stringify(v.toISOString()):Array.isArray(v)?'['+v.map(canon).join(',')+']':
  v&&typeof v==='object'?'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canon(v[k])).join(',')+'}':JSON.stringify(v??null);
const hash=v=>createHash('sha256').update(canon(v)).digest('hex');
// Do not use updated_at alone: peer retry status or a harmless refresh may change it.
// Include all actual material presented to the grouping/task model.
const sourceFingerprint=r=>hash([r.id,r.title,r.summary,r.detail,r.urls,r.kind,r.attachments,r.context,r.source_created_at,r.module_id]);
const moduleFingerprint=m=>hash([m.id,m.title,m.summary,m.status,m.direction,m.category,m.is_project,m.clustered_by,m.radar_case_id,m.updated_at]);
const sourceColumns='i.id,i.title,i.summary,i.detail,i.urls,i.kind,i.attachments,i.context,i.source_created_at,i.module_id,i.triage_status';
module.exports={sourceFingerprint,moduleFingerprint,sourceColumns};
