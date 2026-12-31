import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildOpportunities as build,quadrant,bucket,allModules} from './marketQuadrant.ts';
const source='https://example.org/market';
const m=(id='m',more={})=>({id,title:'产品',is_project:true,direction:'做产品',...more});
const q=(id='q',more={})=>({id,title:'产品',project:'创业雷达',quest_type:'main',...more});
const ev={competition:'红海',suitability:1,rationale:'有效竞争者多、同一客群；月营业额来自订单估算',evidence:[source]};
const scenario={scenario:{annual_revenue:480000,annual_cash:150000,formula:'20000×24'},rationale:'成熟年流水48万元'};
const edit=(kind,id,saturation,annual,extra={})=>({kind,id,status:'assessed',saturation,annual,currency:'CNY',period:'year',sources:[source],basis:'可复核的公开案例与算式',confidence:'low',...extra});
test('axes true quadrants and equality assigned to dense/high: ¥ is turnover, not net',()=>{
 const pts=[[10,600001,'II'],[70,900000,'I'],[10,500000,'III'],[90,0,'IV'],[50,600000,'I'],[0,0,'III']];
 for(const [x,y,id] of pts){let o=build([],[q()],[edit('quest','q',x,y)]).Q.get('q');assert.equal(quadrant(o),id)}
});
test('partial scenario needs reproducible CNY formula, never cash, monthly score or net',()=>{
 const qs=[q('A',{priority_eval:scenario}),q('B',{priority_eval:{...scenario,scenario:{...scenario.scenario,formula:'9×9'}}}),q('C',{priority_eval:{score:99,competition:'情景估算',suitability:3},economics:{net:120000,hours:2}}),q('D',{priority_eval:{...scenario,rationale:'十万美元'}})];
 const {Q}=build([],qs);assert.equal(Q.get('A').y.value,480000);assert.match(Q.get('A').y.basis,/20000×24/);assert.equal(bucket(Q.get('A')),'缺饱和度');for(const id of ['B','C','D'])assert.equal(bucket(Q.get(id)),'缺两轴');
});
test('competitor URLs + explicit band and rationale needed; zero in legacy is unknown',()=>{
 const {Q}=build([],[q('A',{priority_eval:{...ev,ceiling_monthly:0}}),q('B',{priority_eval:{...ev,evidence:[]}}),q('C',{priority_eval:{...ev,ceiling_monthly:20000}})]);
 assert.equal(Q.get('A').x,undefined);assert.equal(Q.get('A').competitionHint.label,'红海');assert.equal(bucket(Q.get('A')),'缺两轴');assert.equal(bucket(Q.get('B')),'缺两轴');assert.equal(Q.get('C').y.value,240000);assert.equal(Q.get('C').y.confidence,'low');
});
test('noncommercial rows visible and do not plot; scoped corrections override without fake zero',()=>{
 const {M,Q}=build([m('news',{direction:'了解世界',is_project:false}),m('cur')],[q('tech',{project:'GPM 技术情报雷达'}),q('cash',{priority_eval:scenario}),q('C')],[edit('module','cur',null,420000,{status:'pending'}),edit('quest','cash',null,null,{status:'not_applicable',basis:'内部改进'}),edit('quest','C',80,100000,{sources:['javascript:alert(1)']})]);
 assert.equal(bucket(M.get('news')),'不适用');assert.equal(bucket(Q.get('tech')),'不适用');assert.equal(bucket(M.get('cur')),'缺饱和度');assert.equal(bucket(Q.get('cash')),'不适用');assert.equal(quadrant(Q.get('C')),null);
});
test('must match explicit identity; ambiguous links do not pick maximum; no unrelated parent inheritance',()=>{
 let {M,Q}=build([m()],[q('q1',{module_id:'m'}),q('side',{title:'部署某个别的产品',parent_quest_id:'q1',quest_type:'side'})],[edit('quest','q1',30,900000)]);
 assert.equal(M.get('m').x.value,30);assert.match(M.get('m').x.source,/继承/);assert.equal(bucket(Q.get('side')),'缺两轴');
 ({M}=build([m()],[q('a',{module_id:'m'}),q('b',{module_id:'m'})],[edit('quest','a',20,100),edit('quest','b',80,1000000)]));assert.equal(bucket(M.get('m')),'缺两轴');
});
test('modules paginate, dedupe, reject repeated cursors',async()=>{
 const f=async p=>p.includes('cursor=')?{items:[m('a'),m('b')],next_cursor:null}:{items:[m('a')],next_cursor:'more'};
 assert.deepEqual((await allModules(f)).map(x=>x.id),['a','b']);await assert.rejects(()=>allModules(async()=>({items:[],next_cursor:'loop'})),/分页重复/);
});
