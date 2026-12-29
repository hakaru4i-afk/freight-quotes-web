import {createHash} from 'node:crypto';
import {nativeIdentity,verifyExistingNativeOwnerHandoff} from './native-owner-dispatch.mjs';
import {claimArtifactMember} from './owner-dispatch-receiver-claim.mjs';
import {createQaOwnerDispatchReceiptReader} from './owner-dispatch-qa-journal-readback.mjs';

const repo='hakaru4i-afk/freight-quotes-web';
const repoId=1437417858,ownerId=349383214;
const workflow='.github/workflows/owner-register-task-dispatch.yml';
const claimWorkflow='.github/workflows/owner-dispatch-receiver-claim.yml';
const artifactName='owner-existing-native-handoff-attempt-1';
const artifactMember='native-owner-handoff.json';
const claimArtifactName='owner-dispatch-receiver-qa-claim-attempt-1';
const claimJobName='claim-owner-dispatch / claim';
const jobsExpected=new Map([
 ['reject-untrusted-ref','skipped'],['classify-owner-source','success'],
 ['register-task','skipped'],['register-existing-native-task','success']
]);
const requiredInputs=['base_sha','deadline','dispatch_key','feedback_id','record_id','register','source_key','task_description','task_title'];
const sha40=/^[a-f0-9]{40}$/;
const sha64=/^[a-f0-9]{64}$/;
const positive=value=>Number.isSafeInteger(value)&&value>0;
const hash=value=>createHash('sha256').update(value).digest('hex');
const requireEvidence=(ok,code)=>{if(!ok)throw Error('OWNER_NATIVE_EFFECT_'+code);};
const same=(a,b)=>a&&b&&Object.keys(a).length===Object.keys(b).length&&Object.keys(a).every(k=>Object.hasOwn(b,k)&&a[k]===b[k]);
const owner=value=>value?.id===ownerId&&value.login==='hakaru4i-afk';
const ownRepo=value=>value?.id===repoId&&value.full_name===repo;

function verifyIntent(claim,body){
 requireEvidence(claim?.kind==='dispatch'&&positive(claim.runId)&&claim.runAttempt===1&&
  ['1','legacy'].includes(claim.phase)&&typeof claim.epoch==='string'&&/^[1-9][0-9]{0,15}$/.test(claim.epoch)&&
  typeof claim.requestDigest==='string'&&sha64.test(claim.requestDigest),'INVALID_CLAIM');
 const inputs=body?.inputs;
 requireEvidence(body?.ref==='main'&&Object.keys(body).length===2&&inputs&&Object.keys(inputs).length===requiredInputs.length&&
  requiredInputs.every(key=>Object.hasOwn(inputs,key)&&typeof inputs[key]==='string')&&
  inputs.dispatch_key===claim.dispatchKey&&sha40.test(inputs.base_sha),'REQUEST_MISMATCH');
 const canonicalInputs=Object.fromEntries(requiredInputs.map(key=>[key,inputs[key]]));
 requireEvidence(hash(JSON.stringify({inputs:canonicalInputs,ref:'main'}))===claim.requestDigest,'REQUEST_DIGEST_MISMATCH');
 const row={record_id:inputs.record_id,register_name:inputs.register,source_key:inputs.source_key,
  feedback_id:inputs.feedback_id,dispatch_key:inputs.dispatch_key,github_branch:'owner-task/'+inputs.dispatch_key};
 nativeIdentity(row);
 return {row,baseSha:inputs.base_sha};
}

function verifyRun(run,claim,workflowSha,now){
 const begin=Date.parse(run?.run_started_at),end=Date.parse(run?.updated_at);
 requireEvidence(run?.id===claim.runId&&run.run_attempt===1&&run.head_sha===workflowSha&&
  ownRepo(run.repository)&&ownRepo(run.head_repository)&&owner(run.actor)&&owner(run.triggering_actor)&&
  run.head_branch==='main'&&run.event==='workflow_dispatch'&&run.path===workflow&&
  run.display_title==='Owner task '+claim.dispatchKey&&run.status==='completed'&&run.conclusion==='success'&&
  Number.isFinite(begin)&&begin<=end&&end<=now,'RUN_MISMATCH');
 return {begin,end};
}

function verifyJobs(inventory,runId,qa){
 const expected=new Map(jobsExpected);
 if(qa)expected.set(claimJobName,'success');
 const jobs=inventory?.jobs;
 requireEvidence(Array.isArray(jobs)&&inventory.total_count===expected.size&&jobs.length===expected.size&&
  new Set(jobs.map(job=>job?.name)).size===expected.size&&new Set(jobs.map(job=>job?.id)).size===expected.size&&
  jobs.every(job=>positive(job?.id)&&job.run_id===runId&&job.run_attempt===1&&job.status==='completed'&&
   expected.has(job.name)&&job.conclusion===expected.get(job.name)),'JOBS_MISMATCH');
 return new Map(jobs.map(job=>[job.name,job]));
}

function verifyQaJobs(jobs,window){
 const claimant=jobs.get(claimJobName),native=jobs.get('register-existing-native-task');
 const claimBegin=Date.parse(claimant.started_at),claimEnd=Date.parse(claimant.completed_at);
 const nativeBegin=Date.parse(native.started_at),nativeEnd=Date.parse(native.completed_at);
 requireEvidence(window.begin<=claimBegin&&claimBegin<=claimEnd&&claimEnd<=nativeBegin&&
  nativeBegin<=nativeEnd&&nativeEnd<=window.end,'CLAIM_JOB_ORDER_MISMATCH');
 for(const [name,conclusion] of jobsExpected){
  if(conclusion==='skipped'){
   const steps=jobs.get(name).steps;
   requireEvidence(Array.isArray(steps)&&steps.every(step=>step?.status==='completed'&&step.conclusion==='skipped'),
    'SKIPPED_JOB_EFFECT_NOT_EXCLUDED');
  }
 }
 return {claimant:{begin:claimBegin,end:claimEnd},native:{begin:nativeBegin,end:nativeEnd}};
}

function selectArtifacts(inventory,claim,workflowSha,windows,now){
 const artifacts=inventory?.artifacts;
 requireEvidence(inventory?.total_count===windows.size&&Array.isArray(artifacts)&&artifacts.length===windows.size&&
  new Set(artifacts.map(artifact=>artifact?.name)).size===windows.size&&
  new Set(artifacts.map(artifact=>artifact?.id)).size===windows.size,'ARTIFACT_INVENTORY_MISMATCH');
 for(const artifact of artifacts){
  const source=artifact?.workflow_run,created=Date.parse(artifact?.created_at);
  const window=windows.get(artifact?.name);
  requireEvidence(window&&positive(artifact.id)&&artifact.expired===false&&
   typeof artifact.digest==='string'&&/^sha256:[a-f0-9]{64}$/.test(artifact.digest)&&
   positive(artifact.size_in_bytes)&&artifact.size_in_bytes<=256*1024&&
   window.begin<=created&&created<=window.end&&Date.parse(artifact.expires_at)>now&&
   source?.id===claim.runId&&source.repository_id===repoId&&source.head_repository_id===repoId&&
   source.head_sha===workflowSha&&source.head_branch==='main','ARTIFACT_MISMATCH');
 }
 return new Map(artifacts.map(artifact=>[artifact.name,artifact]));
}

async function readArtifact(artifact,memberName,{downloadArtifact,decodeArchive}){
 const zip=await downloadArtifact(artifact.id);
 requireEvidence(Buffer.isBuffer(zip)&&zip.length===artifact.size_in_bytes&&'sha256:'+hash(zip)===artifact.digest,'ARCHIVE_DIGEST_MISMATCH');
 const member=await decodeArchive(zip,memberName);
 requireEvidence(member instanceof Map&&member.size===1&&Buffer.isBuffer(member.get(memberName))&&
  member.get(memberName).length<=16*1024,'ARCHIVE_MEMBER_MISMATCH');
 try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(member.get(memberName)));}
 catch{throw Error('OWNER_NATIVE_EFFECT_RECEIPT_INVALID');}
}

async function verifyWorkflowSource(gh,path,sha,digest){
 const source=await gh('contents/'+path+'?ref='+sha);
 requireEvidence(source?.type==='file'&&source.path===path&&source.encoding==='base64'&&positive(source.size)&&
  source.size<=64*1024&&typeof source.content==='string'&&source.content.length<=96*1024,'WORKFLOW_SOURCE_INVALID');
 const encoded=source.content.replace(/\s/g,''),bytes=Buffer.from(encoded,'base64');
 requireEvidence(bytes.length===source.size&&bytes.toString('base64')===encoded&&hash(bytes)===digest,'WORKFLOW_NOT_REVIEWED');
}

function verifyClaimReference(run,claimWorkflowSha){
 const references=run.referenced_workflows;
 requireEvidence(Array.isArray(references)&&references.length===1&&references[0]?.sha===claimWorkflowSha&&
  references[0].path===repo+'/'+claimWorkflow+'@'+claimWorkflowSha,'CLAIM_WORKFLOW_MISMATCH');
}

async function verifyQaClaimArtifact(artifact,claim,workflowSha,adapters){
 const recorded=await readArtifact(artifact,claimArtifactMember,adapters);
 requireEvidence(recorded&&Object.keys(recorded).length===4&&recorded.schemaVersion===1&&
  recorded.scope==='isolated-qa'&&recorded.workflowHead===workflowSha&&same(recorded.receipt,claim),'CLAIM_ARTIFACT_MISMATCH');
}

// The protected collector supplies repo-scoped reads and an archive decoder
// that lists every member without extracting paths.
async function observeNative({claim,body,workflowSha,now=Date.now()},adapters,qaReview){
 const {gh,downloadArtifact,decodeArchive}=adapters;
 requireEvidence(typeof workflowSha==='string'&&sha40.test(workflowSha)&&Number.isFinite(now)&&
  typeof gh==='function'&&typeof downloadArtifact==='function'&&typeof decodeArchive==='function','COLLECTOR_INVALID');
 const {row,baseSha}=verifyIntent(claim,body);
 const path='actions/runs/'+claim.runId;
 const run=await gh(path);
 const window=verifyRun(run,claim,workflowSha,now);
 const jobs=verifyJobs(await gh(path+'/attempts/1/jobs?per_page=100'),claim.runId,qaReview);
 const windows=new Map([[artifactName,window]]);
 if(qaReview){
  verifyClaimReference(run,qaReview.claimWorkflowSha);
  await verifyWorkflowSource(gh,workflow,workflowSha,qaReview.callerWorkflowDigest);
  await verifyWorkflowSource(gh,claimWorkflow,qaReview.claimWorkflowSha,qaReview.claimWorkflowDigest);
  const jobWindows=verifyQaJobs(jobs,window);
  windows.set(artifactName,jobWindows.native);
  windows.set(claimArtifactName,jobWindows.claimant);
 }
 const artifacts=selectArtifacts(await gh(path+'/artifacts?per_page=100'),claim,workflowSha,windows,now);
 const artifact=artifacts.get(artifactName);
 const receipt=await readArtifact(artifact,artifactMember,adapters);
 const qaClaim=artifacts.get(claimArtifactName);
 if(qaClaim)await verifyQaClaimArtifact(qaClaim,claim,workflowSha,adapters);
 const handoff=await verifyExistingNativeOwnerHandoff(row,{gh,baseSha});
 const expected={...handoff,workflowRunId:String(claim.runId),workflowHead:workflowSha,attempt:1};
 requireEvidence(same(receipt,expected),'RECEIPT_OR_CURRENT_EFFECT_MISMATCH');
 if(qaClaim){
  const committed=await adapters.readQaClaimReceipt({dispatchKey:claim.dispatchKey,runId:claim.runId,
   runAttempt:claim.runAttempt,requestDigest:claim.requestDigest});
  requireEvidence(same(committed,claim),'DURABLE_CLAIM_MISMATCH');
 }
 const last=await gh(path);
 verifyRun(last,claim,workflowSha,now);
 if(qaReview)verifyClaimReference(last,qaReview.claimWorkflowSha);
 requireEvidence(last.updated_at===run.updated_at,'RUN_CHANGED');
 return Object.freeze({status:qaClaim?'NATIVE_OWNER_QA_CLAIM_AND_HANDOFF_VERIFIED':'NATIVE_OWNER_HANDOFF_READBACK_VERIFIED',runId:claim.runId,attempt:1,
  dispatchKey:claim.dispatchKey,requestDigest:claim.requestDigest,phase:claim.phase,epoch:claim.epoch,workflowSha,
  artifactId:artifact.id,artifactDigest:artifact.digest,issueId:handoff.issueId,branchHead:handoff.branchHead,
  ...(qaClaim&&{claimArtifactId:qaClaim.id,claimArtifactDigest:qaClaim.digest,claimWorkflowSha:qaReview.claimWorkflowSha}),
  generationSettled:false,productionAuthorized:false});
}

export function verifyNativeOwnerEffectReadback(request,adapters){
 return observeNative(request,adapters);
}

// qaReview pins an independently reviewed caller. The protected isolated QA
// collector supplies its current environment to authenticate journal readback.
// This proves QA correlation only.
export async function verifyQaClaimedNativeOwnerEffectReadback(request,adapters,qaReview){
 requireEvidence(typeof qaReview?.callerWorkflowSha==='string'&&sha40.test(qaReview.callerWorkflowSha)&&
  request?.workflowSha===qaReview.callerWorkflowSha&&
  typeof qaReview.claimWorkflowSha==='string'&&sha40.test(qaReview.claimWorkflowSha)&&
  typeof qaReview.callerWorkflowDigest==='string'&&sha64.test(qaReview.callerWorkflowDigest)&&
  typeof qaReview.claimWorkflowDigest==='string'&&sha64.test(qaReview.claimWorkflowDigest)&&
  Object.keys(request?.claim??{}).length===7,'QA_REVIEW_REQUIRED');
 const readQaClaimReceipt=createQaOwnerDispatchReceiptReader(adapters?.collectorEnv,adapters?.fetchQaJournal);
 return observeNative(request,{...adapters,readQaClaimReceipt},qaReview);
}
