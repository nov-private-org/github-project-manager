const path=require('node:path');
const {execFile}=require('node:child_process');
const run=require('node:util').promisify(execFile);

function merge(desktop,watch,now){
  if(!watch?.sources?.length || watch.at<now-900)return desktop;
  const others=(desktop?.sources||[]).filter(s=>s.kind!=='X');
  return {...desktop,xAt:watch.at,hot:watch.hot,sources:[...watch.sources,...others]};
}

function start({snapshot,notify,refresh=()=>run('python3',['-B',path.join(__dirname,'scripts/x_watch.py')],{timeout:52000}),base=180000,max=900000}){
  let busy=false,last=0,interval=base;
  async function tick(){
    if(busy)return;
    busy=true;
    try{
      if(Date.now()-last>=interval){
        last=Date.now();
        try{
          await refresh();
          interval=base;
        }catch{
          // Upstream throttling: stretch the gap instead of hammering FxTwitter every minute.
          interval=Math.min(interval*2,max);
          console.warn('X 分钟采集失败，读取上次快照');
        }
      }
      await notify(snapshot());
    }catch{console.warn('X 推送检查失败');}
    finally{busy=false;}
  }
  void tick();
  return setInterval(tick,60000).unref();
}
module.exports={merge,start};
