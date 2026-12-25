'use strict';
/* Real listModules cursor coverage on isolated in-memory PGlite. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { migrate } = require('../core-api/db');
const { createService } = require('../core-api/service');

test('module cursor preserves microseconds, consistent ID tie-break and old milliseconds', {skip: !process.env.GPM_RADAR_TEST_PGLITE}, async () => {
  const { PGlite } = require(process.env.GPM_RADAR_TEST_PGLITE);
  const db = new PGlite();
  try {
    const pool = {query:async(s,p)=>{
      if(!p && s.includes('CREATE TABLE IF NOT EXISTS api_tokens')) {
        await db.exec(s); return {rows:[],rowCount:0};
      }
      const r=await db.query(s,p); return {...r,rowCount:r.affectedRows??r.rows.length};
    }};
    await migrate(pool);
    // All 101 rows share a non-millisecond timestamp. Previously page 2 was empty.
    await pool.query(`INSERT INTO idea_modules(id,title,updated_at)
      SELECT 'same-'||lpad(i::text,3,'0'),'共享微秒','2026-12-25 12:00:00.123456+00'::timestamptz
      FROM generate_series(1,101) t(i)`);
    // Normal case with different timestamps, including distinct microseconds in one millisecond.
    await pool.query(`INSERT INTO idea_modules(id,title,status,updated_at)
      SELECT 'distinct-'||lpad(i::text,3,'0'),'不同微秒','processed',
             '2026-12-25 13:00:00.123000+00'::timestamptz+i*interval '1 microsecond'
      FROM generate_series(1,101) t(i)`);
    const service = createService(pool);
    for (const [status,prefix] of [['unprocessed','same-'], ['processed','distinct-']]) {
      const opts={status,source:'daily',limit:100,isOwner:true};
      const p1=await service.listModules(opts);
      assert.equal(p1.items.length,100);
      assert.ok(p1.next_cursor);
      const boundary=JSON.parse(Buffer.from(p1.next_cursor,'base64url').toString('utf8'));
      assert.match(boundary.at,/\.\d{6}Z$/);
      assert.equal(boundary.id,prefix+'002');
      assert.equal(boundary.at,status==='unprocessed'?'2026-12-25T12:00:00.123456Z':'2026-12-25T13:00:00.123002Z');
      assert.ok(!('cursor_updated_at' in p1.items[0]),'internal value must not change public row fields');
      const p2=await service.listModules({...opts,cursor:p1.next_cursor});
      assert.deepEqual(p2.items.map(m=>m.id),[prefix+'001']);
      assert.equal(p2.next_cursor,null);
      const expected=Array.from({length:101},(_,i)=>prefix+String(101-i).padStart(3,'0'));
      assert.deepEqual([...p1.items,...p2.items].map(m=>m.id),expected);
      const legacy=Buffer.from(JSON.stringify({at:new Date(boundary.at).toISOString(),id:boundary.id})).toString('base64url');
      const pLegacy=await service.listModules({...opts,cursor:legacy});
      assert.deepEqual(pLegacy.items.map(m=>m.id),[prefix+'001'],'unchanged in-scope boundary recovers legacy precision');
    }
    const noMatch=await service.listModules({status:'unprocessed',source:'radar',limit:100});
    assert.deepEqual(noMatch.items,[]);
    assert.equal(noMatch.next_cursor,null);
    // A forged legacy cursor must not recover precision from an out-of-scope radar
    // row; otherwise it could change which daily rows become visible.
    await pool.query(`INSERT INTO idea_modules(id,title,radar_case_id,is_project,updated_at)
      VALUES('hidden-radar','非公开合成雷达','hidden-case',false,'2026-12-25 12:00:00.123500+00')`);
    const hiddenLegacy=Buffer.from(JSON.stringify({at:'2026-12-25T12:00:00.123Z',id:'hidden-radar'})).toString('base64url');
    for (const opts of [{source:'all',isOwner:false},{source:'daily',isOwner:true}]) {
      const page=await service.listModules({...opts,status:'unprocessed',limit:100,cursor:hiddenLegacy});
      assert.deepEqual(page.items,[],'do not recover a filtered/unauthorized boundary');
    }
  } finally { await db.close(); }
});
