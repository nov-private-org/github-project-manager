'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'),os=require('node:os'),path=require('node:path');
const {randomUUID}=require('node:crypto');
const {execFileSync}=require('node:child_process');
const {Pool}=require('../core-api/node_modules/pg');
const {migrate}=require('../core-api/db');
const {read,change,generate,detail}=require('../quick-workspace');
const {upload,detect}=require('../quick-assets');
const {ALLOWED}=require('../quick-drafts');
const {today,digest}=require('../drafts');
const {Readable}=require('node:stream');

const bin=process.env.TEST_PG_BIN || '/usr/lib/postgresql/14/bin';
const run=(name,args)=>execFileSync(path.join(bin,name),args,{stdio:'pipe'});
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'gpm-quick-test-'));
const pg=path.join(dir,'data');
let pool;
test.before(async()=>{
  run('initdb',['-D',pg,'-U','postgres','--auth=trust','--no-locale','-E','UTF8']);
  run('pg_ctl',['-D',pg,'-o',"-k "+dir+" -c listen_addresses='' -c jit=off",'-l',path.join(dir,'db.log'),'start']);
  pool=new Pool({host:dir,database:'postgres',user:'postgres',port:5432});
  await migrate(pool);
});
test.after(async()=>{
  await pool?.end();
  if (fs.existsSync(path.join(pg,'postmaster.pid'))) run('pg_ctl',['-D',pg,'stop','-m','fast']);
  fs.rmSync(dir,{recursive:true,force:true});
});
const opts={dir,remaining:()=>0,write:()=>{throw Error('should not call a model')}};
const save=(body)=>change(pool,body,opts);
const make=async(source='在户外用手机记录创作想法')=>(await save({action:'create',id:randomUUID(),source})).id;
const update=(id,body,platform='twitter',rev=0)=>save({action:'edit',id,platform,body,title:'',rev,version:0});
const url=new URL('http://localhost/api/drafts/quick');

test('同日多选题、来源不改状态、创建幂等、跨端逐版比较，旧稿不能覆盖',async()=>{
  const moduleId=randomUUID(),id=randomUUID();
  await pool.query("INSERT INTO idea_modules(id,title) VALUES ($1,'开场提问')",[moduleId]);
  const input={action:'create',id,moduleId,source:'直播间接话提示'};
  assert.equal((await save(input)).created,true);
  assert.equal((await save(input)).created,false);
  const other=await make();
  assert.notEqual(id,other);
  assert.equal((await read(pool,url,dir,opts.remaining)).items.length,2);
  assert.equal((await detail(pool,id)).moduleTitle,'开场提问');
  assert.equal((await pool.query('SELECT status FROM idea_modules WHERE id=$1',[moduleId])).rows[0].status,'unprocessed');
  const results=await Promise.allSettled([update(id,'手机的意见'),update(id,'电脑的意见')]);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(results.find(r=>r.status==='rejected').reason.status,409);
  const winner=results.find(r=>r.status==='fulfilled').value.edit;
  assert.equal((await detail(pool,id)).lastSlot,'twitter:0');
  await update(id,winner.body); // same operation retried
  await Promise.all([update(id,'改过一次','twitter',1),update(id,'另一篇稿件','bilibili')]);
  const selected=await detail(pool,id);
  assert.equal(selected.edits['twitter:0'].rev,2);
  assert.equal(selected.edits['bilibili:0'].body,'另一篇稿件');
  assert.deepEqual((await detail(pool,other)).edits,{});
  await assert.rejects(update(id,'不可用','other'),{status:400});
  await assert.rejects(update(id,'gpm_live_'+'a'.repeat(36)),{status:400});
  await assert.rejects(save({...input,id:randomUUID(),moduleId:randomUUID()}),{status:409});
});

test('AI 和手稿互不覆盖，额度不足不调模型，失败按平台重试',async()=>{
  const id=await make();
  const input={action:'generate',id,platforms:['xiaohongshu','twitter']};
  await assert.rejects(save(input),{status:409});
  let resolve;
  const pending=new Promise(r=>{resolve=r});
  let n=0;
  const job=await generate(pool,input,{remaining:()=>null,write:()=>++n===1?pending:null});
  await update(id,'在模型返回前，我已经写完了。','xiaohongshu');
  await assert.rejects(generate(pool,input,{remaining:()=>2}),{status:409});
  const result={model:'test',texts:['用手机把最开始的想法保存下来','没带电脑能不能完成一篇文案？','我想直接选一张路上的照片当封面']};
  resolve(result);
  await job.done;
  const d=await detail(pool,id);
  assert.equal(d.variants.xiaohongshu.versions.length,3);
  assert.ok(d.variants.twitter.error);
  assert.equal(d.edits['xiaohongshu:0'].rev,1);
  assert.equal((await save({action:'edit',id,version:2,platform:'xiaohongshu',title:'两种办法',body:'这是第二版',rev:0})).edit.rev,1);
  await (await generate(pool,{id,platforms:['twitter']},{remaining:()=>1,write:()=>result})).done;
  assert.ok((await detail(pool,id)).variants.twitter.versions);
  await assert.rejects(generate(pool,input,{remaining:()=>5}),{status:409});
  assert.deepEqual((await detail(pool,id)).edits['xiaohongshu:0'],d.edits['xiaohongshu:0']);
});

test('只归档本人明确确认的版本，后续修改不回写发布快照',async()=>{
  const id=await make(),postId=randomUUID();
  await update(id,'第一版');
  const input={action:'record',id,postId,platform:'twitter',version:0,url:'https://x.com/example/status/123',rev:1};
  await assert.rejects(save(input),{status:400});
  await assert.rejects(save({...input,confirmed:true,url:'javascript:void(0)'}),{status:400});
  assert.equal((await detail(pool,id)).posts.length,0);
  await save({...input,confirmed:true});
  await save({...input,confirmed:true}); // retry after losing the response
  assert.equal((await detail(pool,id)).posts.length,1);
  await assert.rejects(save({...input,url:'https://example.org/another',confirmed:true}),{status:409});
  await update(id,'第二版','twitter',1);
  assert.equal((await detail(pool,id)).posts[0].snapshot.body,'第一版');
  await assert.rejects(save({...input,postId:randomUUID(),confirmed:true}),{status:409});
  await save({action:'undo',id,postId});
  assert.equal((await detail(pool,id)).posts.length,0);
});

test('手机备份逐篇导入、去重，历史文件保留原始版本且禁止路径输入',async()=>{
  const rows=Object.fromEntries(ALLOWED.map(p=>[p,{title:p,body:'我的手稿',cover:{h:'封面',sub:'副题',tone:1}}]));
  const item={action:'import',id:randomUUID(),source:'导入测试',rows};
  const {id}=await save(item);
  assert.equal((await save({...item,id:randomUUID()})).id,id);
  assert.equal((await detail(pool,id)).edits['twitter:0'].cover.tone,1);
  await assert.rejects(save({...item,rows:{}}),{status:400});
  await assert.rejects(save({action:'restore',legacy:'../../settings.json'}),{status:400});
  fs.mkdirSync(path.join(dir,'daily'));
  const old=path.join(dir,'daily','quick-'+today()+'.json');
  const example=JSON.stringify({line:'quick',date:today(),topic:'历史备稿',platforms:{twitter:'存档正文'}});
  fs.writeFileSync(old,example);
  const prior=(await read(pool,new URL('?legacy=1',url),dir)).items[0];
  const legacy=await save({action:'restore',id:randomUUID(),legacy:prior.token});
  assert.equal((await detail(pool,legacy.id)).source,'历史备稿');
  assert.equal((await detail(pool,legacy.id)).edits['twitter:0'].body,'存档正文');
  assert.equal(fs.readFileSync(old,'utf8'),example);
});

test('分片上传原子入库、素材复用、撤下不删除原图、拒绝伪造文件',async()=>{
  const id=await make(),second=await make();
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFgAJ/lK3+3wAAAABJRU5ErkJggg==','base64');
  const token=randomUUID();
  const send=(offset,data)=>{
    const req=Readable.from([data]); req.headers={'x-quick-name':'test.png'};
    return upload(pool,req,new URL('?size='+png.length+'&offset='+offset+'&token='+token+'&id='+id,url));
  };
  assert.equal(detect(Buffer.alloc(64)),null);
  await assert.rejects(send(0,Buffer.alloc(png.length)),{status:400});
  await assert.rejects(send(10,png.subarray(10)),{status:409});
  await send(0,png.subarray(0,24));
  assert.equal((await detail(pool,id)).assets.length,0);
  const {id:assetId}=await send(24,png.subarray(24));
  assert.equal((await send(0,png)).id,assetId);
  assert.equal((await detail(pool,id)).assets.length,1);
  await save({action:'attach',id:second,assetId});
  await save({action:'detach',id,assetId});
  assert.equal((await detail(pool,id)).assets.length,0);
  assert.equal((await detail(pool,second)).assets.length,1);
  const original=digest(png)+'.png';
  fs.writeFileSync(path.join(dir,original),png);
  assert.equal((await save({action:'attach',id,assetId:original})).id,assetId);
  await assert.rejects(save({action:'attach',id,assetId:'../../settings.json'}),{status:400});
});

test('原稿导出按手机备份顺序保留封面，重复导入不新增稿件',async()=>{
  const channels=['xiaohongshu','bilibili','xianyu','douyin','twitter'];
  const rows=Object.fromEntries(channels.map((p,i)=>[p,{title:p,body:'稿件'+i,cover:{h:p,sub:'副标题',tone:i%3}}]));
  const input={action:'import',source:'导出测试',rows};
  const {id}=await save({...input,id:randomUUID()});
  const backup=await read(pool,new URL('?export=1&id='+id,url),dir);
  assert.deepEqual(backup.items,[{name:input.source,rows:channels.map(p=>[p,rows[p].body]),covers:channels.map(p=>rows[p].cover)}]);
  assert.equal((await save({...input,id:randomUUID()})).id,id);
  assert.ok((await read(pool,new URL('?export=1',url),dir)).items.some(x=>x.name===input.source));
  await assert.rejects(read(pool,new URL('?export=1&id=',url),dir));
});

test('按所选叙述思路生成，不接受任意指令，不多发请求',async()=>{
  const id=await make(),input={id,platforms:['douyin']};
  const calls=[];
  const options={remaining:()=>1,write:messages=>{calls.push(messages);return null;}};
  await assert.rejects(generate(pool,{...input,story:'other'},options),{status:400});
  assert.equal(calls.length,0);
  await (await generate(pool,{...input,story:'choice'},options)).done;
  assert.equal(calls.length,1);
  assert.match(calls[0][0].content,/讲一次选择/);
});
