// Only known public work URLs. No generic extractor, browser cookies or playlists.
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {createHash}=require('node:crypto');
const exec=require('node:util').promisify(require('node:child_process').execFile);
const cli=path.join(os.homedir(),'.local/share/competitor-flow/media-tools/bin/yt-dlp');
const rules=[
  ['tt','TikTok',/^(?:(?:www|m)\.)?tiktok\.com\/(?:@[\w.-]+\/video\/\d+|t\/[\w-]+)$/],
  ['tt','TikTok',/^v[mt]\.tiktok\.com\/[\w-]+$/],
  ['vm','Vimeo',/^(?:www\.)?vimeo\.com\/\d+$/],
  ['dm','Dailymotion',/^(?:(?:www\.)?dailymotion\.com\/video\/\w+|dai\.ly\/\w+)$/],
  ['x','X',/^(?:www\.)?(?:x|twitter)\.com\/\w+\/status\/\d+$/],
  ['ig','Instagram',/^(?:www\.)?instagram\.com\/(?:p|reel)\/[\w-]+$/],
  ['wb','微博',/^(?:www\.)?weibo\.com\/\d+\/\w+$/],
  ['xhs','小红书',/^(?:www\.)?xiaohongshu\.com\/(?:explore|discovery\/item)\/[a-f0-9]{24}$/],
];
function identify(raw){
  let u;
  try{u=new URL(raw);}catch{return;}
  if(u.protocol!=='https:'||u.username||u.password||u.port)return;
  const host=u.hostname,p=u.pathname.replace(/\/$/,'');
  const youtube=/^(?:(?:www|m|music)\.)?youtube\.com$/.test(host);
  const yt=host==='youtu.be'?p.slice(1):youtube?(p==='/watch'?u.searchParams.get('v'):p.match(/^\/(?:shorts|live|embed)\/([\w-]+)$/)?.[1]):null;
  if(yt&&/^[\w-]{11}$/.test(yt))return {url:'https://www.youtube.com/watch?v='+yt,id:'yt-'+yt,site:'YouTube'};
  const rule=rules.find(r=>r[2].test(host+p));
  if(!rule)return;
  const url='https://'+host+p+(/^v[mt]\.tiktok/.test(host)?'/':'');
  return {url,id:rule[0]+'-'+createHash('sha256').update(url).digest('hex').slice(0,24),site:rule[1]};
}
function captions(raw){
  const lines=[];
  for(const row of raw.split(/\r?\n/)){
    const line=row.replace(/<[^>]*>/g,'').trim();
    if(!line||/^(WEBVTT|Kind:|Language:|NOTE |\d+$)|-->/.test(line)||line===lines.at(-1))continue;
    lines.push(line);
  }
  return lines.join('\n');
}
async function extract(item,action,emit){
  const args=['--ignore-config','--no-plugin-dirs','--no-playlist','--use-extractors','default,-generic',
    '--js-runtimes','node:'+process.execPath,'--socket-timeout','12','--retries','1','--extractor-retries','1',
    '--match-filter','!is_live & duration <=? 7200','--quiet','--no-warnings'];
  const run=(extra,timeout=60000)=>exec(cli,[...args,...extra,'--',item.url],{timeout,maxBuffer:2*1024*1024});
  if(action!=='text'){
    const {stdout}=await run(['--simulate','--print','%(title)j','--print','%(uploader)j','--print','%(duration)j']);
    const [title,author,duration]=stdout.trim().split('\n').map(s=>JSON.parse(s));
    if(!title)throw Error('无法读取视频信息');
    emit({kind:'overview',main:{id:item.id,url:item.url,title:String(title).replace(/[\r\n]/g,' ').slice(0,240),duration},author,parts:[],season:[]});
    emit({kind:'end',complete:false});return;
  }
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'gpm-media-'));
  try{
    const output=['-o',path.join(dir,'clip.%(ext)s')];
    await run([...output,'--skip-download','--write-subs','--write-auto-subs','--sub-langs','zh-Hans,zh,en','--sub-format','vtt']).catch(()=>{});
    for(const lang of ['zh-Hans','zh','en']){
      const file=path.join(dir,'clip.'+lang+'.vtt');
      const info=await fs.stat(file).catch(()=>null);
      if(!info||info.size>4*1024*1024)continue;
      const text=captions(await fs.readFile(file,'utf8'));
      if(text){emit({kind:'text',method:item.site+' 字幕（可能为自动字幕）',text});return;}
    }
    await run([...output,'--max-filesize','200M','-f','bestaudio[protocol=https]/worst[protocol=https]'],480000);
    const name=(await fs.readdir(dir)).find(n=>/^clip\.[a-zA-Z0-9]+$/.test(n)&&!n.endsWith('.part'));
    if(!name)throw Error('没有可用音频');
    const file=path.join(dir,name);
    if((await fs.stat(file)).size>200*1024*1024)throw Error('音频过大');
    const {stdout}=await exec('/usr/bin/curl',['--noproxy','*','-fsS','--max-time','900','-F','file=@'+file,
      'http://127.0.0.1:18923/transcribe'],{maxBuffer:8*1024*1024});
    const text=JSON.parse(stdout).text;
    if(!text?.trim())throw Error('未识别到语音或可用字幕');
    emit({kind:'text',text,method:item.site+' 语音识别'});
  }finally{await fs.rm(dir,{recursive:true,force:true});}
}
module.exports={identify,captions,extract};
