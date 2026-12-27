import type { Card } from './card'

export const example = '北辰｜谢谢你在方向未明时，陪我们理清了第一步。\n青禾｜感谢你把每一次反馈都变成了具体的改进。\n远帆｜谢谢你在最后冲刺时，守住了每一个细节。'

export function parseList(value:string){
 const lines=value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean)
 const people:{alias:string,thanks:string}[]=[]
 if(lines.length>20)return {people,error:'最多 20 人，请分成两次制作。'}
 for(const [i,line] of lines.entries()){
   const fields=line.split(/[|｜\t]/).map(s=>s.trim())
   const [alias,thanks]=fields
   if(fields.length!==2||!alias||!thanks||alias.length>12||thanks.length>80){
     return {people:[],error:`第 ${i+1} 条需要别名和感谢语，以 ｜ 分隔，分别最多 12 和 80 字。`}
   }
   people.push({alias,thanks})
 }
 return {people,error:''}
}

export function gift(person:{alias:string,thanks:string},title:string,milestone:string,author:string):Card{
 return {
   year:String(new Date().getFullYear()),title,summary:'致 '+person.alias,
   events:milestone.trim()?[milestone]:[],wish:person.thanks,author,
   theme:3,photo:'',zoom:1,x:50,y:50
 }
}

export const numberOf=(i:number)=>String(i+1).padStart(2,'0')
export const filename=(i:number)=>'致谢-'+numberOf(i)+'.png'
