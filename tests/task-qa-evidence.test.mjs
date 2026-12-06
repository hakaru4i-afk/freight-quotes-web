import test from 'node:test';
import assert from 'node:assert/strict';
import {collectTaskQaEvidence,buildTaskQaReceipt,individualQaGroups} from '../scripts/release/task-qa-evidence.mjs';
const repo="hakaru4i-afk/freight-quotes-web",workflow=".github/workflows/isolated-qa-oidc-browser.yml",requiredSteps=["Validate independent task candidate","Verify individual runtime before QA","Verify individual runtime after QA"],cleanupSteps=["Close issued synthetic QA credentials and revoke their sessions","Verify revocation and remove private runner files","Verify individual QA resources removed"],provisionSteps=["Validate exact individual candidate before provisioning","Provision and read back only the individual QA database schema"],recordStep="Record individual task QA receipt";
const completedSteps=names=>names.map(name=>({name,status:"completed",conclusion:"success"}));
function lifecycle(run,groups,producing=false){
 const job=(name,steps,start,end)=>({name,run_id:run.id,run_attempt:run.run_attempt,head_sha:run.head_sha,status:"completed",conclusion:"success",started_at:start,completed_at:end,steps:completedSteps(steps)});
 const qa=job("individual-task-qa",[...requiredSteps,...groups.map(g=>"Task QA / "+g)],"2026-12-06T08:30:00Z","2026-12-06T08:34:00Z");
 const provision=job("individual-task-provision",provisionSteps,"2026-12-06T08:28:00Z","2026-12-06T08:30:00Z");
 const cleanup=job("individual-task-cleanup",cleanupSteps,"2026-12-06T08:34:00Z","2026-12-06T08:37:00Z");
 const result=job("individual-task-result",[recordStep],"2026-12-06T08:37:00Z","2026-12-06T08:39:30Z");
 if(producing){result.status="in_progress";result.conclusion=null;result.completed_at=null;result.steps=[{name:recordStep,status:"in_progress",conclusion:null}];}
 return [qa,provision,cleanup,result];
}
async function exercise(){
 const sh=n=>n.repeat(40),hash=n=>n.repeat(64),now=Date.parse("2026-12-06T09:00:00Z");
 const policy={id:"A-04",revision:"approval-1",frontendSha:sh("a"),backendSha:sh("b"),workflowSha:sh("c"),runId:12345,attempt:1,groups:[...individualQaGroups]};
 const scope={kind:"individual-task-scope-v1",id:policy.id,revision:policy.revision,frontendSha:policy.frontendSha,backendSha:policy.backendSha,scopeVerified:true,qaAccepted:false,mergeAuthorized:false,releaseAuthorized:false};
 const actor={login:"hakaru4i-afk",id:349383214};
 const run={id:12345,run_attempt:1,repository:{full_name:repo},head_repository:{full_name:repo},path:workflow,head_branch:"main",event:"workflow_dispatch",head_sha:policy.workflowSha,actor,triggering_actor:actor,status:"completed",conclusion:"success",run_started_at:"2026-12-06T08:10:00Z",updated_at:"2026-12-06T08:40:00Z"};
 const allJobs=lifecycle(run,policy.groups);
 const artifact={id:56789,name:"individual-task-qa-attempt-1",size_in_bytes:1000,expired:false,digest:"sha256:"+hash("d"),created_at:"2026-12-06T08:39:00Z",expires_at:"2026-12-07T08:39:00Z",workflow_run:{id:run.id,head_sha:run.head_sha}};
 const runtime={environment:"isolated-qa",frontendSha:policy.frontendSha,backendSha:policy.backendSha,frontendInventorySha256:hash("e"),apiBundleSha256:hash("f"),deploymentId:"isolated-deployment",productionAuthorized:false};
 const receipt={kind:"individual-task-qa-v1",id:policy.id,revision:policy.revision,frontendSha:policy.frontendSha,backendSha:policy.backendSha,workflowSha:policy.workflowSha,runId:policy.runId,attempt:policy.attempt,generatedAt:"2026-12-06T08:38:00Z",before:runtime,after:runtime,outcomes:Object.fromEntries(policy.groups.map(g=>[g,"success"])),releaseAuthorized:false,mergeAuthorized:false};
 const fixtures={policy,scope,run,jobs:{total_count:allJobs.length,jobs:allJobs},artifacts:{total_count:1,artifacts:[artifact]},receipt};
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
 ["incomplete jobs",x=>x.jobs.total_count=5,"TASK_QA_JOB_INVENTORY_INCOMPLETE"],
 ["missing job",x=>{x.jobs.jobs=[];x.jobs.total_count=0;},"TASK_QA_JOB_NOT_UNIQUE"],
 ["skipped required job",x=>x.jobs.jobs[0].conclusion="skipped","TASK_QA_JOB_NOT_PASSED"],
 ["skipped mandatory step",x=>x.jobs.jobs[0].steps[0].conclusion="skipped","TASK_QA_REQUIRED_STEP_NOT_PASSED:"+requiredSteps[0]],
 ["missing functional step",x=>x.jobs.jobs[0].steps.pop(),"TASK_QA_REQUIRED_STEP_NOT_PASSED:Task QA / "+policy.groups[policy.groups.length-1]],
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
 ["missing group receipt",x=>delete x.receipt.outcomes[policy.groups[0]],"TASK_QA_GROUP_NOT_PASSED"],
 ["skipped group receipt",x=>x.receipt.outcomes[policy.groups[0]]="skipped","TASK_QA_GROUP_NOT_PASSED"],
 ["release flag injected",x=>x.receipt.releaseAuthorized=true,"TASK_QA_RECEIPT_MISMATCH"],
 ["provider download rejected",x=>x.downloadFailure=true,"PROVIDER_DIGEST_MISMATCH"],
 ["run changed during download",x=>x.changedRun=true,"TASK_QA_RUN_CHANGED"],
 ["artifact changed during download",x=>x.changedArtifact=true,"TASK_QA_ARTIFACT_CHANGED"],
 ["incomplete group policy",x=>x.policy.groups.pop(),"TASK_QA_FULL_GROUP_COVERAGE_REQUIRED"],
 ["missing cleanup job",x=>{x.jobs.jobs.splice(2,1);x.jobs.total_count--;}, "TASK_QA_CLEANUP_JOB_NOT_UNIQUE"],
 ["cleanup failure",x=>x.jobs.jobs[2].conclusion="failure","TASK_QA_CLEANUP_JOB_NOT_PASSED"],
 ["cleanup step skipped",x=>x.jobs.jobs[2].steps[2].conclusion="skipped","TASK_QA_REQUIRED_STEP_NOT_PASSED:"+cleanupSteps[2]],
 ["cleanup wrong attempt",x=>x.jobs.jobs[2].run_attempt=2,"TASK_QA_JOB_IDENTITY_INVALID:individual-task-cleanup"],
 ["missing provisioning job",x=>{x.jobs.jobs.splice(1,1);x.jobs.total_count--;}, "TASK_QA_PROVISION_JOB_NOT_UNIQUE"],
 ["missing finalizer",x=>{x.jobs.jobs.pop();x.jobs.total_count--;}, "TASK_QA_RESULT_JOB_NOT_UNIQUE"],
 ["finalizer before cleanup",x=>x.jobs.jobs[3].started_at="2026-12-06T08:36:00Z","TASK_QA_LIFECYCLE_TIME_INVALID"],
 ["early receipt",x=>x.receipt.generatedAt="2026-12-06T08:36:30Z","TASK_QA_RECEIPT_BEFORE_CLEANUP"],
 ["inventory drift",x=>x.changedJobs=true,"TASK_QA_JOB_INVENTORY_CHANGED"]
 ];
 for(const [name,mutate,error] of cases){
  const x=JSON.parse(JSON.stringify(fixtures));mutate(x);let reads=0,artReads=0,jobReads=0,actual=null,result;
  const read=async p=>{if(p.endsWith("/jobs?per_page=100")){if(++jobReads===2&&x.changedJobs)return {...x.jobs,jobs:x.jobs.jobs.map(j=>({...j,id:999}))};return x.jobs;}if(p.endsWith("/artifacts?per_page=100")){if(++artReads===2&&x.changedArtifact)return {...x.artifacts,artifacts:[{...x.artifacts.artifacts[0],id:99}]};return x.artifacts;}if(++reads===2&&x.changedRun)return {...x.run,updated_at:"2026-12-06T08:41:00Z"};return x.run;};
  try{result=await collectTaskQaEvidence({policy:x.policy,scope:x.scope,read,readArtifact:async()=>{if(x.downloadFailure)throw Error("PROVIDER_DIGEST_MISMATCH");return x.receipt;},now});}catch(e){actual=e.message;}
  if(actual!==error||error===null&&(result?.status!=="PASS_EVIDENCE_CONTRACT"||result.mergeAuthorized!==false||result.releaseAuthorized!==false))throw Error("TEST_FAILED:"+name+":"+actual);
 }
 return cases.map(x=>x[0]);
}
test('individual task QA requires canonical run, exact steps, verified archive and matching task runtime',async()=>{assert.equal((await exercise()).length,41);});

test("receipt producer refuses missing live QA groups, wrong runtime, cleanup failure or untrusted provider job",async()=>{
 const sh=c=>c.repeat(40),hash=c=>c.repeat(64),now=Date.parse("2026-12-06T09:00:00Z");
 const policy={id:"P0-430",revision:"r1",frontendSha:sh("a"),backendSha:sh("b"),workflowSha:sh("c"),runId:123,attempt:1,groups:[...individualQaGroups]};
 const scope={kind:"individual-task-scope-v1",id:policy.id,revision:policy.revision,frontendSha:policy.frontendSha,backendSha:policy.backendSha,scopeVerified:true,qaAccepted:false,mergeAuthorized:false,releaseAuthorized:false};
 const actor={login:"hakaru4i-afk",id:349383214};
 const env={GITHUB_ACTIONS:"true",GITHUB_REPOSITORY:repo,GITHUB_REF:"refs/heads/main",GITHUB_WORKFLOW_REF:repo+"/"+workflow+"@refs/heads/main",GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_ACTOR:actor.login,GITHUB_ACTOR_ID:String(actor.id),GITHUB_TRIGGERING_ACTOR:actor.login,GITHUB_SHA:policy.workflowSha,GITHUB_RUN_ID:String(policy.runId),GITHUB_RUN_ATTEMPT:"1",GITHUB_JOB:"individual-task-result"};
 const run={id:123,run_attempt:1,repository:{full_name:repo},head_repository:{full_name:repo},path:workflow,head_branch:"main",event:"workflow_dispatch",head_sha:policy.workflowSha,actor,triggering_actor:actor,status:"in_progress",run_started_at:"2026-12-06T08:30:00Z"};
 const runtime={environment:"isolated-qa",frontendSha:policy.frontendSha,backendSha:policy.backendSha,frontendInventorySha256:hash("d"),apiBundleSha256:hash("e"),deploymentId:"provider-deployment",productionAuthorized:false};
 const jobs=lifecycle(run,policy.groups,true);
 const base={policy,scope,env,run,before:runtime,after:runtime,jobs};
 const cases=[
 ["positive",()=>{},null],
 ["incomplete plan",x=>x.policy.groups.pop(),"TASK_QA_FULL_GROUP_COVERAGE_REQUIRED"],
 ["wrong job",x=>x.env.GITHUB_JOB="other","TASK_QA_PRODUCER_CONTEXT_INVALID"],
 ["wrong attempt",x=>x.run.run_attempt=2,"TASK_QA_PRODUCER_RUN_INVALID"],
 ["production",x=>x.before.environment="production","TASK_QA_RUNTIME_MISMATCH"],
 ["runtime drift",x=>x.after.deploymentId="other","TASK_QA_RUNTIME_CHANGED"],
 ["cleanup failed",x=>x.jobs[2].steps.find(s=>s.name==="Verify revocation and remove private runner files").conclusion="failure","TASK_QA_REQUIRED_STEP_NOT_PASSED:Verify revocation and remove private runner files"],
 ["required group skipped",x=>x.jobs[0].steps.find(s=>s.name==="Task QA / "+x.policy.groups[0]).conclusion="skipped","TASK_QA_REQUIRED_STEP_NOT_PASSED:Task QA / "+policy.groups[0]],
 ["incomplete inventory",x=>x.incomplete=true,"TASK_QA_JOB_INVENTORY_INCOMPLETE"],
 ["duplicate job",x=>x.duplicate=true,"TASK_QA_JOB_NOT_UNIQUE"],
 ["no record step",x=>x.jobs[3].steps.pop(),"TASK_QA_PRODUCER_RECEIPT_STEP_INVALID"],
 ["run replaced",x=>x.drift=true,"TASK_QA_PRODUCER_RUN_INVALID"],
 ["cleanup not finished",x=>{x.jobs[2].status="in_progress";x.jobs[2].conclusion=null;},"TASK_QA_CLEANUP_JOB_NOT_PASSED"],
 ["cleanup missing",x=>x.jobs.splice(2,1),"TASK_QA_CLEANUP_JOB_NOT_UNIQUE"],
 ["provision failed",x=>x.jobs[1].conclusion="failure","TASK_QA_PROVISION_JOB_NOT_PASSED"],
 ["wrong cleanup attempt",x=>x.jobs[2].run_attempt=2,"TASK_QA_JOB_IDENTITY_INVALID:individual-task-cleanup"],
 ["early finalizer",x=>x.jobs[3].started_at="2026-12-06T08:35:00Z","TASK_QA_LIFECYCLE_TIME_INVALID"]
 ];
 for(const [name,mutate,error] of cases){
  const x=JSON.parse(JSON.stringify(base));mutate(x);let reads=0,actual=null,result;
  try{result=await buildTaskQaReceipt({...x,now,read:async path=>path.endsWith("jobs?per_page=100")?{total_count:x.incomplete?x.jobs.length+1:x.duplicate?x.jobs.length+1:x.jobs.length,jobs:x.duplicate?[...x.jobs,x.jobs[0]]:x.jobs}:(++reads===2&&x.drift?{...x.run,run_attempt:2}:x.run)});}catch(e){actual=e.message;}
  assert.equal(actual,error,name);
  if(!error){assert.equal(result.kind,"individual-task-qa-v1");assert.equal(Object.keys(result.outcomes).length,individualQaGroups.length);assert.equal(result.mergeAuthorized,false);assert.equal(result.releaseAuthorized,false);}
 }
});
