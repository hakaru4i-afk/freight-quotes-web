import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {ownerIntakeWorkflowPinsDigest,reviewedOwnerIntakeWorkflowPins} from '../scripts/release/locked-qa-owner-intake-build.mjs';
import {verifyQaPackageProof} from '../scripts/release/locked-qa-package.mjs';

const reviewPath='release/owner-single-intake-build-review.v2.json';
const callerPath='.github/workflows/owner-single-intake.yml';
const reusablePath='.github/workflows/owner-single-intake-authority.yml';
const repository='hakaru4i-afk/freight-quotes-web';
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
  write(reusablePath,'name: Synthetic proof fixture\non: workflow_call\n');
  const reusableSha=commit('Synthetic reusable workflow');
  const reusableBlob=git('rev-parse',reusableSha+':'+reusablePath);
  const callerSource='jobs:\n  owner-single-intake:\n    uses: '+repository+'/'+reusablePath+'@'+reusableSha+'\n';
  write(callerPath,callerSource);
  const review={schemaVersion:2,...lock,workflowId:12345,callerBlob:git('hash-object',callerPath),reusableSha,reusableBlob};
  git('update-ref','refs/remotes/origin/main',reusableSha);
  return {root,review,callerSource,write,commit,git};
}

test('trusted current caller and reviewed immutable reusable bind the isolated package to one exact pair',t=>{
  const sample=fixture(t);
  const {root,review,git,write,commit}=sample;
  assert.equal(reviewedOwnerIntakeWorkflowPins(lock,root),undefined);
  write(reviewPath,JSON.stringify(review));
  assert.equal(reviewedOwnerIntakeWorkflowPins(lock,root),undefined,'untracked configuration cannot opt in');
  const head=commit('Synthetic independent review');
  git('update-ref','refs/remotes/origin/main',head);
  const pins=reviewedOwnerIntakeWorkflowPins(lock,root);
  assert.deepEqual(pins,{workflowId:review.workflowId,workflowPath:callerPath,workflowSha:head,
    jobWorkflowPath:reusablePath,jobWorkflowSha:review.reusableSha,
    jobName:'owner-single-intake / intake',runNamePrefix:'Owner single CRM intake'});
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
});

test('rejects a caller or child blob change, missing ancestry, or a separately reviewed mutable child ref',t=>{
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
  write(reviewPath,JSON.stringify({...review,reusableBlob:'a'.repeat(40)}));
  const wrongReusable=commit('Synthetic mismatched reusable review');
  git('update-ref','refs/remotes/origin/main',wrongReusable);
  assert.throws(()=>reviewedOwnerIntakeWorkflowPins(lock,root),/OWNER_INTAKE_WORKFLOW_BLOB_MISMATCH/);

  write(callerPath,sample.callerSource.replace('@'+review.reusableSha,'@refs/heads/main'));
  write(reviewPath,JSON.stringify({...review,callerBlob:git('hash-object',callerPath)}));
  const floating=commit('Synthetic floating reusable reference');
  git('update-ref','refs/remotes/origin/main',floating);
  assert.throws(()=>reviewedOwnerIntakeWorkflowPins(lock,root),/OWNER_INTAKE_REUSABLE_PIN_MISMATCH/);
});

test('ordinary QA proofs do not accept unexpected Owner intake pin metadata',()=>{
  const plainProof={sourceCommit:lock.backendSha,qaInputSha256:'c'.repeat(64),entrySha256:'b'.repeat(64),configSha256:'a'.repeat(64)};
  assert.equal(verifyQaPackageProof(plainProof,lock,plainProof.qaInputSha256),plainProof);
  assert.throws(()=>verifyQaPackageProof({...plainProof,ownerIntakeWorkflowPinsSha256:'d'.repeat(64)},lock,
    plainProof.qaInputSha256),/OWNER_INTAKE_QA_PROOF_PINS_MISMATCH/);
});
