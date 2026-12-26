'use strict';
// Authoritative shared state. Never use dbstore's async file cache for model
// admission: use the same PostgreSQL database and the existing usage.json blob.
const {reserveCounters,retryAfterMs,endpointId}=require('./stream-gateway');
const USAGE='usage.json', COOLDOWN='stream-gateway-cooldowns.json';
const LOCK='repo-board-shared-gateway-v1';
// The old video writer and task pool used separate counters on the same
// Magpie account. Seed the new shared cap exactly once per UTC day from all
// known prior attempts; never assume a fresh zero on upgrade.
function migrateLegacyUsage(data, day) {
  const old=data[day]===undefined?{}:data[day];
  if(!old||typeof old!=='object'||Array.isArray(old))return null;
  if(old['shared-magpie-v1']===1)return data;
  if(old['shared-magpie-v1']!==undefined)return null;
  const values=['daily-magpie','video-magpie','pool-workbuddy','distill-magpie'].map(k=>old[k]??0);
  if(values.some(n=>!Number.isSafeInteger(n)||n<0)||!Number.isSafeInteger(values.reduce((a,b)=>a+b,0)))return null;
  return {...data,[day]:{...old,'daily-magpie':values.reduce((a,b)=>a+b,0),'shared-magpie-v1':1}};
}
function createGatewayState({pool,now=Date.now,onCommitted=()=>{}}){
  const remembered=new Map();
  async function read(key,executor=pool){
    const r=await executor.query('SELECT content,encoding FROM blobs WHERE key=$1',[key]);
    if(!r.rows.length)return {};
    const row=r.rows[0];
    if(row.encoding!=='base64'||typeof row.content!=='string')throw Error('共享网关账本格式异常');
    const value=JSON.parse(Buffer.from(row.content,'base64').toString('utf8'));
    if(!value||typeof value!=='object'||Array.isArray(value))throw Error('共享网关账本格式异常');
    return value;
  }
  async function write(client,key,value){
    const buf=Buffer.from(JSON.stringify(value));
    await client.query(`INSERT INTO blobs(key,content,encoding,size,updated_at) VALUES($1,$2,'base64',$3,now())
      ON CONFLICT (key) DO UPDATE SET content=EXCLUDED.content,encoding=EXCLUDED.encoding,size=EXCLUDED.size,updated_at=now()`,
      [key,buf.toString('base64'),buf.length]);
    return buf;
  }
  // Lock before any state read; READ COMMITTED's later statement sees the
  // preceding committed reservation. Cover an initially missing blob as well.
  async function tx(fn){
    const client=await pool.connect();
    let committed;
    try{
      await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1))",[LOCK]);
      committed=await fn(client);
      await client.query('COMMIT');
    }catch(e){
      await client.query('ROLLBACK').catch(()=>{});
      throw e;
    }finally{client.release();}
    if(committed?.buf)try{onCommitted(committed.key,committed.buf);}catch{/* display cache only */}
    return committed?.result;
  }
  function validateUntil(rows,endpoint,t){
    const v=rows[endpoint];
    if(v!==undefined&&(!Number.isSafeInteger(v)||v<0))throw Error('共享网关冷却状态损坏');
    return v>t?v:null;
  }
  const cooldown={
    async activeUntil(route){
      const id=endpointId(route);
      const t=now(),v=Math.max(validateUntil(await read(COOLDOWN),id,t)||0,remembered.get(id)||0);
      return v>t?v:null;
    },
    async mark429(route,header){
      const id=endpointId(route),first=now();
      remembered.set(id,Math.max(remembered.get(id)||0,first+retryAfterMs(header,first)));
      return tx(async client=>{
        const rows=await read(COOLDOWN,client),t=now();
        const target=Math.max(validateUntil(rows,id,t)||0,remembered.get(id)||0);
        rows[id]=target;const buf=await write(client,COOLDOWN,rows);
        return {key:COOLDOWN,buf,result:target};
      });
    },
  };
  async function reserve(limits,counters,route){
    try{
      return await tx(async client=>{
        // A concurrent 429 from the other workflow after its preliminary check
        // is checked again under the same reservation lock.
        const t=now();
        if(route){
          const id=endpointId(route);
          if((remembered.get(id)||0)>t||validateUntil(await read(COOLDOWN,client),id,t))return {result:false};
        }
        const day=new Date(t).toISOString().slice(0,10);
        const current=migrateLegacyUsage(await read(USAGE,client),day),next=reserveCounters(current,day,limits,counters);
        if(!next)return {result:false};
        const buf=await write(client,USAGE,next);
        return {key:USAGE,buf,result:true};
      });
    }catch{/* DB unreachable, stale/corrupt state or uncertain COMMIT: never call. */return false;}
  }
  return {reserve,cooldown,readUsage:()=>read(USAGE)};
}
module.exports={createGatewayState,migrateLegacyUsage,USAGE,COOLDOWN};
