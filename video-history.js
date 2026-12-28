const fs = require('node:fs');
const path = require('node:path');
const { randomUUID, createHash } = require('node:crypto');
const { cleanUrl } = require('./video');

const valid = id => /^(?:BV[a-zA-Z0-9]{10}(?:-p\d+)?|\d{6,24}|fs-[a-f0-9]{24}|yt-[\w-]{11}|(?:tt|vm|dm|x|ig|wb|xhs)-[a-f0-9]{24})$/.test(id);

const dayFormatter=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'});
const dayKey=at=>at>0?dayFormatter.format(at):'unknown';

function createHistory(root) {
  // dbstore replaces a file's Buffer on cross-device sync. Only reuse metadata
  // for the exact same bytes, never a directory listing from process startup.
  const parsed = new WeakMap();
  function directory(owner) {
    if (!/^[\w-]+$/.test(owner)) throw new Error('账号无效');
    return path.join(root, 'video-history', owner);
  }
  function file(owner, id) {
    if (!valid(id)) throw new Error('无效视频编号');
    return path.join(directory(owner), id + '.json');
  }
  function get(owner, id) {
    try {return JSON.parse(fs.readFileSync(file(owner,id),'utf8'));}
    catch (e) {if (e.code !== 'ENOENT') throw e;}
  }
  function metadata(record) {
    const {item, at, method, saved, summary} = record;
    const text=method==='未识别到语音'?'':record.text;
    return {item,at,chars:text?.length,day:dayKey(at),method,saved,completeUsage:!!record.summaryInfo?.usage?.length,calls:record.summaryInfo?.usage||record.summaryDraft?.usage,usage:require('./video-usage').totals(record.summaryInfo?.usage||record.summaryDraft?.usage),hasText:!!text,hasSummary:!!summary,preview:(summary||text||'').slice(0,130)};
  }
  function index(owner) {
    const dir=directory(owner);
    fs.mkdirSync(dir,{recursive:true,mode:0o700});
    const records=new Map();
    for(const name of fs.readdirSync(dir)){
      const id=name.slice(0,-5);
      if(!name.endsWith('.json')||!valid(id))continue;
      const data=fs.readFileSync(file(owner,id));
      if(!parsed.has(data))parsed.set(data,metadata(JSON.parse(data.toString('utf8'))));
      records.set(id,parsed.get(data));
    }
    return records;
  }
  function save(owner,job) {
    const {item,method,text,summary,saved,summaryInfo,summaryDraft,progress,legacy}=job;
    fs.mkdirSync(directory(owner),{recursive:true,mode:0o700});
    // Summaries and sync retries must not move earlier entries into today's archive.
    const at=get(owner,item.id)?.at ?? job.updated ?? Date.now();
    const record={item,method,text,summary,saved,at,summaryInfo,summaryDraft,progress,legacy};
    const target=file(owner,item.id);
    const tmp=target+'.'+randomUUID();
    fs.writeFileSync(tmp,JSON.stringify(record),{mode:0o600});
    fs.renameSync(tmp,target);
  }
  function list(owner,{filter='',page=1,day='all',platform='all',origin='all',inboxEntries=[],tag='all'}={}) {
    const q=String(filter).trim().toLowerCase();
    // Archive IDs are canonical even for short links and Feishu imports.
    const combined=new Map(index(owner));
    for(const {id,title,author,origin:first,at,hasSummary} of inboxEntries){
      const row=combined.get(id);
      if(row){
        const stamp=row.at||at;
        combined.set(id,{...row,at:stamp,day:dayKey(stamp),item:{...row.item,fromInbox:true}});
      }else if(origin==='feishu'){
        combined.set(id,{item:{id,title,author,origin:first,fromInbox:true},at,day:dayKey(at),desktop:true,
          preview:hasSummary?'已在 Mac 总结，等待私仓同步':'Mac 已转写，尚未完成总结'});
      }
    }
    const records=[...combined.values()].filter(({item})=>
      origin==='feishu'?item.origin==='feishu'||item.fromInbox:origin==='panel'?item.origin!=='feishu':true
    ).filter(({item})=>
      platform==='bili'?item.id.startsWith('BV'):platform==='douyin'?/^\d+$/.test(item.id):platform==='youtube'?item.id.startsWith('yt-'):
      platform==='tiktok'?item.id.startsWith('tt-'):platform==='other'?!/^(BV|\d|yt-|tt-)/.test(item.id):true);
    const counts=new Map();
    for(const row of records)counts.set(row.day,(counts.get(row.day)||0)+1);
    const days=Array.from(counts,([date,count])=>({date,count})).sort((a,b)=>
      a.date==='unknown'?1:b.date==='unknown'?-1:b.date.localeCompare(a.date));
    const selected=day==='latest'?days[0]?.date||'all':day;
    const videoTags=require('./video-tags');
    const rows=records.filter(({item,preview,day})=>
      (selected==='all'||day===selected)&&(!q||[item.title,item.author,item.url,preview].join(' ').toLowerCase().includes(q))
      &&(!tag||tag==='all'||videoTags.tagsOf({item,preview}).includes(tag))
    ).sort((a,b)=>b.at-a.at||a.item.id.localeCompare(b.item.id));
    const current=Math.max(1,Math.min(Math.ceil(rows.length/10),Number(page)|0));
    const pageRows=rows.slice(current*10-10,current*10).map(({calls,...row})=>({...row,tags:videoTags.tagsOf(row)}));
    videoTags.flush();
    return {page:current,total:rows.length,rows:pageRows,
      days,day:selected,archiveTotal:records.length,tracks:videoTags.TAGS,today:dayKey(Date.now())};
  }
  function activity(owner,{page=1,filter=''}={},shared){
    const q=String(filter).trim().toLowerCase();
    const records=index(owner);
    const rows=[];
    function add(row){
      const {item,model}=row;
      if(!q||[item.title,item.author,item.url,model].join(' ').toLowerCase().includes(q))rows.push(row);
    }
    for(const row of shared||[])add(row);
    for(const {item,calls} of records.values()){
      for(const call of calls||[]){
        if(shared&&call.model?.startsWith('workbuddy-ai/'))continue;
        add({...call,item});
      }
    }
    rows.sort((a,b)=>(b.at||0)-(a.at||0));
    const current=Math.max(1,Math.min(Math.ceil(rows.length/10),Number(page)|0));
    return {page:current,total:rows.length,rows:rows.slice(current*10-10,current*10).map(row=>{
      const local=records.get(row.item.id);
      const note=local?.hasSummary?'local':(row.hasSummary??row.complete)?row.device:local?.hasText?'text':null;
      return {...row,note};
    })};
  }
  function importNote(owner,id,note,href){
    const origin=note.includes('\n\n来源：飞书群聊 · 灵感收件箱\n')?'feishu':'panel';
    const file=id.startsWith('fs-');
    if(file)note=note.replace('\n\n飞书附件\n\n','\n\n[查看原作](attachment)\n\n');
    const parsed=note.match(/^# (.+)\n\n\[查看原作\]\((https:\/\/[^)]+|attachment)\)\n\n([\s\S]+)$/);
    if(!valid(id)||!parsed||(!file&&!cleanUrl(parsed[2]))||!/^https:\/\/github\.com\//.test(href))return;
    const old=get(owner,id);
    if(old?.summary)return;
    save(owner,{...old,item:old?.item||{title:parsed[1],url:file?'':cleanUrl(parsed[2]),id,origin},
      summary:parsed[3].trim(),saved:href,updated:old?.at||0});
  }
  return {save, get, list, importNote, index, activity};
}
// Independent installations may generate different notes for the same video.
async function uploadNote(gh,file,note,id) {
  const body={message:'docs: 归档视频摘要 '+id,content:Buffer.from(note).toString('base64')};
  const suffix=createHash('sha256').update(note).digest('hex').slice(0,16);
  for(const target of [file,file.slice(0,-3)+'-'+suffix+'.md']){
    try{
      const uploaded=await gh('PUT',target,{body});
      return uploaded.content.html_url;
    }catch(e){
      if(![409,422].includes(e.status))throw e;
      const previous=await gh('GET',target);
      if(Buffer.from(previous.content,'base64').toString()===note)return previous.html_url;
      if(target!==file)throw e;
    }
  }
}
module.exports={createHistory,valid,uploadNote};
