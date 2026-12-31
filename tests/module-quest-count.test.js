'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createService } = require('../core-api/service');
const { authorize } = require('../core-api/access');

const projection = m => ({
  count: m.linked_quest_count,
  statuses: m.quest_status_counts,
  progress: m.quest_progress,
});

test('module quest stats use all direct and inspiration links independent of actual cursor page', {
  skip: !process.env.GPM_RADAR_TEST_PGLITE,
}, async () => {
  const { PGlite } = require(process.env.GPM_RADAR_TEST_PGLITE);
  const db = new PGlite(); // Always isolated in memory, never a configured database.
  try {
    await db.exec(fs.readFileSync(path.join(__dirname, '../core-api/migrations.sql'), 'utf8'));
    const q = (sql, params) => db.query(sql, params);
    const service = createService(db);
    for (const [id, status, day] of [['A','processed',4],['B','unprocessed',3],['C','unprocessed',2],['D','archived',1]]) {
      await q('INSERT INTO idea_modules(id,title,status,updated_at) VALUES($1,$1,$2,$3)',
        [id, status, new Date(Date.UTC(2026,0,day)).toISOString()]);
    }
    for (const [id, module] of [['ia','A'],['ib','B'],['ic1','C'],['ic2','C']]) {
      await q('INSERT INTO inspirations(id,external_key,title,module_id) VALUES($1,$1,$1,$2)', [id,module]);
    }
    for (const [id, module, status] of [['q1','A','pending_approval'],['q2','B','completed'],['q3',null,'available']]) {
      await q(`INSERT INTO quests(id,title,instruction,acceptance,quest_type,project,deliverable_type,deliverable_desc,module_id,status)
        VALUES($1,$1,'synthetic instruction','synthetic acceptance','side','synthetic','report','synthetic report',$2,$3)`, [id,module,status]);
    }
    // q1 directly belongs to A and references B. q2's direct + linked B must
    // count once. q3 has no direct module and references A and two C members.
    for (const [quest, insp] of [['q1','ia'],['q1','ib'],['q2','ib'],['q3','ia'],['q3','ic1'],['q3','ic2']]) {
      await q('INSERT INTO quest_inspirations(quest_id,inspiration_id) VALUES($1,$2)', [quest,insp]);
    }
    const snapshot = async () => {
      const out = {};
      for (const table of ['idea_modules','inspirations','quests','quest_inspirations','quest_events']) {
        out[table] = (await q('SELECT to_jsonb(t)::text AS row FROM '+table+' t ORDER BY row')).rows;
      }
      return out;
    };
    const before = await snapshot();
    const expected = {
      A: {count:2,statuses:{pending_approval:1,available:1},progress:{total:2,completed:0}},
      B: {count:2,statuses:{pending_approval:1,completed:1},progress:{total:2,completed:1}},
      C: {count:1,statuses:{available:1},progress:{total:1,completed:0}},
      D: {count:0,statuses:{},progress:{total:0,completed:0}},
    };
    for (const isOwner of [true,false]) {
      for (const limit of [100,2,1]) {
        const seen = [];
        let cursor = null;
        do {
          const page = await service.listModules({limit,cursor,isOwner});
          assert.equal(page.counts.quests.total,3,'global quest totals must remain distinct');
          for (const module of page.items) {
            seen.push(module.id);
            assert.deepEqual(projection(module),expected[module.id], 'page-dependent count: '+module.id);
          }
          cursor = page.next_cursor;
        } while (cursor);
        assert.deepEqual(seen,['A','B','C','D']);
      }
      // Filtered page excludes the primary module A but must not change B/C.
      const filtered = await service.listModules({limit:100,status:'unprocessed',isOwner});
      assert.deepEqual(filtered.items.map(m=>m.id),['B','C']);
      for (const m of filtered.items) assert.deepEqual(projection(m),expected[m.id]);
      for (const id of Object.keys(expected)) {
        const detail = await service.getModuleDetail(id,isOwner);
        assert.deepEqual(projection(detail.module),expected[id]);
        assert.equal(detail.quests.length,expected[id].count);
        assert.equal(new Set(detail.quests.map(x=>x.id)).size,detail.quests.length);
        const list = await service.listQuests({module_id:id,limit:100});
        assert.deepEqual(list.quests.map(x=>x.id).sort(),detail.quests.map(x=>x.id).sort());
      }
    }
    assert.deepEqual(await snapshot(),before,'all projection reads leave actual rows and relations untouched');
  } finally { await db.close(); }
});

test('module projection fix retains existing owner and read-scope boundaries', () => {
  const paths=['/api/v2/modules','/api/v2/modules/synthetic'];
  for(const p of paths) {
    assert.equal(authorize({type:'owner'},'GET',p).ok,true);
    for(const s of ['inspiration:read','quest:read']) assert.equal(authorize({type:'token',scopes:[s]},'GET',p).ok,true);
    assert.equal(authorize({type:'token',scopes:['radar:read']},'GET',p).status,403);
  }
  assert.equal(authorize({type:'token',scopes:['quest:write']},'POST','/api/v2/modules/status').status,403);
});

test('module cursor preserves PostgreSQL UTC microseconds and id tie-break; legacy ISO still valid', {
  skip: !process.env.GPM_RADAR_TEST_PGLITE,
}, async () => {
  const { PGlite } = require(process.env.GPM_RADAR_TEST_PGLITE);
  const db = new PGlite();
  try {
    await db.exec(fs.readFileSync(path.join(__dirname, '../core-api/migrations.sql'), 'utf8'));
    // A non-UTC database timezone must not change the encoded UTC boundary.
    await db.exec("SET TIME ZONE 'Asia/Shanghai'");
    const service = createService(db);
    const precise=Object.fromEntries([
      ['x-b','2026-01-01T00:00:00.123900Z'],['x-a','2026-01-01T00:00:00.123900Z'],
      ['y','2026-01-01T00:00:00.123800Z'],['m','2026-01-01T00:00:00.123000Z'],
      ['z','2026-01-01T00:00:00.122900Z'],
    ]);
    for (const [id, at] of Object.entries(precise)) {
      await db.query('INSERT INTO idea_modules(id,title,updated_at) VALUES($1,$1,$2::timestamptz)',[id,at]);
    }
    const ordered=Object.keys(precise);
    for (const limit of [1,2,100]) {
      const found=[];
      let cursor=null;
      do {
        const result=await service.listModules({limit,cursor});
        found.push(...result.items.map(m=>m.id));
        assert.ok(result.items.every(m=>!Object.hasOwn(m,'cursor_at')),'internal precision field does not change public module shape');
        cursor=result.next_cursor;
        if(cursor) {
          const last=result.items.at(-1).id;
          assert.deepEqual(JSON.parse(Buffer.from(cursor,'base64url').toString()),{at:precise[last],id:last});
        }
      } while(cursor);
      assert.deepEqual(found,ordered,'no lost or duplicate modules');
    }
    const encode=v=>Buffer.from(JSON.stringify(v)).toString('base64url');
    // Previously issued 3-digit ISO cursors remain readable, using their
    // original boundary semantics. This fixture is exactly millisecond aligned.
    const old=await service.listModules({limit:1,cursor:encode({at:'2026-01-01T00:00:00.123Z',id:'m'})});
    assert.deepEqual(old.items.map(m=>m.id),['z']);
    for (const bad of ['not-json',encode({id:'x'}),encode({at:'bad',id:'x'}),encode({at:'2026-02-30T00:00:00.123456Z',id:'x'}),encode({at:'2026-01-01T00:00:00.123900Z',id:123})]) {
      await assert.rejects(service.listModules({limit:1,cursor:bad}),e=>e.status===400);
    }
  } finally { await db.close(); }
});
