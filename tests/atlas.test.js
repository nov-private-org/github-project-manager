const test=require('node:test');
const assert=require('node:assert/strict');
const world=require('../web/src/atlas/world.json');
const trade=require('../web/src/atlas/trade.json');

test('every market has geometry or a valid label point and a unique Comtrade reporter',()=>{
  const ids=new Set();
  for(const [code,r] of Object.entries(trade)){
    assert.ok(world[code],code);
    assert.ok(Number.isInteger(r.id)&&!ids.has(r.id));
    ids.add(r.id);
    for(const f of ['M','X']){
      const rows=Object.entries(r[f]||{});
      assert.ok(rows.length>0&&rows.length<=10,code+f);
      for(const [k,v] of rows) assert.ok(/^[0-9]$/.test(k)&&Number.isFinite(v)&&v>=0,code+f+k);
    }
  }
  for(const p of Object.values(world)){
    assert.ok(Math.abs(p.center[0])<=180&&Math.abs(p.center[1])<=90,p.name);
    assert.ok(!p.shape||['Polygon','MultiPolygon'].includes(p.shape.type));
  }
});

test('2024 SITC Rev.4 China machinery import, export and share agree with source',()=>{
  assert.equal(trade.CHN.id,156);
  assert.equal(trade.CHN.M['7'],849342115631);
  assert.equal(trade.CHN.X['7'],1741756299333);
  assert.equal((100*trade.CHN.M['7']/Object.values(trade.CHN.M).reduce((a,b)=>a+b,0)).toFixed(1),'32.9');
  assert.equal(trade.USA.id,842);
});

test('the vendored D3 orthographic projection rotates the chosen location to the centre',async()=>{
  const {geoOrthographic}=await import('../web/src/atlas/sphere.js');
  for(const {center:[lon,lat]} of Object.values(world)){
    const proj=geoOrthographic().scale(375).translate([400,400]).rotate([-lon,-lat]);
    const [x,y]=proj([lon,lat]);
    assert.ok(Math.hypot(x-400,y-400)<1e-5);
  }
});

test('city lookup uses longitude then latitude, with Chinese and Latin search labels',()=>{
  const cities=require('../web/src/atlas/cities.json');
  assert.equal(cities.length,7342);
  for(const [zh,en,code,lon,lat] of cities){
    assert.ok(zh || en);
    assert.ok(code);
    assert.ok(Number.isFinite(lon)&&Math.abs(lon)<=180&&Number.isFinite(lat)&&Math.abs(lat)<=90);
  }
  const hz=cities.find(([zh,en,code])=>zh==='杭州'&&en==='Hangzhou'&&code==='CHN');
  assert.ok(hz&&hz[3]>119&&hz[3]<121&&hz[4]>29&&hz[4]<31);
  assert.ok(cities.some(([zh,en,code])=>zh==='东京'&&en==='Tokyo'&&code==='JPN'));
});

test('workspace search never manufactures a city, product or location from a query',()=>{
  const { find }=require('../web/src/atlas/find.ts');
  for(const q of ['杭州','汽车进口','芯片','Tokyo']) assert.deepEqual(find(q,[]),[]);
  const board=['杭州 AI 写作工具','深圳代码仓库','北京工厂模式','杭州门店选址'].map((title,i)=>({
    title,id:String(i),body:title,url:'/radar',task:true,
  }));
  const hits=find('杭州',board);
  assert.equal(hits.length,2);
  assert.deepEqual(hits[0].contexts,[]);
  assert.deepEqual(hits[1].contexts,['杭州门店选址']);
  for(const q of ['深圳','北京']) assert.deepEqual(find(q,board)[0].contexts,[]);
  assert.equal(find('杭门址',board)[0].title,'杭州门店选址');
});

test('AI keywords retrieve records but cannot supply geographic evidence',()=>{
  const { find }=require('../web/src/atlas/find.ts');
  const hits=find('杭州选址',[],{intent:{keywords:['杭州门店']},results:{
    inspirations:[{id:'a b',title:'写作助手',module_id:'m'}],
    modules:[{id:'m',title:'物流工具',summary:'代码仓库迁移'}],
  }});
  assert.equal(hits.length,2);
  assert.ok(hits.every(r=>!r.contexts.length));
  assert.equal(hits[0].url,'/radar?inspiration=a%20b#inbox');
});
