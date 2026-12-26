const fs=require('node:fs');
const {randomUUID}=require('node:crypto');
const interval=300000;
const labels={disk:'系统盘',memory:'内存',cpu:'CPU'};
const severity=percent=>percent>=95?2:percent>=85?1:0;
function resource(used,total,available,base=total){
  if(![used,total,available,base].every(Number.isFinite)||base<=0||used<0||available<0||used>base)throw Error('采样无效');
  const percent=100*used/base;
  return {used,total,available,percent,level:severity(percent)};
}
function cpuTicks(stat){
  const rows=stat.split('\n');
  // guest and guest_nice are already counted in user and nice.
  const values=rows[0].trim().split(/\s+/).slice(1,9).map(Number);
  if(values.length!==8||!values.every(Number.isFinite))throw Error('CPU 采样无效');
  return {total:values.reduce((a,b)=>a+b,0),idle:values[3]+values[4],
    cores:rows.filter(line=>/^cpu\d+\s/.test(line)).length};
}
function measure(disk,mem,ticks,previous,at){
  const total=Number(mem.match(/^MemTotal:\s+(\d+)/m)?.[1])*1024;
  const available=Number(mem.match(/^MemAvailable:\s+(\d+)/m)?.[1])*1024;
  const used=(disk.blocks-disk.bfree)*disk.bsize, free=disk.bavail*disk.bsize;
  // Match df: reserved filesystem blocks are not available to this service.
  const result={at,disk:resource(used,disk.blocks*disk.bsize,free,used+free),
    memory:resource(total-available,total,available),cpu:null};
  if(previous&&ticks.total>previous.total&&previous.cores===ticks.cores){
    const delta=ticks.total-previous.total,idle=ticks.idle-previous.idle;
    if(idle>=0&&idle<=delta){
      const percent=100*(delta-idle)/delta;
      result.cpu={percent,level:severity(percent),cores:ticks.cores,seconds:Math.round((at-previous.at)/1000)};
    }
  }
  return result;
}
async function alert(metrics,{load,save,deliver}){
  const state=load(),changes=[];
  let dirty=false;
  for(const [name,label] of Object.entries(labels)){
    const item=metrics[name];
    if(!item || (name==='cpu'&&item.seconds<295))continue;
    if(item.percent<80&&state[name]){
      delete state[name];dirty=true;
    }
    if(item.level>(state[name]||0)){
      changes.push([name,item.level,label+' 使用率 '+item.percent.toFixed(1)+'%']);
    }
  }
  if(dirty)save(state);
  if(!changes.length)return;
  const title=changes.some(([,level])=>level===2)?'紧急提醒':'预警';
  await deliver('GPM 云服务器'+title+'\n'+changes.map(c=>c[2]).join('\n')+
    '\n查看额度看板 https://gpm.quads.ltd/admin/models?view=quota',randomUUID());
  for(const [name,level] of changes)state[name]=level;
  save(state);
}
function create(options){
  let previous,latest;
  const tick=async(baseline=false)=>{
    try{
      const at=Date.now();
      const ticks=cpuTicks(fs.readFileSync('/proc/stat','utf8'));
      const data=measure(fs.statfsSync('/'),fs.readFileSync('/proc/meminfo','utf8'),ticks,previous,at);
      previous={...ticks,at};
      latest=data;
      if(baseline)return;
      try{await alert(data,options);}
      catch{data.notificationFailed=true;console.warn('服务器资源提醒未确认，下次采样重试');}
    }catch{console.warn('云服务器资源采样失败，保留上次读数');}
  };
  return {
    current:()=>latest,
    start(){
      void tick(true);
      setTimeout(()=>{void tick();setInterval(tick,interval).unref();},1000).unref();
    }
  };
}
module.exports={create,cpuTicks,measure,alert,severity};
