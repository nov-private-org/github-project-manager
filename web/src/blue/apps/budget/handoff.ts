import type {Plan} from './engine.ts'

export function sensitive(value:string){
  return /(?:密码|密钥|令牌|口令|password|api[_ -]?key|token|secret)\s*[:=：]|-----BEGIN [^\n]*PRIVATE KEY|\bbearer\s+\S+|(?:sk-|ghp_|github_pat_)[\w-]{8,}|[\w.+-]+@[\w.-]+\.[a-z]{2,}|(?:^|\D)1[3-9]\d{9}(?!\d)|(?:^|\D)\d{17}[0-9x](?!\d)/i.test(value.normalize('NFKC'))
}

export function draftTitle(text:string){
  const instruction=text.match(/^指令：(.+)$/m)?.[1]?.trim().replace(/^请完成以下任务并记录实施步骤：/,'')
  if(!instruction || !['项目','交付物','验收'].every(k=>text.split('\n').some(line=>line.startsWith(k+'：')&&line.slice(k.length+1).trim()))) return ''
  return Array.from(instruction.trim()).slice(0,80).join('').slice(0,80).replace(/[\uD800-\uDBFF]$/,'').trim()
}

export function privateField(p:Plan){
  if(sensitive(p.title))return '任务名'
  if(p.pools.some(a=>sensitive(a.name)||sensitive(a.unit)))return '额度池名称或单位'
  if(p.logs.some(e=>sensitive(e.id)))return '请求 ID'
  return ''
}
