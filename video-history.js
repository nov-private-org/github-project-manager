const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { cleanUrl } = require('./video');

const valid = id => /^(?:BV[a-zA-Z0-9]{10}(?:-p\d+)?|\d{6,24})$/.test(id);

function createHistory(root) {
  const indexes = new Map();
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
    const {item, at, method, saved, text, summary} = record;
    return {item,at,method,saved,hasText:!!text,hasSummary:!!summary,preview:(summary||text||'').slice(0,130)};
  }
  function index(owner) {
    if (!indexes.has(owner)) {
      const dir=directory(owner);
      fs.mkdirSync(dir,{recursive:true,mode:0o700});
      const records=new Map();
      for(const name of fs.readdirSync(dir)){
        const id=name.slice(0,-5);
        if(name.endsWith('.json') && valid(id)) records.set(id, metadata(get(owner,id)));
      }
      indexes.set(owner,records);
    }
    return indexes.get(owner);
  }
  function save(owner,job) {
    const {item,method,text,summary,saved}=job;
    const records=index(owner);
    const record={item,method,text,summary,saved,at:job.updated||Date.now()};
    const target=file(owner,item.id);
    const tmp=target+'.'+randomUUID();
    fs.writeFileSync(tmp,JSON.stringify(record),{mode:0o600});
    fs.renameSync(tmp,target);
    records.set(item.id,metadata(record));
  }
  function list(owner,{filter='',page=1}={}) {
    const q=String(filter).trim().toLowerCase();
    const rows=[...index(owner).values()].filter(({item,preview})=>
      [item.title,item.author,item.url,preview].join(' ').toLowerCase().includes(q)
    ).sort((a,b)=>b.at-a.at);
    const current=Math.max(1,Math.min(Math.ceil(rows.length/10),Number(page)|0));
    return {page:current,total:rows.length,rows:rows.slice(current*10-10,current*10)};
  }
  function importNote(owner,id,note,href){
    const parsed=note.match(/^# (.+)\n\n\[查看原作\]\((https:\/\/[^)]+)\)\n\n([\s\S]+)$/);
    if(!valid(id)||!parsed||!cleanUrl(parsed[2])||!/^https:\/\/github\.com\//.test(href))return;
    const old=get(owner,id);
    if(old?.summary)return;
    save(owner,{...old,item:old?.item||{title:parsed[1],url:cleanUrl(parsed[2]),id},
      summary:parsed[3].trim(),saved:href,updated:old?.at||0});
  }
  return {save, get, list, importNote, index};
}
module.exports={createHistory,valid};
