import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {verifyReuseGit} from '../scripts/release/qa-reuse-policy.mjs';
import {selectRealQaJob} from '../scripts/release/qa-select-retry.mjs';

const source='3b1634926ce8caa342cf838ad0436c23120d5567';
const reviewed='1c6fa64fcaf133317b3734dae9e3952558ffad88';
const target='5'.repeat(40);
const lock={frontendSha:'1f1e84b959ddef51684f522e80f081692888a70b',backendSha:'c7115d838505feae0421122c97033a9e29df4764'};
const repository='hakaru4i-afk/freight-quotes-web';
const selector='scripts/release/qa-select-retry.mjs';
const policy='scripts/release/qa-reuse-policy.mjs';
const regression='tests/qa-exact-pair-continuation.test.mjs';
const previousPaths=[
 ['M','.github/workflows/pr-quick-checks.yml'],
 ['A',`release/production-reviews/${lock.frontendSha}/${lock.backendSha}/contract.json`],
 ['A',`release/production-reviews/${lock.frontendSha}/${lock.backendSha}/evidence.md`],
 ['M','scripts/release/locked-browser-fixtures.mjs'],
 ['M','tests/owner-offer-status-clarity-sh70.test.mjs']
];
const extension=[['M',selector],['M',policy],['A',regression]];
// Model the older reviewed commit's bytes. Later selector or test changes
// must not cause the historical proof fixture to point at the current files.
const historicalExtensionBlobs={
 [selector]:'9589664a7a1e7135218b0f1d8d318fcac03ea4f8',
 [regression]:'5438ee29a7e7dcee0fc3533e71578be779ab9b45'
};
const raw=rows=>rows.map(([status,path])=>`:${status==='A'?'000000':'100644'} 100644 1234567 abcdef0 ${status}\0${path}\0`).join('');
const fileBlob=path=>{
 const bytes=readFileSync(new URL('../'+path,import.meta.url));
 return createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
};

function reviewedGit({extra=[], wrongBlob='', brokenAncestry=false}={}){
 return (command,...args)=>{
  if(command==='show'&&args[0].endsWith(':release-lock.json'))return JSON.stringify(lock);
  if(command==='merge-base'){
   if(brokenAncestry&&args[1]===reviewed)throw Error('UNREVIEWED_DESCENT');
   return '';
  }
  if(command==='diff'){
   const before=args.at(-3),after=args.at(-2);
   if(before===after)return '';
   return raw(before===reviewed?[...extension,...extra]:[...previousPaths,...extension,...extra]);
  }
  if(command==='rev-parse'){
   if(args[0].endsWith(':test'))return 'b'.repeat(40);
   const path=args[0].slice(41);
   return path===wrongBlob?'a'.repeat(40):historicalExtensionBlobs[path]??fileBlob(path);
  }
  throw Error('UNEXPECTED_GIT_CALL:'+command);
 };
}

test('admit the exact Staging unchanged through the two unrelated reviewed PRs',()=>{
 const input={sourceWorkflowSha:source,targetWorkflowSha:target,sourceLock:lock,targetLock:lock};
 const proof=verifyReuseGit(input,reviewedGit());
 assert.deepEqual(proof.invalidated,[]);
 assert.deepEqual(proof.frontendChanges,[]);
 assert.deepEqual(proof.workflowChanges,[...previousPaths,...extension].map(([,path])=>path).sort());
 assert.throws(()=>verifyReuseGit(input,reviewedGit({wrongBlob:selector})),/REUSE_UNREVIEWED_CHANGE/);
 assert.throws(()=>verifyReuseGit(input,reviewedGit({extra:[['M','.github/workflows/isolated-qa-oidc-browser.yml']]})),/REUSE_UNREVIEWED_CHANGE/);
 assert.throws(()=>verifyReuseGit(input,reviewedGit({brokenAncestry:true})),/UNREVIEWED_DESCENT/);
 assert.throws(()=>verifyReuseGit({...input,sourceWorkflowSha:'9'.repeat(40)},reviewedGit()),/REUSE_UNREVIEWED_CHANGE/);
});

test('checkpoint identity admits only its complete protected job inventory',()=>{
 const run={id:52555818169,run_attempt:1,head_sha:source,repository:{full_name:repository},
  head_repository:{full_name:repository},head_branch:'main',event:'workflow_dispatch',
  path:'.github/workflows/isolated-qa-oidc-browser.yml',actor:{login:'hakaru4i-afk'},
  triggering_actor:{login:'hakaru4i-afk'},status:'completed',conclusion:'failure'};
 const job=(name,conclusion)=>({name,conclusion,status:'completed',run_id:run.id,run_attempt:1,head_sha:source});
 const real=job('real-qa','failure');
 const jobs=[real,...['broker-probe','isolated-owner-task-handoff','isolated-owner-task-intake','maintenance-rehearsal','task25-probe','task25-readback-diagnostic','verify-isolated-candidate-phases'].map(name=>job(name,'skipped'))];
 const inventory=jobs=>({total_count:jobs.length,jobs});
 assert.equal(selectRealQaJob(inventory(jobs),{run,workflowSha:target}),real);
 for(const wrong of [{...run,id:52555818168},{...run,run_attempt:2}]){
  for(const rows of [jobs,[real]])assert.throws(()=>selectRealQaJob(inventory(rows),{run:wrong,workflowSha:target}),/RETRY_EXACT_PAIR_CHECKPOINT_IDENTITY_REQUIRED/);
 }
 assert.throws(()=>selectRealQaJob(inventory(jobs.slice(0,-1)),{run,workflowSha:target}),/RETRY_CURRENT_JOB_INVENTORY_MISMATCH/);
 assert.throws(()=>selectRealQaJob(inventory([real,{...jobs[1],conclusion:'success'},...jobs.slice(2)]),{run,workflowSha:target}),/RETRY_UNEXPECTED_AUXILIARY_JOB/);
});
