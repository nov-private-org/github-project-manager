'use strict';
// Browser fixture serves the real built UI and the production Magpie control
// handler, with fake group CLI, catalog, account and cooldown only. No OAuth,
// real user configuration, DB, model or external network is used.
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const {create}=require('../magpie-gateway');
const deep='workbuddy-ai/deepseek-v4.1-flash',hy='workbuddy-ai/hy4.1-flash';
const models=[{id:deep,free:true},{id:hy,free:true},{id:'workbuddy-ai/other-paid',free:false}];
const groups=[{id:'free-only',members:[deep,hy],routing:'order'},{id:'gpm-hy-only',members:[hy],routing:'order'}];
let policy=null,retryAt=null;
const ctx={catalog:async()=>models,groups:()=>groups,read:()=>policy,write:v=>{policy=v;},connection:()=>({signedIn:true,safe:true}),
  writer:()=>({free:true,dailyLimit:8,freeModels:[deep]}),cooldown:{activeUntil:async()=>retryAt},
  run:async args=>{
    if(args[0]!=='group')throw Error('unexpected command');
    const [_,op,id,m]=args,members=m.slice('models='.length).split(',');
    if(op==='add')groups.push({id,members,routing:'order'});else groups.find(g=>g.id===id).members=members;
  },
};
const magpie=create(ctx);
const dist=path.resolve(__dirname,'../web/dist');
const server=http.createServer(async(req,res)=>{
  const p=new URL(req.url,'http://localhost').pathname;
  const json=(status,data)=>{res.writeHead(status,{'content-type':'application/json'});res.end(JSON.stringify(data));};
  try{
    if(p==='/fixture/cooldown'){retryAt=Date.now()+120000;return json(200,{retryAt});}
    if(p.startsWith('/api/')){
      if(req.headers['x-repo-board']!=='1')return json(403,{error:'bad fixture header'});
      if(p==='/api/models/magpie'){
        let body=null;
        if(req.method==='POST'){const chunks=[];for await (const chunk of req)chunks.push(chunk);body=JSON.parse(Buffer.concat(chunks).toString());}
        if(body?.action==='login')return json(400,{error:'fixture forbids actual login'});
        return json(200,await magpie.handle(body));
      }
      if(p==='/api/auth/status')return json(200,{authenticated:true,login:'synthetic-owner'});
      if(p==='/api/version')return json(200,{v:'fixture'});
      if(p==='/api/repos')return json(200,[]);
      if(p==='/api/circles')return json(200,{circles:[]});
      if(p==='/api/models')return json(200,{providers:[]});
      return json(200,{});
    }
    const file=p.startsWith('/assets/')?path.resolve(dist,'.'+p):path.join(dist,'index.html');
    if(!file.startsWith(dist+path.sep)||!fs.existsSync(file)){res.writeHead(404);return res.end();}
    res.setHeader('content-type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/html');
    fs.createReadStream(file).pipe(res);
  }catch(e){json(e.status||500,{error:e.message});}
});
server.listen(0,'127.0.0.1',()=>console.log('LISTENING '+server.address().port));
