// The cloud sends only channel identifiers. The desktop resolves the bound owner locally.
const {execFile}=require('node:child_process');
const run=require('node:util').promisify(execFile);
const {createHash}=require('node:crypto');
const path=require('node:path');
const {gate,names}=require('./pool-budget');
const cli='/opt/homebrew/bin/lark-cli';
function pending(board,owner){
  if(!board||board.owner!==owner)return [];
  return (board.alerts||[]).filter(a=>Object.hasOwn(names,a.id)&&
    board.meters?.[a.id]?.window===a.window&&board.permits?.[a.id]!==a.window&&
    gate(board.meters[a.id],null)==='保留一半').map(a=>({id:a.id,window:a.window}));
}
async function send(root,ids,key){
  const message='GPM 任务池提醒：'+ids.map(id=>names[id]).join('、')+' 已接近或达到半额保留线。请到 https://gpm.quads.ltd/pools 核对余量，按渠道决定是否继续。';
  return sendOwner(root,message,key,cli);
}
async function sendOwner(root,message,key,cli){
  const {stdout}=await run(cli,['auth','status'],{timeout:10000});
  const uid=JSON.parse(stdout)?.identities?.user?.openId;
  const db=path.resolve(root,'../.local/share/competitor-flow/inbox/inbox.sqlite3');
  const bound=await run('/usr/bin/sqlite3',['-readonly',db,'SELECT uid FROM source WHERE id=1'],{timeout:5000});
  if(!uid?.startsWith('ou_')||uid!==bound.stdout.trim())throw Error('未确认本人飞书账号');
  const result=await run(cli,['im','+messages-send','--as','bot','--user-id',uid,'--idempotency-key',key,'--text',message],{timeout:20000});
  const response=JSON.parse(result.stdout);
  if(response.ok!==true&&response.code!==0)throw Error('发送未确认');
}
async function notify(root,peer,read,save,deliver=send){
  if(!Array.isArray(peer.poolAlerts)||!peer.poolAlerts.length)return;
  const file=path.join(root,'pool-notified.json'),sent=read(file)||{};
  const items=peer.poolAlerts.filter(a=>a&&Object.hasOwn(names,a.id)&&typeof a.window==='string'
    &&a.window.length<=32&&sent[a.id]!==a.window).slice(0,2);
  if(!items.length)return;
  const key=createHash('sha256').update(JSON.stringify(items)).digest('hex').slice(0,32);
  await deliver(root,items.map(a=>a.id),key);
  for(const a of items)sent[a.id]=a.window;
  save(file,sent);
}
module.exports={notify,pending,sendOwner};
