const https = require('node:https');
const tls = require('node:tls');

// Race only TLS handshakes. Send each OAuth form once, on the first verified socket.
function oauthAgent(addresses, connect = tls.connect, until = Infinity, relay = false) {
  const recent = new Map(addresses.map(ip => [ip, until]));
  const agent = new https.Agent({keepAlive:true, maxSockets:2, timeout:30000});
  agent.createConnection = (_, done) => {
    const sockets = new Set();
    const timers = [];
    let finished = false;
    function finish(error, winner) {
      if (finished) return;
      finished = true;
      timers.forEach(clearTimeout);
      for (const s of sockets) if (s !== winner) s.destroy();
      done(error, winner);
    }
    function attempt(host, port = 443) {
      const s = connect({host, port, servername:'github.com', rejectUnauthorized:true});
      sockets.add(s);
      s.once('lookup',(err,ip)=>{
        if (!err && require('node:net').isIPv4(ip)) recent.set(ip,Date.now()+86400000);
      });
      const failed = () => sockets.delete(s);
      s.once('error', failed);
      s.once('secureConnect', () => {
        if (finished || !s.authorized) return s.destroy();
        s.removeListener('error',failed);
        finish(null,s);
      });
    }
    // Remember only recent DNS answers, including those from unsuccessful handshakes.
    for (const [ip,expiry] of recent) if (expiry <= Date.now()) recent.delete(ip);
    const hosts = ['github.com', ...Array.from(recent.keys()).slice(-3)];
    // An optional loopback SSH forward carries raw TLS only. Never change SNI or Host.
    if (relay) attempt('127.0.0.1',18943);
    hosts.concat(hosts).forEach((host,i)=>timers.push(setTimeout(()=>attempt(host),(relay ? 1800 : 0)+i*600)));
    timers.push(setTimeout(()=>finish(new Error('GitHub 连接超时')),10000));
  };
  return agent;
}

function oauthPost(path, body, agent) {
  return new Promise((resolve,reject)=>{
    const req = https.request({hostname:'github.com',path,agent,method:'POST',
      signal:AbortSignal.timeout(18000), headers:{Accept:'application/json',
        'Content-Type':'application/x-www-form-urlencoded'}}, res=>{
      let text='';
      res.setEncoding('utf8');
      res.on('data',chunk=>{text+=chunk});
      res.on('error',reject);
      res.on('end',()=>{
        try {
          if (res.statusCode >= 500 || res.statusCode === 429) throw new Error('GitHub 暂时不可用');
          resolve(JSON.parse(text));
        } catch (e) { reject(e); }
      });
    });
    req.on('error',reject);
    req.end(body.toString());
  });
}
module.exports = { oauthAgent, oauthPost };

// One rotating refresh token per login. A late response must never restore a logged-out session.
function createRenewal({load,save,send,client,idle,now=Date.now}) {
  let flight, failure;
  function issue(a) {
    return a && failure?.key===a.refresh_token && failure.client===client(a) ? failure.reason : '';
  }
  async function renew(failedToken) {
    const a=load();
    if(!a?.refresh_token || now()-Date.parse(a.last_used||a.obtained_at)>idle)return;
    if(failedToken && a.access_token!==failedToken)return;
    if(!failedToken && !(a.expires_in>0 && Date.parse(a.obtained_at)+a.expires_in*1000<=now()+900000))return;
    const key=a.refresh_token, id=client(a);
    if(flight?.key===key)return flight.promise;
    if(issue(a) && now()<failure.retry)return {reason:failure.reason};
    const task={key};
    flight=task;
    task.promise=(async()=>{
      let d;
      try {
        d=await send('/login/oauth/access_token',{client_id:id,grant_type:'refresh_token',refresh_token:key});
      } catch { d={error:'network'}; }
      const latest=load();
      if(latest?.refresh_token!==key || latest.access_token!==a.access_token)return;
      if(!d?.access_token || !d.refresh_token){
        const reason=['incorrect_client_credentials','bad_refresh_token','invalid_grant','network'].includes(d?.error)?d.error:'unknown';
        failure={key,client:id,reason,retry:now()+(['network','unknown'].includes(reason)?60000:900000)};
        return {reason};
      }
      save({...latest,client_id:id,access_token:d.access_token,refresh_token:d.refresh_token,
        last_used:latest.last_used||latest.obtained_at,obtained_at:new Date(now()).toISOString(),
        expires_in:d.expires_in||0,refresh_token_expires_in:d.refresh_token_expires_in||0,scopes:d.scope||latest.scopes});
      failure=null;
      return {renewed:true};
    })();
    try{return await task.promise;}finally{if(flight===task)flight=null;}
  }
  return {renew,issue};
}
module.exports.createRenewal=createRenewal;
