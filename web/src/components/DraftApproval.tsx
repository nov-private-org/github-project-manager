import {XhsPublish} from './XhsPublish';
import {useEffect,useRef,useState,type ReactNode} from 'react';

type Plan={kind:'local'|'cloud'|'upload';prompt:string;direction?:string;frame?:string;count?:number;style?:string};
type Candidate=Plan&{image:string};
type Slot=Plan&{id:string;status:'queued'|'running'|'waiting'|'ready'|'failed';image?:string;candidates?:Candidate[];remaining?:number;acceptedAt?:string;error?:string};
export type Decision={index:number;text:string;verifiedAt:string;approvedAt?:string;revision:string;slots:Slot[]};
type View={directions:{id:string;name:string}[];plan:Plan[];checks:{blockers:string[];warnings:string[]};state:Decision|null;revision:string;online:boolean;cloud:boolean};
type Props={
  date:string;platform:string;index:number;text:string;
  blocked:boolean;onDecision:(state:Decision|undefined)=>void;
  onRestore:(decision:Decision)=>void;
  children:(images:string[])=>ReactNode;
};
const status={queued:'排队中',running:'生成中',waiting:'待上传',ready:'待验图',failed:'生成失败'};
const labels={local:'Linux · self-media-plan',cloud:'智谱免费档',upload:'真实截图'};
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
const frames:Record<string,string>={auto:'跟随平台',square:'方图 1∶1',portrait:'竖图 3∶4',vertical:'竖屏 9∶16',landscape:'横图 3∶2',wide:'宽屏 16∶9'};
function options(s:Plan):Plan {
  const {kind,prompt,direction,frame,count}=s;
  return {kind,prompt,direction,frame,count};
}
function PictureOptions({value:s,view,index,onChange}:{value:Plan;view:View;index:number;onChange:(v:Plan)=>void}){
  const prefix='图'+(index+1);
  const change=(patch:Partial<Plan>)=>onChange({...s,...patch});
  const missing=s.direction&&s.direction!=='custom'&&!view.directions.some(d=>d.id===s.direction);
  return <div className="bx-options">
    <div className="bx-controls">
      <label>来源<select aria-label={prefix+'来源'} value={s.kind} onChange={e=>change({kind:e.target.value as Plan['kind']})}>
        <option value="upload">上传真实截图</option>
        <option value="local">{labels.local}</option>
        {(view.cloud||s.kind==='cloud')&&<option disabled={!view.cloud} value="cloud">智谱免费配图</option>}
      </select></label>
      {s.kind==='local'&&<>
        <label>生图台风格<select aria-label={prefix+'风格'} value={s.direction||'custom'} onChange={e=>change({direction:e.target.value})}>
          <option value="custom">自定义 · 仅用描述</option>
          {missing&&<option disabled value={s.direction}>模板暂不可用</option>}
          {view.directions.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}
        </select></label>
        <label>画幅<select aria-label={prefix+'画幅'} value={s.frame||'auto'} onChange={e=>change({frame:e.target.value})}>
          {Object.entries(frames).map(([k,v])=><option key={k} value={k}>{v}</option>)}
        </select></label>
        <label>候选<select aria-label={prefix+'候选数量'} value={s.count||1} onChange={e=>change({count:Number(e.target.value)})}>
          {[1,2,3].map(n=><option key={n} value={n}>{n} 张</option>)}
        </select></label>
      </>}
    </div>
    <textarea aria-label={prefix+'说明'} rows={s.kind==='upload'?2:3} maxLength={600} value={s.prompt}
      placeholder={s.kind==='upload'?'截图内容':'描述画面、主体和构图'} onChange={e=>change({prompt:e.target.value.replace(/[\r\n]+/g,' ')})}/>
    {s.kind==='local'&&<small>Linux 逐张生成，最后选一张。AI 示意图不能代替真实截图。</small>}
    {s.kind==='cloud'&&<small>{view.cloud?'仅此图的描述会发给智谱，生成方图。':'免费配图暂不可用，请更换来源。'}</small>}
  </div>;
}
type Act=(action:string,extra:object,file?:File)=>Promise<void>;
function Picture({slot:s,index,view,act}:{slot:Slot;index:number;view:View;act:Act}){
  const [plan,edit]=useState<Plan>();
  const [selected,choose]=useState<string>();
  const locked=!!view.state?.approvedAt;
  const pending=['queued','running'].includes(s.status);
  const candidates=s.candidates?.slice()||[];
  if(s.image&&!candidates.some(c=>c.image===s.image))candidates.push({...s,image:s.image});
  const preview=candidates.find(c=>c.image===(s.acceptedAt?s.image:selected||s.image))||candidates.at(-1);
  const progress=pending&&s.count&&s.count>1?' · 第 '+(s.count-(s.remaining||1)+1)+' / '+s.count+' 张':'';
  return <article>
    <strong>{index+1} · {labels[s.kind]} · {s.acceptedAt?'已验收':status[s.status]}{progress}</strong>
    {s.kind==='local'&&<div><small>{s.style||'自定义'} · {frames[s.frame||'auto']}</small></div>}
    <p>{s.prompt}</p>
    {s.error&&<p role="alert">{s.error}</p>}
    {preview&&<>
      <a target="_blank" rel="noreferrer" href={'/drafts/images/'+preview.image}><img src={'/drafts/images/'+preview.image} alt={'放大查看图 '+(index+1)}/></a>
      {!locked&&!s.acceptedAt&&candidates.length>1&&<div className="bx-candidates">
        {candidates.map((c,j)=><button key={c.image} aria-pressed={c.image===preview.image} aria-label={'预览候选图 '+(j+1)}
          onClick={()=>choose(c.image)}><img src={'/drafts/images/'+c.image} alt=""/>{j+1}</button>)}
      </div>}
      {!locked&&<small>预览 · {labels[preview.kind]}{preview.kind==='local'?' / '+(preview.style||'自定义')+' / '+frames[preview.frame||'auto']:''}
        {preview.prompt!==s.prompt?' · '+preview.prompt:''}</small>}
    </>}
    {!locked&&!pending&&<>
      {s.kind==='upload'&&!plan&&<label>请先遮挡隐私，再上传
        <input type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>{
          const f=e.target.files?.[0];if(f){choose(undefined);void act('upload',{slot:s.id},f)}e.target.value='';
        }}/></label>}
      {plan?<div className="bx-adjust">
        <PictureOptions value={plan} view={view} index={index} onChange={edit}/>
        <div className="bx-row"><button onClick={()=>edit(undefined)}>取消</button>
          <button className="bx-copy" disabled={!plan.prompt.trim()||(plan.kind==='cloud'&&!view.cloud)}
            onClick={()=>act('redo',{slot:s.id,plan})}>{plan.kind==='upload'?'切换到上传':'按新设置生成'}</button>
        </div>
      </div>:<div className="bx-row">
        {preview&&(!s.acceptedAt||preview.image!==s.image)&&<button className="bx-copy" onClick={()=>act('accept',{slot:s.id,image:preview.image})}>确认采用</button>}
        {s.acceptedAt&&candidates.length>1&&<button onClick={()=>act('reselect',{slot:s.id})}>重新选图</button>}
        <button onClick={()=>edit(options(s))}>调整配图</button>
      </div>}
    </>}
  </article>;
}
export function DraftApproval({blocked,onDecision,date,platform,index,text,onRestore,children}:Props) {
  const [view,setView]=useState<View>();
  const [plan,setPlan]=useState<Plan[]>([]);
  const [confirmed,confirm]=useState(false);
  const [final,checkFinal]=useState(false);
  const [busy,working]=useState(false);
  const [error,fail]=useState('');
  const serial=useRef(0);
  const decision=view?.state;
  useEffect(()=>{if(view)onDecision(view.state||undefined)},[view,onDecision]);
  const match=decision?.index===index&&decision.text===text;
  const active=match?decision:null;
  const poll=!!(view&&!view.online)||!!active?.slots.some(s=>s.status==='queued'||s.status==='running');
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
    },view?.online?6000:15000);
    return ()=>{stopped=true;clearInterval(timer)};
  },[poll,busy,date,platform,index,text,view?.online]);
  async function act(action:string,extra:object={},file?:File) {
    const id=++serial.current;
    working(true);fail('');
    try {
      const data=file?await toPng(file):undefined;
      const v=await request({...base,revision:view?.revision,action,...extra,data});
      if(id!==serial.current)return;
      setView(v);checkFinal(false);confirm(false);
      if(action==='reset'&&active)setPlan(active.slots.map(options));
    } catch(e){if(id===serial.current)fail(e instanceof Error?e.message:'操作失败')}
    finally{if(id===serial.current)working(false)}
  }

  const ready=active?.slots.every(s=>s.acceptedAt&&s.status==='ready');
  return <>
    <section id="draft-checks" className="bx-approval">
      <div className="bx-review">
        <h2>{'ABC'[index]} 稿 · {active?.approvedAt?'已通过终审':active?'配图与终审':'文案核验'}</h2>
        {view&&<small>{view.online?'Linux 生图台在线 · '+view.directions.length+' 个风格':'Linux 暂未连接 · 可先排队'}</small>}
      </div>
      {blocked&&<p role="alert">请补全正文和占位文字后再核验。</p>}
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
            <div className="bx-row"><strong>图 {i+1}</strong><button onClick={()=>setPlan(plan.filter((_,j)=>i!==j))}>移除</button></div>
            <PictureOptions value={s} index={i} view={view} onChange={v=>setPlan(plan.map((old,j)=>i===j?v:old))}/>
          </div>)}
          <label><input type="checkbox" checked={confirmed} onChange={e=>confirm(e.target.checked)}/> 我已亲自核实操作、数据和个人经历，确认这版文案及配图安排</label>
          <button className="bx-copy" disabled={blocked||!confirmed||!!view.checks.blockers.length||plan.some(s=>!s.prompt.trim())}
            onClick={()=>act('verify',{slots:plan,confirmed})}>{plan.length?'确认文案，开始配图':'确认文案，进入终审'}</button>
        </fieldset>:<fieldset disabled={busy}>
          <div className="bx-row"><span>本人已核验 · {active.slots.length?active.slots.filter(s=>s.acceptedAt).length+' / '+active.slots.length+' 张已验收':'纯文字'}</span>
            <button onClick={()=>act('reset')}>撤销核验，重新安排</button></div>
          <div className="bx-pictures">
            {active.slots.map((s,i)=><Picture key={s.id} slot={s} index={i} view={view} act={act}/>)}
          </div>
          {!active.approvedAt&&ready&&<>
            <label><input type="checkbox" checked={final} onChange={e=>checkFinal(e.target.checked)}/> 我已逐项核对最终正文、图片和隐私，确认可以发布</label>
            <button className="bx-copy" disabled={!final} onClick={()=>act('approve',{confirmed:final})}>本人终审通过</button>
          </>}
        </fieldset>}
      </>}
    </section>
    {platform==='xiaohongshu'&&<XhsPublish key={date+':'+(active?.revision||'')} date={date} decision={active}/>}
    {active?.approvedAt&&children(active.slots.map(s=>s.image!))}
  </>;
}
