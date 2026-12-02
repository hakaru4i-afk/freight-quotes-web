// Cross-revision reuse is deliberately limited to independently attested,
// byte-identical application runtime and explicitly reviewed test-only changes.
// A changed API, shared runtime asset, workflow or unknown file requires new QA.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {parseRaw,qaGroupDependencies} from './qa-impact-plan.mjs';
const sha=/^[a-f0-9]{40}$/;
const sha64=/^[a-f0-9]{64}$/;
const gitDefault=(...args)=>execFileSync('git',args,{encoding:'utf8',timeout:30000,maxBuffer:32*1024*1024});
const ordinary=new Set(['README.md','docs/locked-release-evidence.md','release-lock.json']);
const testGroups=Object.freeze({
 'tests/production-previous-ui-compatibility.e2e.mjs':['PREVIOUS_UI_COMPATIBILITY'],
 'tests/issue99-real-performance.mjs':['API_PERFORMANCE'],
 'tests/site-audit-real.e2e.mjs':['SITE_AUDIT'],
 'tests/security-gate-real.e2e.mjs':['SECURITY'],
 'tests/map50-published-chain.e2e.mjs':['MAP50'],
 'tests/alignment-real-scenarios.mjs':['OWNER_ALIGNMENT','PRIVATE_DENIALS'],
 'scripts/release/retry-cabinet-matrix.mjs':['CABINET_MATRIX']
});
function validateLock(lock){
 assert.ok(lock&&Object.keys(lock).sort().join(',')==='backendSha,frontendSha'&&sha.test(lock.frontendSha)&&sha.test(lock.backendSha),'REUSE_LOCK_INVALID');
}
function diff(git,base,head){
 git('merge-base','--is-ancestor',base,head);
 return parseRaw(git('diff','--raw','-z','--no-renames','--no-ext-diff','--ignore-submodules=none',base,head,'--'));
}
export function verifyReuseGit({sourceWorkflowSha,targetWorkflowSha,sourceLock,targetLock},git=gitDefault){
 validateLock(sourceLock);validateLock(targetLock);
 assert.ok(sha.test(sourceWorkflowSha)&&sha.test(targetWorkflowSha)&&sourceWorkflowSha!==targetWorkflowSha,'REUSE_WORKFLOW_IDENTITY_INVALID');
 assert.equal(sourceLock.backendSha,targetLock.backendSha,'REUSE_BACKEND_CHANGED');
 assert.deepEqual(JSON.parse(git('show',sourceWorkflowSha+':release-lock.json')),sourceLock,'REUSE_SOURCE_LOCK_MISMATCH');
 assert.deepEqual(JSON.parse(git('show',targetWorkflowSha+':release-lock.json')),targetLock,'REUSE_TARGET_LOCK_MISMATCH');
 git('merge-base','--is-ancestor',sourceLock.frontendSha,sourceWorkflowSha);
 git('merge-base','--is-ancestor',targetLock.frontendSha,targetWorkflowSha);
 const workflowChanges=diff(git,sourceWorkflowSha,targetWorkflowSha);
 const frontendChanges=diff(git,sourceLock.frontendSha,targetLock.frontendSha);
 const invalidated=new Set();
 for(const entry of [...workflowChanges,...frontendChanges]){
  assert.ok(entry.status==='M'&&entry.oldMode==='100644'&&entry.newMode==='100644','REUSE_UNREVIEWED_CHANGE:'+entry.path);
  if(ordinary.has(entry.path))continue;
  assert.ok(Object.hasOwn(testGroups,entry.path),'REUSE_UNREVIEWED_CHANGE:'+entry.path);
  for(const name of testGroups[entry.path]){assert.ok(Object.hasOwn(qaGroupDependencies,name));invalidated.add(name);}
 }
 // Even a reviewed diff cannot carry a modified executable staging tree.
 // The explicit allowlist also rejects root application, shared harness, CI,
 // configuration and compiler changes before this equality check.
 const sourceTree=git('rev-parse',sourceLock.frontendSha+':test').trim();
 const targetTree=git('rev-parse',targetLock.frontendSha+':test').trim();
 assert.ok(sha.test(sourceTree)&&sourceTree===targetTree,'REUSE_STAGING_TREE_CHANGED');
 return {kind:'qa-reuse-v1',sourceWorkflowSha,targetWorkflowSha,sourceLock,targetLock,
  workflowChanges:workflowChanges.map(x=>x.path).sort(),frontendChanges:frontendChanges.map(x=>x.path).sort(),
  stagingTree:sourceTree,invalidated:[...invalidated].sort()};
}
export function verifyReuseRuntime(source,target,proof){
 for(const [runtime,lock] of [[source,proof.sourceLock],[target,proof.targetLock]]){
  assert.equal(runtime.frontendSha,lock.frontendSha);
  assert.equal(runtime.backendSha,lock.backendSha);
  assert.equal(runtime.sourceCommit,lock.backendSha);
  assert.equal(runtime.activeRuntimePair?.frontendSha,lock.frontendSha);
  assert.equal(runtime.activeRuntimePair?.backendSha,lock.backendSha);
  assert.equal(runtime.activeRuntimePair?.environment,'staging');
  assert.equal(runtime.activeRuntimePair?.productionAuthorized,false);
  assert.ok(sha64.test(runtime.bundle)&&sha64.test(runtime.qaEntrySha256)&&sha64.test(runtime.qaInputSha256),'REUSE_RUNTIME_DIGEST_MISSING');
  assert.ok(runtime.activeRuntimePair.assets&&Object.values(runtime.activeRuntimePair.assets).every(x=>sha64.test(x)),'REUSE_ASSET_DIGEST_MISSING');
  assert.ok(runtime.deployment&&runtime.deployment.bundle===runtime.bundle,'REUSE_DEPLOYMENT_MISSING');
 }
 // All attested runtime fields (including deployed backend identity, version,
 // hashes, environment and assets) remain identical. Only the frontend commit
 // label and observation timestamp may differ.
 const identity=({observedAt,frontendSha,activeRuntimePair,...rest})=>{
  const {frontendSha:label,...pair}=activeRuntimePair;return {...rest,activeRuntimePair:pair};
 };
 assert.deepEqual(identity(source),identity(target),'REUSE_RUNTIME_CHANGED');
 return true;
}
export function verifyReuseRelease({proof,sourceWorkflowSha,targetWorkflowSha,lock,groupSources},git=gitDefault){
 assert.ok(proof?.kind==='qa-reuse-v1','REUSE_RELEASE_PROOF_MISSING');
 const expected=verifyReuseGit({sourceWorkflowSha,targetWorkflowSha,sourceLock:proof.sourceLock,targetLock:lock},git);
 assert.deepEqual(proof,expected,'REUSE_RELEASE_PROOF_CHANGED');
 for(const name of expected.invalidated)assert.equal(groupSources[name],'retry','REUSE_CHANGED_GROUP_CARRIED:'+name);
 return true;
}
