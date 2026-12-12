import assert from 'node:assert/strict';
import test from 'node:test';
import {task25} from '../scripts/release/locked-qa-task25.mjs';
import {verifyTask25SecurityFixtures} from '../scripts/release/locked-qa-task25-fixtures.mjs';

const lock={frontendSha:task25.frontendSha,backendSha:task25.backendSha};
const ok=(matching,linked_award_ready=true)=>Response.json([{matching,linked_award_ready}]);
test('requires all three fixed synthetic cases in dedicated staging on provider read-only surface',async()=>{
 let n=0;
 const request=async (url,options)=>{
  n++;
  assert.equal(options.headers.Authorization,'Bearer fixture');
  assert.equal(url,'https://api.supabase.com/v1/projects/'+task25.project+'/database/query/read-only');
  const {query}=JSON.parse(options.body);
  assert.match(query,/JOIN "freight_qa_task25dec10"\.tenders/);
  assert.match(query,/t\.status=e\.status/);
  assert.match(query,/linked_auction_bid_guard[\s\S]*AS linked_award_ready/);
  assert.match(query,/e\.participants = \(SELECT array_agg/);
  assert.doesNotMatch(query,/\b(INSERT|DELETE|UPDATE|DROP)\b|freight_qa_rc20261110/i);
  return ok(3);
 };
 await verifyTask25SecurityFixtures(lock,'fixture',request);
 await assert.rejects(verifyTask25SecurityFixtures({...lock,backendSha:'0'.repeat(40)},'fixture',request),/CONTEXT_REQUIRED/);
 await assert.rejects(verifyTask25SecurityFixtures(lock,undefined,request),/CONTEXT_REQUIRED/);
 assert.equal(n,1);
});
test('a missing fixture or denied readback blocks dedicated FULL',async()=>{
 await assert.rejects(verifyTask25SecurityFixtures(lock,'fixture',async()=>ok(3,false)),/LINKED_AWARD_SCHEMA_NOT_READY/);
 await assert.rejects(verifyTask25SecurityFixtures(lock,'fixture',async()=>ok(0)),/MISSING:0\/3/);
 await assert.rejects(verifyTask25SecurityFixtures(lock,'fixture',async()=>ok('3')),/READBACK_INVALID/);
 await assert.rejects(verifyTask25SecurityFixtures(lock,'fixture',async()=>new Response(null,{status:403})),/READBACK_HTTP_403/);
});
