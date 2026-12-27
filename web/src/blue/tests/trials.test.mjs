import test from 'node:test';
import assert from 'node:assert/strict';
import {overview,totals,validateTrial,serialize,restore,trialCSV} from '../src/trialModel.ts';
const rec={id:'1aa1b1b1',region:'CN',source:'熟人转介',account:'B0001',stage:'已交付',decision:true,date:'2026-12-27',quote:699,received:699,refund:0,spend:99.5,external:100,minutes:180,unpaid:30,timeRate:50,peerRate:180,verified:true};
test('已收款需另计本人和未付款协作的时间，实付部分不重复扣',()=>{
 assert.equal(validateTrial(rec,['CN']),'');
 assert.deepEqual(totals(rec),{income:69900,net:49950,labor:24000,after:25950,settled:true});
 assert.equal(totals({...rec,received:.29,refund:.28}).income,1);
});
test('报价、押金、退单不计入付费交付，熟人转介不计入独立获客',()=>{
 const paid={...rec,source:'自主获客'};
 const a=overview([rec,paid,{...rec,stage:'已报价',received:10},{...rec,stage:'退款关闭',refund:699}]);
 assert.deepEqual([a.finished,a.independent,a.repeat,a.rate,a.paid,a.buyers],[2,1,1,.5,3,1]);
 assert.equal(overview([]).rate,null);
 assert.equal(overview([{...rec,region:'MX'},rec]).repeat,0);
});
test('不把校验失败或意外字段导入，备份可回读',()=>{
 assert.deepEqual(restore(serialize([rec]),['CN']),[rec]);
 for(const patch of [{received:700},{received:1,refund:2},{verified:false},{date:'2026-02-29'},{timeRate:-1},{external:null},{account:'=SUM(1)'},{name:'保密'},{stage:'未成交'},{stage:'退款关闭'}])
  assert.throws(()=>restore(serialize([{...rec,...patch}]),['CN']));
 assert.throws(()=>restore(serialize([rec,rec]),['CN']));
 assert.match(trialCSV([rec]),/259.50/);
});
