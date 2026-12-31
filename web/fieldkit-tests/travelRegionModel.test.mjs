import test from 'node:test';
import assert from 'node:assert/strict';
import {buildRegionModel,ALL_REGIONS} from '../src/components/travelRegionModel.ts';
const nodes=[
{code:'350000',name:'福建省',parentCode:null,level:'province'},
{code:'350900',name:'宁德市',parentCode:'350000',level:'city'},
{code:'350902',name:'蕉城区',parentCode:'350900',level:'district'},
{code:'350982',name:'福鼎市',parentCode:'350900',level:'district'},
{code:'350981',name:'福安市',parentCode:'350900',level:'district'},
{code:'350926',name:'柘荣县',parentCode:'350900',level:'district'},
{code:'350100',name:'福州市',parentCode:'350000',level:'city'},
{code:'110000',name:'北京市',parentCode:null,level:'province'},
{code:'110100',name:'市辖区',parentCode:'110000',level:'city'},
{code:'110101',name:'东城区',parentCode:'110100',level:'district'},
{code:'460000',name:'海南省',parentCode:null,level:'province'},
{code:'469001',name:'五指山市',parentCode:'460000',level:'district'},
// Malformed fixture proves wrong-level parents not selectable.
{code:'999999',name:'合成无效行政区',parentCode:'000000',level:'district'},
];
const rows=[
{country:'中国',place:'合成蕉城景点',category:'attraction',provinceCode:'350000',cityCode:'350900',districtCode:'350902'},
{country:'中国',place:'合成福鼎自然景观',category:'nature',provinceCode:'350000',cityCode:'350900',districtCode:'350982'},
{country:'中国',place:'合成未核区县美食',category:'food',provinceCode:'350000',cityCode:'350900',districtCode:null},
{country:'中国',place:'合成未核地级市',category:'attraction',provinceCode:'350000',cityCode:null,districtCode:null},
{country:'中国',place:'合成北京景点',category:'attraction',provinceCode:'110000',cityCode:'110100',districtCode:'110101'},
{country:'中国',place:'合成直属县市',category:'scenery',provinceCode:'460000',cityCode:null,districtCode:'469001'},
{country:'中国',place:'合成地区仅文字',category:'attraction',region:'福建宁德福鼎',provinceCode:null,cityCode:null,districtCode:null},
{country:'新西兰',place:null,category:'notice'},
{country:'国家/地区未知',place:'合成未知国家'},
{country:'中国',place:'合成冲突县码',provinceCode:'350000',cityCode:'350900',districtCode:'110101'}
];
const catalog={version:'synthetic-only',sourceUrl:null,observedAt:null,nodes};
const m=buildRegionModel(catalog,rows);
const match=(province,city='all',district='all')=>rows.filter(r=>m.matches(r,{province,city,district})).map(r=>r.place);
test('select all actual administrative nodes including zero records',()=>{
 assert.equal(m.provinceCount,3); assert.equal(m.nodeCount,12);
 for(const [code,name] of [['350902','蕉城区'],['350982','福鼎市'],['350981','福安市'],['350926','柘荣县']])assert.ok(m.districtOptions('350000','350900').some(x=>x.value===code&&x.label.includes(name)));
 assert.ok(m.districtOptions('350000','350900').find(x=>x.value==='350926').label.includes('0条（待补）'));
 assert.ok(!m.provinceOptions.some(x=>x.value==='999999'));
});
test('counting scope and code matching exclude unknown district',()=>{
 assert.ok(m.provinceOptions.find(x=>x.value==='350000').label.includes('5条资料 / 3条景点线索'));
 assert.ok(m.cityOptions('350000').find(x=>x.value==='350900').label.includes('4条资料 / 2条景点线索'));
 assert.deepEqual(match('350000','350900','350982'),['合成福鼎自然景观']);
 assert.equal(match('350000','350900','350926').length,0);
 assert.equal(match('350000','350900','unknown').length,2);
 assert.equal(match('350000','unknown').length,1);
 assert.equal(match('unknown').length,2);assert.equal(match('overseas').length,1);
});
test('real direct county and municipality groups, no guessed path',()=>{
 assert.deepEqual(match('460000','direct','469001'),['合成直属县市']);
 assert.ok(m.cityOptions('460000').some(x=>x.value==='direct'));
 assert.deepEqual(match('110000','110100','110101'),['合成北京景点']);
 assert.equal(match('350000','350900','110101').length,0);
});
test('parent/reset and missing administrative data remain honest',()=>{
 assert.deepEqual(m.normalize({province:'350000',city:'110100',district:'110101'}),{province:'350000',city:'all',district:'all'});
 assert.deepEqual(m.normalize({province:'350000',city:'350900',district:'110101'}),{province:'350000',city:'350900',district:'all'});
 assert.deepEqual(m.back({province:'350000',city:'350900',district:'350982'}),{province:'350000',city:'350900',district:'all'});
 assert.deepEqual(m.back({province:'350000',city:'all',district:'all'}),ALL_REGIONS);
 const absent=buildRegionModel(undefined,rows);assert.equal(absent.nodeCount,0);assert.equal(absent.provinceOptions.length,3);assert.equal(rows.filter(r=>absent.matches(r,ALL_REGIONS)).length,rows.length);
});