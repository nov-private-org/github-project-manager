const labels=['首年经营利润','首年月均经营利润','首年月均收入','首年月均总成本','一次性启动支出','满产月利润','断崖后满产月利润','断崖资金缺口','36 个月净现值']
const suffix='。未计税与终值，需核实创始人工时及可分配收入。'
const amount=/^-?(?:0|[1-9]\d{0,2}(?:,\d{3})*)(?:\.\d{1,2})?$/

export function valuationSummary(source:{from:string,title:string,text:string}){
  if(source.from!=='valuation'||source.title!=='创业项目模拟'||typeof source.text!=='string'||source.text.length>600)return null
  const lines=source.text.split('\n')
  if(lines.length!==10||lines[0]!=='创业项目模拟（人民币，税前）')return null
  const values:number[]=[]
  for(const [i,label] of labels.entries()){
    const line=lines[i+1],prefix=label+'：',end=' 元'+(i===8?suffix:'')
    if(!line.startsWith(prefix)||!line.endsWith(end))return null
    const raw=line.slice(prefix.length,-end.length)
    if(!amount.test(raw))return null
    const value=Number(raw.replaceAll(',',''))
    if(Math.abs(value)>1e11||value.toLocaleString('zh-CN',{maximumFractionDigits:2})!==raw)return null
    values.push(value)
  }
  const [annual,monthly,revenue,cost,startup,limit,after,gap,npv]=values
  if(Math.min(revenue,cost,startup,gap)<0||startup>1e9||revenue>1e9||cost>3e9)return null
  // 上游各字段独立舍入到分，按分核对跨字段关系。
  const cents=(n:number)=>Math.round(n*100)
  if(Math.abs(cents(annual)-12*cents(monthly))>6||
    Math.abs(cents(revenue)-cents(cost)-cents(monthly))>1)return null
  return {annual,monthly,revenue,cost,startup,limit,after,gap,npv}
}
