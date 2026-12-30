import {storageKey as mediaKey,readGarden} from '../apps/media21/model.ts';
import {accountKey,readLedger} from './opportunity.ts';

export const keys:Record<string,string>={
 [mediaKey]:'21 自媒体孵化',
 [accountKey]:'首款与月账',
 'bol:library:stars':'收藏','bol:trials:v1':'试单记录','bol:jobs:v1':'岗位雷达','bol:resume:v1':'简历工坊',
 'bol:campaign:saved':'推广归因','bol:campaign:noDemo':'推广设置','bol:transcript:empty':'声声探设置',
 'bol:vote:v1':'选品投票','bol:prompt:document':'随行提词','bol:flashcards:v1':'知识闪卡','bol:minutes:draft-v1':'文档整理',
 'bol:budget:v1':'任务预算','bol:greeting:draft':'时光贺卡','bol:inbox:v1':'灵感收件箱','bol:breakeven:v1':'副业盈亏',
 'bol:quiz:decks':'默契问答','bol:valuation:projects:v1':'项目估值','bol:choice:book1':'选择账本',
 'bol:portfolio:draft-v1':'作品工坊','bol:live:v1':'直播复盘',
};
type Store=Pick<Storage,'getItem'|'setItem'|'removeItem'>;
export type Row={key:string;value:string};
export function entries(store:Store):Row[]{
 return Object.keys(keys).map(key=>({key,value:store.getItem(key)})).filter((r):r is Row=>r.value!==null);
}
export function archive(rows:Row[]){
 return JSON.stringify({format:'blue-gpm-transfer-v1',entries:rows});
}
export function parseArchive(raw:string):Row[]{
 const data=JSON.parse(raw);
 if(data?.format!=='blue-gpm-transfer-v1'||!Array.isArray(data.entries)||!data.entries.length||data.entries.length>Object.keys(keys).length)throw Error('请选择蓝海工作台导出的迁移文件。');
 const unique=new Set<string>();
 return data.entries.map((r:Row)=>{
   if(typeof r?.key!=='string'||!Object.hasOwn(keys,r.key)||typeof r.value!=='string'||unique.has(r.key))throw Error('文件含未知或重复的数据项，已取消。');
   unique.add(r.key);
   if(r.key===mediaKey)readGarden(r.value);
   if(r.key===accountKey)readLedger(r.value);
   const parsed=JSON.parse(r.value);
   if(['bol:campaign:noDemo','bol:transcript:empty'].includes(r.key)?parsed!==1:(!parsed||typeof parsed!=='object'))throw Error('记录格式不符，未导入。');
   return {key:r.key,value:r.value};
 });
}
export function restore(store:Store,rows:Row[]){
 const valid=parseArchive(archive(rows));
 const written:Row[]=[];
 try{
   for(const row of valid){
     if(store.getItem(row.key)!==null)continue;
     store.setItem(row.key,row.value);
     written.push(row);
   }
 }catch{
   for(const row of written)if(store.getItem(row.key)===row.value)store.removeItem(row.key);
   throw Error('浏览器空间不足或禁止写入，已回退本次导入。');
 }
 return written.length;
}
