import {test} from 'node:test';
import assert from 'node:assert/strict';
import {describe,refine} from '../web/src/jobs/facets.ts';
const sample={title:'研发',company:'示例',city:'广州',sourceName:'猎聘',url:'https://www.liepin.com/'};
const list=[{ownership:'民营',signals:['前端','全栈']},{ownership:'国企',signals:['前端']},{ownership:'民营',signals:['后端']}].map(x=>({tags:describe({...sample,...x})}));
test('OR in a dimension, AND across dimensions, no duplicate rows',()=>{
  const r=refine(list,['岗位方向','公司性质'],{岗位方向:['前端','全栈'],公司性质:['国企']});
  assert.equal(r.rows.length,1);
  assert.equal(r.counts.get('公司性质').get('民营 / 私企'),1);
  assert.equal(r.counts.get('公司性质').get(''),2);
  assert.equal(r.counts.get('岗位方向').get(''),1);
});
test('scale, ownership, industry and hiring model stay separate',()=>{
  const t=describe({...sample,industry:'互联网,电子商务',size:'10000人以上'});
  assert.deepEqual(t.所属行业,['电商','互联网']);
  assert.deepEqual(t.用工方式,['待核实']);
  assert.deepEqual(t.公司性质,['未披露']);
  assert.deepEqual(t.人员规模,['万人以上']);
  assert.deepEqual(t.企业标签,['未标注']);
});
