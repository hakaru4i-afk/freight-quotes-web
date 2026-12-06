// Read-only protected Owner dispatch. Never uses release-lock or executes candidate code.
import {appendFileSync,readFileSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {ghJson} from "./locked-release.mjs";
import {resolveTaskCandidate} from "./task-candidate-contract.mjs";
import {readProtectedTaskQaEvidence,requireIndividualQaGroups} from "./task-qa-evidence.mjs";
const frontend="hakaru4i-afk/freight-quotes-web", backend="hakaru4i-afk/freight-quotes";
const repos=[frontend,backend], workflow=".github/workflows/isolated-qa-oidc-browser.yml", owner="hakaru4i-afk",ownerId=349383214;
const sha=v=>typeof v==="string"&&/^[a-f0-9]{40}$/.test(v)&&!/^0+$/.test(v);
const keys=(v,k)=>v&&typeof v==="object"&&!Array.isArray(v)&&JSON.stringify(Object.keys(v).sort())===JSON.stringify([...k].sort());
const must=(v,c)=>{if(!v)throw Error(c);};

async function resolveOwnerTaskScope({env,event,read,resolveCandidate,verifyQa}){
 must(env.GITHUB_ACTIONS==="true"&&env.GITHUB_REPOSITORY===frontend&&env.GITHUB_REF==="refs/heads/main"&&env.GITHUB_WORKFLOW_REF===frontend+"/"+workflow+"@refs/heads/main"&&env.GITHUB_EVENT_NAME==="workflow_dispatch"&&env.GITHUB_ACTOR===owner&&env.GITHUB_ACTOR_ID===String(ownerId)&&env.GITHUB_TRIGGERING_ACTOR===owner,"TASK_SCOPE_PROTECTED_OWNER_REQUIRED");
 const runId=Number(env.GITHUB_RUN_ID),attempt=Number(env.GITHUB_RUN_ATTEMPT);
 must(sha(env.GITHUB_SHA)&&Number.isSafeInteger(runId)&&runId>0&&Number.isSafeInteger(attempt)&&attempt>0,"TASK_SCOPE_RUN_ID_INVALID");
 const inputs=event?.inputs;
 const gate=inputs?.diagnostic_mode==="individual_gate";
 const provision=inputs?.diagnostic_mode==="individual_provision";
 if(provision)must(env.GITHUB_JOB==="individual-task-provision","TASK_PROVISION_JOB_REQUIRED");
 must(keys(inputs,["diagnostic_mode","qa_request","source_run_id","second_run_id"])&&(gate||provision||inputs.diagnostic_mode==="individual_scope")&&inputs.source_run_id===""&&inputs.second_run_id===""&&typeof inputs.qa_request==="string"&&inputs.qa_request.length>0&&inputs.qa_request.length<=60000,"TASK_SCOPE_DISPATCH_INVALID");
 let passport;try{passport=JSON.parse(inputs.qa_request);}catch{throw Error("TASK_SCOPE_PASSPORT_INVALID");}
 must(keys(passport,gate?["workflowSha","approved","policy"]:provision?["workflowSha","approved","sourceDigest"]:["workflowSha","approved"])&&passport.workflowSha===env.GITHUB_SHA&&keys(passport.approved,["id","revision","repositories"])&&keys(passport.approved.repositories,repos),"TASK_SCOPE_PASSPORT_INVALID");
 if(provision)must(typeof passport.sourceDigest==="string"&&/^[a-f0-9]{64}$/.test(passport.sourceDigest)&&!/^0+$/.test(passport.sourceDigest),"TASK_PROVISION_SOURCE_DIGEST_REQUIRED");
 must(typeof read==="function"&&typeof resolveCandidate==="function","TASK_SCOPE_TRUSTED_READER_REQUIRED");
 const path="actions/runs/"+runId;
 const checkRun=async()=>{
  const r=await read(frontend,path);
  must(r?.id===runId&&r.run_attempt===attempt&&r.repository?.full_name===frontend&&r.head_repository?.full_name===frontend&&r.head_branch==="main"&&r.head_sha===env.GITHUB_SHA&&r.path===workflow&&r.event==="workflow_dispatch"&&r.actor?.login===owner&&r.actor?.id===ownerId&&r.triggering_actor?.login===owner&&r.triggering_actor?.id===ownerId&&r.status==="in_progress","TASK_SCOPE_UNTRUSTED_RUN");
 };
 const approved=passport.approved;
 const requested={id:approved.id,revision:approved.revision,repositories:{}};
 for(const repo of repos){
  const row=approved.repositories[repo];
  must(keys(row,["candidate","changes"])&&keys(row.candidate,["pr","baseSha","headSha","baseTree","headTree"])&&sha(row.candidate.baseSha)&&sha(row.candidate.headSha),"TASK_SCOPE_PASSPORT_INVALID");
  requested.repositories[repo]=row.candidate;
 }
 if(provision)must(requested.repositories[frontend].baseSha===env.GITHUB_SHA,"TASK_PROVISION_TRUSTED_FRONTEND_BASE_MISMATCH");
 const current=async()=>{
  for(const repo of repos){
   const side=requested.repositories[repo];
   must((await read(repo,"commits/main"))?.sha===side.baseSha,"TASK_SCOPE_MAIN_MOVED:"+repo);
   if(provision){const branch=await read(repo,"branches/main");must(branch?.protected===true&&branch.protection?.enabled===true&&branch.commit?.sha===side.baseSha,"TASK_PROVISION_MAIN_PROTECTION_REQUIRED:"+repo);}
   if(side.pr!==null){
    must(Number.isSafeInteger(side.pr)&&side.pr>0,"TASK_SCOPE_PR_INVALID");
    const pr=await read(repo,"pulls/"+side.pr);
    must(pr?.number===side.pr&&pr.state==="open"&&pr.merged===false&&pr.base?.ref==="main"&&pr.base?.repo?.full_name===repo&&pr.head?.repo?.full_name===repo&&pr.base?.sha===side.baseSha&&pr.head?.sha===side.headSha,"TASK_SCOPE_PR_MOVED:"+repo);
   }
  }
 };
 await checkRun();await current();
 const result=await resolveCandidate({approved,requested,read:(repo,kind,ref)=>read(repo,kind+"/"+ref+(kind==="git/trees"?"?recursive=1":""))});
 must(result?.kind==="individual-task-scope-v1"&&result.scopeVerified===true&&result.qaAccepted===false&&result.mergeAuthorized===false&&result.releaseAuthorized===false&&result.id===approved.id&&result.revision===approved.revision&&result.frontendSha===requested.repositories[frontend].headSha&&result.backendSha===requested.repositories[backend].headSha,"TASK_SCOPE_RESULT_INVALID");
 let evidence;
 if(gate){
  const policy=passport.policy;
  must(keys(policy,["id","revision","frontendSha","backendSha","workflowSha","runId","attempt","groups"])&&["id","revision","frontendSha","backendSha"].every(k=>policy[k]===result[k])&&policy.workflowSha===env.GITHUB_SHA&&Number.isSafeInteger(policy.runId)&&policy.runId>0&&policy.runId!==runId&&Number.isSafeInteger(policy.attempt)&&policy.attempt>0&&Array.isArray(policy.groups)&&policy.groups.length>0&&typeof verifyQa==="function","TASK_GATE_POLICY_INVALID");
  requireIndividualQaGroups(policy.groups);
  const checkProtection=async()=>{for(const repo of repos){const branch=await read(repo,"branches/main");must(branch?.protected===true&&branch.protection?.enabled===true&&branch.commit?.sha===requested.repositories[repo].baseSha,"TASK_GATE_MAIN_PROTECTION_REQUIRED:"+repo);}};
  await checkProtection();
  evidence=await verifyQa({policy,scope:result});
  must(evidence?.kind==="individual-task-evidence-v1"&&evidence.status==="PASS_EVIDENCE_CONTRACT"&&["id","revision","frontendSha","backendSha","workflowSha","runId","attempt"].every(k=>evidence[k]===policy[k])&&JSON.stringify(evidence.groups)===JSON.stringify(policy.groups)&&Number.isSafeInteger(evidence.artifactId)&&evidence.artifactId>0&&typeof evidence.artifactDigest==="string"&&/^sha256:[a-f0-9]{64}$/.test(evidence.artifactDigest)&&evidence.mergeAuthorized===false&&evidence.releaseAuthorized===false,"TASK_GATE_EVIDENCE_INVALID");
  await checkProtection();
 }
 await current();await checkRun();
 if(provision)return {kind:"protected-individual-provision-scope-v1",id:result.id,revision:result.revision,frontendSha:result.frontendSha,backendSha:result.backendSha,workflowSha:env.GITHUB_SHA,runId,attempt,sourceDigest:passport.sourceDigest,backendBaseSha:requested.repositories[backend].baseSha,scopeVerified:true,qaAccepted:false,mergeAuthorized:false,releaseAuthorized:false};
 if(gate)return {kind:"protected-individual-gate-v1",id:result.id,revision:result.revision,frontendSha:result.frontendSha,backendSha:result.backendSha,workflowSha:env.GITHUB_SHA,runId,attempt,evidenceRunId:evidence.runId,evidenceAttempt:evidence.attempt,artifactId:evidence.artifactId,artifactDigest:evidence.artifactDigest,scopeVerified:true,qaAccepted:true,mergeAuthorized:false,releaseAuthorized:false};
 return {kind:"protected-individual-scope-v1",id:result.id,revision:result.revision,frontendSha:result.frontendSha,backendSha:result.backendSha,workflowSha:env.GITHUB_SHA,runId,attempt,scopeVerified:true,qaAccepted:false,mergeAuthorized:false,releaseAuthorized:false};
}
export {resolveOwnerTaskScope};
if(process.argv[1]===import.meta.filename){
 const env=process.env;
 const event=JSON.parse(readFileSync(env.GITHUB_EVENT_PATH,"utf8"));
 const read=(repo,path)=>{
  must(repos.includes(repo),"TASK_SCOPE_REPOSITORY_INVALID");
  const token=repo===frontend?env.GH_TOKEN:env.BACKEND_QA_READ_TOKEN;
  must(typeof token==="string"&&token.length>0,"TASK_SCOPE_EXISTING_READ_CREDENTIAL_REQUIRED");
  return ghJson("repos/"+repo+"/"+path,token);
 };
 // Do not publish private backend inventory or candidate-supplied text in logs.
 try{
  const r=await resolveOwnerTaskScope({env,event,read,resolveCandidate:resolveTaskCandidate,verifyQa:args=>readProtectedTaskQaEvidence({...args,token:env.GH_TOKEN})});
  if(r.kind==="protected-individual-provision-scope-v1"){
   must(env.RUNNER_TEMP&&env.GITHUB_OUTPUT&&sha(r.backendBaseSha),"TASK_PROVISION_OUTPUT_UNAVAILABLE");
   writeFileSync(join(env.RUNNER_TEMP,"fq-task-provision-scope.json"),JSON.stringify(r)+"\n",{flag:"wx",mode:0o600});
   appendFileSync(env.GITHUB_OUTPUT,"backend_base="+r.backendBaseSha+"\n");
  }
  console.log(r.kind==="protected-individual-gate-v1"?"TASK_GATE_EVIDENCE_VERIFIED_NO_MERGE_AUTHORIZATION":"TASK_SCOPE_VERIFIED_NO_QA_OR_MERGE_AUTHORIZATION",JSON.stringify({frontendSha:r.frontendSha,backendSha:r.backendSha,runId:r.runId,attempt:r.attempt,evidenceRunId:r.evidenceRunId,artifactId:r.artifactId,artifactDigest:r.artifactDigest}));
 }catch(error){console.error(/^TASK_[A-Z0-9_]+(?::[a-z0-9/-]+)?$/.test(error?.message||"")?error.message:"TASK_SCOPE_PROVIDER_OR_CONTRACT_FAILED");process.exitCode=1;}
}
