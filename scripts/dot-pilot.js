'use strict';
const path=require('node:path');
const fs=require('node:fs');
const {spawn}=require('node:child_process');
const {DatabaseSync}=require('node:sqlite');
const {create}=require('../core-api/dot-pilot');
const dir=path.join(require('node:os').homedir(),'.repo-board','dot-pilot');
process.umask(0o077);

async function main(action) {
  fs.mkdirSync(dir,{recursive:true,mode:0o700});
  if (action==='connect') {
    const {GPM_DOT_TUNNEL_ID,CONTROL_PLANE_API_KEY,HOME,PATH}=process.env;
    if (!GPM_DOT_TUNNEL_ID || !CONTROL_PLANE_API_KEY) throw Error();
    const client=spawn(path.join(dir,'tunnel-client'),['run','--health.listen-addr','127.0.0.1:0',
      '--control-plane.api-key','env:CONTROL_PLANE_API_KEY','--mcp.command','command='+process.execPath+' scripts/dot-pilot.js stdio'],
      {cwd:path.resolve(__dirname,'..'),env:{HOME,PATH,CONTROL_PLANE_API_KEY,CONTROL_PLANE_TUNNEL_ID:GPM_DOT_TUNNEL_ID},
        stdio:['ignore','ignore','ignore']});
    client.on('error',()=>{console.error('隧道客户端启动失败');process.exitCode=1;});
    client.on('exit',code=>{if(code!==0){console.error('隧道已停止，请核对客户端配置和授权');process.exitCode=1;}});
    return;
  }
  delete process.env.CONTROL_PLANE_API_KEY;
  const db=new DatabaseSync(path.join(dir,'pilot.sqlite'));
  const pool=require('../core-api/db').createPool();
  try {
    const pilot=create(db,pool);
    if (action==='status') return console.log(JSON.stringify(pilot.status()));
    if (action==='send') {
      await pool.query('SELECT 1 FROM inbox_conversions LIMIT 0');
      if ((await pool.query("SELECT 1 FROM inspirations WHERE id='gpm-dot-pilot-v1'")).rows.length) throw Error();
      return console.log('投递 HTTP',await pilot.send());
    }
    if (action!=='stdio') throw Error();
    const lines=require('node:readline').createInterface({input:process.stdin});
    for await (const line of lines) {
      let req;
      try {
        req=JSON.parse(line);
        if (req.id===undefined) continue;
        const result=await pilot.handle(req.method,req.params);
        console.log(JSON.stringify({jsonrpc:'2.0',id:req.id,result}));
      } catch {
        const verify=req?.method==='events/subscribe';
        const error=verify?{code:-32015,message:'CallbackEndpointError',data:{reason:'challenge_failed'}}:
          {code:-32602,message:'仅接受已订阅并领取的单条试跑，请检查参数和连接'};
        console.log(JSON.stringify({jsonrpc:'2.0',id:req?.id??null,error}));
      }
    }
  } finally {db.close();await pool.end();}
}
main(process.argv[2]).catch(()=>{console.error('未完成，请核对隧道配置、订阅及已有投递，勿重复发送。');process.exitCode=1;});
