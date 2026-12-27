import type records from './rank19.json';
export type Project=typeof records[number];
export type Options={scenario:number;hourly:number;capacity:number;extraMinutes:number;extraCash:number};
export const defaults:Options={scenario:1,hourly:50,capacity:120,extraMinutes:0,extraCash:0};

export function project(p:Project,o:Options=defaults){
 const [first,batch,step]=p.scenarios[o.scenario];
 const media=p.unit==='百元结算额';
 const minutes=media?0:o.extraMinutes, cash=media?0:o.extraCash;
 const contribution=p.price*p.margin/100, churn=p.churn/100;
 // Annual plans are counted once. Monthly subscriptions use paid customer-months.
 let active=0,balance=-p.startup,reserve=p.startup,recovery=0;
 const months=Array.from({length:12},(_,i)=>{
   const month=i+1;
   const added=(!p.closed&&month>=first&&(month-first)%step===0)?batch:0;
   active=churn?active*(1-churn)+added:added;
   const labor=p.hours+active*p.unitHours+added*minutes/60;
   const receipts=active*p.price;
   const cost=p.fixed+receipts*(1-p.margin/100)+added*cash;
   balance-=p.fixed+added*cash;
   reserve=Math.max(reserve,-balance);
   balance+=active*contribution;
   if(balance<0) recovery=0;else if(!recovery)recovery=month;
   const net=receipts-cost-(i===0?p.startup:0);
   return {month,added,paid:active,receipts,net,balance,labor,after:net-labor*o.hourly};
 });
 const total=(field:keyof typeof months[number])=>months.reduce((acc,m)=>acc+m[field],0);
 const hours=total('labor'),receipts=total('receipts'),net=total('net'),after=total('after'),paid=total('paid'),added=total('added');
 const peak=Math.max(...months.map(m=>m.labor));
 const halves=[months.slice(0,6),months.slice(6)].map(ms=>{
    const paid=ms.reduce((a,m)=>a+m.paid,0), after=ms.reduce((a,m)=>a+m.after,0);
    const price=paid>0?Math.max(0,Math.floor(p.price-after/(paid*p.margin/100)+1e-7)+1):null;
    return {after,price};
 });
 const floor=halves.some(h=>h.price==null)?null:Math.max(...halves.map(h=>h.price!));
 // At a stable size only churn has to be replaced. A new account can't reach this immediately.
 const replacement=churn||1;
 const capacity=media?null:Math.max(0,Math.floor((o.capacity-p.hours)/(p.unitHours+replacement*minutes/60)+1e-8));
 const kept=contribution-replacement*cash;
 const ceiling=capacity===null?null:capacity*Math.max(0,kept)-p.fixed;
 const goals=[5000,10000,20000,100000,200000].map(goal=>{
   const quantity=kept<=0||p.closed?null:Math.ceil((p.fixed+goal)/kept-1e-8);
   if(quantity===null)return {goal,quantity,newBuyers:null,effort:null,feasible:null};
   const newBuyers=media?null:Math.ceil(quantity*replacement-1e-8);
   const effort=media?null:p.hours+quantity*p.unitHours+(newBuyers||0)*minutes/60;
   return {goal,quantity,newBuyers,effort,feasible:effort===null?null:effort<=o.capacity+1e-8};
 });
 return {net,receipts,hours,paid,added,peak,after,perHour:net/hours,capacity,ceiling,goals,months,halves,floor,reserve,recovery,media,
  cashBuffer:added>0&&!media?net/added:null,over:peak>o.capacity+1e-8};
}
