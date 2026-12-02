// Cross-revision reuse is deliberately limited to independently attested,
// byte-identical application runtime and explicitly reviewed test-only changes.
// An unreviewed API, shared runtime asset, workflow or unknown file requires new QA.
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
// Backend reuse requires a separately reviewed immutable transition. The
// record is loaded from the exact trusted workflow commit, never from a receipt.
// An unreviewed API commit, source pair, or harness change still fails closed.
const reviewPath='release/qa-reviewed-backend-transitions.json';
const safeMetadata=new Set([reviewPath,'release-lock.json','release/release-notes.json']);
function backendReview(input,git){
 let doc;
 try{doc=JSON.parse(git('show',input.targetWorkflowSha+':'+reviewPath));}catch{throw Error('REUSE_BACKEND_CHANGED');}
 assert.equal(doc.schemaVersion,1,'REUSE_BACKEND_CHANGED:REUSE_REVIEW_SCHEMA_INVALID');
 assert.ok(Array.isArray(doc.transitions),'REUSE_REVIEW_INVALID');
 const found=doc.transitions.filter(r=>r.sourceWorkflowSha===input.sourceWorkflowSha&&
   r.sourceLock?.frontendSha===input.sourceLock.frontendSha&&r.sourceLock?.backendSha===input.sourceLock.backendSha&&
   r.targetLock?.frontendSha===input.targetLock.frontendSha&&r.targetLock?.backendSha===input.targetLock.backendSha);
 assert.equal(found.length,1,'REUSE_BACKEND_CHANGED');
 const r=found[0];validateLock(r.sourceLock);validateLock(r.targetLock);
 assert.ok(sha.test(r.reviewedHarnessSha)&&sha.test(r.beforeBlob)&&sha.test(r.afterBlob)&&r.beforeBlob!==r.afterBlob,'REUSE_REVIEW_IDENTITY_INVALID');
 assert.equal(r.sourcePath,'src/transport-application/index.ts');
 assert.ok(Array.isArray(r.functions)&&r.functions.length>0&&new Set(r.functions).size===r.functions.length&&r.functions.every(n=>/^[A-Za-z][A-Za-z0-9_]*$/.test(n)),'REUSE_REVIEW_FUNCTIONS_INVALID');
 assert.ok(Array.isArray(r.invalidated)&&r.invalidated.length>0&&new Set(r.invalidated).size===r.invalidated.length&&r.invalidated.every(n=>Object.hasOwn(qaGroupDependencies,n)),'REUSE_REVIEW_GROUPS_INVALID');
 assert.ok(typeof r.review==='string'&&r.review.length>0,'REUSE_REVIEW_REASON_MISSING');
 for(const name of ['SECURITY','SELECTION','TENDER_PDF','API_PERFORMANCE','PREVIOUS_UI_COMPATIBILITY'])assert.ok(r.invalidated.includes(name),'REUSE_PDF_DEPENDENCY_MISSING:'+name);
 git('merge-base','--is-ancestor',input.sourceWorkflowSha,r.reviewedHarnessSha);
 for(const entry of diff(git,r.reviewedHarnessSha,input.targetWorkflowSha)){
  assert.ok(safeMetadata.has(entry.path)&&['A','M'].includes(entry.status)&&entry.newMode==='100644'&&(entry.status==='A'||entry.oldMode==='100644'),'REUSE_HARNESS_CHANGED_AFTER_REVIEW:'+entry.path);
 }
 return r;
}
// The isolated selector and compiler have the exact Backend repository checked
// out. Re-derive the reviewed scope from those immutable Git objects rather
// than treating a path name, description, or caller-provided digest as proof.
const backendGitDefault=(...args)=>execFileSync('git',['-C','candidate-backend',...args],{encoding:'utf8',timeout:30000,maxBuffer:32*1024*1024});
export function verifyReviewedBackendSource(review,git=backendGitDefault){
 const before=review.sourceLock.backendSha,after=review.targetLock.backendSha;
 const changes=diff(git,before,after);
 assert.deepEqual(changes.map(x=>[x.path,x.status,x.oldMode,x.newMode]).sort((a,b)=>a[0].localeCompare(b[0])),[
  ['src/transport-application/index.ts','M','100644','100644'],
  ['tests/management-report-pdf-performance.test.mjs','A','000000','100644']
 ],'REUSE_BACKEND_UNREVIEWED_FILES');
 assert.equal(git('rev-parse',before+':'+review.sourcePath).trim(),review.beforeBlob,'REUSE_BACKEND_SOURCE_BLOB_MISMATCH');
 assert.equal(git('rev-parse',after+':'+review.sourcePath).trim(),review.afterBlob,'REUSE_BACKEND_TARGET_BLOB_MISMATCH');
 const names=['offerRenderPdf','managementReportPdf'];
 assert.deepEqual(review.functions,names,'REUSE_BACKEND_UNREVIEWED_FUNCTIONS');
 const split=s=>{
  const bounds=['  function offerRenderPdf(blocks, fonts, meta) {','  const FREIGHT_ACCESS_CATALOG','  function managementReportPdf(d, font) {','  const freightReports'].map(n=>{
   const at=s.indexOf(n);assert.ok(at>=0&&s.indexOf(n,at+n.length)<0,'REUSE_BACKEND_FUNCTION_BOUNDARY_INVALID');return at;
  });
  assert.ok(bounds.every((x,i)=>!i||x>bounds[i-1]),'REUSE_BACKEND_FUNCTION_BOUNDARY_ORDER');
  const [a,b,c,d]=bounds;
  return {stable:[s.slice(0,a),s.slice(b,c),s.slice(d)],changed:[s.slice(a,b),s.slice(c,d)]};
 };
 const old=split(git('show',before+':'+review.sourcePath)),next=split(git('show',after+':'+review.sourcePath));
 assert.deepEqual(old.stable,next.stable,'REUSE_BACKEND_OUTSIDE_REVIEWED_FUNCTIONS_CHANGED');
 assert.ok(old.changed.every((x,i)=>x!==next.changed[i]),'REUSE_BACKEND_FUNCTION_DIFF_MISSING');
 return true;
}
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
 const review=sourceLock.backendSha===targetLock.backendSha?null:backendReview({sourceWorkflowSha,targetWorkflowSha,sourceLock,targetLock},git);
 assert.deepEqual(JSON.parse(git('show',sourceWorkflowSha+':release-lock.json')),sourceLock,'REUSE_SOURCE_LOCK_MISMATCH');
 assert.deepEqual(JSON.parse(git('show',targetWorkflowSha+':release-lock.json')),targetLock,'REUSE_TARGET_LOCK_MISMATCH');
 git('merge-base','--is-ancestor',sourceLock.frontendSha,sourceWorkflowSha);
 git('merge-base','--is-ancestor',targetLock.frontendSha,targetWorkflowSha);
 const workflowChanges=diff(git,sourceWorkflowSha,targetWorkflowSha);
 const frontendChanges=diff(git,sourceLock.frontendSha,targetLock.frontendSha);
 const invalidated=new Set(review?.invalidated??[]);
 for(const entry of review?[]:[...workflowChanges,...frontendChanges]){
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
  stagingTree:sourceTree,invalidated:[...invalidated].sort(),...(review?{backendReview:review}:{})};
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
 if(!proof.backendReview)assert.deepEqual(identity(source),identity(target),'REUSE_RUNTIME_CHANGED');
 else{
  // Both deployments must be independently attested in their original runs.
  // Only the reviewed Backend identity may differ, never the served UI assets,
  // isolated project/function, deployment identifier root, or environment.
  assert.deepEqual(proof.backendReview.sourceLock,proof.sourceLock);
  assert.deepEqual(proof.backendReview.targetLock,proof.targetLock);
  for(const runtime of [source,target]){
   const d=runtime.deployment,p=runtime.activeRuntimePair;
   assert.equal(d.project,'ibclzdkxiozbzmniiygv');assert.equal(d.function,'freight-api-qa-rc20261110');
   assert.equal(runtime.function,d.function);assert.equal(p.apiProject,d.project);assert.equal(p.apiFunction,d.function);
   assert.match(d.id,/^[a-f0-9-]{36}$/);assert.ok(Number.isSafeInteger(d.version)&&d.version>0);
   assert.equal(runtime.version,d.version);assert.equal(p.apiVersion,d.version);
   assert.equal(p.apiBundleSha256,d.bundle);assert.equal(p.apiDeploymentId,[d.project,d.id,d.version].join('_'));
   assert.equal(runtime.stagingUrl,'https://hakaru4i-afk.github.io/freight-quotes-web/test/');
   assert.deepEqual(Object.keys(p.assets).sort(),['app.js','build-info.json','index.html','release-status.json','site-status.json','staging-manifest.json','staging-transport-20261111.js','style.css']);
   assert.deepEqual(runtime.servedHashes,Object.fromEntries(['index.html','app.js','style.css'].map(n=>[n,p.assets[n]])));
  }
  assert.ok(target.version>source.version,'REUSE_BACKEND_DEPLOYMENT_NOT_NEW');
  assert.notEqual(source.bundle,target.bundle,'REUSE_BACKEND_BUNDLE_UNCHANGED');
  assert.notEqual(source.qaEntrySha256,target.qaEntrySha256,'REUSE_BACKEND_ENTRY_UNCHANGED');
  assert.notEqual(source.qaInputSha256,target.qaInputSha256,'REUSE_BACKEND_INPUT_UNCHANGED');
  const stable=({observedAt,frontendSha,backendSha,sourceCommit,version,bundle,qaEntrySha256,qaInputSha256,deployment,activeRuntimePair,...rest})=>{
   const {frontendSha:f,backendSha:b,apiVersion,apiDeploymentId,apiBundleSha256,...pair}=activeRuntimePair;
   const {version:v,bundle:h,...provider}=deployment;
   return {...rest,provider,activeRuntimePair:pair};
  };
  assert.deepEqual(stable(source),stable(target),'REUSE_UNRELATED_RUNTIME_CHANGED');
 }
 return true;
}
export function verifyReuseRelease({proof,sourceWorkflowSha,targetWorkflowSha,lock,groupSources},git=gitDefault){
 assert.ok(proof?.kind==='qa-reuse-v1','REUSE_RELEASE_PROOF_MISSING');
 const expected=verifyReuseGit({sourceWorkflowSha,targetWorkflowSha,sourceLock:proof.sourceLock,targetLock:lock},git);
 assert.deepEqual(proof,expected,'REUSE_RELEASE_PROOF_CHANGED');
 for(const name of expected.invalidated)assert.equal(groupSources[name],'retry','REUSE_CHANGED_GROUP_CARRIED:'+name);
 return true;
}
