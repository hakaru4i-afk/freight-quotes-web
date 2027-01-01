import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {verifyRegistrationBudget,verifyRegistrationAllocation,registrationArtifactBytes,registrationArtifactInventory,registrationNames,p001Lock} from '../scripts/release/mac-p001-registration-budget.mjs';
import {validateFrontendPlan} from '../scripts/release/locked-release.mjs';
const now=Date.parse('2027-01-01T21:00:00.000Z'),time=t=>new Date(t).toISOString();
const subject={number:631,base:'a'.repeat(40),head:'b'.repeat(40),merge:'c'.repeat(40),tree:'d'.repeat(40),ruleset:30958260,revision:time(now-60000)};
const digest=createHash('sha256').update(JSON.stringify(subject)).digest('hex');
const doc={schemaVersion:1,kind:'owner-dashboard-observation',subjectSha256:digest,spendCapMicros:0,spendCapObservationSha256:'e'.repeat(64),meters:[
 {name:'github-hosted-minutes',includedRemaining:0,plannedUpperBound:0,observedAt:time(now-1000),periodEndsAt:time(now+3600000),observationSha256:'f'.repeat(64)},
 {name:'github-artifact-bytes',includedRemaining:registrationArtifactBytes,plannedUpperBound:registrationArtifactBytes,observedAt:time(now-2000),periodEndsAt:time(now+3600000),observationSha256:'1'.repeat(64)}]};
const verify=v=>verifyRegistrationBudget(JSON.stringify(v),subject,now);
test('exact P001 registration subject and actual fresh zero-spend owner declaration are required',()=>{
 const receipt=verify(doc);assert.equal(receipt.subjectSha256,digest);assert.equal(registrationArtifactBytes,4456448);
 assert.throws(()=>verify({...doc,spendCapMicros:1}),/BUDGET_SCOPE/);
 assert.throws(()=>verify({...doc,subjectSha256:'a'.repeat(64)}),/BUDGET_SCOPE/);
 const paid=structuredClone(doc);paid.meters[0].plannedUpperBound=1;assert.throws(()=>verify(paid),/BUDGET_METER/);
 const short=structuredClone(doc);short.meters[1].includedRemaining--;assert.throws(()=>verify(short),/BUDGET_METER/);
 const stale=structuredClone(doc);stale.meters[1].observedAt=time(now-900000);assert.throws(()=>verify(stale),/BUDGET_STALE/);
});
test('each of four actual allocation types checks expiry, exact cap and archive margin before upload',()=>{
 const receipt=verify(doc);
 for(const [kind,n] of [['source-witness',9000],['runtime-receipt',100],['runtime-pages',8192],['source-review-report',4194304]]){
  assert.equal(verifyRegistrationAllocation(receipt,kind,n,now),true);
  assert.throws(()=>verifyRegistrationAllocation(receipt,kind,n,receipt.expiresAt-59000),/ALLOCATION/);
 }
 assert.throws(()=>verifyRegistrationAllocation(receipt,'runtime-pages',8193,now),/ALLOCATION/);
 assert.throws(()=>verifyRegistrationAllocation(receipt,'source-review-report',4194305,now),/ALLOCATION/);
 assert.throws(()=>verifyRegistrationAllocation(receipt,'other',1,now),/ALLOCATION/);
});
test('accepted exact P001 lock and source contract remain frontend-only and non-production-authorized',()=>{
 const lock=JSON.parse(readFileSync('release-lock.json'));assert.deepEqual(lock,p001Lock);
 const path='release/production-reviews/'+lock.frontendSha+'/'+lock.backendSha+'/';
 const review=JSON.parse(readFileSync(path+'contract.json'));
 const evidence=readFileSync(path+'evidence.md');
 assert.equal(createHash('sha256').update(evidence).digest('hex'),review.reviewEvidenceSha256);
 const plan=validateFrontendPlan(lock,review);
 assert.equal(plan.baseline.backendSha,lock.backendSha);
 assert.equal(plan.qa.version,99);
 assert.equal(plan.api.backendSha,lock.backendSha);
 assert.throws(()=>validateFrontendPlan({...lock,backendSha:'a'.repeat(40)},review),/FRONTEND_REVIEW_IDENTITY_INVALID/);
});
test('exact registration artifacts and PR source route are bounded without changing live dispatch',()=>{
 const read=f=>readFileSync('.github/workflows/'+f+'.yml','utf8');
 const release=read('owner-portal-release'),runtime=read('actions-runtime-policy'),inspector=read('inspect-qa-evidence');
 assert.match(inspector,/Recheck fresh P001 source receipt budget before upload/);
 assert.equal((inspector.match(/Verify fresh registration .* budget/g)||[]).length,3);
 assert.equal((runtime.match(/Download admitted native registration/g)||[]).length,2);
 assert.doesNotMatch(runtime,/Confirm fresh registration budget before actual/);
 assert.match(release,/P001_REVIEWED_SOURCE_ONLY_REGISTRATION_NOT_INHERITED_LIVE_ACCEPTANCE/);
 assert.match(release,/P001_REGISTRATION_SOURCE_NOT_VERIFIED/);
 assert.match(release,/Compare rerun source report against exact native registration bytes/);
 assert.match(release,/P001_REGISTRATION_REPORT_DIGEST/);
 assert.doesNotMatch(release,/Retain the exact P001 source-only registration report/);
 assert.match(release,/Retain the Production source review reports\n        if: always\(\) && needs\.mac-prehost-admission\.outputs\.registration-quota == ''/);
 assert.match(release,/locked-release\.mjs publication-backup/);
 assert.match(release,/locked-release-api\.mjs publish/);
 for(const f of ['controlled-sh59-publish','issue47-staging-check','owner-three-registers-stage1','qa-publication-security'])
  assert.match(read(f),/runs-on: [^\n]*registration-quota != ''[^\n]*self-hosted[^\n]*freight-mac-qa[^\n]*ubuntu/);
 const quick=read('pr-quick-checks');
 assert.match(quick,/if: runner.environment == 'github-hosted'\n        uses: actions\/cache/);
 assert.doesNotMatch(quick,/uses: actions\/upload-artifact/);
});

test('native archive inventory binds exactly four actual artifacts and three pre-seal artifacts',()=>{
 const run={id:123,head_sha:subject.head,head_branch:'draft/owner-intake-existing-broker-v2',run_started_at:time(now-10000),status:'completed',updated_at:time(now-1000)};
 const items=Object.values(registrationNames).map((name,i)=>({id:i+1,name,expired:false,size_in_bytes:100,digest:'sha256:'+'a'.repeat(64),created_at:time(now-2000),expires_at:time(now+86400000),workflow_run:{id:run.id,head_sha:run.head_sha,head_branch:run.head_branch,repository_id:1437417858,head_repository_id:1437417858}}));
 assert.equal(Object.keys(registrationArtifactInventory(items,run,now)).length,4);
 assert.equal(Object.keys(registrationArtifactInventory(items.slice(0,3),run,now,{includeWitness:false})).length,3);
 for(const bad of [items.slice(1),[...items,items[0]],items.map((x,i)=>i===1?{...x,id:items[0].id}:x),items.map((x,i)=>i===0?{...x,digest:'unverified'}:x),items.map((x,i)=>i===0?{...x,expired:true}:x),items.map((x,i)=>i===0?{...x,size_in_bytes:65537}:x),items.map((x,i)=>i===0?{...x,workflow_run:{...x.workflow_run,id:124}}:x)])
   assert.throws(()=>registrationArtifactInventory(bad,run,now),/ARTIFACT_/);
});
