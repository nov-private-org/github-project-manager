import {useState,useEffect,useRef,type ReactNode} from 'react'
import {ArrowDown,ArrowUp,Plus,X,Check} from '../../icons'
import {type Poll,type Receipt,type RecordItem,uid,now,sign,intents} from './model'
export function Modal({title,close,children}:{title:string;close:()=>void;children:ReactNode}){
 const ref=useRef<HTMLDialogElement>(null)
 useEffect(()=>{const d=ref.current!; d.showModal();return ()=>d.close()},[])
 return <dialog ref={ref} aria-label={title} onCancel={e=>{e.preventDefault();close()}}><header><h2>{title}</h2><button aria-label="关闭" onClick={close}><X/></button></header>{children}</dialog>
}
const templates=[
 {name:'技术面试复盘训练营',title:'技术面试复盘训练营，你更喜欢哪种交付形式？',options:['一对一模拟面试与复盘','小班直播拆题与答疑','录播课配作业批改','社群打卡与同伴互评']},
 {name:'直播选品',title:'下一场直播，你最想看哪款产品实测？',options:['便携咖啡杯','桌面补光灯','无线领夹麦克风','折叠手机支架']}
]
export function Create({save}:{save:(p:Poll)=>void}){
 const [title,setTitle]=useState('')
 const [opts,set]=useState(['',''])
 const names=opts.map(s=>s.trim())
 const duplicate=names.some((s,i)=>s&&names.indexOf(s)!==i)
 return <form onSubmit={e=>{e.preventDefault();save({title:title.trim(),options:names,id:uid(),answers:[],records:[]})}}>
 <h3>空白模板 · 点击直接创建</h3>
 <p>只带问题与选项，反馈和成交均从零开始。</p>
 {templates.map(t=><button className="v-template" key={t.name} type="button" disabled={!!title||opts.some(Boolean)}
 onClick={()=>save({id:uid(),title:t.title,options:[...t.options],answers:[],records:[]})}>
 <Plus/>{t.name}</button>)}
 <h3>自定义投票</h3>
 <label>投票问题<input required maxLength={80} placeholder="例如，下一款通勤包怎么选？" value={title} onChange={e=>setTitle(e.target.value)}/></label>
 <h3>候选产品 · {opts.length} / 8</h3>
 {opts.map((v,i)=><div className="v-line" key={i}>{i+1}<input aria-label={'选项'+(i+1)} placeholder="产品或方案名称" maxLength={40} required value={v} onChange={e=>set(opts.map((s,j)=>j===i?e.target.value:s))}/>{opts.length>2&&<button type="button" aria-label={'移除选项'+(i+1)} onClick={()=>set(opts.filter((_,j)=>j!==i))}><X/></button>}</div>)}
 {duplicate&&<p role="alert">请使用不同的产品名称</p>}
 {opts.length<8&&<button className="v-link" type="button" onClick={()=>set([...opts,''])}><Plus/>添加选项</button>}
 <p>每份反馈包含完整排序、首选预算、购买意向和选填建议。创建后固定题目与选项。</p>
 <button className="v-primary" disabled={!title.trim()||duplicate||names.includes('')}>创建投票</button></form>
}
export function Fill({p,save}:{p:Poll;save:(r:Receipt)=>boolean}){
 const [rank,set]=useState(p.options.map((_,i)=>i))
 const [err,error]=useState('')
 const [busy,working]=useState(false)
 const [done,finish]=useState('')
 if(done)return <section><h2><Check/> 已收到你的反馈</h2><p>请保留编号，方便后续关联购买。</p><code>{done}</code><p>请先点「下一位填写」清空本页，再交给下一位。</p><button className="v-primary" onClick={()=>{set(p.options.map((_,i)=>i));finish('')}}>下一位填写</button></section>
 return <form autoComplete="off" onSubmit={async e=>{
 e.preventDefault()
 const f=new FormData(e.currentTarget)
 working(true)
 try{
 const a={poll:p.id,id:uid(),at:now(),rank,price:Number(f.get('price')),intent:Number(f.get('intent')),note:String(f.get('note'))}
 if(save({...a,signature:await sign(a)}))finish(a.id)
 else error('')
 }catch{error('无法生成编号，请使用新版 Chrome。')}finally{working(false)}
 }}>
 <h2>{p.title}</h2><p>最喜欢的排第一。请按首选填写实际可负担的最高预算，意向不代表付款。</p>
 {rank.map((n,i)=><div className="v-line" key={n}><b>{i+1}</b><strong>{p.options[n]}</strong>{[-1,1].map(d=><button key={d} aria-label={(d===1?'下移':'上移')+p.options[n]} type="button" disabled={rank[i+d]===undefined} onClick={()=>{const r=rank.slice();r.splice(i,1);r.splice(i+d,0,n);set(r)}}>{d===1?<ArrowDown/>:<ArrowUp/>}</button>)}</div>)}
 <label>最高愿付金额（元）<input name="price" type="number" required step=".01" min="0" max="99999999" placeholder="不愿支付可填 0"/></label>
 <label>购买意向<select required name="intent" defaultValue=""><option value="">请选择</option>{intents.map((s,i)=><option key={i} value={i}>{s}</option>)}</select></label>
 <label>改进建议（选填）<textarea maxLength={500} name="note" placeholder="请勿填写个人信息"/></label>
 <p>提交即同意将回答、时间与随机编号保存在发起人本机。</p>{err&&<p role="alert">{err}</p>}
 <button disabled={busy} className="v-primary">提交反馈</button></form>
}
export function RecordForm({p,initial,save}:{p:Poll;initial?:Receipt;save:(r:RecordItem)=>void}){
 const [kind,change]=useState<RecordItem['kind']>('改品')
 const [item,choose]=useState(initial?.rank[0]??0)
 const [ref,link]=useState(initial?.id??'')
 const [note,write]=useState('')
 const a=p.answers.find(a=>a.id===ref)
 return <form onSubmit={e=>{
 e.preventDefault()
 const f=new FormData(e.currentTarget)
 save({id:uid(),at:now(),kind,item,ref,amount:Number(f.get('amount')),note:note.trim()})
 }}>
 <div className="v-line">{(['改品','购买','商单'] as const).map(k=><button type="button" key={k} aria-pressed={kind===k} onClick={()=>change(k)}>{k}</button>)}</div>
 <label>关联反馈<select value={ref} onChange={e=>{link(e.target.value);const b=p.answers.find(a=>a.id===e.target.value);if(b)choose(b.rank[0])}}><option value="">无关联</option>{p.answers.map(a=><option key={a.id} value={a.id}>{a.id.slice(0,8)} · {p.options[a.rank[0]]} · {a.note.slice(0,16)}</option>)}</select></label>
 {a&&<p>{a.note||'无文字建议'} · {intents[a.intent]} · ¥{a.price}</p>}
 <label>实际产品<select value={item} onChange={e=>choose(Number(e.target.value))}>{p.options.map((s,i)=><option key={i} value={i}>{s}</option>)}</select></label>
 {kind!=='改品'&&<label>本笔实收（元）<input name="amount" type="number" min="0.01" max="99999999" step=".01" required/></label>}
 <label>{kind==='改品'?'采纳了什么，做了哪些调整？':'成交说明或核对依据'}<textarea required maxLength={500} value={note} onChange={e=>write(e.target.value)} placeholder="不要填写客户身份、联系方式或订单号"/></label>
 <p>{kind==='改品'?'将记录调整时间和关联建议。':'每笔已收款交易记录一次，请先核实，避免重复。'}仅保存到本机。</p>
 <button disabled={!note.trim()} className="v-primary">保存记录</button></form>
}
