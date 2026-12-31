import test from 'node:test';
import assert from 'node:assert/strict';
import {buildRegionModel,interleaveRegions,ALL_REGIONS} from '../src/components/travelRegionModel.ts';
import {historicalSeasons,hasSeasonClue,matchesSeasonMonth} from '../src/components/travelEvidenceModel.ts';
const nodes=[
 {code:'140000',name:'山西省',parentCode:null,level:'province'},
 {code:'141000',name:'临汾市',parentCode:'140000',level:'city'},
 {code:'141029',name:'乡宁县',parentCode:'141000',level:'district'},
 {code:'610000',name:'陕西省',parentCode:null,level:'province'},
 {code:'610600',name:'延安市',parentCode:'610000',level:'city'},
 {code:'610630',name:'宜川县',parentCode:'610600',level:'district'},
 {code:'350000',name:'福建省',parentCode:null,level:'province'},
 {code:'350900',name:'宁德市',parentCode:'350000',level:'city'},
 {code:'350982',name:'福鼎市',parentCode:'350900',level:'district'}];
const catalog={version:'synthetic',sourceUrl:null,observedAt:null,nodes};
const a={provinceCode:'140000',cityCode:'141000',districtCode:'141029'},b={provinceCode:'610000',cityCode:'610600',districtCode:'610630'};
const multi={id:'multi',country:'中国',category:'scenery',place:'合成跨省景区',provinceCode:null,cityCode:null,districtCode:null,locations:[a,b,a]};
const row={id:'fj1',country:'中国',category:'attraction',place:'合成福建景区',provinceCode:'350000',cityCode:'350900',districtCode:'350982'};
const selection=(province,city='all',district='all')=>({province,city,district});
test('multi-region union counts once per node and AND on one path',()=>{
 const m=buildRegionModel(catalog,[multi,row]);
 assert.equal(m.coveredProvinceCount,3);assert.equal(m.scenicProvinceCount,3);
 assert.ok(m.provinceOptions.find(o=>o.value==='all').label.includes('2条资料'));
 assert.ok(m.provinceOptions.find(o=>o.value==='140000').label.includes('1条资料'));
 assert.ok(m.provinceOptions.find(o=>o.value==='610000').label.includes('1条资料'));
 assert.ok(m.districtOptions('140000','141000').find(o=>o.value==='141029').label.includes('1条资料'));
 assert.equal(m.matches(multi,selection('140000','141000','141029')),true);
 assert.equal(m.matches(multi,selection('610000','610600','610630')),true);
 assert.equal(m.matches(multi,selection('140000','610600','610630')),false);
 assert.equal(m.matches(multi,selection('140000','141000','610630')),false);
 assert.equal(m.matches(multi,ALL_REGIONS),true);
 assert.equal(m.provinceKey(multi),'140000');
});
test('deterministic province rotation preserves every row and within-bucket order',()=>{
 const rows=[row,{...row,id:'fj2'},{...row,id:'fj3'},multi,{...row,...b,id:'sx1'},{country:'新西兰',id:'over'},{country:'国家/地区未知',id:'unknown'}];
 const m=buildRegionModel(catalog,rows);
 const output=interleaveRegions(rows,m.provinceKey);
 assert.deepEqual(output.slice(0,3).map(r=>r.id),['multi','fj1','sx1']);
 assert.deepEqual(output.filter(r=>m.provinceKey(r)==='350000').map(r=>r.id),['fj1','fj2','fj3']);
 assert.equal(new Set(output.map(r=>r.id)).size,rows.length);
 assert.deepEqual(rows.map(r=>r.id),['fj1','fj2','fj3','multi','sx1','over','unknown']);
});
const event=(id,season,months)=>({id,season,months,year:2026,scope:'place',placeName:'合成景点',subPlace:null,eventStart:null,eventEndConfirmed:null,publishedDate:'2026-01-01',observedAt:'2026-12-31',sourceUrl:'https://example.org/fixture',sourceLocator:'合成正文',currentOpen:null,nextSeasonEventConfirmed:false,bodySHA:null});
test('same historical event must support BOTH season and month',()=>{
 const r={seasons:[],months:[],seasonEvidence:[event('s','summer',[8]),event('a','autumn',[10])]};
 assert.equal(hasSeasonClue(r),true);
 assert.equal(matchesSeasonMonth(r,'summer','8'),true);assert.equal(matchesSeasonMonth(r,'autumn','10'),true);
 assert.equal(matchesSeasonMonth(r,'summer','10'),false);assert.equal(matchesSeasonMonth(r,'autumn','8'),false);
 assert.equal(matchesSeasonMonth(r,'all','10'),true);assert.equal(matchesSeasonMonth(r,'unknown','all'),false);
 assert.equal(matchesSeasonMonth({seasons:['spring'],months:[3]},'spring','3'),true);
});
test('no inferred month from dated event, invalid source is ignored',()=>{
 const r={seasons:[],months:[],seasonEvidence:[{...event('x','spring',[3]),sourceUrl:'http://example.org'},{...event('y','spring',[]),eventStart:'2026-03-01'}]};
 assert.equal(historicalSeasons(r).length,1);
 assert.equal(matchesSeasonMonth(r,'spring','3'),false);
 assert.equal(matchesSeasonMonth(r,'spring','all'),true);
 assert.equal(matchesSeasonMonth(r,'unknown','all'),false);
 assert.equal(matchesSeasonMonth({seasons:[],months:[],seasonEvidence:[{...event('invalid','spring',[3]),sourceUrl:'http://example.org'}]},'unknown','all'),true);
});