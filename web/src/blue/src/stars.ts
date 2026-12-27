const key='bol:library:stars';
export function readStars():string[]{
 try {const list:unknown=JSON.parse(localStorage.getItem(key)||'[]');return Array.isArray(list)?list.filter(x=>typeof x==='string'):[];}catch{return [];}
}
export function toggleStar(list:string[],s:string){
 const next=list.includes(s)?list.filter(x=>x!==s):[...list,s];
 try{localStorage.setItem(key,JSON.stringify(next))}catch{ /* session only */ }
 return next
}
