export type Question = [string,string,string,string]
export type Deck = {name:string, questions:Question[]}
export const samples:Deck[]=[
 {name:'初次心动',questions:[
 ['第一次见面，你更想去哪儿？','安静的咖啡馆','热闹的街头市集','什么样的地方，会让你更容易放松下来？'],
 ['约会前，你喜欢怎么安排？','提前定好行程','见面后随心逛','哪件事你希望提前确认？'],
 ['聊天时，你更想先聊什么？','最近的小爱好','未来的生活想象','最近有什么事让你忘了看时间？'],
 ['遇到短暂的冷场，你会怎么做？','主动找个话题','享受片刻安静','安静的时候，怎样让你知道我还在听？'],
 ['哪种小细节更让你心动？','记得我随口说过的话','主动分享自己的日常','最近一次被人惦记是怎样的体验？'],
 ['约会很开心，你倾向于怎么收尾？','当面约好下一次','回家后再发消息','你通常怎么表达想再见一面？']]},
 {name:'日常小事',questions:[
 ['难得的空闲周末，你更想？','窝在家里休息','出去探索新地方','理想的周六早晨会怎么过？'],
 ['一起吃晚饭，你倾向于？','做一道拿手菜','尝试一家新店','有哪道菜让你想起家？'],
 ['忙碌的工作日，你更喜欢？','随手分享见闻','晚点集中聊聊','什么时候收到消息最轻松？'],
 ['一起旅行，你更偏爱？','尽量多去几个景点','在一个地方慢慢逛','上一次旅行最怀念什么？'],
 ['庆祝特别的日子，你喜欢？','意外的小惊喜','一起挑选礼物','有什么不用花钱的庆祝方式？'],
 ['家务怎么分更顺手？','固定各自负责的事','看当天谁有空','最想和对方交换哪件家务？']]},
 {name:'深夜谈心',questions:[
 ['心情不好时，你更需要？','有人听我讲','给我独处时间','怎么知道你已经准备好聊聊？'],
 ['出现分歧时，你更愿意？','尽快说清楚','先缓缓再聊','暂停后怎么约好下次交谈？'],
 ['遇到难题，你希望对方先？','和我一起想办法','表达理解和支持','有哪些话听起来会让你更安心？'],
 ['表达在意，你更习惯？','直接说出来','默默做些小事','哪次关心让你印象很深？'],
 ['聊到未来，你更期待？','有明确的共同目标','为变化预留空间','有什么小目标可以一起尝试？'],
 ['想念一个人，你更喜欢？','打个电话听听声音','写下想说的话','什么样的联系频率让你舒服？']]}
]
export const key='bol:quiz:decks'
export const limits=[60,32,32,80]
export function valid(d:Deck){
 return !!d && typeof d.name==='string' && !!d.name.trim() && d.name.length<=18 &&
 Array.isArray(d.questions) && d.questions.length>=1 && d.questions.length<=20 &&
 d.questions.every(q=>Array.isArray(q)&&q.length===4&&q.every((s,i)=>typeof s==='string'&&!!s.trim()&&s.length<=limits[i])&&q[1].trim()!==q[2].trim())
}
export function load(){
 try{
  const raw=localStorage.getItem(key)
  if(raw===null)return {list:samples,saved:false,error:''}
  const list:Deck[]=JSON.parse(raw)
  if(Array.isArray(list)&&list.length<=30&&list.every(valid))return {list,saved:true,error:''}
 }catch{/* Storage can be disabled. */}
 return {list:samples,saved:false,error:'无法读取本机题组，暂用示例。可在题组管理中清除本机记录。'}
}
