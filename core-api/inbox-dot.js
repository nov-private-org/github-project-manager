'use strict';
const path=require('node:path');
const fs=require('node:fs');
const dir=path.join(require('node:os').homedir(),'.repo-board','dot-pilot');

// Only the existing one-sample MCP service is exposed. No event is emitted here.
function status() {
  const file=path.join(dir,'pilot.sqlite');
  if(!fs.existsSync(file))return 'Dot 尚未订阅';
  let db;
  try {
    db=new (require('node:sqlite').DatabaseSync)(file,{readOnly:true});
    const get=k=>JSON.parse(db.prepare('SELECT v FROM pilot WHERE k=?').get(k)?.v || 'null');
    if(get('result'))return '试跑已回写，等待额度核验';
    if(get('event'))return '已发出试跑事件，等待回执，不重复投递';
    const expiry=get('subscription')?.expires;
    if(!expiry)return 'Dot 尚未订阅';
    if(expiry<=Date.now())return 'Dot 订阅已过期';
    return 'Dot 已订阅至 '+new Date(expiry).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'})+'（北京时间），待单条试跑及对账';
  } catch {return '无法核实 Dot 订阅';}
  finally {db?.close();}
}

function manager(launch=require('node:child_process').spawn,env=process.env) {
  let child,attempt;
  function stop(){
    if(child)child.kill();
    child=undefined;
    attempt=undefined;
  }
  function reconcile({mode,revision}) {
    if(mode!=='dot'){stop();return '';}
    const {HOME,PATH,CONTROL_PLANE_API_KEY,GPM_DOT_TUNNEL_ID}=env;
    if(!GPM_DOT_TUNNEL_ID || !CONTROL_PLANE_API_KEY)return status()+' · 本机未配置隧道身份';
    if(!child && attempt!==revision){
      attempt=revision;
      const client=launch(path.join(dir,'tunnel-client'),['run','--health.listen-addr','127.0.0.1:0',
        '--control-plane.api-key','env:CONTROL_PLANE_API_KEY','--mcp.command','command='+process.execPath+' scripts/dot-pilot.js stdio'],
        {cwd:path.resolve(__dirname,'..'),env:{HOME,PATH,CONTROL_PLANE_API_KEY,CONTROL_PLANE_TUNNEL_ID:GPM_DOT_TUNNEL_ID},stdio:'ignore'});
      child=client;
      const clear=()=>{if(child===client)child=undefined;};
      client.once('error',clear);
      client.once('exit',clear);
    }
    return child?status():'隧道已停止，请核对授权后重开';
  }
  return {stop,reconcile};
}
module.exports={manager,status};
