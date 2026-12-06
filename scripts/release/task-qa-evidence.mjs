// Independent task QA evidence contract. Never changes release-lock or grants merge/release.
import {ghJson} from './locked-release.mjs';
import {readVerifiedMeta} from './qa-select-retry.mjs';
const repo="hakaru4i-afk/freight-quotes-web",workflow=".github/workflows/isolated-qa-oidc-browser.yml",requiredSteps=["Validate independent task candidate","Verify individual runtime before QA","Verify individual runtime after QA","Close issued synthetic QA credentials and revoke their sessions","Verify revocation and remove private runner files","Record individual task QA receipt"];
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

function checkRun(policy,run,now){
 must(run?.id===policy.runId&&run.run_attempt===policy.attempt&&run.repository?.full_name===repo&&run.head_repository?.full_name===repo&&run.path===workflow&&run.head_branch==="main"&&run.event==="workflow_dispatch"&&run.head_sha===policy.workflowSha&&run.actor?.login==="hakaru4i-afk"&&run.actor?.id===349383214&&run.triggering_actor?.login==="hakaru4i-afk"&&run.triggering_actor?.id===349383214&&run.status==="completed"&&run.conclusion==="success","TASK_QA_UNTRUSTED_RUN");
 const start=Date.parse(run.run_started_at),end=Date.parse(run.updated_at);
 must(Number.isFinite(start)&&Number.isFinite(end)&&start>=now-86400000&&end>=start&&end<=now,"TASK_QA_RUN_TIME_INVALID");
 return {start,end};
}

function selectJob(policy,run,inventory){
 must(Array.isArray(inventory?.jobs)&&inventory.total_count===inventory.jobs.length,"TASK_QA_JOB_INVENTORY_INCOMPLETE");
 const jobs=inventory.jobs.filter(j=>j.name==="individual-task-qa");
 must(jobs.length===1,"TASK_QA_JOB_NOT_UNIQUE");
 const job=jobs[0];
 must(job.run_id===run.id&&job.run_attempt===run.run_attempt&&job.head_sha===run.head_sha&&job.status==="completed"&&job.conclusion==="success"&&Array.isArray(job.steps),"TASK_QA_JOB_NOT_PASSED");
 for(const name of [...requiredSteps,...policy.groups.map(g=>"Task QA / "+g)]){
  const steps=job.steps.filter(s=>s.name===name);
  must(steps.length===1&&steps[0].status==="completed"&&steps[0].conclusion==="success","TASK_QA_REQUIRED_STEP_NOT_PASSED:"+name);
 }
 return job;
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
 must(typeof read==="function"&&typeof readArtifact==="function","TASK_QA_PROVIDER_REQUIRED");
 const path="repos/"+repo+"/actions/runs/"+policy.runId;
 const run=await read(path);checkRun(policy,run,now);
 const jobs=await read(path+"/attempts/"+policy.attempt+"/jobs?per_page=100");selectJob(policy,run,jobs);
 const inventory=await read(path+"/artifacts?per_page=100");const artifact=selectArtifact(policy,run,inventory,now);
 const receipt=await readArtifact(artifact,run);checkReceipt(policy,receipt,run);
 const latest=await read(path);checkRun(policy,latest,now);
 must(latest.updated_at===run.updated_at,"TASK_QA_RUN_CHANGED");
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
