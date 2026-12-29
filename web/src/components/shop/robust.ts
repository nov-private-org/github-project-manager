export function percentile(values:number[],fraction:number){
  if(!values.length)return undefined;
  const arr=[...values].sort((a,b)=>a-b),idx=(arr.length-1)*fraction;
  const i=Math.floor(idx);
  return arr[i]+((arr[i+1]??arr[i])-arr[i])*(idx-i);
}
// Iglewicz & Hoaglin modified Z-score, as described in the NIST EDA handbook.
// A flagged quote stays in the chart. It cannot trigger an automatic "buy" claim.
export function robustStats(values:number[]){
  const median=percentile(values,0.5)??0;
  const mad=percentile(values.map(n=>Math.abs(n-median)),0.5)??0;
  const q1=percentile(values,.25)??0,q3=percentile(values,.75)??0,iqr=q3-q1;
  const outlier=(n:number)=>{
    if(values.length<8)return false;
    if(mad>0)return Math.abs(.6745*(n-median)/mad)>3.5;
    return iqr>0?n<q1-1.5*iqr||n>q3+1.5*iqr:Math.abs(n-median)>median*.2;
  };
  return {median,mad,q1,q3,outlier};
}
