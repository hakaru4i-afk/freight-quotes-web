import assert from 'node:assert/strict';
import test from 'node:test';
import {securityFixtureRows,securityFixtureRehearsal} from '../scripts/release/task25-security-rehearsal.mjs';

test('the fixture proposal reconstructs the closed and finalized cases without copying archive bytes',()=>{
 const rows=securityFixtureRows();
 assert.deepEqual(Object.values(rows).map(r=>r.length),[3,4,3,11,3]);
 const archive=JSON.parse(rows.tenders[2].snapshot);
 assert.equal(archive.tender.id,rows.tenders[2].id);
 assert.equal(archive.tender.winner,archive.participants[0].id);
 assert.deepEqual(archive.participants,rows.tender_participants.slice(2));
 assert.ok(archive.offers.every(o=>archive.participants.some(p=>p.id===o.participant_id)));
 assert.deepEqual(archive.events.map(e=>e.type),['created','initial','initial','offer','extended','closed_early','finalized']);
 assert.equal(archive.events[0].detail.source_round_id,archive.events.at(-1).detail.source_round_id);
 assert.ok(rows.tenders.slice(0,2).every(t=>t.status==='closed'&&t.snapshot===null));
});

test('the deterministic proposal can only generate a rollback-only staging transaction',()=>{
 const sql=securityFixtureRehearsal();
 assert.match(sql,/^\s*BEGIN;[\s\S]*ROLLBACK;\s*$/);
 assert.doesNotMatch(sql,/\b(COMMIT|DELETE|TRUNCATE|UPDATE|GRANT)\b|freight_qa_rc20261110/);
 assert.match(sql,/SET LOCAL ROLE freight_qa_task25dec10_runner;/);
 assert.match(sql,/TASK25_FIXTURE_CONTOUR_BUSY/);
 assert.match(sql,/TASK25_FIXTURE_COLLISION/);
 assert.match(sql,/TASK25_FIXTURE_ACTORS_NOT_READY/);
 assert.deepEqual([...sql.matchAll(/^INSERT INTO "freight_qa_task25dec10"\.([a-z_]+)/gm)].map(m=>m[1]),
  ['tenders','tender_participants','tender_offers','tender_events','request_logistics']);
});
