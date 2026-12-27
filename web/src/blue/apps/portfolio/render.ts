import { visible, validImage, type Book } from './model'

function escape(s:string){
  return s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;')
}
const line=(s:string,tag='p')=>s.trim()?`<${tag}>${escape(s)}</${tag}>`:''
const style=`
*{box-sizing:border-box}
body{--accent:#166653;--ink:#122e29;--soft:#eef6f1;--line:#d6e2dc;--text:#48605a;background:#fff;color:var(--ink);margin:0 auto;padding:5.5% 6.5%;max-width:1100px;font:15px/1.72 -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif;overflow-wrap:anywhere}
h1,h2,h3,p,figure{margin:0;white-space:pre-line}
header,section,.headline,.signature,.metric{display:flex;align-items:center;justify-content:space-between;gap:12px}
header,.number,footer{font:bold 11px/1.45 Arial,sans-serif;letter-spacing:2px;color:var(--accent)}
.signature{gap:9px}.mark{font:32px/1 Georgia;letter-spacing:0}
.intro{padding:28px 0 31px;border-bottom:1px solid var(--ink)}
h1{font-size:clamp(32px,5.4vw,56px);line-height:1.25;letter-spacing:-.035em}
h1 span{display:inline-block;font-size:.54em;letter-spacing:0;font-weight:500;margin-left:18px}
p,figcaption{color:var(--text)}
.intro p{margin-top:10px}
aside{padding:14px 18px;background:var(--soft);margin-top:19px;border-radius:8px}
article{padding:30px 0 36px;border-bottom:1px solid var(--line)}
.number{margin-bottom:7px}
h2{font-size:clamp(22px,3.6vw,36px);line-height:1.35;letter-spacing:-.025em}
.meta{margin-top:6px;font-size:13px;color:var(--text)}
.metric{flex-shrink:0;max-width:34%;flex-direction:column;gap:3px;text-align:right;align-items:flex-end;color:var(--accent);font-size:13px}
.metric strong{font:600 clamp(30px,5vw,53px)/1.12 Arial,sans-serif;letter-spacing:-.035em}
figure{margin-top:21px}
img{display:block;width:100%;max-height:78vh;object-fit:contain;border-radius:10px}
figcaption{font-size:12px;margin-top:7px;text-align:center}
section{align-items:flex-start;gap:6%;margin-top:22px}
section div{flex:1;min-width:0}
h3{font-size:15px;margin-bottom:6px}
.proof{margin-top:18px;background:var(--soft);padding:14px 18px;border-left:3px solid var(--accent)}
footer{margin-top:25px}
.t1{--accent:#2457de;--ink:#141e35;--soft:#eff4ff;--text:#435573;--line:#c1d1e8}
.t1 article{display:grid;grid-template-columns:1fr 1fr;gap:18px 24px}
.t1 .headline,.t1 .proof{grid-column:1/-1}
.t1 figure,.t1 section,.t1 .proof{margin:0}
.t1 section{flex-direction:column;gap:12px}.t1 section:only-child,.t1 .headline+section{grid-column:1/-1}
.t1 section div{flex:auto}
.t1 img{border-radius:0}
.t2{--accent:#954127;--ink:#39261f;--soft:#f8f0e4;--text:#634f47;--line:#cfbba9;background:#fffcf6;font-family:Georgia,"Songti SC",serif}
.t2 .intro{text-align:center;padding:42px 0}
.t2 img{border-radius:0}
.t2 .metric{padding:12px;background:var(--soft)}
.t2 .metric strong{font-family:Georgia,serif}
@media screen and (max-width:550px){
 body{font-size:14px}
 header,.number,footer{font-size:10px;letter-spacing:1px}
 .intro,article,.t2 .intro{padding:21px 0}
 section,.t1 article{display:block}section div+div,.t1 section,.t1 .proof,.t1 figure{margin-top:15px}
 h1 span{display:block;margin:5px 0 0}
 .headline{display:block}.metric,.t2 .metric{flex-direction:row;align-items:baseline;justify-content:flex-start;text-align:left;max-width:none;margin-top:12px;gap:9px}
 .metric strong{font-size:26px}
}
@page{size:A4;margin:14mm}
@media print{
 body{padding:0;font-size:10pt;print-color-adjust:exact;-webkit-print-color-adjust:exact}
 h1{font-size:28pt}h2{font-size:18pt}h3{font-size:11pt}
 .intro,.t2 .intro,article{padding:14px 0}
 article+article{break-before:page}
 figure,.headline,.proof,h3{break-inside:avoid}
 .headline,h3{break-after:avoid}
 img{max-height:85mm}section{display:block}section div+div{margin-top:10px}
 .t1 article{display:block}.t1 figure,.t1 section,.t1 .proof{margin-top:12px}
}`
export function render(b:Book){
  const list=visible(b)
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><title>${escape(b.name)} 作品集</title><style>${style}</style></head><body class="t${b.theme}">
  <header><div class="signature"><span class="mark">✳</span> PORTFOLIO</div>SELECTED WORKS / ${String(list.length).padStart(2,'0')}</header>
  <div class="intro"><h1>${escape(b.name)}${line(b.position,'span')}</h1>${line(b.bio)}${b.showContact?line(b.contact):''}
  ${b.target.trim()||b.pitch.trim()?`<aside>${line(b.target,'b')}${line(b.pitch)}</aside>`:''}</div>
  ${list.map((p,i)=>`<article>
  <div class="headline"><div><div class="number">PROJECT / ${String(i+1).padStart(2,'0')}${p.sample?' · 虚构示例':''}</div>
  ${line(p.title,'h2')}<div class="meta">${escape([p.role,p.period].filter(Boolean).join('　 /　 '))}</div></div>
  <div class="metric">${line(p.metric,'strong')}${line(p.result,'span')}</div></div>
  ${p.showImage&&validImage(p.image)?`<figure><img src="${escape(p.image)}" alt="${escape(p.caption)}">${line(p.caption,'figcaption')}</figure>`:''}
  <section>${p.challenge.trim()?`<div><h3>项目挑战</h3>${line(p.challenge)}</div>`:''}${p.work.trim()?`<div><h3>我的贡献</h3>${line(p.work)}</div>`:''}</section>
  ${p.proof.trim()?`<div class="proof"><h3>验证依据</h3>${line(p.proof)}</div>`:''}</article>`).join('')}
  <footer>END OF PORTFOLIO</footer></body></html>`
}
