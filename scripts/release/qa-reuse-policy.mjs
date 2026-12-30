// Cross-revision reuse is deliberately limited to independently attested,
// byte-identical application runtime and explicitly reviewed test-only changes.
// An unreviewed API, shared runtime asset, workflow or unknown file requires new QA.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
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
 'tests/transport-mode-real-scenarios.mjs':['MODE_MATRIX'],
 'tests/transport-mode-screenshot.test.mjs':['MODE_MATRIX'],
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
 const minimal=r.scope==='pdf-priority-independent-v1';
 assert.ok(r.scope===undefined||minimal,'REUSE_UNKNOWN_REVIEW_SCOPE');
 // The narrower reviewed transition includes independent real offer PDF and
 // priority validation probes inside the protected SECURITY/OWNER_ALIGNMENT
 // groups. The compiler requires their actual receipts, not only a green job.
 const required=minimal?['SECURITY','CABINET_READ','CABINET_MATRIX','OWNER_ALIGNMENT','PRIVATE_DENIALS','PREVIOUS_UI_COMPATIBILITY']:['SECURITY','SELECTION','TENDER_PDF','API_PERFORMANCE','PREVIOUS_UI_COMPATIBILITY'];
 for(const name of required)assert.ok(r.invalidated.includes(name),'REUSE_PDF_DEPENDENCY_MISSING:'+name);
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
 const changes=diff(git,before,after),minimal=review.scope==='pdf-priority-independent-v1';
 const expected=[
  ['src/transport-application/index.ts','M','100644','100644'],
  ['tests/management-report-pdf-performance.test.mjs','A','000000','100644']
 ];
 if(minimal){
  // Exact additional source blobs reviewed for the earlier complete baseline.
  const allowed=['src/qa-credential-broker/policy.mjs','src/transport-application/engineering-registers.ts','tests/engineering-registers.test.mjs','tests/qa-oidc-policy.test.mjs'];
  assert.deepEqual(Object.keys(review.additionalFiles||{}).sort(),allowed,'REUSE_ADDITIONAL_SCOPE_MISMATCH');
  for(const path of allowed){
   const hashes=review.additionalFiles[path];
   assert.ok(Array.isArray(hashes)&&hashes.length===2&&hashes.every(h=>sha.test(h))&&hashes[0]!==hashes[1],'REUSE_ADDITIONAL_BLOBS_INVALID');
   for(const [commit,hash] of [[before,hashes[0]],[after,hashes[1]]])assert.equal(git('rev-parse',commit+':'+path).trim(),hash,'REUSE_ADDITIONAL_BLOB_MISMATCH:'+path);
   expected.push([path,'M','100644','100644']);
  }
  const exactReplacement=(path,from,to)=>{
   const old=git('show',before+':'+path),next=git('show',after+':'+path);
   assert.equal(old.split(from).length,2,'REUSE_EXPECTED_SOURCE_EDIT_MISSING:'+path);
   const edited=old.replace(from,to);
   assert.equal(path.endsWith('/engineering-registers.ts')?"import {priorities} from './fast-release-policy.mjs';\n"+edited:edited,next,'REUSE_ADDITIONAL_UNREVIEWED_EDIT:'+path);
  };
  exactReplacement('src/qa-credential-broker/policy.mjs',
   "event_name:c.event_name==='workflow_dispatch',",
   "event_name:c.event_name==='workflow_dispatch'||(c.event_name==='schedule'&&c.actor==='hakaru4i-afk'&&String(c.actor_id)==='349383214'),");
  exactReplacement('src/transport-application/engineering-registers.ts',
   " if(!['P0','P1','P2','P3'].includes(r.priority))return 'Invalid priority';",
   " if(!priorities.includes(r.priority))return 'Invalid priority';");
 }
 const order=(x,y)=>x[0].localeCompare(y[0]);
 assert.deepEqual(changes.map(x=>[x.path,x.status,x.oldMode,x.newMode]).sort(order),expected.sort(order),'REUSE_BACKEND_UNREVIEWED_FILES');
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
// Reviewed correction of inventory validation only: identical workflow,
// application pair and runtime remain mandatory. Bind the exact old and new
// selector blobs; other selector edits cannot inherit this permission.
const inventoryRepairPaths=new Set(['scripts/release/qa-select-retry.mjs','scripts/release/qa-reuse-policy.mjs','tests/qa-impact-plan.test.mjs']);
function reviewedInventoryRepair({sourceWorkflowSha,targetWorkflowSha,sourceLock,targetLock,workflowChanges,frontendChanges},git){
 if(frontendChanges.length||sourceLock.frontendSha!==targetLock.frontendSha||sourceLock.backendSha!==targetLock.backendSha)return false;
 const paths=workflowChanges.map(e=>e.path);
 if(![...inventoryRepairPaths].every(p=>paths.includes(p))||!paths.every(p=>inventoryRepairPaths.has(p)||p==='tests/security-gate-real.e2e.mjs'))return false;
 if(!workflowChanges.every(e=>e.status==='M'&&e.oldMode==='100644'&&e.newMode==='100644'))return false;
 const blob=(commit,path)=>git('rev-parse',commit+':'+path).trim();
 return blob(sourceWorkflowSha,'scripts/release/qa-select-retry.mjs')==='17b77c8f5fd40bbcd725d4099edd15bc286ba397'&&
  blob(targetWorkflowSha,'scripts/release/qa-select-retry.mjs')==='8e3c213d4cd254d3d13ba12e4a0923e43fe86a72'&&
  blob(sourceWorkflowSha,'scripts/release/qa-reuse-policy.mjs')==='9b065687d658c9398b45ab6e5af39c77f10b8c64';
}
// Exact calendar-fixture transition, not a generic permission for changed tests.
// Only the quote-validity data and its regression checks changed. The actual
// transformed fixture producers, their consumers and same-run audit must rerun.
// Both locked application commits and executable staging tree remain unchanged.
// The target policy itself runs from protected main; every other changed blob is pinned.
const quoteCalendarSource='32c2031da3ccdb913d59edb20aaf8e195090db3a';
const quoteCalendarLock=Object.freeze({frontendSha:'57fd98d54f3962551cfa94e00d4089b8187a9ce5',backendSha:'27bad52b90d6da2c1ccda94db2416bbb84588501'});
const quoteCalendarBlobs=Object.freeze({
 '.github/workflows/pr-quick-checks.yml':['d556af5b0c2afd15ec4a7745974b45f2c2416671','70189ffc427f7f5f08831bd0fe102094039ca072'],
 'tests/task12-isolated-browser.e2e.mjs':['09d09deeef22c0c3405184e33a4d3bc11f1c8408','f23e7c01fc89b82ecc71b39c480ed79125917915'],
 'tests/task12-published-qa20.e2e.mjs':['3d7aa63c8860bb4bf7656faa88c72c58524c493e','409dc0ec40b78621868cd71a1cabd338d9e138ad'],
 'tests/helpers/qa-quote-validity.mjs':[null,'c43495cd770fbb3953619da313ddf6593f0e9d78'],
 'tests/qa-quote-validity.test.mjs':[null,'420a3649fbff4f3f207210d334777043f6b07f73'],
 'scripts/release/qa-reuse-policy.mjs':['3481a049992b573215cbee0f763a02ed21d6c498',null],
 'tests/qa-impact-plan.test.mjs':['e8ebb79014e727aa1754a3a526d40bd660a77183','ad1de4bc14e9bfe473af5a0c15a07d913ce1e813']
});
function exactQuoteCalendarRepair({sourceWorkflowSha,targetWorkflowSha,sourceLock,targetLock,workflowChanges,frontendChanges},git){
 if(sourceWorkflowSha!==quoteCalendarSource||frontendChanges.length||[sourceLock,targetLock].some(lock=>lock.frontendSha!==quoteCalendarLock.frontendSha||lock.backendSha!==quoteCalendarLock.backendSha))return false;
 const paths=Object.keys(quoteCalendarBlobs);
 if(workflowChanges.length!==paths.length||new Set(workflowChanges.map(x=>x.path)).size!==paths.length||!workflowChanges.every(x=>Object.hasOwn(quoteCalendarBlobs,x.path)))return false;
 const blob=(commit,path)=>git('rev-parse',commit+':'+path).trim();
 return workflowChanges.every(entry=>{
  const [before,after]=quoteCalendarBlobs[entry.path];
  if(entry.newMode!=='100644'||entry.status!==(before?'M':'A')||entry.oldMode!==(before?'100644':'000000'))return false;
  return (!before||blob(sourceWorkflowSha,entry.path)===before)&&(!after||blob(targetWorkflowSha,entry.path)===after);
 });
}
// The independently reviewed ERR-111 change is test-only and bound to the
// exact full-retry source #159. No change to executable Staging assets,
// release proof requirements, runtime identity, receipt freshness or graph.
// Every changed blob is pinned; the executing policy verifies its own blob.
const logisticRepairSource='1bc2ef07893cad8be7d1b9413f9d3a062c466f30';
// Self digest over the exact policy with this one literal zeroed; fail closed
// on any unknown future edit, including an edit to the executing policy itself.
const logisticPolicyDigest='ee70e17602b61665bf2675e457e3bf96c613b3e08c7f3b7bbc89df94cd708dbd';
const logisticRepairLock=Object.freeze({frontendSha:'57fd98d54f3962551cfa94e00d4089b8187a9ce5',backendSha:'c013b4110fcb73cf3b351763e53ced872722018f'});
function reviewedPolicyBlob(){
 const policyBytes=readFileSync(new URL(import.meta.url));
 const policySource=policyBytes.toString('utf8');
 if(policySource.split(logisticPolicyDigest).length!==2||createHash('sha256').update(policySource.replace(logisticPolicyDigest,'0'.repeat(64))).digest('hex')!==logisticPolicyDigest)return null;
 return createHash('sha1').update('blob '+policyBytes.length+'\0').update(policyBytes).digest('hex');
}
function exactLogisticTransportRepair({sourceWorkflowSha,targetWorkflowSha,sourceLock,targetLock,workflowChanges,frontendChanges},git){
 if(sourceWorkflowSha!==logisticRepairSource||frontendChanges.length||[sourceLock,targetLock].some(lock=>lock.frontendSha!==logisticRepairLock.frontendSha||lock.backendSha!==logisticRepairLock.backendSha))return false;
 git('merge-base','--is-ancestor',sourceWorkflowSha,targetWorkflowSha);
 const policyBlob=reviewedPolicyBlob();
 if(!policyBlob)return false;
 const blobs={
  'tests/task12-isolated-browser.e2e.mjs':['81fa1adb470b0d850d5ba8a369196d9c739197e3','8ac648538f15ad58c42b56120dc9fa06fc16f782'],
  'tests/helpers/qa-logistic-completion-transport.mjs':[null,'f90b199662d59c6cc3b6434f929b1c38a4a25218'],
  'tests/fetch-with-retry.test.mjs':['14b73f705488691260d3a40b80408123c2c38056','b53ecf8e248c9b24bf3ccd58d6636f2772055606'],
  'scripts/release/qa-select-retry.mjs':['9724ff4e98929a33d232627a401acaf1baf0651f','5b34c5e6d18c1b1126782c3e2889cd9546f4b39e'],
  'scripts/release/qa-reuse-policy.mjs':['c652fe9c8bd426f96caa5bb77c0a5efb18caf5a4',policyBlob],
  'tests/qa-impact-plan.test.mjs':['ad1de4bc14e9bfe473af5a0c15a07d913ce1e813','2a795481e500e1377b2b885f4f947174f6d4905b']
 };
 if(workflowChanges.length!==Object.keys(blobs).length||new Set(workflowChanges.map(x=>x.path)).size!==workflowChanges.length||!workflowChanges.every(x=>Object.hasOwn(blobs,x.path)))return false;
 const blob=(commit,path)=>git('rev-parse',commit+':'+path).trim();
 return workflowChanges.every(entry=>{
  const [before,after]=blobs[entry.path];
  return entry.newMode==='100644'&&entry.status===(before?'M':'A')&&entry.oldMode===(before?'100644':'000000')&&(!before||blob(sourceWorkflowSha,entry.path)===before)&&blob(targetWorkflowSha,entry.path)===after;
 });
}
// Exact #167 continuation: the only pre-existing main delta was PR532's
// isolated Backend regression fixture correction. The candidate, live QA
// workflow, runtime harness and evidence compiler did not change. Admit only
// these immutable reviewed blobs plus this narrowly-scoped selector/test fix.
const stage12BudgetSource='5c696890cee309684dc463a9566b9735cb866ac4';
const stage12BudgetLock=Object.freeze({frontendSha:'f4a52bcc9e7f77f60701f7446be67f300b7b91b9',backendSha:'c08863d3931ace470beb32c54726eb43e51c0aae'});
function exactStage12BudgetContinuation({sourceWorkflowSha,targetWorkflowSha,sourceLock,targetLock,workflowChanges,frontendChanges},git){
 if(sourceWorkflowSha!==stage12BudgetSource||frontendChanges.length||[sourceLock,targetLock].some(lock=>lock.frontendSha!==stage12BudgetLock.frontendSha||lock.backendSha!==stage12BudgetLock.backendSha))return false;
 const policyBlob=reviewedPolicyBlob();
 if(!policyBlob)return false;
 const blobs={
  '.github/workflows/locked-backend-regression.yml':['6ff7c80053da1cdf687dea651dbd0ad0eb24e8fc','6c2a0bff19069063b4314ed6b20c7a3c7f393aa1'],
  '.github/workflows/pr-quick-checks.yml':['dafaa43eb42c8a115948b6f523744abd09171ac7','14817033d5ba5966e13be95d222753d14cf4dea0'],
  'scripts/release/qa-select-retry.mjs':['5b34c5e6d18c1b1126782c3e2889cd9546f4b39e','0c74b793b5b54f535fe2ed8caf7037a25f0d85af'],
  'scripts/release/qa-reuse-policy.mjs':['af120cd5531dd4eb92c7b77c2ca087258b8f6d06',policyBlob],
  'tests/qa-stage12-budget-continuation.test.mjs':[null,'94f944982ccd5de026848522c375f6fcf6416492']
 };
 if(workflowChanges.length!==Object.keys(blobs).length||new Set(workflowChanges.map(x=>x.path)).size!==workflowChanges.length||!workflowChanges.every(x=>Object.hasOwn(blobs,x.path)))return false;
 const blob=(commit,path)=>git('rev-parse',commit+':'+path).trim();
 return workflowChanges.every(entry=>{
  const [before,after]=blobs[entry.path];
  return entry.newMode==='100644'&&entry.status===(before?'M':'A')&&entry.oldMode===(before?'100644':'000000')&&(!before||blob(sourceWorkflowSha,entry.path)===before)&&blob(targetWorkflowSha,entry.path)===after;
 });
}
// For the exact failed checkpoint, the intervening PRs added the Production
// source review and corrected only the complete Frontend regression. The E2E
// route, its fixtures, both application commits and the renderer stay intact.
const exactPairCheckpoint='3b1634926ce8caa342cf838ad0436c23120d5567';
const exactPairReviewedTip='1c6fa64fcaf133317b3734dae9e3952558ffad88';
const exactCheckpointLock=Object.freeze({frontendSha:'1f1e84b959ddef51684f522e80f081692888a70b',backendSha:'c7115d838505feae0421122c97033a9e29df4764'});
function exactPairCheckpointContinuation({sourceWorkflowSha,targetWorkflowSha,sourceLock,targetLock,frontendChanges},git){
 if(sourceWorkflowSha!==exactPairCheckpoint||frontendChanges.length||[sourceLock,targetLock].some(lock=>lock.frontendSha!==exactCheckpointLock.frontendSha||lock.backendSha!==exactCheckpointLock.backendSha))return false;
 const policyBlob=reviewedPolicyBlob();
 if(!policyBlob)return false;
 const expected=new Map([
  ['scripts/release/qa-select-retry.mjs',['M','9589664a7a1e7135218b0f1d8d318fcac03ea4f8']],
  ['scripts/release/qa-reuse-policy.mjs',['M',policyBlob]],
  ['tests/qa-exact-pair-continuation.test.mjs',['A','5438ee29a7e7dcee0fc3533e71578be779ab9b45']]
 ]);
 const changes=diff(git,exactPairReviewedTip,targetWorkflowSha);
 if(changes.length!==expected.size||new Set(changes.map(x=>x.path)).size!==expected.size)return false;
 return changes.every(({path,status,oldMode,newMode})=>{
  const [expectedStatus,blob]=expected.get(path)??[];
  return status===expectedStatus&&oldMode===(expectedStatus==='A'?'000000':'100644')&&newMode==='100644'&&
   git('rev-parse',targetWorkflowSha+':'+path).trim()===blob;
 });
}
export const sh91QuotaCheckpointWorkflow='709b534eb4cdec903dee690a73ca0d0cec630d83';
const sh91QuotaReviewedTip='d891a5f6601b324dd1778d8d1063181c1450dfda';
const sh91QuotaLock=Object.freeze({frontendSha:'fca0c22ea9fa4f630dc72c3e4997a1cba9304e9a',backendSha:'6cddebe066eebe6d1c07876d7349eae9acf023d2'});
export function isSh91QuotaCheckpoint(workflowSha,runId,attempt){
 return workflowSha===sh91QuotaCheckpointWorkflow&&String(runId)==='52632948970'&&String(attempt)==='1';
}
function exactSh91QuotaContinuation({targetWorkflowSha,sourceLock,targetLock,frontendChanges},git){
 if(frontendChanges.length||[sourceLock,targetLock].some(lock=>lock.frontendSha!==sh91QuotaLock.frontendSha||lock.backendSha!==sh91QuotaLock.backendSha))return false;
 const policyBlob=reviewedPolicyBlob();
 if(!policyBlob)return false;
 // The intervening protected commits changed only backup evidence and
 // Frontend regression fixtures. These two commits fix their actual blobs.
 const prior=[
  'M .github/workflows/locked-backend-regression.yml',
  'A scripts/release/fixtures/sh91-quota/owner-command-center-browser.test.mjs',
  'M scripts/release/locked-browser-fixtures.mjs',
  'M scripts/release/locked-release.mjs',
  'M tests/issue47-owner-cabinets.test.mjs',
  'M tests/locked-release.test.mjs'
 ].sort();
 const baseline=diff(git,sh91QuotaCheckpointWorkflow,sh91QuotaReviewedTip);
 if(JSON.stringify(baseline.map(entry=>`${entry.status} ${entry.path}`).sort())!==JSON.stringify(prior)||
    !baseline.every(entry=>entry.newMode==='100644'&&entry.oldMode===(entry.status==='A'?'000000':'100644')))return false;
 // The geocode test and catalog input corrections apply only to the ordinary
 // exact-pair MAP50 scenario. NOV14 and all other carried groups retain their
 // original fixtures and interactions. Runtime and workflow bytes stay unchanged.
 const expected=new Map([
  ['scripts/release/qa-select-retry.mjs',['9589664a7a1e7135218b0f1d8d318fcac03ea4f8','4ccf66109dba67234606555960146c6b61ec9687']],
  ['scripts/release/qa-reuse-policy.mjs',['0d43cbf2704bdb7e06488ac4fe029dcf9107e921',policyBlob]],
  ['scripts/release/locked-release.mjs',['5a5c5ea7af8b0a5fb3b52c87a5f91daccc243b70','468778c7f159da593df860cb9415b5415b83d313']],
  ['tests/map50-real-scenario.mjs',['4cee4a2ca03f2b2552db81647e06bcb857014a6a','7bfaaf9d8682033b2b836ed7ac6eb24fca1d69d8']],
  ['tests/task12-isolated-browser.e2e.mjs',['8ac648538f15ad58c42b56120dc9fa06fc16f782','96f5a9875638198cb2023eaa865f822a319989ef']],
  ['tests/qa-exact-pair-continuation.test.mjs',['5438ee29a7e7dcee0fc3533e71578be779ab9b45','07f39d5e1aeca18bbd6ec745a785ff8f1b8dc5bd']],
  ['tests/qa-sh91-quota-continuation.test.mjs',[null,'3bc9ad53581f4542f6de6e9541a406df63ee8783']]
 ]);
 const changes=diff(git,sh91QuotaReviewedTip,targetWorkflowSha);
 if(changes.length!==expected.size||new Set(changes.map(entry=>entry.path)).size!==expected.size)return false;
 const blob=(commit,path)=>git('rev-parse',commit+':'+path).trim();
 return changes.every(({path,status,oldMode,newMode})=>{
  const [before,after]=expected.get(path)??[];
  return Boolean(after)&&status===(before?'M':'A')&&oldMode===(before?'100644':'000000')&&newMode==='100644'&&
   (!before||blob(sh91QuotaReviewedTip,path)===before)&&blob(targetWorkflowSha,path)===after;
 });
}

export function verifyReuseGit({sourceWorkflowSha,targetWorkflowSha,sourceLock,targetLock,sourceRunId,sourceAttempt},git=gitDefault){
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
 const inventoryRepair=!review&&reviewedInventoryRepair({sourceWorkflowSha,targetWorkflowSha,sourceLock,targetLock,workflowChanges,frontendChanges},git);
 const quoteCalendarRepair=!review&&exactQuoteCalendarRepair({sourceWorkflowSha,targetWorkflowSha,sourceLock,targetLock,workflowChanges,frontendChanges},git);
 if(quoteCalendarRepair)for(const name of ['BID_CSV','BID_XLSX','MAP50','NOV14'])invalidated.add(name);
 const logisticTransportRepair=!review&&exactLogisticTransportRepair({sourceWorkflowSha,targetWorkflowSha,sourceLock,targetLock,workflowChanges,frontendChanges},git);
 if(logisticTransportRepair)invalidated.add('LOGISTIC_DOCUMENT');
 const stage12BudgetContinuation=!review&&exactStage12BudgetContinuation({sourceWorkflowSha,targetWorkflowSha,sourceLock,targetLock,workflowChanges,frontendChanges},git);
 const exactPairContinuation=!review&&exactPairCheckpointContinuation({sourceWorkflowSha,targetWorkflowSha,sourceLock,targetLock,frontendChanges},git);
 const quotaContinuation=sourceWorkflowSha===sh91QuotaCheckpointWorkflow;
 if(quotaContinuation){
  assert.ok(isSh91QuotaCheckpoint(sourceWorkflowSha,sourceRunId,sourceAttempt),'REUSE_SH91_QUOTA_CHECKPOINT_IDENTITY_REQUIRED');
  assert.ok(!review&&exactSh91QuotaContinuation({targetWorkflowSha,sourceLock,targetLock,frontendChanges},git),'REUSE_SH91_QUOTA_UNREVIEWED_TRANSITION');
  invalidated.add('MAP50');
 }
 for(const entry of review||quoteCalendarRepair||logisticTransportRepair||stage12BudgetContinuation||exactPairContinuation||quotaContinuation?[]:[...workflowChanges,...frontendChanges]){
  assert.ok(entry.status==='M'&&entry.oldMode==='100644'&&entry.newMode==='100644','REUSE_UNREVIEWED_CHANGE:'+entry.path);
  // One reviewed test-only transition from the failed full FQ-R01 run.
  // Never authorize a different baseline, changed lock, runtime or workflow.
  if(['scripts/release/qa-reuse-policy.mjs','scripts/release/qa-select-retry.mjs','scripts/release/locked-dynamic-cumulative.mjs','tests/qa-impact-plan.test.mjs'].includes(entry.path)&&sourceWorkflowSha==='71b80687385290907f778b8c83bbc26908d0d0b9'&&frontendChanges.length===0&&sourceLock.frontendSha===targetLock.frontendSha&&sourceLock.backendSha===targetLock.backendSha&&workflowChanges.every(e=>['scripts/release/qa-reuse-policy.mjs','scripts/release/qa-select-retry.mjs','scripts/release/locked-dynamic-cumulative.mjs','tests/qa-impact-plan.test.mjs','tests/transport-mode-real-scenarios.mjs','tests/transport-mode-screenshot.test.mjs'].includes(e.path))){
   invalidated.add('MODE_MATRIX');continue;
  }
  if(inventoryRepair&&inventoryRepairPaths.has(entry.path))continue;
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
  ...(quotaContinuation?{sourceRunId:String(sourceRunId),sourceAttempt:String(sourceAttempt)}:{}),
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
export function verifyReuseRelease({proof,sourceWorkflowSha,targetWorkflowSha,sourceRunId,sourceAttempt,lock,groupSources},git=gitDefault){
 assert.ok(proof?.kind==='qa-reuse-v1','REUSE_RELEASE_PROOF_MISSING');
 const expected=verifyReuseGit({sourceWorkflowSha,targetWorkflowSha,sourceRunId,sourceAttempt,sourceLock:proof.sourceLock,targetLock:lock},git);
 assert.deepEqual(proof,expected,'REUSE_RELEASE_PROOF_CHANGED');
 for(const name of expected.invalidated)assert.equal(groupSources[name],'retry','REUSE_CHANGED_GROUP_CARRIED:'+name);
 return true;
}

