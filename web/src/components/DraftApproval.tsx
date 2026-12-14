import {useEffect,useRef,useState,type ReactNode} from 'react';

type Plan={kind:'local'|'cloud'|'upload';prompt:string};
type Slot=Plan&{id:string;status:'queued'|'running'|'waiting'|'ready'|'failed';image?:string;acceptedAt?:string;error?:string};
export type Decision={index:number;text:string;verifiedAt:string;approvedAt?:string;revision:string;slots:Slot[]};
type View={plan:Plan[];checks:{blockers:string[];warnings:string[]};state:Decision|null;revision:string;online:boolean;cloud:boolean};
type Props={
  date:string;platform:string;index:number;text:string;
  onRestore:(decision:Decision)=>void;
  children:(images:string[])=>ReactNode;
};
const status={queued:'排队中',running:'生成中',waiting:'待上传',ready:'待验图',failed:'生成失败'};
const labels={local:'本地显卡',cloud:'智谱免费档',upload:'真实截图'};
async function request(body:object):Promise<View> {
  const response=await fetch('/api/drafts/review',{method:'POST',headers:{'content-type':'application/json','x-repo-board':'1'},body:JSON.stringify(body)});
  const data=await response.json();
  if(!response.ok)throw Error(data.error||'操作失败');
  return data;
}
async function toPng(file:File) {
  if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>12000000) throw Error('请选用 12 MB 以内的 PNG、JPEG 或 WebP 图片');
  const bitmap=await createImageBitmap(file);
  const scale=Math.min(1,1920/Math.max(bitmap.width,bitmap.height));
  const canvas=document.createElement('canvas');
  canvas.width=Math.round(bitmap.width*scale);canvas.height=Math.round(bitmap.height*scale);
  canvas.getContext('2d')!.drawImage(bitmap,0,0,canvas.width,canvas.height);
  bitmap.close();
  const data=canvas.toDataURL('image/png').split(',')[1];
  if(!data||data.length>6666666)throw Error('图片过大，请裁剪后再上传');
  return data;
}
export function DraftApproval({date,platform,index,text,onRestore,children}:Props) {
  const [view,setView]=useState<View>();
  const [plan,setPlan]=useState<Plan[]>([]);
  const [confirmed,confirm]=useState(false);
  const [final,checkFinal]=useState(false);
  const [busy,working]=useState(false);
  const [error,fail]=useState('');
  const serial=useRef(0);
  const decision=view?.state;
  const match=decision?.index===index&&decision.text===text;
  const active=match?decision:null;
  const poll=!!active?.slots.some(s=>s.status==='queued'||s.status==='running');
  const base={date,platform,index,text};
  useEffect(()=>{
    const id=++serial.current;
    setView(undefined);confirm(false);checkFinal(false);fail('');working(false);
    const timer=setTimeout(()=>{
      request({date,platform,index,text,action:'inspect'}).then(v=>{
        if(id!==serial.current)return;
        setView(v);setPlan(v.plan);
      }).catch(e=>{if(id===serial.current)fail(e.message)});
    },300);
    return ()=>{serial.current++;clearTimeout(timer)};
  },[date,platform,index,text]);
  useEffect(()=>{
    if(!poll||busy)return;
    let stopped=false;
    const timer=setInterval(()=>{
      request({date,platform,index,text,action:'inspect'}).then(v=>{
        if(!stopped)setView(v);
      }).catch(()=>{if(!stopped)fail('正在重新连接，稍后刷新查看任务状态')});
    },6000);
    return ()=>{stopped=true;clearInterval(timer)};
  },[poll,busy,date,platform,index,text]);
  async function act(action:string,extra:object={},file?:File) {
    const id=++serial.current;
    working(true);fail('');
    try {
      const data=file?await toPng(file):undefined;
      const v=await request({...base,revision:view?.revision,action,...extra,data});
      if(id!==serial.current)return;
      setView(v);checkFinal(false);confirm(false);
      if(action==='reset'&&active)setPlan(active.slots.map(({kind,prompt})=>({kind,prompt})));
    } catch(e){if(id===serial.current)fail(e instanceof Error?e.message:'操作失败')}
    finally{if(id===serial.current)working(false)}
  }
  const edit=(i:number,value:Partial<Plan>)=>setPlan(old=>old.map((v,j)=>i===j?{...v,...value}:v));
  const ready=active?.slots.every(s=>s.acceptedAt&&s.status==='ready');
  return <>
    <section className="bx-approval">
      <div className="bx-review">
        <h2>{'ABC'[index]} 稿 · {active?.approvedAt?'已通过终审':active?'配图与终审':'文案核验'}</h2>
        {view&&<small>{view.online?'本地生图台在线':'未收到本机心跳 · 可先排队'}</small>}
      </div>
      <details className="bx-proof"><summary>核对当前正文</summary><p>{text}</p></details>
      {error&&<p role="alert">{error} <button onClick={()=>location.reload()}>刷新</button></p>}
      {!view&&!error&&<p>正在检查文案…</p>}
      {view&&<>
        {decision&&!match&&<p role="alert">已有核验记录，当前正文或版本不同。重新核验将替换原任务。
          <button onClick={()=>onRestore(decision)}>恢复已核验的{'ABC'[decision.index]}稿</button></p>}
        <div className="bx-findings">
          {view.checks.blockers.map(s=><p key={s} role="alert">需修改 · {s}</p>)}
          {view.checks.warnings.map(s=><p key={s}>请核对 · {s}</p>)}
          {!view.checks.blockers.length&&!view.checks.warnings.length&&<p>规则检查未发现明显问题。请对照上方素材，亲自验证操作与描述。</p>}
        </div>
        {!active?<fieldset disabled={busy}>
          <div className="bx-row"><strong>配图安排 · {plan.length} 张</strong>
            <button disabled={plan.length>=5} onClick={()=>setPlan([...plan,{kind:'local',prompt:''}])}>＋ 添加图片</button>
            <button onClick={()=>setPlan([])}>仅发文字</button></div>
          {plan.map((s,i)=><div className="bx-slot" key={i}>
            <select aria-label={'图'+(i+1)+'来源'} value={s.kind} onChange={e=>edit(i,{kind:e.target.value as Plan['kind'],prompt:(e.target.value==='upload'||s.kind==='upload')?'':s.prompt})}>
              <option value="upload">上传真实截图</option>
              <option value="local">本地 AI 配图</option>
              {view.cloud&&<option value="cloud">智谱免费配图</option>}
            </select>
            <textarea aria-label={'图'+(i+1)+'说明'} rows={s.kind==='upload'?2:3} maxLength={600} value={s.prompt} placeholder={s.kind==='upload'?'截图内容':'描述画面，请勿包含隐私或要求绘制真实界面'} onChange={e=>edit(i,{prompt:e.target.value.replace(/[\r\n]+/g,' ')})}/>
            <button onClick={()=>setPlan(plan.filter((_,j)=>i!==j))}>移除</button>
          </div>)}
          {plan.some(s=>s.kind==='cloud')&&<p>选用智谱的图片会将对应画面描述发送至第三方，生成方图。不会上传正文或截图。</p>}
          <label><input type="checkbox" checked={confirmed} onChange={e=>confirm(e.target.checked)}/> 我已亲自核实操作、数据和个人经历，确认这版文案及配图安排</label>
          <button className="bx-copy" disabled={!confirmed||!!view.checks.blockers.length||plan.some(s=>!s.prompt.trim())}
            onClick={()=>act('verify',{slots:plan,confirmed})}>{plan.length?'确认文案，开始配图':'确认文案，进入终审'}</button>
        </fieldset>:<fieldset disabled={busy}>
          <div className="bx-row"><span>本人已核验 · {active.slots.length?active.slots.filter(s=>s.acceptedAt).length+' / '+active.slots.length+' 张已验收':'纯文字'}</span>
            <button onClick={()=>act('reset')}>撤销核验，重新安排</button></div>
          <div className="bx-pictures">
            {active.slots.map((s,i)=><article key={s.id}>
              <strong>{i+1} · {labels[s.kind]} · {s.acceptedAt?'已验收':status[s.status]}</strong>
              <p>{s.prompt}</p>
              {s.error&&<p role="alert">{s.error}</p>}
              {s.image&&<a target="_blank" rel="noreferrer" href={'/drafts/images/'+s.image}><img src={'/drafts/images/'+s.image} alt={'放大查看图 '+(i+1)}/></a>}
              {!active.approvedAt&&<>
                {s.kind==='upload'&&<label>请先遮挡隐私，再上传
                  <input type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>{
                    const f=e.target.files?.[0];if(f)void act('upload',{slot:s.id},f);e.target.value='';
                  }}/></label>}
                <div className="bx-row">
                  {s.status==='ready'&&!s.acceptedAt&&<button onClick={()=>act('accept',{slot:s.id})}>确认采用</button>}
                  {s.kind!=='upload'&&['ready','failed'].includes(s.status)&&<button onClick={()=>act('redo',{slot:s.id})}>重新生成</button>}
                </div>
              </>}
            </article>)}
          </div>
          {!active.approvedAt&&ready&&<>
            <label><input type="checkbox" checked={final} onChange={e=>checkFinal(e.target.checked)}/> 我已逐项核对最终正文、图片和隐私，确认可以手动发布</label>
            <button className="bx-copy" disabled={!final} onClick={()=>act('approve',{confirmed:final})}>本人终审通过</button>
          </>}
        </fieldset>}
      </>}
    </section>
    {active?.approvedAt&&children(active.slots.map(s=>s.image!))}
  </>;
}
