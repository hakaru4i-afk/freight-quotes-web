import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {ownerIntakeWorkflowPinsDigest,reviewedOwnerIntakeWorkflowPins} from '../scripts/release/locked-qa-owner-intake-build.mjs';
import {verifyQaPackageProof} from '../scripts/release/locked-qa-package.mjs';
import {ownerSingleIntakeScope,readQaStagingLock} from '../scripts/release/locked-qa-owner-staging-lock.mjs';
import {digest,verifyRunReceipt,web} from '../scripts/release/locked-release.mjs';


const reviewPath='release/owner-single-intake-build-review.v2.json';
const callerPath='.github/workflows/isolated-qa-oidc-browser.yml';
const callerSource=readFileSync(new URL('../'+callerPath,import.meta.url),'utf8');
const macWorkflow='.github/workflows/mac-prehost-admission.yml';
const macRef=web+'/'+macWorkflow+'@';
function callerPin(source){
  const jobs=source.split('\n  mac-prehost-admission:\n');
  assert.equal(jobs.length,2);
  const gate=jobs[1].split(/\n {0,2}\S/)[0];
  const calls=gate.split('\n').filter(line=>line.startsWith('    uses: '));
  assert.equal(calls.length,1);
  assert.ok(calls[0].startsWith('    uses: '+macRef));
  const sha=calls[0].slice(('    uses: '+macRef).length);
  assert.match(sha,/^(?!0{40}$)[a-f0-9]{40}$/);
  assert.match(gate,/^      surface: isolated-e2e$/m);
  assert.match(gate,/^      budget-profile: isolated-e2e$/m);
  return sha;
}
const macPrehostWorkflowSha=callerPin(callerSource);
const runNamePrefix='Isolated Owner single task intake';
const lock={frontendSha:'e'.repeat(40),backendSha:'f'.repeat(40)};

function fixture(t) {
  const root=mkdtempSync(join(tmpdir(),'reviewed-owner-pins-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const git=(...args)=>execFileSync('git',['-C',root,...args],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
  const write=(path,data)=>writeFileSync(join(root,path),data);
  const commit=message=>{
    git('add','.');
    git('-c','user.name=QA fixture','-c','user.email=qa@example.test','commit','-qm',message);
    return git('rev-parse','HEAD');
  };
  git('init','-q');
  mkdirSync(join(root,'.github','workflows'),{recursive:true});
  mkdirSync(join(root,'release'));
  write(callerPath,callerSource);
  const caller=commit('Synthetic existing direct caller');
  const review={schemaVersion:2,...lock,workflowId:418947981,callerBlob:git('hash-object',callerPath)};
  git('update-ref','refs/remotes/origin/main',caller);
  return {root,review,callerSource,write,commit,git};
}

test('the caller pin matches the runtime lock and the exact immutable workflow bytes',()=>{
  const runtimeLock=JSON.parse(readFileSync(new URL('../.github/actions-runtime-lock.json',import.meta.url),'utf8'));
  const source=execFileSync('git',['--no-replace-objects','show',macPrehostWorkflowSha+':'+macWorkflow]);
  assert.deepEqual(runtimeLock[macRef+macPrehostWorkflowSha],{path:macWorkflow,sha256:digest(source)});
});

test('the protected reviewed direct workflow binds the isolated package to one exact pair',t=>{
  const sample=fixture(t);
  const {root,review,git,write,commit}=sample;
  assert.equal(reviewedOwnerIntakeWorkflowPins(lock,root),undefined);
  write(reviewPath,JSON.stringify(review));
  assert.equal(reviewedOwnerIntakeWorkflowPins(lock,root),undefined,'untracked configuration cannot opt in');
  const head=commit('Synthetic independent review');
  git('update-ref','refs/remotes/origin/main',head);
  const pins=reviewedOwnerIntakeWorkflowPins(lock,root);
  assert.deepEqual(pins,{workflowId:review.workflowId,workflowPath:callerPath,workflowSha:head,
    jobName:'isolated-owner-task-intake',runNamePrefix,macPrehostWorkflowSha});
  assert.equal(Object.isFrozen(pins),true);
  assert.equal(reviewedOwnerIntakeWorkflowPins({...lock,frontendSha:'a'.repeat(40)},root),undefined);
  assert.equal(reviewedOwnerIntakeWorkflowPins({...lock,backendSha:'b'.repeat(40)},root),undefined);
  assert.match(ownerIntakeWorkflowPinsDigest(pins),/^[a-f0-9]{64}$/);

  write(callerPath,sample.callerSource+'# local unstaged bytes\n');
  assert.deepEqual(reviewedOwnerIntakeWorkflowPins(lock,root),pins);
  git('restore',callerPath);
  write('new-file.txt','next workflow head\n');
  const successor=commit('Synthetic head change');
  git('update-ref','refs/remotes/origin/main',successor);
  const next=reviewedOwnerIntakeWorkflowPins(lock,root);
  assert.equal(next.workflowSha,successor);
  assert.notEqual(ownerIntakeWorkflowPinsDigest(pins),ownerIntakeWorkflowPinsDigest(next));

  const reboundSha=(macPrehostWorkflowSha[0]==='a'?'b':'a').repeat(40);
  const rebound=callerSource.replace(macRef+macPrehostWorkflowSha,macRef+reboundSha);
  write(callerPath,rebound);
  git('update-ref','refs/remotes/origin/main',commit('Synthetic controller rebinding'));
  assert.throws(()=>reviewedOwnerIntakeWorkflowPins(lock,root),/OWNER_INTAKE_WORKFLOW_BLOB_MISMATCH/);
  write(reviewPath,JSON.stringify({...review,callerBlob:git('hash-object',callerPath)}));
  git('update-ref','refs/remotes/origin/main',commit('Synthetic exact re-review'));
  const updated=reviewedOwnerIntakeWorkflowPins(lock,root);
  assert.equal(updated.macPrehostWorkflowSha,callerPin(rebound));
  assert.equal(updated.macPrehostWorkflowSha,reboundSha);
  assert.notEqual(ownerIntakeWorkflowPinsDigest(updated),ownerIntakeWorkflowPinsDigest(next));
});

test('rejects a caller blob change, missing ancestry, wrong native ID or drifted direct job',t=>{
  const sample=fixture(t);
  const {root,review,git,write,commit}=sample;
  write(reviewPath,JSON.stringify(review));
  const head=commit('Synthetic independent review');
  assert.throws(()=>reviewedOwnerIntakeWorkflowPins(lock,root));
  git('update-ref','refs/remotes/origin/main',head);
  assert.ok(reviewedOwnerIntakeWorkflowPins(lock,root));

  write(callerPath,sample.callerSource+'# different committed caller\n');
  const changed=commit('Synthetic caller drift');
  git('update-ref','refs/remotes/origin/main',changed);
  assert.throws(()=>reviewedOwnerIntakeWorkflowPins(lock,root),/OWNER_INTAKE_WORKFLOW_BLOB_MISMATCH/);

  write(callerPath,sample.callerSource);
  write(reviewPath,JSON.stringify({...review,workflowId:1}));
  const wrongId=commit('Synthetic wrong workflow ID');
  git('update-ref','refs/remotes/origin/main',wrongId);
  assert.throws(()=>reviewedOwnerIntakeWorkflowPins(lock,root),/OWNER_INTAKE_BUILD_REVIEW_INVALID/);

  write(callerPath,sample.callerSource.replace(runNamePrefix,'Other single task title'));
  write(reviewPath,JSON.stringify({...review,callerBlob:git('hash-object',callerPath)}));
  const floating=commit('Synthetic wrong title on independently pinned bytes');
  git('update-ref','refs/remotes/origin/main',floating);
  assert.throws(()=>reviewedOwnerIntakeWorkflowPins(lock,root),/OWNER_INTAKE_DIRECT_JOB_MISMATCH/);
  assert.ok(callerSource.includes("inputs.diagnostic_mode == 'owner_task_intake' && 'Isolated Owner task intake'"));
});

test('rejects an unpinned Mac workflow or a direct Owner job missing its reviewed gate',t=>{
  const sample=fixture(t);
  const {root,review,git,write,commit}=sample;
  for(const caller of [
    callerSource.replace(macRef+macPrehostWorkflowSha,macRef+'main'),
    callerSource.replace(macRef+macPrehostWorkflowSha,macRef+'0'.repeat(40)),
    callerSource.replace(macRef+macPrehostWorkflowSha,macRef+macPrehostWorkflowSha.slice(1)),
    callerSource.replace(macRef+macPrehostWorkflowSha,macRef.slice(0,-1)),
    callerSource.replace('    uses: '+macRef+macPrehostWorkflowSha+'\n',''),
    callerSource.replace('    uses: '+macRef+macPrehostWorkflowSha,'    uses: '+macRef+macPrehostWorkflowSha+'\n    uses: '+macRef+macPrehostWorkflowSha),
    callerSource.replace(/(\n  isolated-owner-task-intake:\n)    needs: mac-prehost-admission\n/,'$1'),
  ]){
    assert.notEqual(caller,callerSource);
    write(callerPath,caller);
    write(reviewPath,JSON.stringify({...review,callerBlob:git('hash-object',callerPath)}));
    git('update-ref','refs/remotes/origin/main',commit('Synthetic review with mismatched Mac gate'));
    assert.throws(()=>reviewedOwnerIntakeWorkflowPins(lock,root),/OWNER_INTAKE_MAC_ADMISSION_MISMATCH/);
  }
});

test('ordinary QA proofs do not accept unexpected Owner intake pin metadata',()=>{
  const plainProof={sourceCommit:lock.backendSha,qaInputSha256:'c'.repeat(64),entrySha256:'b'.repeat(64),configSha256:'a'.repeat(64)};
  assert.equal(verifyQaPackageProof(plainProof,lock,plainProof.qaInputSha256),plainProof);
  assert.throws(()=>verifyQaPackageProof({...plainProof,ownerIntakeWorkflowPinsSha256:'d'.repeat(64)},lock,
    plainProof.qaInputSha256),/OWNER_INTAKE_QA_PROOF_PINS_MISMATCH/);
});

test('v2 Staging selects the reviewed exact pair without changing the historical lock and cannot authorize Production',t=>{
  const sample=fixture(t);
  const {root,review,git,write,commit}=sample;
  const legacy={frontendSha:'a'.repeat(40),backendSha:'b'.repeat(40)};
  write('owner-task-staging-lock.json',JSON.stringify(legacy));
  write(reviewPath,JSON.stringify(review));
  const head=commit('Synthetic scoped Staging review');
  git('update-ref','refs/remotes/origin/main',head);
  const context={
    GITHUB_ACTIONS:'true',GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_REPOSITORY:web,
    GITHUB_REF:'refs/heads/main',GITHUB_REF_PROTECTED:'true',GITHUB_RUN_ATTEMPT:'1',
    GITHUB_ACTOR:'hakaru4i-afk',GITHUB_ACTOR_ID:'349383214',GITHUB_TRIGGERING_ACTOR:'hakaru4i-afk',
    GITHUB_WORKFLOW_REF:web+'/.github/workflows/locked-qa-staging.yml@refs/heads/main',
    FREIGHT_OWNER_TASK_STAGING_LOCK:'true',
  };
  assert.deepEqual(readQaStagingLock(context,root),legacy);
  const stage={...context,FREIGHT_OWNER_SINGLE_TASK_STAGING_LOCK:'true'};
  assert.deepEqual(readQaStagingLock(stage,root),lock);
  const intake={...stage,GITHUB_WORKFLOW_REF:web+'/'+callerPath+'@refs/heads/main'};
  assert.throws(()=>readQaStagingLock(intake,root),/OWNER_INTAKE_STAGING_CONFIRMATION_REQUIRED/);
  assert.deepEqual(readQaStagingLock({...intake,OWNER_TASK_CONFIRMATION:'ONE NEW OWNER TASK'},root),lock);
  assert.throws(()=>readQaStagingLock({...stage,FREIGHT_ISOLATED_CANDIDATE_LOCK:'true'},root),/OWNER_INTAKE_STAGING_CONTEXT_REQUIRED/);
  assert.throws(()=>readQaStagingLock({...stage,GITHUB_RUN_ATTEMPT:'2'},root),/OWNER_INTAKE_STAGING_CONTEXT_REQUIRED/);
  assert.throws(()=>verifyRunReceipt(lock,'e2e',{scope:ownerSingleIntakeScope,productionAuthorized:false},{}),
    /ISOLATED_CANDIDATE_CANNOT_AUTHORIZE_RELEASE/);
});
