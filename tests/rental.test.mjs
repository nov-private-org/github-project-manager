import test from 'node:test';
import assert from 'node:assert/strict';
import { screen } from '../core-api/rental.js';
import { authorize } from '../core-api/access.js';
import { buildAgentInstructions, ALL_SCOPES } from '../core-api/agent-instructions.js';

function listing() {
  const source = 'https://example.org/listing/1';
  const keys = ['available', 'whole', 'residential', 'layout', 'south', 'balcony', 'quiet', 'daylight'];
  return {
    area: '惠州', rent: 1000, sqm: 35, source,
    checks: Object.fromEntries(keys.map(k => [k, { pass: true, evidence: 'fixture ' + k }])),
    photos: ['客厅','卧室','阳台'].map((room,i) => ({room, source, url: source + '/' + i, verified: true})),
  };
}
const review = row => screen({ listings: [row] }).results[0];

test('rental runs in isolation and does not change combined execution', () => {
  const manual = workflow => buildAgentInstructions({workflow, scopes: ALL_SCOPES, baseUrl: 'https://example.org/'});
  const rental = manual('rental');
  assert.deepEqual(Object.keys(rental.workflows).filter(k => rental.workflows[k]), ['rental']);
  for (const term of ['贝壳','链家','闲鱼','小红书','https://example.org/api/v2/rental/screen']) {
    assert.ok(rental.instructions.includes(term));
  }
  assert.doesNotMatch(rental.instructions, /\/quests|\/radar|\/modules/);
  assert.equal(buildAgentInstructions({workflow:'rental'}).ok, false);
  assert.match(manual('all').instructions, /workflow=rental/);
  assert.deepEqual(manual('both').workflows, manual('all').workflows);
  for (const wf of ['all','both','distill','radar']) {
    assert.doesNotMatch(manual(wf).instructions, /rental\/screen/);
  }
});

test('screen requires handbook access and POST', () => {
  const path = '/api/v2/rental/screen';
  for (const scope of ALL_SCOPES) assert.ok(authorize({scopes:[scope]}, 'POST', path).ok);
  assert.equal(authorize({scopes:[]}, 'POST', path).status, 403);
  assert.equal(authorize({type:'owner'}, 'GET', path).status, 405);
});

test('inclusive price, size and exact locations', () => {
  assert.equal(review(listing()).status, 'matched');
  assert.equal(review({...listing(), area:'广州新塘', sqm:45}).status, 'matched');
  for (const change of [{rent:1001}, {sqm:34.9}, {sqm:45.1}, {area:'广州天河'}]) {
    assert.equal(review({...listing(), ...change}).status, 'rejected');
  }
  assert.equal(review({...listing(), rent:null}).status, 'pending');
});

test('unknown, unsupported and explicitly failed checks stay separate', () => {
  for (const key of Object.keys(listing().checks)) {
    const item = listing();
    item.checks[key] = {pass:true, evidence:' '};
    assert.equal(review(item).status, 'pending');
    item.checks[key] = {pass:false};
    assert.equal(review(item).status, 'rejected');
    delete item.checks[key];
    assert.equal(review(item).status, 'pending');
  }
});

test('no unrelated, duplicate or unverified room photos', () => {
  for (const change of [{source:'https://example.org/other'}, {verified:false},
    {url:'javascript:void(0)'}, {url:listing().photos[0].url}, {room:'外景'}]) {
    const item = listing();
    Object.assign(item.photos[2], change);
    assert.deepEqual(review(item).missing, ['阳台实拍']);
  }
});

test('batch limits, zero results and duplicate source links', () => {
  for (const listings of [null, [null], Array(101).fill({})]) assert.equal(screen({listings}).ok,false);
  assert.deepEqual(screen({listings:[]}).results, []);
  const row = listing();
  const batch = screen({listings:[row, {...row,source:row.source+'#photos'}, {}, {...row,source:null,rent:1100}]});
  assert.deepEqual(batch.counts,{matched:1,duplicate:1,pending:1,rejected:1});
});
