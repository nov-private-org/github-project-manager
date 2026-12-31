#!/usr/bin/env node
'use strict';
// Private owner-provided seed is read from stdin, never committed or echoed.
// Default is validation only. Explicit --apply requires an empty profile
// or exact digest match; never replaces a pre-existing owner configuration.
const fs=require('node:fs');
const profiles=require('../core-api/owner-profile');
async function main(){
  const args=process.argv.slice(2);
  if(args.length>1||args.some(a=>a!=='--apply'&&a!=='--validate'))throw new Error('usage: owner-profile-seed.js [--validate|--apply] < private.json');
  const input=fs.readFileSync(0);
  if(input.length>128*1024)throw new Error('画像输入超过限制');
  let raw;try{raw=JSON.parse(input.toString('utf8'));}catch{throw new Error('画像 JSON 格式无效');}
  const canonical=profiles.normalizeProfile(raw);
  if(!args.includes('--apply')){
    console.log(JSON.stringify({valid:true,version:canonical.version,digest:canonical.digest,statements:canonical.profile.statements.length}));
    return;
  }
  if(process.env.GPM_OWNER_SEED_CONFIRM!=='apply-to-configured-database'||!process.env.GPM_PG_URL)throw new Error('必须显式设置已核实、已备份的 GPM_PG_URL 与 GPM_OWNER_SEED_CONFIRM=apply-to-configured-database');
  const db=require('../core-api/db');
  const pool=db.createPool(process.env.GPM_PG_URL);
  try{
    // Deliberately does not migrate automatically: deployment migrations
    // must have completed and been verified before any private seed is loaded.
    const existing=await profiles.getProfile(pool);
    if(existing&&existing.digest!==canonical.digest)throw new Error('已存在不同画像，禁止覆盖；由主人在工作台修订');
    const result=existing||await profiles.putProfile(pool,raw,{expectedRevision:0,actor:'owner-authorized-initial-seed'});
    console.log(JSON.stringify({loaded:true,version:result.version,revision:result.revision,digest:result.digest,existing:Boolean(existing)}));
  }finally{await pool.end();}
}
main().catch(err=>{console.error('Owner Profile seed failed:',err.status===409?'画像已存在或版本冲突，禁止覆盖':err.message==='画像 JSON 格式无效'?'画像 JSON 格式无效':'输入不合法、数据库未准备或写入失败；请检查配置，不输出连接或个人数据');process.exitCode=1;});
