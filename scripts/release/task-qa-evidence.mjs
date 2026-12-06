// Independent task QA evidence contract. Never changes release-lock or grants merge/release.
import {ghJson} from './locked-release.mjs';
import {readVerifiedMeta} from './qa-select-retry.mjs';
import {qaGroupDependencies} from './qa-impact-plan.mjs';
const repo="hakaru4i-afk/freight-quotes-web",workflow=".github/workflows/isolated-qa-oidc-browser.yml",requiredSteps=["Validate independent task candidate","Verify individual runtime before QA","Verify individual runtime after QA"],cleanupSteps=["Close issued synthetic QA credentials and revoke their sessions","Verify revocation and remove private runner files","Verify individual QA resources removed"],provisionSteps=["Validate exact individual candidate before provisioning","Provision and read back only the individual QA database schema"],recordStep="Record individual task QA receipt";
const sha40=/^[a-f0-9]{40}$/,sha64=/^[a-f0-9]{64}$/;
function must(ok,code){if(!ok)throw Error(code);}

function exactKeys(v,keys){return v&&typeof v==="object"&&!Array.isArray(v)&&JSON.stringify(Object.keys(v).sort())===JSON.stringify([...keys].sort());}

function canonical(v){return Array.isArray(v)?v.map(canonical):v&&typeof v==="object"?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;}

function same(a,b){return JSON.stringify(canonical(a))===JSON.stringify(canonical(b));}

function validatePolicy(policy,scope){
 must(exactKeys(policy,["id","revision","frontendSha","backendSha","workflowSha","runId","attempt","groups"]),"TASK_QA_POLICY_REQUIRED");
 must(typeof policy.id==="string"&&/^[A-Z][A-Z0-9-]{0,63}$/.test(policy.id)&&typeof policy.revision==="string"&&policy.revision.length>0&&[policy.frontendSha,policy.backendSha,policy.workflowSha].every(v=>typeof v==="string"&&sha40.test(v)&&!/^0+$/.test(v))&&Number.isSafeInteger(policy.runId)&&policy.runId>0&&Number.isSafeInteger(policy.attempt)&&policy.attempt>0,"TASK_QA_POLICY_IDENTITY_INVALID");
 must(Array.isArray(policy.groups)&&policy.groups.length>0&&policy.groups.length<=100&&new Set(policy.groups).size===policy.groups.length&&policy.groups.every(x=>typeof x==="string"&&/^[A-Z][A-Z0-9_]{0,63}$/.test(x)),"TASK_QA_GROUPS_INVALID");
 must(scope?.kind==="individual-task-scope-v1"&&scope.scopeVerified===true&&scope.qaAccepted===false&&scope.mergeAuthorized===false&&scope.releaseAuthorized===false&&["id","revision","frontendSha","backendSha"].every(k=>scope[k]===policy[k]),"TASK_QA_SCOPE_MISMATCH");
}

export const individualQaGroups=Object.freeze(Object.keys(qaGroupDependencies));
export function requireIndividualQaGroups(groups){
 must(Array.isArray(groups)&&groups.length===individualQaGroups.length&&new Set(groups).size===individualQaGroups.length&&individualQaGroups.every(g=>groups.includes(g)),"TASK_QA_FULL_GROUP_COVERAGE_REQUIRED");
}
// Receipt assembly for a trusted main-only producer. The caller must obtain
// before/after via live provider attestation and frontend readback, not from
// candidate files. The consumer independently verifies the finished run and ZIP.
export async function buildTaskQaReceipt({policy,scope,env,before,after,read,now=Date.now()}){
 validatePolicy(policy,scope);
 requireIndividualQaGroups(policy.groups);
 must(env?.GITHUB_ACTIONS==="true"&&env.GITHUB_REPOSITORY===repo&&env.GITHUB_REF==="refs/heads/main"&&env.GITHUB_WORKFLOW_REF===repo+"/"+workflow+"@refs/heads/main"&&env.GITHUB_EVENT_NAME==="workflow_dispatch"&&env.GITHUB_ACTOR==="hakaru4i-afk"&&env.GITHUB_ACTOR_ID==="349383214"&&env.GITHUB_TRIGGERING_ACTOR==="hakaru4i-afk"&&env.GITHUB_SHA===policy.workflowSha&&env.GITHUB_RUN_ID===String(policy.runId)&&env.GITHUB_RUN_ATTEMPT===String(policy.attempt)&&env.GITHUB_JOB==="individual-task-result","TASK_QA_PRODUCER_CONTEXT_INVALID");
 must(typeof read==="function","TASK_QA_PROVIDER_REQUIRED");
 checkRuntime(policy,before);checkRuntime(policy,after);
 must(same(before,after),"TASK_QA_RUNTIME_CHANGED");
 const path="repos/"+repo+"/actions/runs/"+policy.runId;
 const checkProducerRun=run=>{
  must(run?.id===policy.runId&&run.run_attempt===policy.attempt&&run.repository?.full_name===repo&&run.head_repository?.full_name===repo&&run.path===workflow&&run.head_branch==="main"&&run.event==="workflow_dispatch"&&run.head_sha===policy.workflowSha&&run.actor?.login==="hakaru4i-afk"&&run.actor?.id===349383214&&run.triggering_actor?.login==="hakaru4i-afk"&&run.triggering_actor?.id===349383214&&run.status==="in_progress","TASK_QA_PRODUCER_RUN_INVALID");
  const started=Date.parse(run.run_started_at);
  must(Number.isFinite(started)&&started<=now&&started>=now-86400000,"TASK_QA_RUN_TIME_INVALID");
 };
 await checkProducerRun(await read(path));
 const inv=await read(path+"/attempts/"+policy.attempt+"/jobs?per_page=100");
 const lifecycle=selectLifecycle(policy,{id:policy.runId,run_attempt:policy.attempt,head_sha:policy.workflowSha},inv,true);
 must(Date.parse(lifecycle.cleanup.completed_at)<=now,"TASK_QA_LIFECYCLE_TIME_INVALID");
 await checkProducerRun(await read(path));
 return {kind:"individual-task-qa-v1",id:policy.id,revision:policy.revision,frontendSha:policy.frontendSha,backendSha:policy.backendSha,workflowSha:policy.workflowSha,runId:policy.runId,attempt:policy.attempt,generatedAt:new Date(now).toISOString(),before:canonical(before),after:canonical(after),outcomes:Object.fromEntries(policy.groups.map(g=>[g,"success"])),releaseAuthorized:false,mergeAuthorized:false};
}

function checkRun(policy,run,now){
 must(run?.id===policy.runId&&run.run_attempt===policy.attempt&&run.repository?.full_name===repo&&run.head_repository?.full_name===repo&&run.path===workflow&&run.head_branch==="main"&&run.event==="workflow_dispatch"&&run.head_sha===policy.workflowSha&&run.actor?.login==="hakaru4i-afk"&&run.actor?.id===349383214&&run.triggering_actor?.login==="hakaru4i-afk"&&run.triggering_actor?.id===349383214&&run.status==="completed"&&run.conclusion==="success","TASK_QA_UNTRUSTED_RUN");
 const start=Date.parse(run.run_started_at),end=Date.parse(run.updated_at);
 must(Number.isFinite(start)&&Number.isFinite(end)&&start>=now-86400000&&end>=start&&end<=now,"TASK_QA_RUN_TIME_INVALID");
 return {start,end};
}

// The finalizer must observe the same attempt's provisioning, QA and cleanup
// as completed provider jobs. A candidate job cannot declare its own cleanup
// or create final acceptance evidence before the separate cleanup job exits.
function selectLifecycle(policy,run,inventory,producing=false){
 must(Array.isArray(inventory?.jobs)&&inventory.total_count===inventory.jobs.length,"TASK_QA_JOB_INVENTORY_INCOMPLETE");
 const get=(name,code)=>{
  const jobs=inventory.jobs.filter(j=>j.name===name);
  must(jobs.length===1,code);
  const job=jobs[0];
  must(job.run_id===run.id&&job.run_attempt===run.run_attempt&&job.head_sha===run.head_sha&&Array.isArray(job.steps),"TASK_QA_JOB_IDENTITY_INVALID:"+name);
  return job;
 };
 const stepsPassed=(job,names)=>{
  for(const name of names){
   const steps=job.steps.filter(s=>s.name===name);
   must(steps.length===1&&steps[0].status==="completed"&&steps[0].conclusion==="success","TASK_QA_REQUIRED_STEP_NOT_PASSED:"+name);
  }
 };
 const completed=(job,code)=>must(job.status==="completed"&&job.conclusion==="success",code);
 const qa=get("individual-task-qa","TASK_QA_JOB_NOT_UNIQUE");
 completed(qa,"TASK_QA_JOB_NOT_PASSED");stepsPassed(qa,[...requiredSteps,...policy.groups.map(g=>"Task QA / "+g)]);
 const provision=get("individual-task-provision","TASK_QA_PROVISION_JOB_NOT_UNIQUE");
 completed(provision,"TASK_QA_PROVISION_JOB_NOT_PASSED");stepsPassed(provision,provisionSteps);
 const cleanup=get("individual-task-cleanup","TASK_QA_CLEANUP_JOB_NOT_UNIQUE");
 completed(cleanup,"TASK_QA_CLEANUP_JOB_NOT_PASSED");stepsPassed(cleanup,cleanupSteps);
 const result=get("individual-task-result","TASK_QA_RESULT_JOB_NOT_UNIQUE");
 if(producing){
  must(result.status==="in_progress"&&result.conclusion==null,"TASK_QA_PRODUCER_JOB_INVALID");
  const steps=result.steps.filter(s=>s.name===recordStep);
  must(steps.length===1&&steps[0].status==="in_progress"&&steps[0].conclusion==null,"TASK_QA_PRODUCER_RECEIPT_STEP_INVALID");
 }else{completed(result,"TASK_QA_RESULT_JOB_NOT_PASSED");stepsPassed(result,[recordStep]);}
 const jobs=[provision,qa,cleanup,result],starts=jobs.map(j=>Date.parse(j.started_at)),ends=jobs.map(j=>Date.parse(j.completed_at));
 must(starts.every(Number.isFinite)&&ends.slice(0,3).every(Number.isFinite)&&starts.slice(0,3).every((v,i)=>v<=ends[i]&&ends[i]<=starts[i+1])&&(producing||Number.isFinite(ends[3])&&starts[3]<=ends[3]),"TASK_QA_LIFECYCLE_TIME_INVALID");
 return {provision,qa,cleanup,result};
}

function selectArtifact(policy,run,inventory,now){
 must(Array.isArray(inventory?.artifacts)&&inventory.total_count===inventory.artifacts.length,"TASK_QA_ARTIFACT_INVENTORY_INCOMPLETE");
 const found=inventory.artifacts.filter(a=>a.name==="individual-task-qa-attempt-"+policy.attempt);
 must(found.length===1,"TASK_QA_ARTIFACT_NOT_UNIQUE");
 const a=found[0],created=Date.parse(a.created_at),expires=Date.parse(a.expires_at);
 must(Number.isSafeInteger(a.id)&&a.id>0&&Number.isSafeInteger(a.size_in_bytes)&&a.size_in_bytes>0&&a.size_in_bytes<=128*1024*1024&&a.expired===false&&typeof a.digest==="string"&&/^sha256:[a-f0-9]{64}$/.test(a.digest)&&Number.isFinite(created)&&created>=Date.parse(run.run_started_at)&&created<=Date.parse(run.updated_at)&&Number.isFinite(expires)&&expires>now,"TASK_QA_ARTIFACT_INVALID");
 if(a.workflow_run)must(a.workflow_run.id===run.id&&a.workflow_run.head_sha===run.head_sha,"TASK_QA_ARTIFACT_RUN_MISMATCH");
 return a;
}

function checkRuntime(policy,identity){
 must(exactKeys(identity,["environment","frontendSha","backendSha","frontendInventorySha256","apiBundleSha256","deploymentId","productionAuthorized"]),"TASK_QA_RUNTIME_INVALID");
 must(identity.environment==="isolated-qa"&&identity.productionAuthorized===false&&identity.frontendSha===policy.frontendSha&&identity.backendSha===policy.backendSha&&[identity.frontendInventorySha256,identity.apiBundleSha256].every(x=>typeof x==="string"&&sha64.test(x))&&typeof identity.deploymentId==="string"&&identity.deploymentId.length>0,"TASK_QA_RUNTIME_MISMATCH");
}

function checkReceipt(policy,receipt,run){
 must(exactKeys(receipt,["kind","id","revision","frontendSha","backendSha","workflowSha","runId","attempt","generatedAt","before","after","outcomes","releaseAuthorized","mergeAuthorized"]),"TASK_QA_RECEIPT_INVALID");
 must(receipt.kind==="individual-task-qa-v1"&&["id","revision","frontendSha","backendSha","workflowSha","runId","attempt"].every(k=>receipt[k]===policy[k])&&receipt.releaseAuthorized===false&&receipt.mergeAuthorized===false,"TASK_QA_RECEIPT_MISMATCH");
 const created=Date.parse(receipt.generatedAt);
 must(Number.isFinite(created)&&created>=Date.parse(run.run_started_at)&&created<=Date.parse(run.updated_at),"TASK_QA_RECEIPT_TIME_INVALID");
 checkRuntime(policy,receipt.before);checkRuntime(policy,receipt.after);
 must(same(receipt.before,receipt.after),"TASK_QA_RUNTIME_CHANGED");
 must(exactKeys(receipt.outcomes,policy.groups)&&policy.groups.every(g=>receipt.outcomes[g]==="success"),"TASK_QA_GROUP_NOT_PASSED");
}

async function collectTaskQaEvidence({policy,scope,read,readArtifact,now=Date.now()}){
 // Both the policy and scope must originate from the trusted owner control plane.
 // readArtifact MUST return only provider-digest-verified archive contents.
 // This is a read-only evidence validator, not a standalone approval or merge gate.
 validatePolicy(policy,scope);
 requireIndividualQaGroups(policy.groups);
 must(typeof read==="function"&&typeof readArtifact==="function","TASK_QA_PROVIDER_REQUIRED");
 const path="repos/"+repo+"/actions/runs/"+policy.runId;
 const run=await read(path);checkRun(policy,run,now);
 const jobs=await read(path+"/attempts/"+policy.attempt+"/jobs?per_page=100");const lifecycle=selectLifecycle(policy,run,jobs);
 const inventory=await read(path+"/artifacts?per_page=100");const artifact=selectArtifact(policy,run,inventory,now);
 const receipt=await readArtifact(artifact,run);checkReceipt(policy,receipt,run);
 must(Date.parse(receipt.generatedAt)>=Date.parse(lifecycle.result.started_at)&&Date.parse(receipt.generatedAt)<=Date.parse(lifecycle.result.completed_at)&&Date.parse(artifact.created_at)>=Date.parse(receipt.generatedAt),"TASK_QA_RECEIPT_BEFORE_CLEANUP");
 const latest=await read(path);checkRun(policy,latest,now);
 must(latest.updated_at===run.updated_at,"TASK_QA_RUN_CHANGED");
 const latestJobs=await read(path+"/attempts/"+policy.attempt+"/jobs?per_page=100");selectLifecycle(policy,latest,latestJobs);
 must(same(jobs,latestJobs),"TASK_QA_JOB_INVENTORY_CHANGED");
 const latestArtifact=selectArtifact(policy,latest,await read(path+"/artifacts?per_page=100"),now);
 must(latestArtifact.id===artifact.id&&latestArtifact.digest===artifact.digest&&latestArtifact.size_in_bytes===artifact.size_in_bytes,"TASK_QA_ARTIFACT_CHANGED");
 return {kind:"individual-task-evidence-v1",id:policy.id,revision:policy.revision,frontendSha:policy.frontendSha,backendSha:policy.backendSha,workflowSha:policy.workflowSha,runId:policy.runId,attempt:policy.attempt,artifactId:artifact.id,artifactDigest:artifact.digest,groups:[...policy.groups],status:"PASS_EVIDENCE_CONTRACT",mergeAuthorized:false,releaseAuthorized:false};
}
export {collectTaskQaEvidence};
// Production adapter reuses the already tested immutable artifact-ID/ZIP digest reader.
export async function readProtectedTaskQaEvidence({policy,scope,token}){
 if(typeof token!=='string'||!token)throw Error('TASK_QA_PROVIDER_CREDENTIAL_REQUIRED');
 return collectTaskQaEvidence({policy,scope,read:path=>ghJson(path,token),readArtifact:(artifact,run)=>readVerifiedMeta(artifact,run,'task-qa-receipt.json',token)});
}
