// Protected selection only. No generated release receipts or publication.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdtempSync,rmSync,appendFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {ghJson,readLock,validId,web,requireFreshTime} from './locked-release.mjs';
import {downloadVerifiedArtifact,verifyRuntime} from './locked-cumulative-evidence.mjs';
import {planGroupRetry,qaGroupDependencies} from './qa-impact-plan.mjs';
import {verifyReuseGit,verifyReuseRuntime,verifyReviewedBackendSource} from './qa-reuse-policy.mjs';
const names=Object.keys(qaGroupDependencies);
// A protected full/retry workflow has one real QA job and may have exactly
// one skipped maintenance-only job. Reject any other job or active maintenance.
export function selectRealQaJob(inventory){
 assert.ok(Array.isArray(inventory.jobs),'RETRY_JOB_INVENTORY_INVALID');
 assert.equal(inventory.total_count,inventory.jobs.length,'RETRY_JOB_INVENTORY_INCOMPLETE');
 const real=inventory.jobs.filter(j=>j.name==='real-qa');
 const auxiliary=inventory.jobs.filter(j=>j.name!=='real-qa');
 assert.equal(real.length,1,'RETRY_REAL_JOB_NOT_UNIQUE');
 assert.ok(auxiliary.length<=1&&auxiliary.every(j=>j.name==='maintenance-rehearsal'&&j.status==='completed'&&j.conclusion==='skipped'),'RETRY_UNEXPECTED_AUXILIARY_JOB');
 return real[0];
}
export function selectRetry({run,job,receipt,lock,runtime,workflowSha,now=Date.now(),git,backendGit}){
 assert.ok(validId(run?.id)&&validId(run?.run_attempt),'RETRY_SOURCE_ID_INVALID');
 assert.equal(run.repository?.full_name,web);assert.equal(run.head_repository?.full_name,web);
 assert.equal(run.path,'.github/workflows/isolated-qa-oidc-browser.yml');
 assert.equal(run.head_branch,'main');assert.equal(run.event,'workflow_dispatch');
 assert.equal(run.actor?.login,'hakaru4i-afk');assert.equal(run.triggering_actor?.login,'hakaru4i-afk');
 assert.equal(run.status,'completed');assert.ok(['success','failure'].includes(run.conclusion));
 assert.match(run.head_sha,/^[a-f0-9]{40}$/,'RETRY_SOURCE_WORKFLOW_INVALID');
 requireFreshTime(run.run_started_at,now-24*60*60*1000,now);
 requireFreshTime(run.updated_at,Date.parse(run.run_started_at),now);
 assert.equal(job.name,'real-qa');assert.equal(job.run_id,run.id);assert.equal(job.run_attempt,run.run_attempt);
 assert.equal(job.head_sha,run.head_sha);assert.equal(job.status,'completed');assert.equal(job.conclusion,run.conclusion);
 for(const name of ['Verify the live staging assets and deployed isolated API before opening sessions','Verify real QA sessions and role identities','Record exact full-run retry source','Close issued synthetic QA credentials and revoke their sessions','Verify revocation and remove private runner files']){
  assert.equal(job.steps.filter(s=>s.name===name&&s.conclusion==='success').length,1,'RETRY_SOURCE_STEP_NOT_PASSED:'+name);
 }
 assert.equal(receipt.kind,'full-retry-source-v1');assert.equal(receipt.runId,String(run.id));assert.equal(receipt.attempt,String(run.run_attempt));
 assert.equal(receipt.workflowSha,run.head_sha);
 verifyRuntime(receipt.before,receipt.after);
 let reuse;
 if(run.head_sha===workflowSha){assert.deepEqual(receipt.lock,lock);verifyRuntime(receipt.before,runtime);}
 else{reuse=verifyReuseGit({sourceWorkflowSha:run.head_sha,targetWorkflowSha:workflowSha,sourceLock:receipt.lock,targetLock:lock},git);if(reuse.backendReview)verifyReviewedBackendSource(reuse.backendReview,backendGit);verifyReuseRuntime(receipt.before,runtime,reuse);}
 for(const p of [receipt.before,receipt.after])requireFreshTime(p.observedAt,Date.parse(run.run_started_at),Date.parse(run.updated_at));
 assert.ok(Date.parse(receipt.before.observedAt)<=Date.parse(receipt.after.observedAt));
 assert.deepEqual(Object.keys(receipt.outcomes).sort(),names.slice().sort());
 assert.ok(Object.values(receipt.outcomes).every(v=>['success','failure','skipped','cancelled'].includes(v)));
 return {...planGroupRetry(receipt.outcomes,{sameRuntime:true,samePair:true,sameHarness:true,validationProbe:run.conclusion==='success',invalidatedGroups:reuse?.invalidated??[]}),sourceRunId:String(run.id),sourceAttempt:String(run.run_attempt),workflowSha,...(reuse?{reuse}:{})};
}
export function verifySelectedOutcomes(plan,outcomes){
 assert.ok(plan?.releaseAuthorized===false&&Array.isArray(plan.retry)&&Array.isArray(plan.carry));
 assert.deepEqual([...plan.retry,...plan.carry].sort(),names.slice().sort());
 assert.deepEqual(Object.keys(outcomes).sort(),names.slice().sort());
 const missing=plan.retry.filter(n=>outcomes[n]!=='success');
 const unexpected=plan.carry.filter(n=>outcomes[n]!=='skipped');
 assert.deepEqual(unexpected,[],'RETRY_UNEXPECTED_EXECUTION');
 assert.deepEqual(missing,[],'RETRY_REQUIRED_GROUP_NOT_PASSED');
}
export const envOutcomes=()=>Object.fromEntries(names.map(n=>[n,process.env['QA_RESULT_'+n]||'missing']));
const read=p=>JSON.parse(readFileSync(p,'utf8'));
// Preserve the factual outcomes and initial attestation before any provider
// final readback. This is diagnostic only and never satisfies selectRetry.
export function pendingRetryCheckpoint({runId,attempt,workflowSha,lock,before,outcomes}){
 assert.ok(validId(runId)&&validId(attempt)&&/^[a-f0-9]{40}$/.test(workflowSha),'QA_CHECKPOINT_ID_INVALID');
 assert.equal(before.frontendSha,lock.frontendSha);assert.equal(before.backendSha,lock.backendSha);
 assert.equal(before.sourceCommit,lock.backendSha);assert.equal(before.activeRuntimePair?.environment,'staging');
 assert.equal(before.activeRuntimePair?.productionAuthorized,false);
 assert.deepEqual(Object.keys(outcomes).sort(),names.slice().sort());
 assert.ok(Object.values(outcomes).every(v=>['success','failure','skipped','cancelled','missing'].includes(v)),'QA_CHECKPOINT_UNKNOWN_OUTCOME');
 return {kind:'pending-retry-source-v1',releaseAuthorized:false,finalAttestation:'PENDING',runId:String(runId),attempt:String(attempt),workflowSha,lock,before,outcomes};
}
async function main(){
 const [mode,dir]=process.argv.slice(2);assert.ok(dir);
 if(mode==='checkpoint'){
  const pending=pendingRetryCheckpoint({runId:process.env.GITHUB_RUN_ID,attempt:process.env.GITHUB_RUN_ATTEMPT,workflowSha:process.env.GITHUB_SHA,lock:readLock(),before:read(join(dir,'before.json')),outcomes:envOutcomes()});
  writeFileSync(join(dir,'pending-retry-source.json'),JSON.stringify(pending)+'\n',{flag:'wx',mode:0o600});
  return;
 }
 if(mode==='record'){
  const before=read(join(dir,'before.json')),after=read(join(dir,'retry-after.json'));
  verifyRuntime(before,after);
  const receipt={kind:'full-retry-source-v1',runId:process.env.GITHUB_RUN_ID,attempt:process.env.GITHUB_RUN_ATTEMPT,workflowSha:process.env.GITHUB_SHA,lock:readLock(),before,after,outcomes:envOutcomes()};
  writeFileSync(join(dir,'full-retry-source.json'),JSON.stringify(receipt)+'\n',{flag:'wx',mode:0o600});
  return;
 }
 if(mode==='finish'){
  const plan=read(join(dir,'selected-retry.json'));verifyRuntime(read(join(dir,'before.json')),read(join(dir,'retry-after.json')));
  verifySelectedOutcomes(plan,envOutcomes());
  writeFileSync(join(dir,'selected-retry-result.json'),JSON.stringify({kind:'selected-retry-result-v1',runId:process.env.GITHUB_RUN_ID,attempt:process.env.GITHUB_RUN_ATTEMPT,workflowSha:process.env.GITHUB_SHA,lock:readLock(),before:read(join(dir,'before.json')),after:read(join(dir,'retry-after.json')),plan,outcomes:envOutcomes()})+'\n',{flag:'wx',mode:0o600});
  console.log('SELECTED_RETRY_DIAGNOSTIC_PASS',JSON.stringify({retry:plan.retry,carry:plan.carry,releaseApproval:false}));
  return;
 }
 assert.equal(mode,'select');
 const id=process.env.RETRY_SOURCE_RUN_ID,token=process.env.GH_TOKEN;
 assert.ok(validId(id)&&id!==process.env.GITHUB_RUN_ID,'INVALID_RETRY_SOURCE');
 const base='repos/'+web+'/actions/runs/'+id,run=ghJson(base,token);
 assert.equal(run.id,Number(id));
 const jobs=ghJson(base+'/attempts/'+run.run_attempt+'/jobs?per_page=100',token);
 const job=selectRealQaJob(jobs);
 const inventory=ghJson(base+'/artifacts?per_page=100',token);
 assert.equal(inventory.total_count,inventory.artifacts.length);
 const found=inventory.artifacts.filter(a=>a.name==='qa-retry-source-attempt-'+run.run_attempt);
 assert.equal(found.length,1,'RETRY_SOURCE_ARTIFACT_MISSING');
 const artifact=found[0];assert.ok(Date.parse(artifact.expires_at)>Date.now(),'RETRY_SOURCE_ARTIFACT_EXPIRED');
 requireFreshTime(artifact.created_at,Date.parse(run.run_started_at),Date.parse(run.updated_at));
 const root=mkdtempSync(join(tmpdir(),'qa-select-retry-'));
 try{
  const zip=join(root,'source.zip');writeFileSync(zip,await downloadVerifiedArtifact(artifact,token),{flag:'wx',mode:0o600});
  const entries=execFileSync('unzip',['-Z1',zip],{encoding:'utf8',timeout:30000,maxBuffer:65536}).trim().split(/\r?\n/);
  assert.deepEqual(entries,['full-retry-source.json']);
  const receipt=JSON.parse(execFileSync('unzip',['-p',zip,'full-retry-source.json'],{encoding:'utf8',timeout:30000,maxBuffer:1024*1024}));
  const plan=selectRetry({run,job,receipt,lock:readLock(),runtime:read(join(dir,'before.json')),workflowSha:process.env.GITHUB_SHA});
  const latest=ghJson(base,token);assert.equal(latest.run_attempt,run.run_attempt);assert.equal(latest.conclusion,run.conclusion);
  assert.ok(plan.retry.length,'NO_FAILED_GROUPS_TO_RETRY');
  writeFileSync(join(dir,'selected-retry.json'),JSON.stringify({...plan,artifactId:String(artifact.id),artifactDigest:artifact.digest})+'\n',{flag:'wx',mode:0o600});
  appendFileSync(process.env.GITHUB_OUTPUT,'groups='+JSON.stringify(plan.retry)+'\n');
  console.log('QA_SELECTED_RETRY_PLAN',JSON.stringify(plan));
 }finally{rmSync(root,{recursive:true,force:true});}
}
if(process.argv[1]&&resolve(process.argv[1])===resolve(import.meta.filename))await main();
