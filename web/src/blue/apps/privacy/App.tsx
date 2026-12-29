import Tool from '../../../fieldkit/Tool';
import {useMemo,useRef,useState,useEffect} from 'react'
import {Archive,ArrowRight,AtSign,Check,ChevronLeft,ChevronRight,Download,Eye,EyeOff,FileText,Fingerprint,IdCard,LockKeyhole,Mail,Plus,RotateCcw,ShieldCheck,Smartphone,Trash2,Upload,UserRound,X} from '../../icons'
import {sendTo,useHandoff} from '../../src/bridge'
import {sample,kinds,parse,processRows,suspicious,type Row,type Rule} from './engine'
import s from './style.module.css'

const icons=[UserRound,Smartphone,Mail,AtSign,IdCard,Fingerprint]
const tabs=['全部','已保留','已排除']
const size=(n:number)=>n<1024?n+' B':(n/1024).toFixed(1)+' KB'
const bytes=(str:string)=>new TextEncoder().encode(str).length
const demo={rows:sample,label:'示例对话',volume:bytes(sample.map(r=>r.speaker+'：'+r.body).join('\n'))}
function appendRows(rows:Row[],value:string,ext:string){
  if(value.includes('\0')) throw Error('不支持二进制文件')
  rows.push(...parse(value,ext))
  if(rows.length>5000||rows.some(r=>r.body.length>10000||r.speaker.length>100))throw Error('每批最多 5000 条，单条最多 1 万字，发言人最多 100 字')
  if(new Set(rows.map(r=>r.speaker).filter(Boolean)).size>200)throw Error('每批最多 200 位发言人')
}

function Incoming({accept,dismiss}:{accept:(batch:typeof demo)=>void;dismiss:()=>void}){
  const incoming=useHandoff()
  const [authorized,setAuthorized]=useState(false)
  const [error,setError]=useState('')
  if(!incoming)return null
  const label=incoming.from==='minutes'?'文档整理':incoming.from==='transcript'?'声声探':''
  if(!label)return null
  function receive(){
    if(!authorized||!incoming||!label)return
    try{
      const volume=bytes(incoming.text)
      if(volume>1024*1024)throw Error('转入文本超过 1 MB')
      const rows:Row[]=[]
      appendRows(rows,incoming.text,'txt')
      accept({rows,label,volume})
    }catch(e){
      setError((e instanceof Error?e.message:'读取失败')+'。原批次未变。')
    }
  }
  return <section className={s.incoming}>
    <div>
      <h3><FileText/>来自{label}的待导入文本</h3>
      <p>按行导入，成功后替换当前批次、排除项和规则。导入其他文件或清空将忽略这份文本。</p>
      <label><input type="checkbox" checked={authorized} onChange={e=>setAuthorized(e.target.checked)}/>我有权处理这份转入文本</label>
      {error&&<p role="alert" className={s.warn}>{error}</p>}
    </div>
    <div className={s.actions}><button onClick={dismiss}>忽略</button><button className={s.primary} disabled={!authorized} onClick={receive}>确认导入并替换</button></div>
  </section>
}

export default function App(){
  const [pending,setPending]=useState(true)
  const [batch,setBatch]=useState(demo)
  const {rows,label,volume}=batch
  const [rules,setRules]=useState<Rule[]>([])
  const [word,setWord]=useState('')
  const [kind,setKind]=useState<Rule['kind']>('自定义')
  const [excluded,setExcluded]=useState(new Set<number>())
  const [raw,setRaw]=useState(false)
  const [tab,setTab]=useState(0)
  const [page,setPage]=useState(0)
  const [modal,setModal]=useState<'import'|'clear'|'review'|''>('')
  const [confirmed,setConfirmed]=useState(false)
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  const [done,setDone]=useState(false)
  const dialog=useRef<HTMLDialogElement>(null)
  const token=useRef(0)
  const preview=useRef<HTMLDivElement>(null)
  const data=useMemo(()=>processRows(rows,rules),[rows,rules])
  const {visible,kept,output,risk,counts,total}=useMemo(()=>{
    const all=data.map((r,i)=>({...r,i}))
    const kept=all.filter(r=>!excluded.has(r.i))
    const risk=kept.filter(r=>suspicious(r.line))
    const counts=kinds.map(k=>kept.reduce((n,r)=>n+r.types.filter(t=>t===k).length,0))
    return {kept,risk,counts,total:counts.reduce((a,b)=>a+b,0),output:kept.map(r=>r.line).join('\n'),visible:tab===0?all:tab===1?kept:all.filter(r=>excluded.has(r.i))}
  },[data,excluded,tab])
  const pages=Math.max(1,Math.ceil(visible.length/20)),current=Math.min(page,pages-1)
  function close(){
    token.current++;setBusy(false);setModal('');setError('');setConfirmed(false);setDone(false)
    dialog.current?.close()
  }
  useEffect(()=>{if(modal) dialog.current?.showModal()},[modal])
  useEffect(()=>()=>{token.current++},[])
  function reset(next:typeof demo){
    close();setPending(false);setBatch(next);setRules([]);setWord('');setKind('自定义');setRaw(false);setExcluded(new Set());setPage(0);setTab(0)
  }
  async function read(files:File[]){
    if(!confirmed||!files.length)return
    const id=++token.current
    setBusy(true);setError('')
    let index=0
    try{
      const volume=files.reduce((n,f)=>n+f.size,0)
      if(files.length>20||volume>1024*1024)throw Error('每批最多 20 个文件，合计 1 MB')
      const rows:Row[]=[]
      for(const file of files){
        index++
        const buffer=await file.arrayBuffer()
        if(id!==token.current)return
        let value
        try{value=new TextDecoder('utf-8',{fatal:true}).decode(buffer)}catch{throw Error('请转换为 UTF-8 编码')}
        appendRows(rows,value,file.name.split('.').pop()!.toLowerCase())
      }
      reset({rows,label:files.length+' 个文件',volume})
    }catch(e){
      if(id===token.current)setError((index?'第 '+index+' 个文件 · ':'')+(e instanceof Error?e.message:'读取失败')+'。原批次未变。')
    }finally{if(id===token.current)setBusy(false)}
  }
  function download(){
    if(!confirmed||risk.length||!output)return
    const a=document.createElement('a')
    const url=URL.createObjectURL(new Blob([output],{type:'text/plain;charset=utf-8'}))
    a.href=url;a.download='脱敏对话.txt';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);setDone(true)
  }
  const upload=<button className={s.primary} onClick={()=>setModal('import')}><Upload/>导入文件</button>
  return <div className={s.app}>
    <div className={s.wrap}>
      <header className={s.head}>
        <div><h1><span className={s.logo}><Archive/></span>隐私归档</h1><p><LockKeyhole/>仅在本机内存处理，刷新即清空</p></div>
        <div className={s.actions}><Tool name="privacy">聊天脱敏</Tool>{rows.length>0&&<button onClick={()=>setModal('clear')}><Trash2/>清空</button>}{rows.length>0&&upload}</div>
      </header>
      {pending&&<Incoming accept={reset} dismiss={()=>setPending(false)}/>}
      {!rows.length?<section className={s.empty}><ShieldCheck/><h2>从聊天导出文件开始</h2><p>支持 UTF-8 文本、JSON 和 CSV，可批量选择</p><div className={s.actions}>{upload}<button onClick={()=>reset(demo)}>载入示例</button></div></section>:
      <div className={s.grid}>
        <section className={s.panel}>
          <div className={s.toolbar}><h2>消息预览 <small>{label}</small></h2><button aria-pressed={raw} onClick={()=>setRaw(!raw)}>{raw?<EyeOff/>:<Eye/>}{raw?'隐藏原文':'查看原文'}</button></div>
          <nav>{tabs.map((name,i)=><button key={name} aria-pressed={i===tab} onClick={()=>{setTab(i);setPage(0)}}>{name} {[rows.length,kept.length,excluded.size][i]}</button>)}</nav>
          {raw&&<div className={s.warn}>当前显示原文，请注意周围环境。导出仍使用脱敏文本。</div>}
          <div className={s.list} ref={preview}>
            {visible.slice(current*20,current*20+20).map(({i,who,parts,types})=>{
              const skip=excluded.has(i)
              return <article key={i} className={skip?s.skip:''}>
                <span className={s.num}>{String(i+1).padStart(2,'0')}</span>
                <div><strong>{(raw?rows[i].speaker:who.slice(1,-1))||'未署名'}</strong>
                  <span className={s.meta}>{skip?'已排除':types.length?types.length+' 处替换':'未命中'}</span>
                  <div className={s.body}>{raw?rows[i].body:parts.map((p,j)=>p.kind?<mark key={j} data-type={p.kind}>{p.text}</mark>:p.text)}</div>
                </div>
                <button aria-label={(skip?'恢复':'排除')+'第'+(i+1)+'条'} onClick={()=>{const next=new Set(excluded);if(skip)next.delete(i);else next.add(i);setExcluded(next)}}>{skip?<><RotateCcw/>恢复</>:<><X/>排除</>}</button>
              </article>
            })}
            {!visible.length&&<p className={s.none}>暂无{nameForTab(tab)}消息</p>}
          </div>
          {pages>1&&<div className={s.pages}><button disabled={!current} onClick={()=>{setPage(current-1);preview.current?.scrollTo(0,0);preview.current?.scrollIntoView({block:'nearest'})}}><ChevronLeft/>上一页</button>{current+1} / {pages}<button disabled={current+1===pages} onClick={()=>{setPage(current+1);preview.current?.scrollTo(0,0);preview.current?.scrollIntoView({block:'nearest'})}}>下一页<ChevronRight/></button></div>}
        </section>
        <aside>
          <section className={s.panel}>
            <div className={s.summary}><h2><ShieldCheck/>脱敏概览</h2><b>{total} 处替换</b></div>
            <div className={s.stats}>{kinds.map((k,i)=>{const Icon=icons[i];return <div key={k}><Icon/>{k}<b>{counts[i]}</b></div>})}</div>
            <div className={s.manual}>
              <h3>补充替换规则</h3><p>发言人自动编号。补充姓名或关键词，全文同词同号。</p>
              <form onSubmit={e=>{
                e.preventDefault()
                const w=word.trim()
                if(!w||rules.length>=50)return
                setRules([...rules.filter(r=>r.word!==w),{word:w,kind}]);setWord('')
              }}>
                <select aria-label="替换类别" value={kind} onChange={e=>setKind(e.target.value as Rule['kind'])}><option>自定义</option><option>姓名</option></select>
                <input type="text" className={raw?'':s.privateWord} autoComplete="off" spellCheck={false} aria-label="关键词" maxLength={100} value={word} onChange={e=>setWord(e.target.value)} placeholder="输入原词"/>
                <button aria-label="添加规则" disabled={!word.trim()||rules.length>=50}><Plus/></button>
              </form>
              {rules.map((r,i)=><button key={i} className={s.chip} onClick={()=>setRules(rules.filter(x=>x!==r))}>{raw?r.word:r.kind+'规则 '+(i+1)}<X/></button>)}
              {rules.length>=50&&<p>已达到 50 条规则上限</p>}
            </div>
          </section>
          <section className={s.panel}>
            <div className={s.cost}><h3><FileText/>归档成本</h3><div>本地导入 · {rows.length} 条<b>{size(volume)}</b></div><div>脱敏 TXT · {kept.length} 条<b>{size(bytes(output))}</b></div><div>需人工复核<b>{kept.length} 条</b></div>
              <p>无需模型费用。清空只移除当前批次和映射，源文件、下载副本需另行删除。</p>
              <button className={s.primary} disabled={!kept.length||!!word.trim()} onClick={()=>{setRaw(false);setModal('review')}}>复查并导出<ArrowRight/></button>
              {word.trim()&&<p>请先添加或清空输入中的规则</p>}
            </div>
          </section>
        </aside>
      </div>}
    </div>
    <dialog ref={dialog} onCancel={close} aria-label="隐私归档操作">
      <div className={s.toolbar}><h2>{modal==='import'?'导入聊天记录':modal==='clear'?'清空当前批次？':'二次检查'}</h2><button aria-label="关闭" onClick={close}><X/></button></div>
      <div className={s.inner}>
        {modal==='import'&&<>
          <p>仅选择你本人有权处理的聊天导出。成功后替换当前批次及规则。最多 20 个文件、合计 1 MB、5000 条。</p>
          <div className={s.help}>UTF-8 · TXT 每行一条，可用「姓名：正文」。JSON 数组或 messages 数组、逗号 CSV 使用 sender 与 text，支持「发送者」「内容」。只保留发言人和正文，忽略其他字段。</div>
          <label><input type="checkbox" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/>我确认仅处理本人已获授权的数据</label>
          <label className={s.file}><Upload/>{busy?'正在读取':'选择本地文件'}<input disabled={!confirmed||busy} type="file" multiple accept=".txt,.json,.csv" onChange={e=>{void read(Array.from(e.target.files??[]));e.target.value=''}}/></label>
          {error&&<p role="alert" className={s.warn}>{error}</p>}
        </>}
        {modal==='clear'&&<><p>清空后无法在本页恢复原文、规则和编号映射。源文件、下载副本、已转交文本不受影响。此操作无法保证设备上的数据被安全擦除。</p><div className={s.actions}><button onClick={close}>取消</button><button className={s.danger} onClick={()=>reset({rows:[],label:'',volume:0})}>确认清空</button></div></>}
        {modal==='review'&&<>
          {risk.length?<div role="alert" className={s.warn}>第 {risk.slice(0,10).map(r=>r.i+1).join('、')}{risk.length>10?' 等':''} 条疑似仍含敏感内容。请返回添加规则或排除后重试。</div>:<p className={s.good}><Check/>复扫未见明显残留 · 保留 {kept.length} 条，排除 {excluded.size} 条</p>}
          <pre>{output}</pre>
          <p>请逐条核对姓名、地址、链接与上下文。自动识别可能遗漏或误判。导出为明文，不含映射，无法凭编号还原原文。</p>
          <label><input type="checkbox" disabled={!!risk.length} checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>我已核对全文，确认无敏感信息且有权导出或转交</label>
          <div className={s.actions}><button onClick={close}>返回</button><button disabled={!confirmed||!!risk.length} onClick={()=>sendTo('minutes','脱敏对话',output)}>转交文档整理</button><button disabled={!confirmed||!!risk.length} className={s.primary} onClick={download}><Download/>下载 TXT</button></div>
          {done&&<p role="status">已请求下载，请核对本机副本。</p>}
        </>}
      </div>
    </dialog>
  </div>
}
function nameForTab(i:number){return tabs[i]==='全部'?'':tabs[i]}
