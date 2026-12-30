import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {qaGroupDependencies} from '../scripts/release/qa-impact-plan.mjs';
import {reconcileGroups} from '../scripts/release/qa-group-evidence.mjs';
import {selectRealQaJob,selectRetry,verifySelectedOutcomes} from '../scripts/release/qa-select-retry.mjs';
import {verifyReuseRelease} from '../scripts/release/qa-reuse-policy.mjs';

const source='709b534eb4cdec903dee690a73ca0d0cec630d83';
const reviewed='d891a5f6601b324dd1778d8d1063181c1450dfda';
const target='5'.repeat(40);
const lock={frontendSha:'fca0c22ea9fa4f630dc72c3e4997a1cba9304e9a',backendSha:'6cddebe066eebe6d1c07876d7349eae9acf023d2'};
const selector='scripts/release/qa-select-retry.mjs';
const policy='scripts/release/qa-reuse-policy.mjs';
const publisher='scripts/release/locked-release.mjs';
const testPath='tests/qa-sh91-quota-continuation.test.mjs';
const map50='tests/map50-real-scenario.mjs';
const browser='tests/task12-isolated-browser.e2e.mjs';
const historicalTest='tests/qa-exact-pair-continuation.test.mjs';
const previous=[
 ['M','.github/workflows/locked-backend-regression.yml'],
 ['A','scripts/release/fixtures/sh91-quota/owner-command-center-browser.test.mjs'],
 ['M','scripts/release/locked-browser-fixtures.mjs'],
 ['M',publisher],['M','tests/issue47-owner-cabinets.test.mjs'],['M','tests/locked-release.test.mjs']
];
const extension=[['M',selector],['M',policy],['M',publisher],['M',map50],['M',browser],['M',historicalTest],['A',testPath]];
const priorBlobs={
 [selector]:'9589664a7a1e7135218b0f1d8d318fcac03ea4f8',
 [policy]:'0d43cbf2704bdb7e06488ac4fe029dcf9107e921',
 [publisher]:'5a5c5ea7af8b0a5fb3b52c87a5f91daccc243b70',
 [map50]:'4cee4a2ca03f2b2552db81647e06bcb857014a6a',
 [browser]:'8ac648538f15ad58c42b56120dc9fa06fc16f782',
 [historicalTest]:'5438ee29a7e7dcee0fc3533e71578be779ab9b45'
};
// These blobs belong to the reviewed historical target, not the working tree.
const historicalTargetBlobs={
 [selector]:'4ccf66109dba67234606555960146c6b61ec9687',
 [publisher]:'468778c7f159da593df860cb9415b5415b83d313',
 [testPath]:'3bc9ad53581f4542f6de6e9541a406df63ee8783'
};
const raw=rows=>rows.map(([status,path])=>`:${status==='A'?'000000':'100644'} 100644 1234567 abcdef0 ${status}\0${path}\0`).join('');
const blob=path=>{
 const bytes=readFileSync(new URL('../'+path,import.meta.url));
 return createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
};
function exactGit({extra=[], wrongBlob='', wrongPriorBlob='', brokenAncestry=false}={}){
 return (command,...args)=>{
  if(command==='show'&&args[0].endsWith(':release-lock.json'))return JSON.stringify(lock);
  if(command==='merge-base'){
   if(brokenAncestry&&args[1]===reviewed)throw Error('UNREVIEWED_DESCENT');
   return '';
  }
  if(command==='diff'){
   const before=args.at(-3),after=args.at(-2);
   if(before===after)return '';
   if(after===reviewed)return raw(previous);
   if(before===reviewed)return raw([...extension,...extra]);
   assert.equal(before,source);
   return raw([...previous,...extension.filter(([,path])=>path!==publisher),...extra]);
  }
  if(command==='rev-parse'){
   if(args[0].endsWith(':test'))return 'b'.repeat(40);
   const [commit,path]=args[0].split(':');
   if(commit===reviewed)return path===wrongPriorBlob?'a'.repeat(40):priorBlobs[path];
   assert.equal(commit,target);
   return path===wrongBlob?'a'.repeat(40):historicalTargetBlobs[path]??blob(path);
  }
  throw Error('UNEXPECTED_GIT_CALL:'+command);
 };
}

const repository='hakaru4i-afk/freight-quotes-web';
const run={id:52632948970,run_attempt:1,head_sha:source,repository:{full_name:repository},
 head_repository:{full_name:repository},head_branch:'main',event:'workflow_dispatch',
 path:'.github/workflows/isolated-qa-oidc-browser.yml',actor:{login:'hakaru4i-afk'},triggering_actor:{login:'hakaru4i-afk'},
 status:'completed',conclusion:'failure',run_started_at:'2026-12-29T23:02:55Z',updated_at:'2026-12-29T23:51:50Z'};
const steps=['Verify the live staging assets and deployed isolated API before opening sessions','Verify real QA sessions and role identities',
 'Record exact full-run retry source','Close issued synthetic QA credentials and revoke their sessions','Verify revocation and remove private runner files'];
const job=(name,conclusion)=>({name,conclusion,status:'completed',run_id:run.id,run_attempt:1,head_sha:source,
 steps:steps.map(name=>({name,conclusion:'success'}))});
const real=job('real-qa','failure');
const jobs=[real,...['broker-probe','isolated-owner-task-handoff','isolated-owner-task-intake','maintenance-rehearsal','task25-probe',
 'task25-readback-diagnostic','verify-isolated-candidate-phases'].map(name=>job(name,'skipped'))];
const inventory=jobs=>({total_count:jobs.length,jobs});
const digest='a'.repeat(64);
const before={...lock,sourceCommit:lock.backendSha,observedAt:'2026-12-29T23:03:20Z',
 bundle:digest,qaEntrySha256:digest,qaInputSha256:digest,deployment:{bundle:digest,version:99},
 activeRuntimePair:{...lock,environment:'staging',productionAuthorized:false,assets:{'app.js':digest}}};
const after={...before,observedAt:'2026-12-29T23:50:20Z'};
const outcomes=Object.fromEntries(Object.keys(qaGroupDependencies).map(group=>[group,'success']));
Object.assign(outcomes,{MAP50:'failure',BUSINESS_API:'failure',MODE_MATRIX:'skipped',TENDER_PDF:'skipped',SITE_AUDIT:'skipped'});
const receipt={kind:'full-retry-source-v1',runId:String(run.id),attempt:'1',workflowSha:source,lock,before,after,outcomes};
const runtime={...before,observedAt:'2026-12-29T23:55:20Z'};
const input={run,job:real,receipt,lock,runtime,workflowSha:target,now:Date.parse('2026-12-29T23:56:00Z')};

test('only the exact failed quota checkpoint can cross revisions with the current job inventory',()=>{
 assert.equal(selectRealQaJob(inventory(jobs),{run,workflowSha:target}),real);
 for(const wrong of [{...run,id:52632948971},{...run,run_attempt:2},{...run,conclusion:'success'}])
  assert.throws(()=>selectRealQaJob(inventory(jobs),{run:wrong,workflowSha:target}),/RETRY_SH91_QUOTA_CHECKPOINT_IDENTITY_REQUIRED/);
 assert.throws(()=>selectRealQaJob(inventory(jobs.slice(0,-1)),{run,workflowSha:target}),/RETRY_CURRENT_JOB_INVENTORY_MISMATCH/);
 assert.throws(()=>selectRealQaJob(inventory([real,{...jobs[1],conclusion:'success'},...jobs.slice(2)]),{run,workflowSha:target}),/RETRY_UNEXPECTED_AUXILIARY_JOB/);
});

test('exact quota continuation replays the audit producers and binds cumulative publication to the original attempt',()=>{
 const git=exactGit();
 const plan=selectRetry({...input,git});
 assert.equal(plan.releaseAuthorized,false);
 assert.equal(plan.sourceRunId,String(run.id));
 assert.equal(plan.sourceAttempt,'1');
 assert.equal(plan.retry.length,16);
 assert.deepEqual(plan.carry,['CABINET_READ','NOV14','API_PERFORMANCE','SECURITY','OWNER_ALIGNMENT','PRIVATE_DENIALS','CABINET_MATRIX','PREVIOUS_UI_COMPATIBILITY']);
 assert.deepEqual(plan.reuse.invalidated,['MAP50']);
 const retry=Object.fromEntries(Object.keys(outcomes).map(name=>[name,plan.retry.includes(name)?'success':'skipped']));
 verifySelectedOutcomes(plan,retry);
 const groupSources=reconcileGroups(outcomes,retry,plan);
 assert.equal(groupSources.SITE_AUDIT,'retry');
 assert.equal(groupSources.NOV14,'base');
 const release={proof:plan.reuse,sourceWorkflowSha:source,targetWorkflowSha:target,sourceRunId:String(run.id),sourceAttempt:'1',lock,groupSources};
 assert.equal(verifyReuseRelease(release,git),true);
 assert.throws(()=>verifyReuseRelease({...release,groupSources:{...groupSources,MAP50:'base'}},git),/REUSE_CHANGED_GROUP_CARRIED:MAP50/);
 assert.throws(()=>verifyReuseRelease({...release,sourceRunId:'52632948971'},git),/REUSE_SH91_QUOTA_CHECKPOINT_IDENTITY_REQUIRED/);
 assert.throws(()=>verifyReuseRelease({...release,sourceAttempt:'2'},git),/REUSE_SH91_QUOTA_CHECKPOINT_IDENTITY_REQUIRED/);
 assert.throws(()=>verifySelectedOutcomes(plan,{...retry,MAP50:'failure'}),/RETRY_REQUIRED_GROUP_NOT_PASSED/);
});

test('pending artifacts, absent cleanup, changed runtime and unreviewed Git changes cannot be reused',()=>{
 const git=exactGit();
 assert.throws(()=>selectRetry({...input,git,receipt:{...receipt,kind:'pending-retry-source-v1'}}),/full-retry-source-v1/);
 assert.throws(()=>selectRetry({...input,git,job:{...real,steps:real.steps.slice(0,-1)}}),/RETRY_SOURCE_STEP_NOT_PASSED/);
 assert.throws(()=>selectRetry({...input,git,runtime:{...runtime,deployment:{...runtime.deployment,version:100}}}),/REUSE_RUNTIME_CHANGED/);
 for(const path of [selector,publisher,testPath,map50,browser,historicalTest])assert.throws(()=>selectRetry({...input,git:exactGit({wrongBlob:path})}),/REUSE_SH91_QUOTA_UNREVIEWED_TRANSITION/);
 assert.throws(()=>selectRetry({...input,git:exactGit({wrongPriorBlob:browser})}),/REUSE_SH91_QUOTA_UNREVIEWED_TRANSITION/);
 for(const path of ['.github/workflows/isolated-qa-oidc-browser.yml','test/app.js'])
  assert.throws(()=>selectRetry({...input,git:exactGit({extra:[['M',path]]})}),/REUSE_SH91_QUOTA_UNREVIEWED_TRANSITION/);
 assert.throws(()=>selectRetry({...input,git:exactGit({brokenAncestry:true})}),/UNREVIEWED_DESCENT/);
});

test('the two incomplete selected retries cannot supply either proof',()=>{
 for(const [id,head_sha] of [
  [52642414033,'9cdbf70d51b57b232803b0c23c6dbef7d365447d'],
  [52647078631,'737d28d1663bfaef69afe4869b7da160fed3f2e2']
 ]){
  const retryRun={...run,id,head_sha};
  const retryJobs=jobs.map(entry=>({...entry,run_id:id,head_sha}));
  assert.throws(()=>selectRealQaJob(inventory(retryJobs),{run:retryRun,workflowSha:target}),/RETRY_UNEXPECTED_AUXILIARY_JOB/);
  const incompleteJob={...retryJobs[0],steps:real.steps.map(step=>step.name==='Record exact full-run retry source'?{...step,conclusion:'skipped'}:step)};
  const retryReceipt={...receipt,kind:'selected-retry-result-v1',runId:String(id),workflowSha:head_sha};
  const retryInput={...input,run:retryRun,job:incompleteJob,receipt:retryReceipt,workflowSha:head_sha};
  assert.throws(()=>selectRetry(retryInput),/RETRY_SOURCE_STEP_NOT_PASSED:Record exact full-run retry source/);
  assert.throws(()=>selectRetry({...retryInput,job:retryJobs[0]}),/full-retry-source-v1/);
 }

 const plan=selectRetry({...input,git:exactGit()});
 const partial=Object.fromEntries(Object.keys(outcomes).map(name=>[name,plan.retry.includes(name)?'success':'skipped']));
 Object.assign(partial,{MAP50:'failure',SITE_AUDIT:'skipped'});
 assert.throws(()=>verifySelectedOutcomes(plan,partial),/RETRY_REQUIRED_GROUP_NOT_PASSED/);
 assert.throws(()=>reconcileGroups(outcomes,partial,plan),/QA_RETRY_NOT_PASSED:MAP50/);
});
