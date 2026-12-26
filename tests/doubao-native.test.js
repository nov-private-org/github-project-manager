const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {scan}=require('../doubao-native');
const {resetAt,report}=require('../usage-forecast');
test('native logs deduplicate streams, skip administration, cancel and protect content',t=>{
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'cli-history-'));
  t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
  const dir=path.join(home,'Library/Application Support/doubao_cli/logs/native');
  fs.mkdirSync(dir,{recursive:true});
  fs.mkdirSync(path.join(home,'.repo-board'));
  const d=new Date(),now=d.getTime(),date=[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('');
  const line=(eventName,id,extra={})=>'[1:2:'+date.slice(4)+'/000000.001234:INFO:log.cc:83] [JS worker=1] [info] [cli-chat] '+
    JSON.stringify({eventName,meta:{session_id:'secret'+id,content:'secret',...extra}});
  const file=path.join(dir,'doubao-'+date+'.log');
  fs.writeFileSync(file,[line('cli_task_finished',1),line('im_stream_response',2,{status:429,retry_after:90}),
    line('im_task_finished',2,{has_error:true}),line('im_task_finished',3,{aborted:true}),
    line('im_task_finished',4),line('im_task_finished',4),line('im_request_finished',5,{status:429}),''].join('\n'));
  const a=scan(home,now,resetAt);
  assert.deepEqual(scan(home,now,resetAt),JSON.parse(JSON.stringify(a)));
  assert.equal(a.rows.length,2);
  assert.equal(a.cancelled,1);
  const r=a.rows.find(e=>e.limited);
  assert.equal(r.reset-r.at,90000);
  assert.ok(!fs.readFileSync(path.join(home,'.repo-board/doubao-native-v1.json'),'utf8').includes('secret'));
  const usage=report({},{desktop:{native:a},at:now},[],now).native;
  assert.equal(usage.remaining,null);
  assert.equal(usage.episodes,1);
  fs.appendFileSync(file,line('im_task_finished',6)+'\n');
  assert.equal(scan(home,now,resetAt).rows.length,3);
});
