import test from "node:test";
import assert from "node:assert/strict";
import {resolveOwnerTaskScope} from "../scripts/release/task-owner-scope.mjs";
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
