import {valid,type Deck} from './decks.ts'

export const maxBytes=32768
export type Survey={kind:'quiz-survey-v1',round:string,deck:Deck}
type Reply={kind:'quiz-reply-v1',round:string,deck:Deck,consent:true,answers:number[]}

function fields(x:unknown,names:string):x is Record<string,unknown>{
 return !!x && typeof x==='object' && !Array.isArray(x) &&
  Object.keys(x).sort().join(' ')===names && names.split(' ').every(k=>Object.hasOwn(x,k))
}

function checkDeck(value:unknown):Deck{
 if(!fields(value,'name questions')||!valid(value as Deck))throw Error('题组格式不正确，请检查题数、选项和文字长度。')
 const deck=value as Deck
 if([deck.name,...deck.questions.flat()].some(s=>/[<>\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/u.test(s)))
  throw Error('题组含尖括号或控制字符，请修改后重试。')
 return {name:deck.name,questions:deck.questions}
}

function parse(text:string){
 if(new TextEncoder().encode(text).length>maxBytes)throw Error('文件超过 32 KB。')
 try{return JSON.parse(text) as unknown}
 catch{throw Error('无法解析，请使用默契问答导出的 JSON 文件。')}
}

export function survey(deck:Deck,round:string):Survey{
 if(!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(round))throw Error('问卷编号无效。')
 return {kind:'quiz-survey-v1',round,deck:checkDeck(deck)}
}

export function readSurvey(text:string){
 const raw=parse(text)
 if(!fields(raw,'deck kind round')||raw.kind!=='quiz-survey-v1'||typeof raw.round!=='string')
  throw Error('请导入原始问卷，不含任何答案。')
 return survey(checkDeck(raw.deck),raw.round)
}

export function reply(source:Survey,answers:unknown,consent:boolean):Reply{
 if(consent!==true)throw Error('缺少 B 的同意，无法交换答卷。')
 if(!Array.isArray(answers)||answers.length!==source.deck.questions.length||
    !Array.from(answers).every(n=>n===0||n===1||n===2))throw Error('答卷题数或选择无效。')
 return {kind:'quiz-reply-v1',round:source.round,deck:source.deck,answers,consent:true}
}

export function readReply(text:string,source:Survey){
 const raw=parse(text)
 if(!fields(raw,'answers consent deck kind round')||raw.kind!=='quiz-reply-v1')
  throw Error('请导入 B 导出的答卷。')
 if(raw.round!==source.round||JSON.stringify(checkDeck(raw.deck))!==JSON.stringify(source.deck))
  throw Error('编号或题组不匹配，请使用同一轮问卷的答卷。')
 return reply(source,raw.answers,raw.consent===true)
}
