import test from 'node:test';
import assert from 'node:assert/strict';
import {collectTaskQaEvidence} from '../scripts/release/task-qa-evidence.mjs';
const repo="hakaru4i-afk/freight-quotes-web",workflow=".github/workflows/isolated-qa-oidc-browser.yml",requiredSteps=["Validate independent task candidate","Verify individual runtime before QA","Verify individual runtime after QA","Close issued synthetic QA credentials and revoke their sessions","Verify revocation and remove private runner files","Record individual task QA receipt"];
async function exercise(){
 const sh=n=>n.repeat(40),hash=n=>n.repeat(64),now=Date.parse("2026-12-06T09:00:00Z");
 const policy={id:"A-04",revision:"approval-1",frontendSha:sh("a"),backendSha:sh("b"),workflowSha:sh("c"),runId:12345,attempt:1,groups:["SCOPE","BROWSER"]};
 const scope={kind:"individual-task-scope-v1",id:policy.id,revision:policy.revision,frontendSha:policy.frontendSha,backendSha:policy.backendSha,scopeVerified:true,qaAccepted:false,mergeAuthorized:false,releaseAuthorized:false};
 const actor={login:"hakaru4i-afk",id:349383214};
 const run={id:12345,run_attempt:1,repository:{full_name:repo},head_repository:{full_name:repo},path:workflow,head_branch:"main",event:"workflow_dispatch",head_sha:policy.workflowSha,actor,triggering_actor:actor,status:"completed",conclusion:"success",run_started_at:"2026-12-06T08:10:00Z",updated_at:"2026-12-06T08:40:00Z"};
 const job={name:"individual-task-qa",run_id:run.id,run_attempt:run.run_attempt,head_sha:run.head_sha,status:"completed",conclusion:"success",steps:[...requiredSteps,...policy.groups.map(g=>"Task QA / "+g)].map(name=>({name,status:"completed",conclusion:"success"}))};
 const artifact={id:56789,name:"individual-task-qa-attempt-1",size_in_bytes:1000,expired:false,digest:"sha256:"+hash("d"),created_at:"2026-12-06T08:39:00Z",expires_at:"2026-12-07T08:39:00Z",workflow_run:{id:run.id,head_sha:run.head_sha}};
 const runtime={environment:"isolated-qa",frontendSha:policy.frontendSha,backendSha:policy.backendSha,frontendInventorySha256:hash("e"),apiBundleSha256:hash("f"),deploymentId:"isolated-deployment",productionAuthorized:false};
 const receipt={kind:"individual-task-qa-v1",id:policy.id,revision:policy.revision,frontendSha:policy.frontendSha,backendSha:policy.backendSha,workflowSha:policy.workflowSha,runId:policy.runId,attempt:policy.attempt,generatedAt:"2026-12-06T08:38:00Z",before:runtime,after:runtime,outcomes:{SCOPE:"success",BROWSER:"success"},releaseAuthorized:false,mergeAuthorized:false};
 const fixtures={policy,scope,run,jobs:{total_count:1,jobs:[job]},artifacts:{total_count:1,artifacts:[artifact]},receipt};
 const cases=[
 ["valid provider fixture",()=>{},null],
 ["wrong scope",x=>x.scope.id="FQ-R01","TASK_QA_SCOPE_MISMATCH"],
 ["empty required groups",x=>x.policy.groups=[],"TASK_QA_GROUPS_INVALID"],
 ["duplicate groups",x=>x.policy.groups=["SCOPE","SCOPE"],"TASK_QA_GROUPS_INVALID"],
 ["wrong workflow revision",x=>x.run.head_sha=sh("d"),"TASK_QA_UNTRUSTED_RUN"],
 ["wrong owner",x=>x.run.actor.id=1,"TASK_QA_UNTRUSTED_RUN"],
 ["PR workflow",x=>x.run.event="pull_request","TASK_QA_UNTRUSTED_RUN"],
 ["wrong attempt",x=>x.run.run_attempt=2,"TASK_QA_UNTRUSTED_RUN"],
 ["expired run",x=>x.run.run_started_at="2026-12-01T08:10:00Z","TASK_QA_RUN_TIME_INVALID"],
 ["run failure",x=>x.run.conclusion="failure","TASK_QA_UNTRUSTED_RUN"],
 ["incomplete jobs",x=>x.jobs.total_count=2,"TASK_QA_JOB_INVENTORY_INCOMPLETE"],
 ["missing job",x=>{x.jobs.jobs=[];x.jobs.total_count=0;},"TASK_QA_JOB_NOT_UNIQUE"],
 ["skipped required job",x=>x.jobs.jobs[0].conclusion="skipped","TASK_QA_JOB_NOT_PASSED"],
 ["skipped mandatory step",x=>x.jobs.jobs[0].steps[0].conclusion="skipped","TASK_QA_REQUIRED_STEP_NOT_PASSED:"+requiredSteps[0]],
 ["missing functional step",x=>x.jobs.jobs[0].steps.pop(),"TASK_QA_REQUIRED_STEP_NOT_PASSED:Task QA / BROWSER"],
 ["duplicated step",x=>x.jobs.jobs[0].steps.push(x.jobs.jobs[0].steps[0]),"TASK_QA_REQUIRED_STEP_NOT_PASSED:"+requiredSteps[0]],
 ["missing artifact",x=>{x.artifacts.total_count=0;x.artifacts.artifacts=[];},"TASK_QA_ARTIFACT_NOT_UNIQUE"],
 ["unverified artifact digest",x=>delete x.artifacts.artifacts[0].digest,"TASK_QA_ARTIFACT_INVALID"],
 ["expired artifact",x=>x.artifacts.artifacts[0].expired=true,"TASK_QA_ARTIFACT_INVALID"],
 ["wrong artifact run",x=>x.artifacts.artifacts[0].workflow_run.id=9,"TASK_QA_ARTIFACT_RUN_MISMATCH"],
 ["plain-text success",x=>x.receipt="PASS","TASK_QA_RECEIPT_INVALID"],
 ["wrong task receipt",x=>x.receipt.id="FQ-R01","TASK_QA_RECEIPT_MISMATCH"],
 ["wrong backend receipt",x=>x.receipt.backendSha=sh("e"),"TASK_QA_RECEIPT_MISMATCH"],
 ["wrong runtime environment",x=>x.receipt.before.environment="production","TASK_QA_RUNTIME_MISMATCH"],
 ["runtime drift",x=>x.receipt.after.deploymentId="other","TASK_QA_RUNTIME_CHANGED"],
 ["missing group receipt",x=>delete x.receipt.outcomes.BROWSER,"TASK_QA_GROUP_NOT_PASSED"],
 ["skipped group receipt",x=>x.receipt.outcomes.BROWSER="skipped","TASK_QA_GROUP_NOT_PASSED"],
 ["release flag injected",x=>x.receipt.releaseAuthorized=true,"TASK_QA_RECEIPT_MISMATCH"],
 ["provider download rejected",x=>x.downloadFailure=true,"PROVIDER_DIGEST_MISMATCH"],
 ["run changed during download",x=>x.changedRun=true,"TASK_QA_RUN_CHANGED"],
 ["artifact changed during download",x=>x.changedArtifact=true,"TASK_QA_ARTIFACT_CHANGED"]
 ];
 for(const [name,mutate,error] of cases){
  const x=JSON.parse(JSON.stringify(fixtures));mutate(x);let reads=0,artReads=0,actual=null,result;
  const read=async p=>{if(p.endsWith("/jobs?per_page=100"))return x.jobs;if(p.endsWith("/artifacts?per_page=100")){if(++artReads===2&&x.changedArtifact)return {...x.artifacts,artifacts:[{...x.artifacts.artifacts[0],id:99}]};return x.artifacts;}if(++reads===2&&x.changedRun)return {...x.run,updated_at:"2026-12-06T08:41:00Z"};return x.run;};
  try{result=await collectTaskQaEvidence({policy:x.policy,scope:x.scope,read,readArtifact:async()=>{if(x.downloadFailure)throw Error("PROVIDER_DIGEST_MISMATCH");return x.receipt;},now});}catch(e){actual=e.message;}
  if(actual!==error||error===null&&(result?.status!=="PASS_EVIDENCE_CONTRACT"||result.mergeAuthorized!==false||result.releaseAuthorized!==false))throw Error("TEST_FAILED:"+name+":"+actual);
 }
 return cases.map(x=>x[0]);
}
test('individual task QA requires canonical run, exact steps, verified archive and matching task runtime',async()=>{assert.equal((await exercise()).length,31);});
