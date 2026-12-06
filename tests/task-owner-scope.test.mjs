import test from "node:test";
import assert from "node:assert/strict";
import {resolveOwnerTaskScope} from "../scripts/release/task-owner-scope.mjs";
import {individualQaGroups} from "../scripts/release/task-qa-evidence.mjs";
async function exercise(resolveOwnerTaskScope){
 const sh=c=>c.repeat(40),f="hakaru4i-afk/freight-quotes-web",b="hakaru4i-afk/freight-quotes",wf=".github/workflows/isolated-qa-oidc-browser.yml";
 const env={GITHUB_ACTIONS:"true",GITHUB_REPOSITORY:f,GITHUB_REF:"refs/heads/main",GITHUB_WORKFLOW_REF:f+"/"+wf+"@refs/heads/main",GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_ACTOR:"hakaru4i-afk",GITHUB_ACTOR_ID:"349383214",GITHUB_TRIGGERING_ACTOR:"hakaru4i-afk",GITHUB_SHA:sh("a"),GITHUB_RUN_ID:"123",GITHUB_RUN_ATTEMPT:"1"};
 const a={pr:431,baseSha:sh("a"),headSha:sh("b"),baseTree:sh("c"),headTree:sh("d")},z={pr:null,baseSha:sh("e"),headSha:sh("e"),baseTree:sh("f"),headTree:sh("f")};
 const passport={workflowSha:env.GITHUB_SHA,approved:{id:"P0-430",revision:"owner-1",repositories:{[f]:{candidate:a,changes:[]},[b]:{candidate:z,changes:[]}}}};
 const event={inputs:{diagnostic_mode:"individual_scope",qa_request:JSON.stringify(passport),source_run_id:"",second_run_id:""}};
 const actor={login:"hakaru4i-afk",id:349383214};
 const run={id:123,run_attempt:1,repository:{full_name:f},head_repository:{full_name:f},head_branch:"main",head_sha:sh("a"),path:wf,event:"workflow_dispatch",actor,triggering_actor:actor,status:"in_progress"};
 const pr={number:431,state:"open",merged:false,base:{ref:"main",repo:{full_name:f},sha:a.baseSha},head:{repo:{full_name:f},sha:a.headSha}};
 const scope={kind:"individual-task-scope-v1",scopeVerified:true,qaAccepted:false,mergeAuthorized:false,releaseAuthorized:false,id:"P0-430",revision:"owner-1",frontendSha:a.headSha,backendSha:z.headSha};
 const fixtures={env,event,passport,run,pr,scope,main:{[f]:a.baseSha,[b]:z.baseSha}};
 const cases=[
 ["valid",()=>{},null],
 ["branch",x=>x.env.GITHUB_REF="refs/heads/other","TASK_SCOPE_PROTECTED_OWNER_REQUIRED"],
 ["actor",x=>x.env.GITHUB_ACTOR_ID="1","TASK_SCOPE_PROTECTED_OWNER_REQUIRED"],
 ["workflow",x=>x.env.GITHUB_WORKFLOW_REF="other","TASK_SCOPE_PROTECTED_OWNER_REQUIRED"],
 ["run attempt",x=>x.run.run_attempt=2,"TASK_SCOPE_UNTRUSTED_RUN"],
 ["trigger actor",x=>x.run.triggering_actor.id=1,"TASK_SCOPE_UNTRUSTED_RUN"],
 ["mixed",x=>x.event.inputs.source_run_id="123","TASK_SCOPE_DISPATCH_INVALID"],
 ["wrong workflow SHA",x=>x.passport.workflowSha=sh("9"),"TASK_SCOPE_PASSPORT_INVALID"],
 ["main drift",x=>x.main[b]=sh("9"),"TASK_SCOPE_MAIN_MOVED:"+b],
 ["PR drift",x=>x.pr.head.sha=sh("9"),"TASK_SCOPE_PR_MOVED:"+f],
 ["main drift during validation",x=>x.moveMain=true,"TASK_SCOPE_MAIN_MOVED:"+b],
 ["PR drift during validation",x=>x.movePr=true,"TASK_SCOPE_PR_MOVED:"+f],
 ["untrusted result",x=>x.scope.releaseAuthorized=true,"TASK_SCOPE_RESULT_INVALID"],
 ["provider failure",x=>x.providerFailure=true,"NO_PROVIDER"]
 ];
 for(const [name,mutate,error] of cases){
  const x=JSON.parse(JSON.stringify(fixtures));mutate(x);x.event.inputs.qa_request=JSON.stringify(x.passport);
  let actual=null,result,called=0;
  try{result=await resolveOwnerTaskScope({env:x.env,event:x.event,read:async(repo,path)=>{if(x.providerFailure)throw Error("NO_PROVIDER");if(path==="commits/main")return {sha:x.main[repo]};if(path==="pulls/431")return x.pr;if(path==="actions/runs/123")return x.run;throw Error("unexpected read");},resolveCandidate:async({approved,requested})=>{called++;if(approved.id!==requested.id||requested.repositories[f].headSha!==a.headSha)throw Error("BAD_REQUEST");if(x.moveMain)x.main[b]=sh("9");if(x.movePr)x.pr.head.sha=sh("9");return x.scope;}});}catch(e){actual=e.message;}
  if(actual!==error||error===null&&(called!==1||result?.qaAccepted!==false||result.mergeAuthorized!==false||result.releaseAuthorized!==false))throw Error("FAILED:"+name+":"+actual);
 }
 return cases.length;
}
test("protected Owner dispatch binds exact passport, current main and PR before and after scope validation",async()=>assert.equal(await exercise(resolveOwnerTaskScope),14));

test("protected individual gate joins scope and canonical QA evidence without granting merge",async()=>{
 const sh=c=>c.repeat(40),f="hakaru4i-afk/freight-quotes-web",b="hakaru4i-afk/freight-quotes",wf=".github/workflows/isolated-qa-oidc-browser.yml";
 const env={GITHUB_ACTIONS:"true",GITHUB_REPOSITORY:f,GITHUB_REF:"refs/heads/main",GITHUB_WORKFLOW_REF:f+"/"+wf+"@refs/heads/main",GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_ACTOR:"hakaru4i-afk",GITHUB_ACTOR_ID:"349383214",GITHUB_TRIGGERING_ACTOR:"hakaru4i-afk",GITHUB_SHA:sh("a"),GITHUB_RUN_ID:"123",GITHUB_RUN_ATTEMPT:"1"};
 const a={pr:431,baseSha:sh("a"),headSha:sh("b"),baseTree:sh("c"),headTree:sh("d")},z={pr:null,baseSha:sh("e"),headSha:sh("e"),baseTree:sh("f"),headTree:sh("f")};
 const policy={id:"P0-430",revision:"owner-1",frontendSha:a.headSha,backendSha:z.headSha,workflowSha:env.GITHUB_SHA,runId:456,attempt:1,groups:[...individualQaGroups]};
 const approved={id:policy.id,revision:policy.revision,repositories:{[f]:{candidate:a,changes:[]},[b]:{candidate:z,changes:[]}}};
 const actor={login:"hakaru4i-afk",id:349383214};
 const run={id:123,run_attempt:1,repository:{full_name:f},head_repository:{full_name:f},head_branch:"main",head_sha:sh("a"),path:wf,event:"workflow_dispatch",actor,triggering_actor:actor,status:"in_progress"};
 const pr={number:431,state:"open",merged:false,base:{ref:"main",repo:{full_name:f},sha:a.baseSha},head:{repo:{full_name:f},sha:a.headSha}};
 const scope={kind:"individual-task-scope-v1",scopeVerified:true,qaAccepted:false,mergeAuthorized:false,releaseAuthorized:false,id:policy.id,revision:policy.revision,frontendSha:a.headSha,backendSha:z.headSha};
 const evidence={kind:"individual-task-evidence-v1",...policy,status:"PASS_EVIDENCE_CONTRACT",artifactId:789,artifactDigest:"sha256:"+"d".repeat(64),mergeAuthorized:false,releaseAuthorized:false};
 const fixture={env,policy,approved,run,pr,scope,evidence,main:{[f]:a.baseSha,[b]:z.baseSha},protected:true};
 const cases=[
 ["valid",()=>{},null],
 ["self evidence",x=>x.policy.runId=123,"TASK_GATE_POLICY_INVALID"],
 ["incomplete groups",x=>x.policy.groups=x.policy.groups.slice(1),"TASK_QA_FULL_GROUP_COVERAGE_REQUIRED"],
 ["wrong policy revision",x=>x.policy.revision="other","TASK_GATE_POLICY_INVALID"],
 ["wrong workflow SHA",x=>x.policy.workflowSha=sh("9"),"TASK_GATE_POLICY_INVALID"],
 ["unprotected main",x=>x.protected=false,"TASK_GATE_MAIN_PROTECTION_REQUIRED:"+f],
 ["protection removed during verification",x=>x.removeProtection=true,"TASK_GATE_MAIN_PROTECTION_REQUIRED:"+f],
 ["provider rejected",x=>x.reject=true,"NO_VERIFIED_RECEIPT"],
 ["wrong receipt attempt",x=>x.evidence.attempt=2,"TASK_GATE_EVIDENCE_INVALID"],
 ["wrong receipt groups",x=>x.evidence.groups=["SCOPE"],"TASK_GATE_EVIDENCE_INVALID"],
 ["fake digest",x=>x.evidence.artifactDigest="PASS","TASK_GATE_EVIDENCE_INVALID"],
 ["merge flag",x=>x.evidence.mergeAuthorized=true,"TASK_GATE_EVIDENCE_INVALID"],
 ["release flag",x=>x.evidence.releaseAuthorized=true,"TASK_GATE_EVIDENCE_INVALID"],
 ["PR drift",x=>x.movePr=true,"TASK_SCOPE_PR_MOVED:"+f],
 ["missing verifier",x=>x.noVerifier=true,"TASK_GATE_POLICY_INVALID"]
 ];
 for(const [name,mutate,error] of cases){
  const x=JSON.parse(JSON.stringify(fixture));mutate(x);
  const event={inputs:{diagnostic_mode:"individual_gate",qa_request:JSON.stringify({workflowSha:x.env.GITHUB_SHA,approved:x.approved,policy:x.policy}),source_run_id:"",second_run_id:""}};
  let result,actual=null;
  try{result=await resolveOwnerTaskScope({env:x.env,event,read:async(repo,path)=>{if(path==="commits/main")return {sha:x.main[repo]};if(path==="branches/main")return {protected:x.protected,protection:{enabled:x.protected},commit:{sha:x.main[repo]}};if(path==="pulls/431")return x.pr;if(path==="actions/runs/123")return x.run;throw Error("unexpected read");},resolveCandidate:async()=>x.scope,verifyQa:x.noVerifier?undefined:async({policy,scope})=>{assert.equal(policy.runId,456);assert.equal(scope.id,x.scope.id);if(x.reject)throw Error("NO_VERIFIED_RECEIPT");if(x.removeProtection)x.protected=false;if(x.movePr)x.pr.head.sha=sh("9");return x.evidence;}});}catch(e){actual=e.message;}
  assert.equal(actual,error,name);
  if(!error){assert.equal(result.kind,"protected-individual-gate-v1");assert.equal(result.qaAccepted,true);assert.equal(result.mergeAuthorized,false);assert.equal(result.releaseAuthorized,false);}
 }
});

test("protected provisioning scope binds the independently supplied digest and exact trusted base",async()=>{
 const f="hakaru4i-afk/freight-quotes-web",b="hakaru4i-afk/freight-quotes",wf=".github/workflows/isolated-qa-oidc-browser.yml",sh=c=>c.repeat(40);
 const env={GITHUB_ACTIONS:"true",GITHUB_REPOSITORY:f,GITHUB_REF:"refs/heads/main",GITHUB_WORKFLOW_REF:f+"/"+wf+"@refs/heads/main",GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_ACTOR:"hakaru4i-afk",GITHUB_ACTOR_ID:"349383214",GITHUB_TRIGGERING_ACTOR:"hakaru4i-afk",GITHUB_JOB:"individual-task-provision",GITHUB_SHA:sh("a"),GITHUB_RUN_ID:"123",GITHUB_RUN_ATTEMPT:"1"};
 const a={pr:431,baseSha:sh("a"),headSha:sh("b"),baseTree:sh("c"),headTree:sh("d")},z={pr:null,baseSha:sh("e"),headSha:sh("e"),baseTree:sh("f"),headTree:sh("f")};
 const approved={id:"P0-430",revision:"r1",repositories:{[f]:{candidate:a,changes:[]},[b]:{candidate:z,changes:[]}}};
 const passport={workflowSha:env.GITHUB_SHA,approved,sourceDigest:"a".repeat(64)},actor={login:"hakaru4i-afk",id:349383214};
 const run={id:123,run_attempt:1,repository:{full_name:f},head_repository:{full_name:f},head_branch:"main",head_sha:env.GITHUB_SHA,path:wf,event:"workflow_dispatch",actor,triggering_actor:actor,status:"in_progress"};
 const pr={number:431,state:"open",merged:false,base:{ref:"main",repo:{full_name:f},sha:a.baseSha},head:{repo:{full_name:f},sha:a.headSha}};
 const scope={kind:"individual-task-scope-v1",scopeVerified:true,qaAccepted:false,mergeAuthorized:false,releaseAuthorized:false,id:approved.id,revision:approved.revision,frontendSha:a.headSha,backendSha:z.headSha};
 const base={env,passport,run,pr,scope,main:{[f]:a.baseSha,[b]:z.baseSha}};
 const cases=[
 ["valid",()=>{},null],
 ["wrong job",x=>x.env.GITHUB_JOB="other","TASK_PROVISION_JOB_REQUIRED"],
 ["empty digest",x=>x.passport.sourceDigest="","TASK_PROVISION_SOURCE_DIGEST_REQUIRED"],
 ["unreviewed zero digest",x=>x.passport.sourceDigest="0".repeat(64),"TASK_PROVISION_SOURCE_DIGEST_REQUIRED"],
 ["wrong trusted frontend base",x=>x.passport.approved.repositories[f].candidate.baseSha=sh("9"),"TASK_PROVISION_TRUSTED_FRONTEND_BASE_MISMATCH"],
 ["unprotected",x=>x.unprotected=true,"TASK_PROVISION_MAIN_PROTECTION_REQUIRED:"+f],
 ["protection changed during scope",x=>x.drift=true,"TASK_PROVISION_MAIN_PROTECTION_REQUIRED:"+f]
 ];
 for(const [name,mutate,error] of cases){
  const x=JSON.parse(JSON.stringify(base));mutate(x);
  const event={inputs:{diagnostic_mode:"individual_provision",qa_request:JSON.stringify(x.passport),source_run_id:"",second_run_id:""}};
  let result,actual=null;
  try{result=await resolveOwnerTaskScope({env:x.env,event,read:async(repo,path)=>{if(path==="commits/main")return {sha:x.main[repo]};if(path==="branches/main")return {protected:!x.unprotected,protection:{enabled:!x.unprotected},commit:{sha:x.main[repo]}};if(path==="pulls/431")return x.pr;if(path==="actions/runs/123")return x.run;throw Error("unexpected read");},resolveCandidate:async()=>{if(x.drift)x.unprotected=true;return x.scope;}});}catch(e){actual=e.message;}
  assert.equal(actual,error,name);
  if(!error){assert.equal(result.kind,"protected-individual-provision-scope-v1");assert.equal(result.sourceDigest,passport.sourceDigest);assert.equal(result.backendBaseSha,z.baseSha);assert.equal(result.qaAccepted,false);assert.equal(result.releaseAuthorized,false);}
 }
});
