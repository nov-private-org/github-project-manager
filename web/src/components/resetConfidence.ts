type Signal = {url:string; at:number; checked?:number};
type Author = {checked:number; rows:{url:string; title:string}[]};

// Assess the announcement only. An account's eligibility requires a separate receipt.
export function resetConfidence(signal:Signal|null, author:Author|undefined, now:number){
  if(!signal)return '暂无预告';
  if(signal.at<=now)return '已到期';
  const fresh=(at?:number)=>at!=null && at<=now+60 && now-at<=1800;
  if(!fresh(signal.checked)||!fresh(author?.checked))return '待复核';
  const post=author?.rows.find(r=>r.url===signal.url);
  if(!post||!/^https:\/\/x\.com\/thsottiaux\/status\/\d+$/.test(post.url))return '待复核';
  return /\breset\s+(?:landing|lands|will land)\b[^.!?]*\b(?:by|before)\s*\d/i.test(post.title)
    && !/\b(?:might|maybe|unlikely|not|cancelled|delayed)\b|\?/i.test(post.title)?'高':'待复核';
}
