import {validTrial,type Trial} from './trial.ts'
export type Mode = 'card' | 'quiz'
export type Pair = { q: string; a: string; checks: number; edits: number; ms: number; correction?:number; days: string[] }
export type Item = {
  line: number; blank?: {column:number;length:number}; card: Pair; quiz: Pair; interval: number; due: number
  attempts: number; misses: number; wrong: string
}
export type Deck = { trial?:Trial; id: string; title: string; source: string; items: Item[]; sample: boolean }
// Columns distinguish multiple blanks on one original line. Plain term cards keep their line IDs.
export const itemKey = (i:Item) => i.blank ? -(i.line*100001+i.blank.column) : i.line
export const key = 'bol:flashcards:v1'
export const day = 86400000
export const labels = ['忘记了', '有点难', '记得', '很轻松']
export const pair = (q: string, a: string): Pair => ({ q, a, checks: 0, edits: 0, ms: 0, days: [] })
export function extract(source: string): Item[] {
  const items: Item[] = []
  const seen = new Set<string>()
  source.split(/\r?\n/).forEach((raw, index) => {
    const line = raw.trim()
      .replace(/^([-*•]|\d+[.)、])\s*/, '')
      .replace(/^\[?(?:\d{1,2}:){1,2}\d{2}(?:[.,]\d+)?\]?\s+/, '')
    const match = line.match(/^(.{1,80}?)(?:：|:(?!\/\/)|\t)(.+)$/)
      ?? line.match(/^(.{1,80}?)(?:是指|指的是|指代|是|为)(.+)$/)
    if (!match || /^\d+$/.test(match[1]) || /^https?:/i.test(line)) return
    const term = match[1].trim()
    const meaning = match[2].trim()
    const id = JSON.stringify([term,meaning])
    if (!term || !meaning || seen.has(id)) return
    seen.add(id)
    items.push({
      line: index+1, card: pair(term, meaning), quiz: pair(meaning, term),
      due: 0, interval: 0, attempts: 0, misses: 0, wrong: ''
    })
  })
  return items
}
export function create(title: string, source: string, sample = false): Deck {
  return { id: crypto.randomUUID(), title, sample, source, items: extract(source) }
}
export function samples() {
  return [
    create('认知心理学', `第 03 讲 · 记忆与学习
间隔效应：将学习分散到多个时间段，通常比分量相同的集中学习更利于长期记忆。
提取练习：通过主动回忆已学内容来巩固记忆。
工作记忆：在完成当前任务时，暂时保持并加工信息的系统。
组块：将若干信息整合为一个有意义的单位。
系列位置效应：回忆一组材料时，开头与结尾的内容往往比中间部分更容易被记住。
编码特异性：提取线索与编码时的情境越匹配，回忆通常越容易。
前摄干扰：先前学习的内容妨碍对新信息的学习或回忆。
倒摄干扰：后来学习的内容干扰对旧信息的回忆。`, true),
    create('微观经济学', `机会成本：做出选择时放弃的最佳替代方案的价值。
边际成本：增加一单位产量所带来的额外成本。
沉没成本：已经发生且无法收回的成本。
均衡价格：需求量与供给量相等时的价格。`,true),
    create('细胞生物学', `核糖体：合成蛋白质的场所。
高尔基体：参与蛋白质的加工、分选与运输的细胞器。
溶酶体：含多种水解酶，能分解细胞内物质的细胞器。
细胞膜：主要由脂质和蛋白质构成，控制物质进出细胞的边界。
细胞骨架：支撑细胞形态并参与细胞运动的蛋白质纤维网络。`,true)
  ]
}
export function intervals(i: Item) {
  return [600000, Math.max(day, i.interval*1.2), Math.max(day*3, i.interval*2), Math.max(day*7, i.interval*3)].map(n => Math.min(365*day, Math.round(n)))
}
export function used(p: Pair, now: Date): Pair {
  const date = [now.getFullYear(), now.getMonth()+1, now.getDate()].join('-')
  return p.days.includes(date) ? p : { ...p, days: [...p.days, date] }
}
export function grade(i: Item, n: number, now = new Date()): Item {
  const interval = intervals(i)[n]
  return {...i, card: used(i.card, now), interval, due: now.getTime()+interval}
}
export const normalize = (s: string) => s.normalize('NFKC').trim().toLowerCase()
export function submit(i: Item, answer: string, now = new Date()): Item {
  if (!answer.trim()) throw Error('请先作答')
  const correct = normalize(answer) === normalize(i.quiz.a)
  return {...i, quiz: used(i.quiz, now), attempts: i.attempts+1, misses: i.misses+Number(!correct), wrong: correct ? '' : answer}
}
export function stats(decks: Deck[], mode: Mode) {
  const pairs = decks.flatMap(d=>d.items.map(i=>i[mode]))
  const days = decks.map(d=>new Set(d.items.flatMap(i=>i[mode].days)).size)
  return {
    checks: pairs.reduce((s,p)=>s+p.checks,0), edits: pairs.reduce((s,p)=>s+p.edits,0),
    ms: pairs.reduce((s,p)=>s+p.ms,0), started: days.filter(n=>n>0).length,
    returned: days.filter(n=>n>1).length, days: Math.max(0,...days)
  }
}
export function tsv(d: Deck) {
  const safe = (s:string) => s.replace(/[\r\n\t]+/g,' ').replace(/"/g,'""')
  return '#separator:tab\n#html:false\n'+d.items.map(i=>[i.card.q,i.card.a+' （'+d.title+' · 第 '+i.line+' 行）'].map(s=>'"'+safe(s)+'"').join('\t')).join('\n')
}
const str = (s: unknown): s is string => typeof s === 'string' && !!s.trim()
const count = (n: number) => Number.isSafeInteger(n) && n>=0
const validPair = (p:Pair) => p && str(p.a) && str(p.q) && [p.checks,p.edits,p.ms].every(count) && (p.correction===undefined || (count(p.correction)&&p.correction<=p.ms)) && Array.isArray(p.days) && p.days.every(str)
export function read(raw: string): Deck[] {
  const data = JSON.parse(raw)
  if (data?.version!==1 || !Array.isArray(data.decks) || !data.decks.every((d:Deck)=>{
    if (!d || !str(d.title) || !str(d.id) || !str(d.source) || typeof d.sample!=='boolean' || !Array.isArray(d.items) || !d.items.length) return false
    if(d.trial!==undefined && !validTrial(d.trial,d.items.length))return false
    const lines = d.source.split('\n')
    return new Set(d.items.map(itemKey)).size===d.items.length && d.items.every((i:Item)=>i && count(i.line) && str(lines[i.line-1])
      && (i.blank===undefined || (i.blank && count(i.blank.column) && count(i.blank.length) && i.blank.length>0 && i.blank.column+i.blank.length<=lines[i.line-1].length && i.blank.column<100001))
      && validPair(i.card) && validPair(i.quiz)
      && [i.interval,i.due,i.attempts,i.misses].every(count) && i.due<8e15 && i.misses<=i.attempts && typeof i.wrong==='string' && (!i.wrong || i.misses>0))
  }) || new Set(data.decks.map((d:Deck)=>d.id)).size!==data.decks.length) throw Error('无效备份')
  return data.decks
}
export const backup = (decks:Deck[])=>JSON.stringify({version:1,decks})
