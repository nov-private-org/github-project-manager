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
