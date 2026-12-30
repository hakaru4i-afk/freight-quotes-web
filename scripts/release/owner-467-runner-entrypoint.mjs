import {lstatSync,mkdirSync,readFileSync,renameSync,unlinkSync,writeFileSync} from 'node:fs';
import {isAbsolute,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {sha40,web} from './locked-release.mjs';
import {createOwner467BotSinkVerifier} from './owner-467-bot-sink.mjs';
import {createOwner467RunnerLauncher,owner467RunnerDispatchArtifact,owner467RunnerDispatchMember} from './owner-467-runner-launcher.mjs';
import {createOwner467RunnerStageAdapters} from './owner-467-runner-stage-https.mjs';
import {bot,branch,check,createOwner467RunnerGitHub,githubApi,githubUtc,matchingRepository,owner,positive,workflowPaths}
  from './owner-467-runner-github.mjs';

const issueId=6864729242;
const issueNumber=467;
const issueUrl='https://github.com/'+web+'/issues/'+issueNumber;
const main='refs/heads/main';
const integer=/^[1-9][0-9]{0,15}$/;
const hash=/^[a-f0-9]{64}$/;
const sinkMember='owner-467-bot-handoff.json';
const launcherJob='launch-owner-467 / authorize-launch';
const launcherAuthorityPath='.github/workflows/owner-467-runner-authority.yml';
const launcherAckWaits=[0,2000,4000,8000,16000,22000,28000];
const routes=Object.freeze({
  launch:{job:'authorize-launch',title:'Owner 467 runner dispatch / ',confirmation:'DISPATCH OWNER 467 IN QA',
    inputKeys:['source_run_id','artifact_id','confirmation']},
  sink:{job:'verify-owner-467-bot-sink',inputKeys:['nonce','source_launcher_run_id']},
  finalize:{job:'authorize-finalization',title:'Owner 467 runner finalize / ',confirmation:'FINALIZE OWNER 467 IN QA',
    inputKeys:['launcher_run_id','source_run_id','artifact_id','confirmation']}
});
const archiveSources=Object.freeze({
  restore:{job:'restore-owner-467-branch',step:'Reconcile the original intake and restore the missing exact ref',
    upload:'Record the exact branch and protected base',artifact:'owner-467-branch-proof-attempt-1',member:'owner-467-branch-proof.json'},
  sink:{job:routes.sink.job,step:'Verify exact Owner 467 bot handoff',
    upload:'Run actions/upload-artifact@b7c566a772e6b6bfb58ed0dc250532a479d7789f',artifact:'owner-467-bot-handoff-attempt-1',member:sinkMember}
});
const owns=(value,keys)=>value&&!Array.isArray(value)&&Object.keys(value).length===keys.length&&
  keys.every(key=>Object.hasOwn(value,key));
const runPath=id=>'/actions/runs/'+id;
const jobsPath=id=>runPath(id)+'/attempts/1/jobs?per_page=100';

function numeric(input){
  const id=Number(input);
  check(typeof input==='string'&&integer.test(input)&&positive(id),'INPUT_UNVERIFIED');
  return id;
}

function context(action,env,event){
  check(Object.hasOwn(routes,action),'ACTION_UNVERIFIED');
  const mode=routes[action],inputs=event?.inputs,head=env?.GITHUB_SHA;
  const [login,actorId]=action==='sink'?['github-actions[bot]','41898282']:['hakaru4i-afk','349383214'];
  check(env?.GITHUB_ACTIONS==='true'&&env.GITHUB_REPOSITORY===web&&env.GITHUB_REPOSITORY_ID==='1437417858'&&
    env.GITHUB_REF===main&&env.GITHUB_REF_PROTECTED==='true'&&env.GITHUB_WORKFLOW_SHA===head&&
    typeof head==='string'&&sha40.test(head)&&env.GITHUB_WORKFLOW_REF===web+'/'+workflowPaths[action]+'@'+main&&
    env.GITHUB_EVENT_NAME==='workflow_dispatch'&&env.GITHUB_RUN_ATTEMPT==='1'&&env.GITHUB_JOB===mode.job&&
    env.GITHUB_ACTOR===login&&env.GITHUB_ACTOR_ID===actorId&&env.GITHUB_TRIGGERING_ACTOR===login&&
    env.RUNNER_ENVIRONMENT==='github-hosted'&&['main',main].includes(event?.ref)&&owns(inputs,mode.inputKeys),
    'CONTEXT_UNVERIFIED');
  const runId=numeric(env.GITHUB_RUN_ID);
  if(action==='sink'){
    const launcherRunId=numeric(inputs.source_launcher_run_id);
    check(typeof inputs.nonce==='string'&&/^[A-Za-z0-9_-]{22,128}$/.test(inputs.nonce)&&launcherRunId!==runId&&
      typeof env.RUNNER_TEMP==='string'&&isAbsolute(env.RUNNER_TEMP),'SINK_INPUT_UNVERIFIED');
    return {head,runId,launcherRunId};
  }
  check(inputs.confirmation===mode.confirmation,'CONFIRMATION_UNVERIFIED');
  const sourceRunId=numeric(inputs.source_run_id),artifactId=numeric(inputs.artifact_id);
  const launcherRunId=action==='finalize'?numeric(inputs.launcher_run_id):undefined;
  check(sourceRunId!==runId&&launcherRunId!==runId&&launcherRunId!==sourceRunId,'RUN_REUSE');
  return {head,runId,sourceRunId,artifactId,launcherRunId};
}

function runIdentity(run,{id,path,workflowId,principal,head,title}){
  return run?.id===id&&run.path===path&&run.workflow_id===workflowId&&run.head_sha===head&&run.head_branch==='main'&&
    run.event==='workflow_dispatch'&&run.run_attempt===1&&run.display_title===title&&
    matchingRepository(run.repository)&&matchingRepository(run.head_repository)&&principal(run.actor)&&principal(run.triggering_actor);
}

function exactJobs(list,run){
  const jobs=list?.jobs;
  check(Array.isArray(jobs)&&jobs.length===list.total_count&&jobs.length<=100&&
    new Set(jobs.map(entry=>entry?.id)).size===jobs.length&&jobs.every(entry=>positive(entry?.id)&&
      entry.run_id===run.id&&entry.run_attempt===1&&entry.head_sha===run.head_sha),'JOB_INVENTORY_UNVERIFIED');
  return jobs;
}

async function sourceArchive(github,kind,scope,pins,now){
  const source=archiveSources[kind];
  const [run,inventory,records]=await Promise.all([
    github.read(runPath(scope.sourceRunId)),github.read(jobsPath(scope.sourceRunId)),
    github.read(runPath(scope.sourceRunId)+'/artifacts?per_page=100')
  ]);
  const isSink=kind==='sink';
  check(runIdentity(run,{id:scope.sourceRunId,path:workflowPaths[kind],head:scope.head,
    workflowId:isSink?pins.sinkWorkflowId:pins.restoreWorkflowId,principal:isSink?bot:owner,
    title:isSink?'Owner 467 bot handoff / '+scope.launcherRunId+' / '+scope.sourceRunId:'Protected existing Owner 467 branch restoration'})&&
    run.status==='completed'&&run.conclusion==='success','SOURCE_RUN_UNVERIFIED');
  const runStarted=githubUtc(run.run_started_at),runEnded=githubUtc(run.updated_at);
  const jobs=exactJobs(inventory,run);
  const [job]=jobs;
  check(jobs.length===1&&job.name===source.job&&job.status==='completed'&&job.conclusion==='success'&&
    Array.isArray(job.steps),'SOURCE_JOB_UNVERIFIED');
  const verify=job.steps.filter(step=>step?.name===source.step);
  const upload=job.steps.filter(step=>step?.name===source.upload);
  check(verify.length===1&&upload.length===1&&job.steps.indexOf(verify[0])<job.steps.indexOf(upload[0])&&
    [verify[0],upload[0]].every(step=>step.status==='completed'&&step.conclusion==='success'),'SOURCE_STEPS_UNVERIFIED');
  const started=githubUtc(job.started_at),ended=githubUtc(job.completed_at);

  const artifacts=records?.artifacts;
  const artifact=artifacts?.[0];
  const origin=artifact?.workflow_run;
  const created=githubUtc(artifact?.created_at);
  check(Array.isArray(artifacts)&&artifacts.length===1&&records.total_count===1&&artifact.id===scope.artifactId&&
    artifact.name===source.artifact&&artifact.expired===false&&githubUtc(artifact.expires_at)>now()&&
    positive(artifact.size_in_bytes)&&artifact.size_in_bytes<=65536&&/^sha256:[a-f0-9]{64}$/.test(artifact.digest??'')&&
    origin?.id===scope.sourceRunId&&origin.head_sha===scope.head&&origin.head_branch==='main'&&
    origin.repository_id===1437417858&&origin.head_repository_id===1437417858&&
    runStarted<=started&&started<=created&&created<=ended&&ended<=runEnded&&runEnded<=now(),'SOURCE_ARTIFACT_UNVERIFIED');
  return {...await github.archive(artifact,source.member),jobId:job.id};
}

function verifyRestore(proof,scope){
  check(proof?.status==='OWNER_467_BRANCH_RECONCILED'&&proof.runId===scope.sourceRunId&&proof.workflowSha===scope.head&&
    proof.baseSha===scope.head&&proof.branch===branch&&proof.issueId===issueId&&proof.issueNumber===issueNumber&&proof.issueUrl===issueUrl&&
    proof.nativeIdentityDigest==='429f22c30514a0a56e6ed30356102ac6b66a1c92927b6b649d812a3e7ac6bb32'&&
    proof.branchVerified===true&&proof.crmDispatchVerified===false&&proof.productionAuthorized===false,'RESTORE_PROOF_UNVERIFIED');
}

function verifySinkProof(proof,scope,jobId){
  check(owns(proof,['status','issueId','issueNumber','branch','workflowSha','launcherRunId','sinkRunId','jobId','requestDigest',
    'phase','epoch','githubWrites','crmWrites','dispatchFinalized','productionAuthorized'])&&
    proof.status==='OWNER_467_BOT_HANDOFF_READBACK_VERIFIED'&&proof.issueId===issueId&&proof.issueNumber===issueNumber&&
    proof.branch===branch&&proof.workflowSha===scope.head&&proof.launcherRunId===scope.launcherRunId&&proof.sinkRunId===scope.sourceRunId&&
    proof.jobId===jobId&&typeof proof.requestDigest==='string'&&hash.test(proof.requestDigest)&&proof.phase==='1'&&
    typeof proof.epoch==='string'&&integer.test(proof.epoch)&&proof.githubWrites===0&&proof.crmWrites===0&&
    proof.dispatchFinalized===false&&proof.productionAuthorized===false,'SINK_PROOF_UNVERIFIED');
}

async function finalizerJob(github,scope,pins){
  const [run,list]=await Promise.all([github.read(runPath(scope.runId)),github.read(jobsPath(scope.runId))]);
  check(runIdentity(run,{id:scope.runId,path:workflowPaths.finalize,workflowId:pins.finalizerWorkflowId,principal:owner,
    head:scope.head,title:routes.finalize.title+scope.runId})&&run.status==='in_progress'&&run.conclusion===null,
    'FINALIZER_RUN_UNVERIFIED');
  const jobs=exactJobs(list,run);
  const found=jobs.filter(job=>job.name==='finalize-owner-467 / authorize-finalization'&&job.status==='in_progress'&&job.conclusion===null);
  check(found.length===1&&jobs.every(job=>job===found[0]||(job.status==='completed'&&job.conclusion==='skipped')),
    'FINALIZER_JOB_UNVERIFIED');
  return found[0].id;
}

async function currentBranch(github,head){
  const [issue,ref]=await Promise.all([github.read('/issues/467'),github.read('/git/ref/heads/'+branch),github.main(head)]);
  check(issue?.id===issueId&&issue.number===issueNumber&&issue.state==='open'&&!issue.pull_request&&owner(issue.user)&&
    issue.html_url===issueUrl&&issue.repository_url===githubApi&&ref?.ref==='refs/heads/'+branch&&ref.object?.type==='commit'&&
    ref.object.sha===head,'CURRENT_HANDOFF_UNVERIFIED');
}

async function launcherRun(github,scope,pins){
  const id=scope.launcherRunId;
  const run=await github.read(runPath(id));
  check(runIdentity(run,{id,path:workflowPaths.launch,workflowId:pins.runnerWorkflowId,principal:owner,head:scope.head,
    title:routes.launch.title+id}),'LAUNCHER_RUN_UNVERIFIED');
  return run;
}

function completedLauncherJob(run,list){
  check(run.status==='completed'&&run.conclusion==='success','LAUNCHER_RUN_UNVERIFIED');
  const jobs=exactJobs(list,run);
  const found=jobs.filter(job=>job.name===launcherJob&&job.status==='completed'&&job.conclusion==='success');
  check(found.length===1&&jobs.every(job=>job===found[0]||(job.status==='completed'&&job.conclusion==='skipped')),
    'LAUNCHER_JOB_UNVERIFIED');
  return found[0];
}

async function requireCompletedLauncher(github,scope,pins){
  const [run,list]=await Promise.all([launcherRun(github,scope,pins),github.read(jobsPath(scope.launcherRunId))]);
  completedLauncherJob(run,list);
}

async function waitForLauncherAcknowledgement(github,scope,pins,now,wait){
  const deadline=now()+90000;
  // The launcher needs only the bot run identity to record the ACK. The bot
  // can wait for that step in GitHub without polling the Stage endpoint.
  for(const ms of launcherAckWaits){
    check(now()+ms<deadline,'LAUNCHER_ACK_TIMEOUT');
    if(ms>0)await wait(ms);
    const run=await launcherRun(github,scope,pins);
    const references=run.referenced_workflows;
    const pendingReference=run.status==='in_progress'&&
      (references===undefined||(Array.isArray(references)&&references.length===0));
    check(pendingReference||(Array.isArray(references)&&references.length===1&&
      references[0]?.path===web+'/'+launcherAuthorityPath+'@'+pins.launcherJobSha&&
      references[0].sha===pins.launcherJobSha),'LAUNCHER_PIN_UNVERIFIED');
    if(run.status==='completed'){
      const job=completedLauncherJob(run,await github.read(jobsPath(run.id)));
      const requiredSteps=['Submit one protected Owner 467 dispatch to isolated QA',archiveSources.sink.upload,
        'Acknowledge the verified Owner 467 dispatch in isolated QA'];
      const steps=Array.isArray(job.steps)?job.steps.filter(step=>requiredSteps.includes(step?.name)):[];
      check(steps.length===requiredSteps.length&&steps.every((step,index)=>step.name===requiredSteps[index]&&
        step.status==='completed'&&step.conclusion==='success'),'LAUNCHER_ACK_STEPS_UNVERIFIED');
      check(now()<deadline,'LAUNCHER_ACK_TIMEOUT');
      return;
    }
    check(run.status==='in_progress'&&run.conclusion===null,'LAUNCHER_RUN_UNVERIFIED');
  }
  check(false,'LAUNCHER_ACK_TIMEOUT');
}

function launchFiles(env,runId){
  check(typeof env.RUNNER_TEMP==='string'&&isAbsolute(env.RUNNER_TEMP),'RUNNER_TEMP_UNVERIFIED');
  const directory=join(env.RUNNER_TEMP,'owner-467-dispatch-'+runId);
  const privateDirectory=join(env.RUNNER_TEMP,'owner-467-dispatch-state-'+runId);
  return {directory,privateDirectory,pending:join(privateDirectory,'pending-ack.json'),claimed:join(privateDirectory,'claimed-ack.json'),
    receipt:join(directory,owner467RunnerDispatchMember)};
}

function consumePending(files){
  try{
    // Both paths are inside the private directory made before reservation.
    // There is no second claimant after this atomic rename.
    renameSync(files.pending,files.claimed);
    try{
      const state=lstatSync(files.claimed);
      check(state.isFile()&&state.size>0&&state.size<=4096,'PENDING_ACK_UNVERIFIED');
      return JSON.parse(readFileSync(files.claimed,'utf8'));
    }finally{unlinkSync(files.claimed);}
  }catch{throw Error('OWNER_467_RUNNER_ENTRY_PENDING_ACK_UNVERIFIED');}
}

async function uploadedDispatch(github,scope,artifactId,now){
  const records=await github.read(runPath(scope.runId)+'/artifacts?per_page=100');
  const artifacts=records?.artifacts;
  const artifact=artifacts?.[0];
  const origin=artifact?.workflow_run;
  const observed=now();
  check(Array.isArray(artifacts)&&artifacts.length===1&&records.total_count===1&&artifact.id===artifactId&&
    artifact.name===owner467RunnerDispatchArtifact&&artifact.expired===false&&githubUtc(artifact.created_at)<=observed&&
    githubUtc(artifact.expires_at)>observed&&positive(artifact.size_in_bytes)&&artifact.size_in_bytes<=65536&&
    /^sha256:[a-f0-9]{64}$/.test(artifact.digest??'')&&origin?.id===scope.runId&&origin.head_sha===scope.head&&
    origin.head_branch==='main'&&origin.repository_id===1437417858&&origin.head_repository_id===1437417858,'DISPATCH_ARTIFACT_UNVERIFIED');
  return (await github.archive(artifact,owner467RunnerDispatchMember)).proof;
}

export async function runOwner467RunnerEntrypoint({action,env,event,fetcher=fetch,now=Date.now,wait=delay,saveReceipt=writeFileSync}){
  const scope=context(action==='launch-ack'?'launch':action,env,event);
  const github=createOwner467RunnerGitHub({env,fetcher});
  const reviewed=await github.reviewPins(scope.head);
  const stage=createOwner467RunnerStageAdapters(fetcher);
  if(action==='launch'||action==='launch-ack'){
    const files=launchFiles(env,scope.runId);
    const launch=createOwner467RunnerLauncher({reviewed,readGitHub:github.read,requestOidc:github.requestOidc,
      reserve:stage.reserve,acknowledge:stage.acknowledge,postGitHub:fetcher,now,wait});
    if(action==='launch-ack'){
      const artifactId=numeric(env.OWNER_467_DISPATCH_ARTIFACT_ID);
      const pending=consumePending(files);
      const artifact=await uploadedDispatch(github,scope,artifactId,now);
      return launch.confirm({env,event,pending,artifact});
    }
    const source=await sourceArchive(github,'restore',scope,reviewed,now);
    verifyRestore(source.proof,scope);
    mkdirSync(files.directory,{mode:0o700});
    mkdirSync(files.privateDirectory,{mode:0o700});
    const {pending,published}=await launch.send({env,event,
      source:{sourceRunId:scope.sourceRunId,artifactId:scope.artifactId,archiveBytes:source.bytes}});
    writeFileSync(files.pending,JSON.stringify(pending)+'\n',{flag:'wx',mode:0o600});
    writeFileSync(files.receipt,JSON.stringify(published)+'\n',{flag:'wx',mode:0o600});
    return Object.freeze({status:'OWNER_467_GITHUB_DISPATCH_RECEIPT_READY',launcherRunId:scope.runId,
      sinkRunId:published.sinkRunId,dispatchFinalized:false,productionAuthorized:false});
  }

  if(action==='sink'){
    const verify=createOwner467BotSinkVerifier({reviewed:{workflowId:reviewed.sinkWorkflowId,workflowSha:scope.head},
      readGitHub:github.read,requestOidc:github.requestOidc,readEligibility:stage.readEligibility,
      waitForLauncherAcknowledgement:()=>waitForLauncherAcknowledgement(github,scope,reviewed,now,wait)});
    const proof=await verify({env,event});
    saveReceipt(join(env.RUNNER_TEMP,sinkMember),JSON.stringify(proof)+'\n',{flag:'wx',mode:0o600});
    return proof;
  }

  const [jobId,source]=await Promise.all([
    finalizerJob(github,scope,reviewed),sourceArchive(github,'sink',scope,reviewed,now),
    requireCompletedLauncher(github,scope,reviewed),currentBranch(github,scope.head)
  ]);
  verifySinkProof(source.proof,scope,source.jobId);
  const oidcToken=await github.requestOidc('freight-owner-467-runner-finalize');
  check(await finalizerJob(github,scope,reviewed)===jobId,'FINALIZER_JOB_CHANGED');
  const receipt=await stage.finalize({oidcToken,sourceRunId:scope.sourceRunId,launcherRunId:scope.launcherRunId,
    artifactId:scope.artifactId,archiveBytes:source.bytes});
  check(owns(receipt,['status','runId','baseSha','requestDigest','phase','epoch','productionAuthorized','sender'])&&
    receipt.status==='OWNER_467_EXTERNAL_DISPATCH_FINALIZED'&&receipt.runId===scope.sourceRunId&&receipt.baseSha===scope.head&&
    receipt.requestDigest===source.proof.requestDigest&&receipt.phase==='1'&&receipt.epoch===source.proof.epoch&&
    receipt.productionAuthorized===false&&receipt.sender==='protected-runner','FINALIZE_RECEIPT_UNVERIFIED');
  return Object.freeze({...receipt});
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{
    check(process.argv.length===3,'ACTION_UNVERIFIED');
    const env=process.env;
    const event=JSON.parse(readFileSync(env.GITHUB_EVENT_PATH,'utf8'));
    const receipt=await runOwner467RunnerEntrypoint({action:process.argv[2],env,event});
    console.log(JSON.stringify(receipt));
  }catch(error){
    console.error(/^OWNER_467_(?:RUNNER_ENTRY|STAGE_HTTPS|RUNNER_LAUNCH|BOT_SINK)_[A-Z_]+$/.test(error?.message??'')
      ?error.message:'OWNER_467_RUNNER_ENTRY_FAILED');
    process.exitCode=1;
  }
}
