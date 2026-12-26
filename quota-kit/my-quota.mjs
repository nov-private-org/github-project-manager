#!/usr/bin/env node
import {execFileSync} from 'node:child_process';
import {summary} from './dashboard.mjs';
const host=process.env.GPM_QUOTA_HOST;
if(!host||!/^[a-zA-Z0-9][a-zA-Z0-9_.@-]+$/.test(host)){
  console.error('请在 GPM_QUOTA_HOST 设置自己的 SSH 主机名');process.exit(2);
}
try{
  const cmd="curl --noproxy '*' -fsS -H 'x-repo-board: 1' 'http://127.0.0.1:8935/api/models/routes?app=gpm'";
  const raw=execFileSync('ssh',['-o','BatchMode=yes','-o','ConnectTimeout=8',host,cmd],{encoding:'utf8',timeout:25000,stdio:['ignore','pipe','pipe']});
  const data=JSON.parse(raw);
  if(!data.app||!Number.isFinite(data.used))throw Error();
  const items=summary(data);
  if(process.argv.includes('--json'))console.log(JSON.stringify(items));
  else for(const item of items)console.log(item.name+'\n'+item.detail+'\n');
}catch{console.error('无法读取个人额度，未使用旧数据。');process.exitCode=1;}
