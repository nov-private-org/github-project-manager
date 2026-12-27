import {test} from 'node:test';
import assert from 'node:assert/strict';
import {archive,entries,parseArchive,restore} from '../src/transferModel.ts';

function memory(initial={}){
  const data=new Map(Object.entries(initial));
  return {getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
}
test('only known workbench keys travel, including explicit empty demo flags',()=>{
  const records=entries(memory({'bol:library:stars':'["jobs"]','bol:transcript:empty':'1',unrelated:'do not copy','bol:unknown':'x'}));
  assert.equal(records.length,2);
  assert.deepEqual(parseArchive(archive(records)),records);
  const store=memory({'bol:library:stars':'["resume"]'});
  assert.equal(restore(store,records),1);
  assert.equal(store.getItem('bol:library:stars'),'["resume"]');
  assert.equal(restore(store,records),0);
});
test('forged keys, duplicate entries, invalid flags and unsupported files are refused',()=>{
  const record={key:'bol:library:stars',value:'[]'};
  for(const entries of [[record,record],[{...record,key:'__proto__'}],[{key:'bol:campaign:noDemo',value:'2'}],[{...record,value:'oops'}]]){
    assert.throws(()=>parseArchive(archive(entries)));
  }
  assert.throws(()=>parseArchive('{"format":"other","entries":[]}'));
});
test('quota failure restores any earlier keys from the same import',()=>{
  const store=memory();
  const write=store.setItem;
  store.setItem=(k,v)=>{if(k==='bol:trials:v1')throw Error('quota');write(k,v);};
  assert.throws(()=>restore(store,[{key:'bol:library:stars',value:'[]'},{key:'bol:trials:v1',value:'[]'}]));
  assert.equal(entries(store).length,0);
});
