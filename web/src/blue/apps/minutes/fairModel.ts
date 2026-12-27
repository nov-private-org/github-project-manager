export const demo=`品类：保温杯 / Vacuum flask
Specification: 500 mL · 304 stainless steel · Ø 70 mm
Quantity: 1,200 pcs
目标预算：USD 3.80 / pc（买方目标，未确认）
Requested delivery: 2027-03-15, subject to review
缺失项：Logo artwork / 包装尺寸
Owner: 采购组 / Sourcing team
下一步：核对样品颜色，再确认印刷文件`

export const fields=[
 ['品类','Product category',/^(品类|产品|商品|product(?: category)?|category|item)$/i],
 ['规格','Specifications',/^(规格|型号|参数|specs?|specifications?|model)$/i],
 ['数量与单位','Quantity & unit',/^(数量(?:与?单位)?|采购量|qty|quantity(?: & unit)?|volume)$/i],
 ['期望交期','Requested delivery',/^(交期|期望交期|交货期|交货日期|lead time|(?:requested )?delivery(?: date)?)$/i],
 ['目标预算（可选）','Target budget (optional)',/^(目标预算|预算|目标价|budget|target (?:price|budget))$/i],
 ['缺失项','Open questions',/^(缺失项|待补充|待确认|missing(?: items)?|open questions?|pending)$/i],
 ['负责人','Responsible team',/^(负责人|负责团队|责任人|owner|assigned to|responsible team)$/i],
 ['下一步','Next step',/^(下一步|跟进|行动|next steps?|follow[- ]?up|action)$/i]
] as const
export type Entry={line:number,text:string}
export const contact=(s:string)=>/@|https?:\/\/|微信|电话|手机|邮箱|联系人|whatsapp|wechat|e-?mail|phone|\b(?:tel|fax)\b|(?:\+?\d[ ().-]*){9,}/i.test(s.replace(/\b\d{4}-\d{2}-\d{2}\b/g,''))
const stripNote=(s:string)=>s.replace(/^人工补录 · /,'')
export function entry(lines:string[],line:number,index:number):Entry{
 const raw=lines[line-1]?.trim()||''
 const pair=stripNote(raw).match(/^([^:：]{1,40})[:：]\s*(.*)$/)
 return {line,text:pair&&fields[index][2].test(pair[1].trim())?pair[2].trim():raw}
}
export function extractInquiry(lines:string[]){
 return fields.map(([, ,pattern],index)=>{
  const matches=lines.map((line,i)=>pattern.test(stripNote(line).split(/[:：]/,1)[0].trim())&&/[:：]/.test(line)?i+1:0).filter(Boolean)
  return entry(lines,matches.length===1?matches[0]:0,index)
 })
}
export function validEntry(lines:string[],row:Entry,i:number){
 if(!row.line)return !row.text
 return !!row.text&&row.text===entry(lines,row.line,i).text
}
export function confirmation(rows:Entry[],sample:boolean,lines:string[]){
 const missing=fields.filter((_,i)=>i!==4&&i!==5&&!rows[i].text)
 const pending='待确认 / To confirm'
 return [
  ...(sample?['【虚构示例 / FICTIONAL SAMPLE】']:[]),
  '展会询盘确认单 / Trade show inquiry review',
  '仅供核对，非报价、订单或交付承诺。所有条款待双方确认。',
  'For review only. No quotation, order or delivery commitment. All terms remain subject to confirmation.',
  '原语言摘录 / Original wording, untranslated','',
  ...fields.map(([zh,en],i)=>zh+' / '+en+'\n'+(rows[i].text?rows[i].text+(lines[rows[i].line-1]?.startsWith('人工补录 · ')?' 〔人工补录 / Manual L':' 〔原文 / Source L')+rows[i].line+'〕':pending)+'\n'),
  '待补字段 / Missing fields',
  missing.map(([zh,en])=>zh+' / '+en).join(' · ')||'无空白必填字段 / No required fields left blank'
 ].join('\n')
}
