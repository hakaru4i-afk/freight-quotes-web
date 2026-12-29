import {createHash} from 'node:crypto';
import {nativeDispatchRequestDigest} from './native-owner-dispatch-request.mjs';
import {nativeIdentity} from './native-owner-dispatch.mjs';

const repo='hakaru4i-afk/freight-quotes-web';
const api='https://api.github.com/repos/'+repo;
const project='ibclzdkxiozbzmniiygv';
const schema='freight_qa_rc20261110';
const issueNumber=467,issueId=6864729242;
const workflow='.github/workflows/owner-register-task-dispatch.yml';
const workflowId=426365717;
const receiptName='native-owner-handoff.json';
const nativeJob='register-existing-native-task';
const classifier='classify-owner-source';
const skippedJobs=new Set(['register-task','reject-untrusted-ref']);
const positiveInteger=value=>Number.isSafeInteger(value)&&value>0;
const owner=user=>user?.id===349383214&&user.login==='hakaru4i-afk';
const repository=value=>value?.id===1437417858&&value.full_name===repo;
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const sha=/^[a-f0-9]{40}$/;
const hash=value=>createHash('sha256').update(value).digest('hex');
const insist=(valid,reason)=>{if(!valid)throw Error('OWNER_EXTERNAL_DISPATCH_'+reason);};

function checkIntent(intent,reservation,current){
  const {body,workflowSha,nonce,generation,requestDigest,reservedMs,expiresMs}=intent??{};
  insist(intent?.project===project&&intent.schema===schema&&intent.kind==='dispatch'&&sha.test(workflowSha??'')&&
    uuid.test(nonce??'')&&generation?.phase==='1'&&/^[1-9][0-9]{0,15}$/.test(generation.epoch??'')&&
    positiveInteger(reservedMs)&&positiveInteger(expiresMs)&&expiresMs>reservedMs&&expiresMs-reservedMs<=240000,'INTENT_SCOPE');
  insist(nativeDispatchRequestDigest(body)===requestDigest,'INTENT_DIGEST');
  const input=body.inputs;
  const identity=nativeIdentity({record_id:input.record_id,register_name:input.register,source_key:input.source_key,
    feedback_id:input.feedback_id,dispatch_key:input.dispatch_key,github_branch:'owner-task/'+input.dispatch_key});
  insist(identity.issueId===issueId&&identity.issueNumber===issueNumber&&input.base_sha===workflowSha&&
    input.deadline==='2027-01-04','TASK_SCOPE');
  insist(reservation?.state==='claimed'&&reservation.nonce===nonce&&reservation.digest===requestDigest&&
    reservation.generation?.phase===generation.phase&&reservation.generation?.epoch===generation.epoch&&
    current?.generation?.phase===generation.phase&&current.generation?.epoch===generation.epoch,'RESERVATION_CHANGED');
  const execution=current?.execution;
  insist(execution?.source_key===identity.source&&execution.record_id===identity.record&&execution.register_name===input.register&&
    execution.dispatch_key===identity.dispatch&&execution.feedback_id===identity.feedback&&execution.github_branch===identity.branch&&
    execution.decision==='in_progress'&&execution.dispatch_status==='pending'&&execution.github_base_sha===null&&
    execution.github_run_id===null&&execution.deadline===input.deadline&&execution.category==='F'&&execution.priority==='P1','EXECUTION_CHANGED');
  return {identity,body,workflowSha,nonce,generation,requestDigest,reservedMs,expiresMs};
}

function verifyRun(run,inventory,ack,context,now){
  const id=ack?.workflow_run_id;
  insist(positiveInteger(id)&&ack.run_url===api+'/actions/runs/'+id&&ack.html_url==='https://github.com/'+repo+'/actions/runs/'+id,'ACK_INVALID');
  const title='Owner task '+context.identity.dispatch;
  const candidates=inventory?.workflow_runs;
  insist(Array.isArray(candidates)&&inventory.total_count===candidates.length&&candidates.length<=100&&
    candidates.filter(entry=>entry.display_title===title).length===1&&candidates.some(entry=>entry.display_title===title&&entry.id===id),
  'RUN_INVENTORY_UNVERIFIED');
  const created=Date.parse(run?.created_at),started=Date.parse(run?.run_started_at),end=Date.parse(run?.updated_at);
  insist(run?.id===id&&run.workflow_id===workflowId&&run.path===workflow&&run.head_sha===context.workflowSha&&
    run.head_branch==='main'&&run.event==='workflow_dispatch'&&run.run_attempt===1&&run.display_title===title&&
    run.status==='completed'&&run.conclusion==='success'&&owner(run.actor)&&owner(run.triggering_actor)&&
    repository(run.repository)&&repository(run.head_repository)&&Number.isFinite(created)&&Number.isFinite(started)&&Number.isFinite(end)&&
    context.reservedMs<=created&&created<=context.expiresMs&&created<=started&&started<=end&&end<=now,'RUN_UNVERIFIED');
  return {id,created,started,end};
}

function checkJobs(inventory,run,workflowSha){
  const jobs=inventory?.jobs;
  insist(Array.isArray(jobs)&&inventory.total_count===jobs.length&&jobs.length>=2&&jobs.length<=4&&
    new Set(jobs.map(entry=>entry.name)).size===jobs.length&&jobs.every(entry=>positiveInteger(entry.id)&&entry.run_id===run.id&&
    entry.head_sha===workflowSha&&entry.run_attempt===1&&entry.status==='completed'),'JOB_INVENTORY_UNVERIFIED');
  const native=jobs.find(entry=>entry.name===nativeJob);
  const classify=jobs.find(entry=>entry.name===classifier);
  const steps=(job,names)=>Array.isArray(job?.steps)&&names.every(name=>{
    const matching=job.steps.filter(step=>step.name===name);
    return matching.length===1&&matching[0].conclusion==='success';
  });
  const required=['Verify native task branch base on protected main','Verify existing native Owner issue and branch without creation',
    'Run actions/upload-artifact@b7c566a772e6b6bfb58ed0dc250532a479d7789f'];
  insist(classify?.conclusion==='success'&&steps(classify,['Classify canonical Owner source'])&&native?.conclusion==='success'&&
    steps(native,required)&&jobs.every(entry=>entry===classify||entry===native||
      (skippedJobs.has(entry.name)&&entry.conclusion==='skipped'&&Array.isArray(entry.steps)&&
      entry.steps.every(step=>step.status==='completed'&&step.conclusion==='skipped'))),'NATIVE_JOB_UNVERIFIED');
  const started=Date.parse(native.started_at),end=Date.parse(native.completed_at);
  insist(run.started<=started&&started<=end&&end<=run.end,'NATIVE_JOB_WINDOW');
  return {started,end};
}

async function checkArchive(inventory,bytes,decodeArchive,run,window,workflowSha,now){
  const artifacts=inventory?.artifacts;
  insist(Array.isArray(artifacts)&&inventory.total_count===1&&artifacts.length===1,'ARTIFACT_INVENTORY_UNVERIFIED');
  const [artifact]=artifacts;
  const origin=artifact?.workflow_run;
  insist(positiveInteger(artifact?.id)&&artifact.name==='owner-existing-native-handoff-attempt-1'&&
    artifact.expired===false&&Date.parse(artifact.expires_at)>now&&
    Date.parse(artifact.created_at)>=window.started&&Date.parse(artifact.created_at)<=window.end&&
    origin?.id===run.id&&origin.head_sha===workflowSha&&origin.head_branch==='main'&&origin.repository_id===1437417858&&
    origin.head_repository_id===1437417858&&Buffer.isBuffer(bytes)&&bytes.length>0&&bytes.length<=65536&&
    bytes.length===artifact.size_in_bytes&&artifact.digest==='sha256:'+hash(bytes),'ARTIFACT_UNVERIFIED');
  const members=await decodeArchive(bytes,receiptName);
  const member=members?.get?.(receiptName);
  insist(members instanceof Map&&members.size===1&&Buffer.isBuffer(member)&&member.length<=16384,'ARTIFACT_MEMBER_UNVERIFIED');
  let receipt;
  try { receipt=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(member)); }
  catch { throw Error('OWNER_EXTERNAL_DISPATCH_RECEIPT_INVALID'); }
  return {artifact,receipt};
}

// The caller obtains fresh GitHub responses over an authenticated read-only
// connection and the current reservation/execution in the same DB snapshot.
// This verifies evidence only. A future fenced compare-and-set must still
// validate the same nonce, digest, generation and CRM row under transaction locks.
export async function verifyNativeExternalDispatch({intent,reservation,current,ack,run,runInventory,jobs,artifactInventory,
  artifactBytes,decodeArchive,issue,branch,now=Date.now()}){
  const context=checkIntent(intent,reservation,current);
  const verified=verifyRun(run,runInventory,ack,context,now);
  const window=checkJobs(jobs,verified,context.workflowSha);
  const {artifact,receipt}=await checkArchive(artifactInventory,artifactBytes,decodeArchive,verified,window,context.workflowSha,now);
  const identity=context.identity;
  insist(issue?.id===issueId&&issue.number===issueNumber&&issue.state==='open'&&!issue.pull_request&&owner(issue.user)&&
    issue.repository_url===api&&issue.html_url==='https://github.com/'+repo+'/issues/467'&&
    branch?.ref==='refs/heads/'+identity.branch&&branch.object?.type==='commit'&&branch.object.sha===context.workflowSha,
  'CURRENT_GITHUB_STATE_CHANGED');
  insist(receipt?.schemaVersion===1&&receipt.kind==='existing_native_owner_handoff'&&receipt.verifiedExisting===true&&
    receipt.githubWrites===0&&receipt.actualAdoptionVerified===false&&receipt.productionAuthorized===false&&
    receipt.workflowRunId===String(verified.id)&&receipt.workflowHead===context.workflowSha&&receipt.attempt===1&&
    receipt.issueId===issueId&&receipt.issueNumber===issueNumber&&receipt.sourceKey===identity.source&&receipt.recordId===identity.record&&
    receipt.branch===identity.branch&&receipt.branchHead===branch.object.sha&&receipt.issueUpdatedAt===issue.updated_at&&
    receipt.baseSha===context.body.inputs.base_sha&&receipt.dispatchRequestDigest===context.requestDigest&&
    receipt.identityDigest===hash(JSON.stringify([identity.record,identity.source,identity.feedback,identity.branch])),'RECEIPT_MISMATCH');
  return Object.freeze({status:'NATIVE_OWNER_EXTERNAL_DISPATCH_READBACK_VERIFIED',project,schema,runId:verified.id,runCreatedMs:verified.created,attempt:1,
    workflowSha:context.workflowSha,baseSha:context.body.inputs.base_sha,nonce:context.nonce,requestDigest:context.requestDigest,
    phase:context.generation.phase,epoch:context.generation.epoch,dispatchKey:identity.dispatch,issueId,artifactId:artifact.id,
    artifactDigest:artifact.digest,dispatchFinalized:false,productionAuthorized:false});
}
