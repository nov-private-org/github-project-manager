// Local renderer and private R2 backup. The server only receives and installs the finished issue.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import drafts from '../drafts.js';

const root=process.env.REPO_BOARD_HOME || path.join(os.homedir(),'.repo-board');
const dir=path.join(root,'drafts');
const esc=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
function render(d,i,tmp) {
  const c=d.cards[i], src=d.sources[c.source];
  const rows=c.rows.map(([name,num])=>'<article><span>'+esc(name)+'</span><b>'+esc(num)+'</b></article>').join('');
  const html=`<!doctype html><html lang="zh"><meta charset="utf-8">
    <style>
    *{box-sizing:border-box}body{margin:0;width:1080px;height:1350px;overflow:hidden;padding:74px;
      font:36px/1.4 "PingFang SC","Noto Sans CJK SC",sans-serif;
      color:${i?'#182c36':'#f2f7f5'};background:${i?'#f6eee0':'#0b3536'};--accent:${i?'#ab4e1c':'#88e3c8'}}
    header,article,footer{display:flex;justify-content:space-between;align-items:center}
    header{font-size:31px;letter-spacing:3px}header b{font-size:38px}
    h1{margin:100px 0 10px;font-size:64px;letter-spacing:-1px}
    p{margin:0 0 64px;color:var(--accent);font-weight:600}
    article{height:178px;border-top:2px solid currentColor}
    article span{font-size:42px}article b{font:600 78px Arial,sans-serif;color:var(--accent)}
    section{border-bottom:2px solid currentColor}
    aside{margin-top:68px;font-weight:600;font-size:40px}
    footer{position:absolute;bottom:72px;left:74px;right:74px;font-size:26px}
    </style>
    <header><b>八仙　/　读数据</b><span>${d.date}　 ·　 0${i+1}</span></header>
    <h1>${esc(c.title)}</h1><p>${esc(c.unit)}</p><section>${rows}</section>
    <aside>${esc(c.note)}</aside><footer><span>来源　${esc(c.credit)}</span><span>${src.date} 发布</span></footer></html>`;
  const file=path.join(tmp,i+'.html'),png=path.join(tmp,i+'.png');
  fs.writeFileSync(file,html);
  const chrome=process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  execFileSync(chrome,['--headless','--disable-background-networking','--disable-extensions','--no-first-run',
    '--user-data-dir='+path.join(tmp,'profile'+i),'--hide-scrollbars','--force-device-scale-factor=1',
    '--window-size=1080,1350','--screenshot='+png,pathToFileURL(file).href],{timeout:30000,stdio:'ignore'});
  return fs.readFileSync(png);
}

function sync(d,images,tmp) {
  const env={...process.env,WRANGLER_SEND_METRICS:'false'};
  for(const [index,buf] of images.entries()) {
    const hash=drafts.digest(buf);
    const key='repo-board-drafts/'+d.line+'/'+d.date+'/'+hash+'.png';
    const check=path.join(tmp,'verify'+index+'.png');
    const run=args=>execFileSync('wrangler',['r2','object',...args,'--remote'],{env,timeout:60000,stdio:'pipe'});
    run(['put',key,'--file',path.join(dir,hash+'.png'),'--content-type','image/png']);
    run(['get',key,'--file',check]);
    if(!fs.readFileSync(check).equals(buf)) throw Error('R2 配图校验失败');
    console.log('R2 已回读',key);
  }
  const input=JSON.stringify({draft:d,images:images.map(b=>b.toString('base64'))});
  execFileSync('ssh',['-o','BatchMode=yes','-o','ConnectTimeout=10','ubuntu@110.42.226.78',
    'cd repo-board && node scripts/prepare-drafts.mjs --receive'],{input,timeout:45000});
  console.log('已同步 GPM',d.date);
}

function main() {
  const arg=process.argv[2];
  if(arg==='--receive') {
    const {draft,images}=JSON.parse(fs.readFileSync(0,'utf8'));
    drafts.install(dir,draft,images.map(s=>Buffer.from(s,'base64')));
    return;
  }
  if(!arg || !['--sync','--local'].includes(process.argv[3]))
    throw Error('node scripts/prepare-drafts.mjs <input.json> --local 或 --sync');
  const d=drafts.validate(JSON.parse(fs.readFileSync(arg,'utf8')));
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'baxian-'));
  try {
    const saved=path.join(dir,drafts.fileOf(d.line,d.date));
    let images;
    if(fs.existsSync(saved)) {
      const old=JSON.parse(fs.readFileSync(saved,'utf8'));
      images=old.images.map(name=>{
        if(!/^[a-f0-9]{64}\.png$/.test(name)) throw Error('配图名错误');
        return fs.readFileSync(path.join(dir,name));
      });
    } else images=d.cards?[0,1].map(i=>render(d,i,tmp)):[];
    drafts.install(dir,d,images);
    console.log('已生成',saved);
    if(process.argv[3]==='--sync') sync(d,images,tmp);
  } finally {fs.rmSync(tmp,{recursive:true,force:true})}
}
main();
