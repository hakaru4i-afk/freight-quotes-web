// Protected selection only. No generated release receipts or publication.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdtempSync,rmSync,appendFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {ghJson,readLock,validId,web,requireFreshTime} from './locked-release.mjs';
import {downloadVerifiedArtifact,verifyRuntime} from './locked-cumulative-evidence.mjs';
import {planGroupRetry,qaGroupDependencies} from './qa-impact-plan.mjs';
import {verifyReuseGit,verifyReuseRuntime,verifyReviewedBackendSource,isSh91QuotaCheckpoint,sh91QuotaCheckpointWorkflow} from './qa-reuse-policy.mjs';
const names=Object.keys(qaGroupDependencies);
// Ordinary protected QA has one real job and one successful Mac admission job.
// Diagnostic jobs are skipped. Reviewed historical runs retain their original
// inventories and do not acquire an admission result retroactively.
const legacyRetryAuxiliaryJobs=new Set(['maintenance-rehearsal']);
const reviewedRetryAuxiliaryJobs=Object.freeze(['broker-probe','maintenance-rehearsal','task25-probe','task25-readback-diagnostic']);
const preOwner472RetryAuxiliaryJobs=Object.freeze(['broker-probe','isolated-owner-task-handoff','isolated-owner-task-intake','maintenance-rehearsal','task25-probe','task25-readback-diagnostic','verify-isolated-candidate-phases']);
const macAdmissionJob='mac-prehost-admission / Verify the exact candidate before hosted jobs';
const macBootstrapJob='mac-prehost-admission / Verify the Mac evidence for marked-ready PR 624';
const macAdmissionSha='ca3ca1f2e3af50a3a386ad7209e41e636fb30cf0';
const macAdmissionRef=web+'/.github/workflows/mac-prehost-admission.yml@'+macAdmissionSha;
const currentRetryAuxiliaryJobs=Object.freeze([...preOwner472RetryAuxiliaryJobs,
 'isolated-owner-472-ack-courier','isolated-owner-472-native-send',macAdmissionJob,macBootstrapJob].sort());
const macSuccessorJob='mac-prehost-admission / Verify the exact Owner 467 PR on Mac';
const macNativeSourceJob='mac-prehost-admission / Verify ordinary source on Mac';
const nativeRetryAuxiliaryJobs=Object.freeze([...currentRetryAuxiliaryJobs,macSuccessorJob,macNativeSourceJob].sort());
const gitRead=(sha,path)=>execFileSync('git',['--no-replace-objects','show',sha+':'+path],{maxBuffer:2*1024*1024});
const gitAncestor=(a,b)=>{
 try{execFileSync('git',['--no-replace-objects','merge-base','--is-ancestor',a,b],{stdio:'ignore'});return true;}
 catch{return false;}
};
const blobSha=bytes=>createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
// Derive the modern admission contract from the exact protected workflow
// revision, not a movable ref or a PR fixture. Keep the old pinned profile.
export function reviewedMacRetryProfile(workflowSha,ref,{read=gitRead,ancestor=gitAncestor}={}){
 try{
  assert.ok(/^[a-f0-9]{40}$/.test(workflowSha)&&/^[a-f0-9]{40}$/.test(ref?.sha));
  const workflowPath='.github/workflows/mac-prehost-admission.yml';
  const exactRef=web+'/'+workflowPath+'@'+ref.sha;
  assert.equal(ref.path,exactRef);
  assert.ok(ancestor(workflowSha,'refs/remotes/origin/main')&&ancestor(ref.sha,workflowSha));
  const caller=read(workflowSha,'.github/workflows/isolated-qa-oidc-browser.yml').toString('utf8');
  const callerBlock=caller.split('\n  mac-prehost-admission:\n')[1]?.split(/^  [a-z][a-z0-9-]*:\s*$/m)[0];
  assert.ok(callerBlock);
  assert.deepEqual([...callerBlock.matchAll(/^    uses: (.+)$/gm)].map(m=>m[1]),[exactRef]);
  assert.match(callerBlock,/^      surface: isolated-e2e$/m);
  assert.match(callerBlock,/^      budget-profile: isolated-e2e$/m);
  const callable=read(ref.sha,workflowPath);
  const lock=JSON.parse(read(workflowSha,'.github/actions-runtime-lock.json'));
  assert.deepEqual(lock[exactRef],{path:workflowPath,sha256:digest(callable)});
  if(ref.path===macAdmissionRef&&ref.sha===macAdmissionSha)
   return {jobs:currentRetryAuxiliaryJobs,steps:['Confirm the existing private Mac lane','Verify the exact source, readiness and budget evidence']};
  const policy=JSON.parse(read(workflowSha,'release/reviewed-mac-prehost-admission.v1.json')).surfaces['isolated-e2e'];
  const control='scripts/release/mac-prehost-admission.mjs';
  assert.equal(policy.type,'native-live');assert.equal(policy.workflowBlob,blobSha(callable));
  assert.equal(policy.sourceBlob,blobSha(read(ref.sha,control)));
  assert.equal(policy.sourceBlob,blobSha(read(workflowSha,control)));
  assert.deepEqual(policy.runner,{id:21,name:'freight-mac-web-qa'});
  assert.equal(policy.jobName,'Verify the exact candidate before hosted jobs');
  const text=callable.toString('utf8').split('\njobs:\n')[1];
  const jobs=[...text.matchAll(/^  ([a-z][a-z0-9-]*):\n    name: ([^\n]+)$/gm)].map(m=>[m[1],m[2]]);
  assert.deepEqual(jobs,[['bootstrap-review',macBootstrapJob.split(' / ')[1]],
   ['successor-review',macSuccessorJob.split(' / ')[1]],['native-source',macNativeSourceJob.split(' / ')[1]],
   ['admit',macAdmissionJob.split(' / ')[1]]]);
  const admit=text.split('\n  admit:\n')[1];
  assert.match(admit,/^    runs-on: \[self-hosted, macOS, ARM64, freight-mac-qa\]$/m);
  assert.match(admit,/^    environment:\n      name: isolated-qa$/m);
  const steps=['Confirm the existing private Mac lane','Resolve independently verified evidence for this invocation','Read the exact Frontend source as data','Read the exact Backend source as data','Verify the exact source, readiness and budget evidence'];
  for(const name of steps)assert.equal(admit.split('      - name: '+name+'\n').length,2);
  return {jobs:nativeRetryAuxiliaryJobs,steps};
 }catch{throw Error('RETRY_MAC_ADMISSION_WORKFLOW');}
}

// The only reviewed cross-revision source with this exact five-job inventory.
// All run metadata and every job are still bound below; verifyReuseGit,
// runtime, receipt validation and freshness remain mandatory afterward.
const reviewedLogisticSource=run=>run?.id===51390245842&&run.run_attempt===1&&run.head_sha==='1bc2ef07893cad8be7d1b9413f9d3a062c466f30';
// #167 has a completed full-retry receipt; it predates the isolated Backend-regression-only PR532.
// Inventory admission is not reuse: the exact immutable diff and runtime are checked by verifyReuseGit/verifyReuseRuntime.
const reviewedStage12BudgetSource=run=>run?.id===52065995292&&run.run_attempt===1&&run.head_sha==='5c696890cee309684dc463a9566b9735cb866ac4'&&run.conclusion==='failure';
const exactPairCheckpointSha='3b1634926ce8caa342cf838ad0436c23120d5567';
const reviewedExactPairCheckpoint=run=>run?.id===52555818169&&run.run_attempt===1&&run.head_sha===exactPairCheckpointSha&&run.conclusion==='failure';
export function selectRealQaJob(inventory,{run,workflowSha,admissionSource}={}){
 assert.ok(Array.isArray(inventory.jobs),'RETRY_JOB_INVENTORY_INVALID');
 assert.equal(inventory.total_count,inventory.jobs.length,'RETRY_JOB_INVENTORY_INCOMPLETE');
 const real=inventory.jobs.filter(j=>j.name==='real-qa');
 const auxiliary=inventory.jobs.filter(j=>j.name!=='real-qa');
 assert.equal(real.length,1,'RETRY_REAL_JOB_NOT_UNIQUE');
 const reviewedSource=reviewedLogisticSource(run)||reviewedStage12BudgetSource(run);
 const quotaCheckpoint=run?.conclusion==='failure'&&isSh91QuotaCheckpoint(run.head_sha,run.id,run.run_attempt);
 if(run?.head_sha===exactPairCheckpointSha&&run.head_sha!==workflowSha)
  assert.ok(reviewedExactPairCheckpoint(run),'RETRY_EXACT_PAIR_CHECKPOINT_IDENTITY_REQUIRED');
 if(run?.head_sha===sh91QuotaCheckpointWorkflow&&run.head_sha!==workflowSha)
  assert.ok(quotaCheckpoint,'RETRY_SH91_QUOTA_CHECKPOINT_IDENTITY_REQUIRED');
 if(run&&(run.head_sha===workflowSha||reviewedSource||reviewedExactPairCheckpoint(run)||quotaCheckpoint)){
  assert.match(workflowSha,/^[a-f0-9]{40}$/,'RETRY_SOURCE_WORKFLOW_INVALID');
  assert.ok(validId(run.id)&&validId(run.run_attempt));
  assert.equal(run.repository?.full_name,web);assert.equal(run.head_repository?.full_name,web);
  assert.equal(run.head_branch,'main');assert.equal(run.event,'workflow_dispatch');
  assert.equal(run.path,'.github/workflows/isolated-qa-oidc-browser.yml');
  assert.equal(run.actor?.login,'hakaru4i-afk');assert.equal(run.triggering_actor?.login,'hakaru4i-afk');
  assert.equal(run.status,'completed');assert.ok(['success','failure'].includes(run.conclusion),'RETRY_SOURCE_NOT_COMPLETED');
  const checkpointInventory=run.head_sha===exactPairCheckpointSha||run.head_sha===sh91QuotaCheckpointWorkflow;
  const needsAdmission=!reviewedSource&&!checkpointInventory;
  let profile;
  if(needsAdmission){
   const refs=run.referenced_workflows;
   assert.ok(run.workflow_id===418947981&&run.repository.id===1437417858&&run.head_repository.id===1437417858&&
    run.actor.id===349383214&&run.triggering_actor.id===349383214&&Array.isArray(refs)&&refs.length===1,'RETRY_MAC_ADMISSION_WORKFLOW');
   profile=reviewedMacRetryProfile(workflowSha,refs[0],admissionSource);
  }
  const expectedAuxiliary=reviewedSource?reviewedRetryAuxiliaryJobs:checkpointInventory?preOwner472RetryAuxiliaryJobs:profile.jobs;
  assert.deepEqual(auxiliary.map(j=>j.name).sort(),expectedAuxiliary,'RETRY_CURRENT_JOB_INVENTORY_MISMATCH');
  if(needsAdmission){
   const admission=auxiliary.find(j=>j.name===macAdmissionJob);
   const verifiedStep=name=>{
    const matching=admission.steps?.filter(step=>step.name===name);
    return matching?.length===1&&matching[0].status==='completed'&&matching[0].conclusion==='success';
   };
   assert.ok(validId(admission.id)&&admission.runner_id===21&&admission.runner_name==='freight-mac-web-qa'&&
    profile.steps.every(verifiedStep),
    'RETRY_MAC_ADMISSION_PROOF');
  }
  for(const j of inventory.jobs){
   assert.equal(j.run_id,run.id);assert.equal(j.run_attempt,run.run_attempt);assert.equal(j.head_sha,run.head_sha);
   const conclusion=j.name==='real-qa'?run.conclusion:j.name===macAdmissionJob?'success':'skipped';
   assert.equal(j.status,'completed');assert.equal(j.conclusion,conclusion,'RETRY_UNEXPECTED_AUXILIARY_JOB');
  }
 }else{
  assert.ok(new Set(auxiliary.map(j=>j.name)).size===auxiliary.length&&auxiliary.every(j=>legacyRetryAuxiliaryJobs.has(j.name)&&j.status==='completed'&&j.conclusion==='skipped'),'RETRY_UNEXPECTED_AUXILIARY_JOB');
 }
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
 else{
  reuse=verifyReuseGit({sourceWorkflowSha:run.head_sha,targetWorkflowSha:workflowSha,sourceLock:receipt.lock,targetLock:lock,sourceRunId:String(run.id),sourceAttempt:String(run.run_attempt)},git);
  if(reuse.sourceRunId)assert.equal(run.conclusion,'failure','RETRY_SH91_QUOTA_CHECKPOINT_NOT_FAILED');
  if(reuse.backendReview)verifyReviewedBackendSource(reuse.backendReview,backendGit);
  verifyReuseRuntime(receipt.before,runtime,reuse);
 }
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
// Automatic mode is restricted to the same protected workflow revision and
// current attested candidate. Explicit historical reuse remains separate.
export function eligibleAutoRun(run,{workflowSha,currentRunId,now=Date.now()}){
 return validId(run?.id)&&validId(run?.run_attempt)&&String(run.id)!==String(currentRunId)&&
  run.head_sha===workflowSha&&run.head_branch==='main'&&run.event==='workflow_dispatch'&&
  run.path==='.github/workflows/isolated-qa-oidc-browser.yml'&&
  run.repository?.full_name===web&&run.head_repository?.full_name===web&&
  run.actor?.login==='hakaru4i-afk'&&run.triggering_actor?.login==='hakaru4i-afk'&&
  run.status==='completed'&&['success','failure'].includes(run.conclusion)&&
  Number.isFinite(Date.parse(run.run_started_at))&&Number.isFinite(Date.parse(run.updated_at))&&
  Date.parse(run.run_started_at)>=now-24*60*60*1000&&Date.parse(run.run_started_at)<=Date.parse(run.updated_at)&&Date.parse(run.updated_at)<=now;
}
function exactArtifact(inventory,run,prefix){
 assert.equal(inventory.total_count,inventory.artifacts.length,'QA_AUTO_INCOMPLETE_ARTIFACT_INVENTORY');
 const matches=inventory.artifacts.filter(a=>a.name===prefix+'-attempt-'+run.run_attempt);
 assert.ok(matches.length<=1,'QA_AUTO_AMBIGUOUS_ARTIFACT');
 return matches[0];
}
async function readVerifiedMeta(artifact,run,filename,token){
 assert.ok(artifact&&!artifact.expired&&Date.parse(artifact.expires_at)>Date.now(),'QA_META_ARTIFACT_UNAVAILABLE');
 requireFreshTime(artifact.created_at,Date.parse(run.run_started_at),Date.parse(run.updated_at));
 const root=mkdtempSync(join(tmpdir(),'qa-select-retry-'));
 try{
  const zip=join(root,'source.zip');
  writeFileSync(zip,await downloadVerifiedArtifact(artifact,token),{flag:'wx',mode:0o600});
  const entries=execFileSync('unzip',['-Z1',zip],{encoding:'utf8',timeout:30000,maxBuffer:65536}).trim().split(/\r?\n/);
  assert.deepEqual(entries,[filename]);
  return JSON.parse(execFileSync('unzip',['-p',zip,filename],{encoding:'utf8',timeout:30000,maxBuffer:1024*1024}));
 }finally{rmSync(root,{recursive:true,force:true});}
}
async function loadRetryPlan(id,{token,lock,runtime,workflowSha,currentRunId}){
 assert.ok(validId(id)&&String(id)!==String(currentRunId),'INVALID_RETRY_SOURCE');
 const base='repos/'+web+'/actions/runs/'+id,run=ghJson(base,token);
 assert.equal(run.id,Number(id));
 const job=selectRealQaJob(ghJson(base+'/attempts/'+run.run_attempt+'/jobs?per_page=100',token),{run,workflowSha});
 const inventory=ghJson(base+'/artifacts?per_page=100',token);
 const artifact=exactArtifact(inventory,run,'qa-retry-source');
 const receipt=await readVerifiedMeta(artifact,run,'full-retry-source.json',token);
 const plan=selectRetry({run,job,receipt,lock,runtime,workflowSha});
 const latest=ghJson(base,token);
 assert.equal(latest.run_attempt,run.run_attempt);assert.equal(latest.conclusion,run.conclusion);assert.equal(latest.status,'completed');
 assert.ok(plan.retry.length,'NO_FAILED_GROUPS_TO_RETRY');
 return {...plan,artifactId:String(artifact.id),artifactDigest:artifact.digest};
}
// An Owner continuation may reuse only the exact attested previous attempt.
// It cannot silently fall back to another run or full QA.
export function parseOwnerQaRequest(value,workflowSha){
 if(!value)return null;
 const match=/^([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}):([a-f0-9]{40})(?::(RETRY|CUMULATIVE):([1-9][0-9]*):([1-9][0-9]*))?$/i.exec(value);
 assert.ok(match,'QA_REQUEST_INVALID');
 const [,requestId,sha,action,runId,attempt]=match;
 assert.equal(sha,workflowSha,'QA_REQUEST_WORKFLOW_CHANGED');
 if(!action)return {requestId,workflowSha:sha};
 assert.ok(['RETRY','CUMULATIVE'].includes(action)&&validId(runId)&&validId(attempt),'QA_CONTINUATION_INVALID');
 return {requestId,workflowSha:sha,continuation:{action,runId,attempt}};
}
export function requireOwnerContinuation(request,run,action){
 const c=request?.continuation;
 if(!c)return action;
 assert.equal(String(run?.id),c.runId,'QA_CONTINUATION_SOURCE_CHANGED');
 assert.equal(String(run?.run_attempt),c.attempt,'QA_CONTINUATION_ATTEMPT_CHANGED');
 assert.equal(action.action,c.action,'QA_CONTINUATION_NOT_VERIFIED');
 assert.equal(c.action==='RETRY'?action.baseId:action.retryId,c.runId,'QA_CONTINUATION_WRONG_SOURCE');
 if(c.action==='RETRY')assert.equal(action.plan?.sourceAttempt,c.attempt,'QA_CONTINUATION_PLAN_ATTEMPT_CHANGED');
 return action;
}
// Discovery never authorizes reuse by itself. The original source verifier
// and cumulative compiler still own all evidence, identity and fixture checks.
export async function chooseAutomaticQa({runs,identity,inspect,loadPlan,loadCompletedRetry}){
 const full=reason=>({action:'FULL',reason,releaseAuthorized:false});
 if(!Array.isArray(runs))return full('history-unavailable');
 const candidates=runs.filter(run=>eligibleAutoRun(run,identity)).sort((a,b)=>Date.parse(b.run_started_at)-Date.parse(a.run_started_at)||b.id-a.id);
 try{
  for(const run of candidates.slice(0,20)){
   const inventory=await inspect(run);
   const fullSource=exactArtifact(inventory,run,'qa-retry-source');
   const retrySource=exactArtifact(inventory,run,'qa-selected-retry');
   const acceptance=exactArtifact(inventory,run,'locked-release-evidence');
   if(run.conclusion==='success'&&acceptance)return full('latest-acceptance-already-exists');
   if(fullSource&&retrySource)return full('ambiguous-source-kind');
   if(run.conclusion==='success'&&retrySource){
    const receipt=await loadCompletedRetry(run,retrySource);
    assert.equal(receipt.kind,'selected-retry-result-v1');
    assert.equal(receipt.runId,String(run.id));assert.equal(receipt.attempt,String(run.run_attempt));
    assert.equal(receipt.workflowSha,identity.workflowSha);
    const baseId=receipt.plan?.sourceRunId;
    assert.ok(validId(baseId)&&baseId!==String(run.id)&&baseId!==String(identity.currentRunId));
    const plan=await loadPlan(baseId);
    assert.equal(plan.mode,'TARGETED');assert.ok(plan.retry.length&&plan.carry.length);
    assert.deepEqual(receipt.plan,plan);
    verifySelectedOutcomes(plan,receipt.outcomes);
    return {action:'CUMULATIVE',baseId,retryId:String(run.id),releaseAuthorized:false};
   }
   if(run.conclusion==='failure'&&fullSource){
    const plan=await loadPlan(String(run.id));
    if(plan.mode!=='TARGETED'||!plan.retry.length||!plan.carry.length)return full('full-coverage-required');
    return {action:'RETRY',baseId:String(run.id),plan,releaseAuthorized:false};
   }
   // A previous full run with a passed outcome is not a failed source.
   if(run.conclusion==='success'&&fullSource)return full('latest-full-run-passed');
  }
  return full('no-reusable-failed-source');
 }catch{return full('previous-evidence-not-verified');}
}
function persistSelectedPlan(dir,plan){
 writeFileSync(join(dir,'selected-retry.json'),JSON.stringify(plan)+'\n',{flag:'wx',mode:0o600});
 appendFileSync(process.env.GITHUB_OUTPUT,'groups='+JSON.stringify(plan.retry)+'\n');
 console.log('QA_SELECTED_RETRY_PLAN',JSON.stringify(plan));
}
async function automaticQa(dir){
 const token=process.env.GH_TOKEN,lock=readLock(),runtime=read(join(dir,'before.json'));
 const identity={workflowSha:process.env.GITHUB_SHA,currentRunId:process.env.GITHUB_RUN_ID};
 assert.ok(validId(identity.currentRunId)&&/^[a-f0-9]{40}$/.test(identity.workflowSha));
 assert.ok(process.env.GITHUB_ENV&&process.env.GITHUB_OUTPUT);
 const loadPlan=id=>loadRetryPlan(id,{token,lock,runtime,...identity});
 const request=parseOwnerQaRequest(process.env.QA_REQUEST,identity.workflowSha);
 let runs,prior;
 if(request?.continuation){
  const c=request.continuation;
  assert.notEqual(c.runId,identity.currentRunId,'QA_CONTINUATION_SELF_REFERENCE');
  prior=ghJson('repos/'+web+'/actions/runs/'+c.runId,token);
  assert.equal(String(prior.run_attempt),c.attempt,'QA_CONTINUATION_ATTEMPT_CHANGED');
  assert.ok(eligibleAutoRun(prior,identity),'QA_CONTINUATION_SOURCE_UNTRUSTED');
  runs=[prior];
 }else{
  try{
   runs=ghJson('repos/'+web+'/actions/workflows/isolated-qa-oidc-browser.yml/runs?branch=main&event=workflow_dispatch&status=completed&head_sha='+identity.workflowSha+'&per_page=30',token).workflow_runs;
  }catch{runs=null;}
 }
 const action=await chooseAutomaticQa({runs,identity,loadPlan,
  inspect:run=>ghJson('repos/'+web+'/actions/runs/'+run.id+'/artifacts?per_page=100',token),
  loadCompletedRetry:async(run,artifact)=>{
   const path='repos/'+web+'/actions/runs/'+run.id;
   const job=selectRealQaJob(ghJson(path+'/attempts/'+run.run_attempt+'/jobs?per_page=100',token),{run,workflowSha:identity.workflowSha});
   assert.equal(job.run_id,run.id);assert.equal(job.run_attempt,run.run_attempt);assert.equal(job.head_sha,run.head_sha);
   assert.equal(job.status,'completed');assert.equal(job.conclusion,'success');
   for(const name of ['Verify the live staging assets and deployed isolated API before opening sessions','Verify real QA sessions and role identities','Verify selected retry groups without issuing release acceptance','Close issued synthetic QA credentials and revoke their sessions','Verify revocation and remove private runner files']){
    assert.equal(job.steps.filter(s=>s.name===name&&s.conclusion==='success').length,1,'QA_AUTO_RETRY_STEP_NOT_PASSED');
   }
   const receipt=await readVerifiedMeta(artifact,run,'selected-retry-result.json',token);
   assert.deepEqual(receipt.lock,lock);verifyRuntime(receipt.before,receipt.after);verifyRuntime(receipt.before,runtime);
   for(const p of [receipt.before,receipt.after])requireFreshTime(p.observedAt,Date.parse(run.run_started_at),Date.parse(run.updated_at));
   assert.ok(Date.parse(receipt.before.observedAt)<=Date.parse(receipt.after.observedAt));
   const latest=ghJson(path,token);assert.equal(latest.run_attempt,run.run_attempt);assert.equal(latest.status,'completed');assert.equal(latest.conclusion,'success');
   return receipt;
  }
 });
 requireOwnerContinuation(request,prior,action);
 if(action.action==='RETRY'){
  persistSelectedPlan(dir,action.plan);
  appendFileSync(process.env.GITHUB_ENV,'RETRY_SOURCE_RUN_ID='+action.baseId+'\n');
 }else if(action.action==='CUMULATIVE'){
  appendFileSync(process.env.GITHUB_ENV,'CUMULATIVE_MODE=true\nCUMULATIVE_BASE_RUN_ID='+action.baseId+'\nCUMULATIVE_RETRY_RUN_ID='+action.retryId+'\n');
 }
 console.log('QA_AUTOMATIC_ACTION',JSON.stringify({action:action.action,reason:action.reason,baseId:action.baseId,retryId:action.retryId,releaseAuthorized:false}));
 if(process.env.GITHUB_STEP_SUMMARY)appendFileSync(process.env.GITHUB_STEP_SUMMARY,'## Automatic QA action\n- '+action.action+(action.reason?' ('+action.reason+')':'')+'\n');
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
 if(mode==='auto'){await automaticQa(dir);return;}
 assert.equal(mode,'select');
 const plan=await loadRetryPlan(process.env.RETRY_SOURCE_RUN_ID,{token:process.env.GH_TOKEN,lock:readLock(),runtime:read(join(dir,'before.json')),workflowSha:process.env.GITHUB_SHA,currentRunId:process.env.GITHUB_RUN_ID});
 persistSelectedPlan(dir,plan);
}
if(process.argv[1]&&resolve(process.argv[1])===resolve(import.meta.filename))await main();
