export type Publication={label:string;text:string};
export type Evidence={scope:string;platform:string;media:string[];generated:boolean;ai:boolean;posts?:Publication[]};

export function published(storage:Storage,scope:string){
  const rows:Publication[]=[];
  for(let i=0;i<storage.length;i++){
    const key=storage.key(i);
    if(!key||key===scope||!/^gpm:draft:[^:]+:[^:]+:[^:]+:desk:/.test(key))continue;
    try{
      const item=JSON.parse(storage.getItem(key)||'null');
      if(item?.stage==='已发布'&&typeof item.text==='string'&&item.text.trim())
        rows.push({label:key.split(':').slice(3,5).join(' · '),text:item.text});
    }catch(error){if(!(error instanceof SyntaxError))throw error}
  }
  return rows;
}

const clean=(text:string)=>text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
const grams=(text:string)=>new Set(Array.from({length:Math.max(0,text.length-4)},(_,i)=>text.slice(i,i+5)));
export function duplicates(text:string,rows:Publication[]){
  const value=clean(text);
  if(!value)return [];
  const a=grams(value);
  return rows.filter(row=>{
    const other=clean(row.text);
    if(value===other)return true;
    if(Math.min(value.length,other.length)<20)return false;
    const b=grams(other);
    let common=0;
    for(const word of a)if(b.has(word))common++;
    return 2*common/(a.size+b.size)>=0.7;
  });
}
