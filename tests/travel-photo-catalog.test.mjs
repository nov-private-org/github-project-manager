import test from 'node:test';
import assert from 'node:assert/strict';
import {travelPhotoForRow,travelPhotos} from '../web/src/components/travelPhotoCatalog.ts';
test('three exact trusted sightseeing entities only, with complete credits',()=>{
 assert.equal(travelPhotos.length,3);
 for(const p of travelPhotos){
  const row={id:'wd-'+p.qid+'-scenery',sourceId:'wikidata-cn',sourceUrl:'https://www.wikidata.org/wiki/'+p.qid,evidence:'open-index',category:'scenery'};
  assert.equal(travelPhotoForRow(row),p);
  const stable={...row,id:'wd-'+p.qid,entityId:p.qid};
  assert.equal(travelPhotoForRow(stable),p);
  assert.equal(travelPhotoForRow({...stable,category:'unknown'}),p);
  assert.equal(travelPhotoForRow({...stable,entityId:'Q180470'}),undefined);
  assert.equal(travelPhotoForRow({...stable,entityId:undefined}),undefined);
  assert.equal(travelPhotoForRow({...row,entityId:'Q180470'}),undefined);

  assert.equal(travelPhotoForRow({...row,evidence:'user-import'}),undefined);
  assert.equal(travelPhotoForRow({...row,sourceUrl:row.sourceUrl+'?fake=1'}),undefined);
  assert.equal(travelPhotoForRow({...row,id:'wd-Q180470-scenery'}),undefined);
  assert.equal(travelPhotoForRow({...row,category:'food'}),undefined);
  assert.equal(new URL(p.thumbnail).hostname,'thumb.wikimedia.org');
  assert.equal(new URL(p.fileUrl).hostname,'commons.wikimedia.org');
  assert.ok(p.photographer&&p.photographed&&p.licenseUrl&&p.width&&p.height);
 }
 assert.equal(travelPhotoForRow({id:'wd-Q180470-scenery',sourceId:'wikidata-cn',sourceUrl:'https://www.wikidata.org/wiki/Q180470',evidence:'open-index',category:'scenery'}),undefined);
});
