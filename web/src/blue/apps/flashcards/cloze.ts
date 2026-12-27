import {pair, type Item} from './model.ts'

type Word = {at:number; text:string; weight:number}
export type Sentence = {line:number; start:number; text:string; words:Word[]}
const skip = new Set('是否 接着 提到 提交 同步 作为 聊聊 做好 先从 具体 花了 一遍 他在 又在 自己 的话 一起 记下来 那里 哪里 结束 由于 应该 主要 包括 这个 那么 出现 这些 其中 大家 今天 我们 你们 他们 怎样 怎么 这个 那个 可以 通过 一个 一次 最近 其中 已经 如果 为什么 哪个 于是 进行 需要 就是 一些 最后 然后 比如 上周 什么 这些 还有 以及 对方 因为 所以 时候 这里 以下 行动 决定 争议 其他 待办 确认 负责'.split(' '))
const units = /(?:\d{4}年)?\d{1,2}月\d{1,2}[日号]|[-+−]?\d+(?:,\d{3})*(?:\.\d+)?\s*(?:个百分点|°C|[%％℃°]|万元|亿元|美元|人民币|小时|分钟|毫秒|千米|公里|千克|公斤|毫升|厘米|毫米|平方米|个月|[米克吨升秒元万亿年天周日月人次倍]|(?:k?m|m?s|mg|kg|g|ml|GB|MB|Hz)\b)/gi
function candidates(text:string, segmenter:Intl.Segmenter){
  const words:Word[]=[]
  function add(at:number,value:string,weight:number){
    if(value.length<2 || value.length>40 || text.length-value.length<4 || skip.has(value))return
    if(text.indexOf(value)!==text.lastIndexOf(value))return
    words.push({at,text:value,weight})
  }
  const spans=Array.from(text.matchAll(units))
  for(const m of spans)add(m.index!,m[0],16)
  for(const m of text.matchAll(/[《“「](.{2,25}?)[》”」]|[A-Z][A-Za-z0-9-]{1,24}|[\u4e00-\u9fff]{2,6}(?:大学|研究院|实验室|定律|效应)/g)){
    add(m.index!+(m[1]?1:0),m[1]||m[0],10)
  }
  const chunks=/用户访谈|语音识别|人工智能|机器学习|深度学习|光合作用|细胞呼吸|牛顿第[一二三]定律|转化率|校对|回听|原话|访谈|录音|复述|灰度名单/g
  for(const m of text.matchAll(chunks))add(m.index!,m[0],6+m[0].length)
  for(const w of segmenter.segment(text)){
    if(!w.isWordLike || spans.some(m=>w.index>=m.index! && w.index<m.index!+m[0].length))continue
    if(/[：:]/.test(text[w.index+w.segment.length]||''))continue
    add(w.index,w.segment,/^\d+$/.test(w.segment)?5:Math.min(w.segment.length,6)+Number(/[。，！？；]/.test(text[w.index+w.segment.length]||'')))
  }
  return [...new Map(words.reverse().map(w=>[w.at+':'+w.text,w])).values()].reverse()
}
export function analyze(source:string){
  const result:Sentence[]=[]
  const freq=new Map<string,number>()
  const segmenter=new Intl.Segmenter('zh-CN',{granularity:'word'})
  source.split('\n').forEach((raw,n)=>{
    let start=0
    for(const part of raw.split(/(?<=[。！？!?；;])|(?<=\.)(?=\s)/)){
      const text=part.trim()
      if(text.length>=6 && text.length<=500 && !text.includes('-->')){
        const words=candidates(text,segmenter)
        if(words.length){
          for(const w of words)freq.set(w.text,(freq.get(w.text)||0)+1)
          result.push({line:n+1,start:start+part.indexOf(text),text,words})
        }
      }
      start+=part.length
    }
  })
  for(const row of result){
    const score=(w:Word)=>w.weight+Math.min(5,freq.get(w.text)||0)
    row.words.sort((a,b)=>score(b)-score(a)||a.at-b.at)
  }
  return result
}
export function blank(row:Sentence,index:number):Item{
  const w=row.words[index]
  const q=row.text.slice(0,w.at)+'____'+row.text.slice(w.at+w.text.length)
  return {line:row.line,blank:{column:row.start+w.at,length:w.text.length},
    card:pair(q,w.text),quiz:pair(q,w.text),interval:0,due:0,attempts:0,misses:0,wrong:''}
}
