import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {downloadVerifiedArtifact} from './locked-cumulative-evidence.mjs';
import {requireCheck,sha40,web} from './locked-release.mjs';

const repoId=1437417858,ownerId=349383214,ownerLogin='hakaru4i-afk',issueId=6864729242;
const api='https://api.github.com/repos/'+web,main='refs/heads/main';
const workflow='.github/workflows/owner-467-external-dispatch.yml';
const workflowId=473882175;
const restored=Object.freeze({head:'2bcceae020f6d3fdf61dfeb4ee2559dc0b2c3dc0',runId:52694311396,artifactId:18216453688});
const reserveSource='.github/workflows/owner-467-resume.yml';
const nativeSource='.github/workflows/owner-register-task-dispatch.yml';
const issueUrl='https://github.com/'+web+'/issues/467';
const callbackBase='https://ibclzdkxiozbzmniiygv.supabase.co/functions/v1/freight-owner-467-runner-dispatch-qa/';
const plannedRuntime=Object.freeze({project:'ibclzdkxiozbzmniiygv',schema:'freight_qa_rc20261110',
  runtime:'freight-api-qa-rc20261110',adapterSlug:'freight-owner-467-runner-dispatch-qa',issueId});
const branch='owner-task/17ae1c47-371f-409a-8fea-3b97b21f3a8b';
const nativeIdentityDigest='429f22c30514a0a56e6ed30356102ac6b66a1c92927b6b649d812a3e7ac6bb32';
const digest=/^[a-f0-9]{64}$/;
const positive=value=>Number.isSafeInteger(value)&&value>0;
const isOwner=value=>value?.id===ownerId&&value.login===ownerLogin;
const isRepo=value=>value?.id===repoId&&value.full_name===web;
const check=(condition,code)=>requireCheck(condition,'OWNER_467_AUTHORIZER_'+code);
const scopes=Object.freeze({
  reserve:Object.freeze({job:'authorize-reservation',outer:'reserve-owner-467',audience:'freight-owner-467-reserve',path:reserveSource,
    archive:'owner-467-branch-proof-attempt-1',member:'owner-467-branch-proof.json',confirmation:'DISPATCH OWNER 467 IN QA',
    callback:'recover-reserve',receiptStatus:'OWNER_467_EXTERNAL_DISPATCH_ACK_RECORDED'}),
  finalize:Object.freeze({job:'authorize-finalization',outer:'finalize-owner-467',audience:'freight-owner-467-finalize',path:nativeSource,
    archive:'owner-existing-native-handoff-attempt-1',member:'native-owner-handoff.json',confirmation:'FINALIZE OWNER 467 IN QA',
    callback:'recover-finalize',receiptStatus:'OWNER_467_EXTERNAL_DISPATCH_FINALIZED'}),
});

function scopeFor(action,env,event){
  const scope=Object.hasOwn(scopes,action)?scopes[action]:null;
  const inputs=event?.inputs,sourceRunId=Number(inputs?.source_run_id),artifactId=Number(inputs?.artifact_id),runId=Number(env.GITHUB_RUN_ID);
  check(scope&&env.GITHUB_ACTIONS==='true'&&env.GITHUB_REPOSITORY===web&&env.GITHUB_REPOSITORY_ID===String(repoId)&&
    env.GITHUB_WORKFLOW_REF===web+'/'+workflow+'@'+main&&env.GITHUB_JOB===scope.job&&env.GITHUB_REF===main&&env.GITHUB_REF_PROTECTED==='true'&&
    env.GITHUB_EVENT_NAME==='workflow_dispatch'&&env.GITHUB_ACTOR===ownerLogin&&env.GITHUB_ACTOR_ID===String(ownerId)&&
    env.GITHUB_TRIGGERING_ACTOR===ownerLogin&&env.GITHUB_RUN_ATTEMPT==='1'&&env.RUNNER_ENVIRONMENT==='github-hosted'&&env.QA_BROKER_WINDOW===''&&
    /^[1-9][0-9]{0,15}$/.test(env.GITHUB_RUN_ID??'')&&positive(runId)&&sha40.test(env.GITHUB_SHA??'')&&
    ['main',main].includes(event?.ref)&&inputs?.action===action&&inputs.confirmation===scope.confirmation&&
    Object.keys(inputs).length===4&&['source_run_id','artifact_id'].every(key=>typeof inputs[key]==='string'&&/^[1-9][0-9]{0,15}$/.test(inputs[key]))&&
    positive(sourceRunId)&&sourceRunId!==runId&&positive(artifactId)&&env.GITHUB_TOKEN,'CONTEXT');
  check(action!=='reserve'||(sourceRunId===restored.runId&&artifactId===restored.artifactId),'RESTORE_SOURCE');
  return {...scope,action,runId,sourceRunId,artifactId,head:env.GITHUB_SHA};
}

async function json(url,token,fetcher){
  const response=await fetcher(url,{method:'GET',headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json',
    'X-GitHub-Api-Version':'2022-11-28'},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(10000)});
  check(response.status===200&&response.body,'READ_HTTP_'+response.status);
  return readJsonBody(response,1024*1024,'READ');
}

async function readJsonBody(response,limit,label){
  let length=0;
  const chunks=[];
  for await(const part of response.body){
    length+=part.byteLength;
    check(length<=limit,label+'_LIMIT');
    chunks.push(part);
  }
  try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks,length)));}
  catch{throw Error('OWNER_467_AUTHORIZER_'+label+'_JSON');}
}

function matchesRun(run,id,path,head){
  return run?.id===id&&run.path===path&&run.head_sha===head&&run.head_branch==='main'&&run.event==='workflow_dispatch'&&
    run.run_attempt===1&&[run.actor,run.triggering_actor].every(isOwner)&&[run.repository,run.head_repository].every(isRepo);
}

function inventory(response,key,limit){
  const entries=response?.[key];
  check(Array.isArray(entries)&&response.total_count===entries.length&&entries.length<=limit&&entries.every(entry=>positive(entry?.id))&&
    new Set(entries.map(entry=>entry.id)).size===entries.length,'INVENTORY');
  return entries;
}

const jobsPath=id=>'/actions/runs/'+id+'/attempts/1/jobs?per_page=100';
async function jobsFor(read,run){
  const jobs=inventory(await read(jobsPath(run.id)),'jobs',100);
  check(jobs.every(job=>job.run_id===run.id&&job.run_attempt===1&&job.head_sha===run.head_sha),'JOBS_SCOPE');
  return jobs;
}

async function activeJob(read,scope){
  const run=await read('/actions/runs/'+scope.runId);
  check(matchesRun(run,scope.runId,workflow,scope.head)&&run.workflow_id===workflowId&&run.status==='in_progress'&&run.conclusion===null&&
    run.display_title==='Owner 467 external dispatch / '+scope.action+' / '+scope.runId,'AUTHORITY_RUN');
  const jobs=await jobsFor(read,run);
  const active=jobs.filter(job=>job.name===scope.outer+' / '+scope.job&&job.status==='in_progress'&&job.conclusion===null);
  check(active.length===1&&jobs.every(job=>job===active[0]||(job.status==='completed'&&job.conclusion==='skipped')),'AUTHORITY_JOB');
  return active[0].id;
}

const stepSucceeded=(job,name)=>job.steps?.filter(step=>step?.name===name&&step.conclusion==='success').length===1;
async function sourceProof(read,scope,now){
  const run=await read('/actions/runs/'+scope.sourceRunId);
  const sourceHead=scope.action==='reserve'?restored.head:scope.head;
  check(matchesRun(run,scope.sourceRunId,scope.path,sourceHead)&&run.status==='completed'&&run.conclusion==='success'&&
    Date.parse(run.run_started_at)<=Date.parse(run.updated_at)&&Date.parse(run.updated_at)<=now,'SOURCE_RUN');
  const jobs=await jobsFor(read,run);
  if(scope.action==='reserve'){
    const [job]=jobs;
    check(run.display_title==='Protected existing Owner 467 branch restoration'&&jobs.length===1&&job.name==='restore-owner-467-branch'&&
      job.status==='completed'&&job.conclusion==='success'&&stepSucceeded(job,'Reconcile the original intake and restore the missing exact ref'),
    'RESTORE_JOB');
  }else{
    const classifier=jobs.find(job=>job.name==='classify-owner-source');
    const native=jobs.find(job=>job.name==='register-existing-native-task');
    check(run.workflow_id===426365717&&jobs.length<=4&&new Set(jobs.map(job=>job.name)).size===jobs.length&&
      jobs.every(job=>job.status==='completed')&&classifier?.conclusion==='success'&&stepSucceeded(classifier,'Classify canonical Owner source')&&
      native?.conclusion==='success'&&['Verify native task branch base on protected main','Verify existing native Owner issue and branch without creation',
        'Run actions/upload-artifact@b7c566a772e6b6bfb58ed0dc250532a479d7789f'].every(name=>stepSucceeded(native,name))&&
      jobs.every(job=>job===classifier||job===native||(['reject-untrusted-ref','register-task'].includes(job.name)&&job.conclusion==='skipped'&&
        Array.isArray(job.steps)&&job.steps.every(step=>step.status==='completed'&&step.conclusion==='skipped'))),'NATIVE_JOB');
  }
  const artifacts=inventory(await read('/actions/runs/'+run.id+'/artifacts?per_page=100'),'artifacts',1);
  const [artifact]=artifacts;
  const origin=artifact?.workflow_run,created=Date.parse(artifact?.created_at);
  check(artifact&&(scope.artifactId===undefined||artifact.id===scope.artifactId)&&artifact.name===scope.archive&&
    artifact.expired===false&&Date.parse(artifact.expires_at)>now&&
    positive(artifact.size_in_bytes)&&artifact.size_in_bytes<=65536&&/^sha256:[a-f0-9]{64}$/.test(artifact.digest??'')&&
    created>=Date.parse(run.run_started_at)&&created<=Date.parse(run.updated_at)&&origin?.id===run.id&&origin.head_sha===sourceHead&&
    origin.head_branch==='main'&&origin.repository_id===repoId&&origin.head_repository_id===repoId,'SOURCE_ARTIFACT');
  return {run,artifact};
}

function decodeReport(bytes,member){
  const scratch=mkdtempSync(join(tmpdir(),'owner-467-authorizer-'));
  try{
    const archive=join(scratch,'source.zip');
    writeFileSync(archive,bytes,{flag:'wx',mode:0o600});
    const names=execFileSync('unzip',['-Z1',archive],{encoding:'utf8',timeout:5000,maxBuffer:16384});
    check(names===member+'\n','ARCHIVE_MEMBER');
    const data=execFileSync('unzip',['-p',archive,member],{timeout:5000,maxBuffer:16384});
    return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(data));
  }finally{rmSync(scratch,{recursive:true,force:true});}
}

async function readArchive(artifact,token,fetcher){
  const expected=api+'/actions/artifacts/'+artifact.id+'/zip';
  return downloadVerifiedArtifact(artifact,token,(target,request)=>{
    const url=new URL(target);
    if(url.href!==expected){
      check(url.protocol==='https:'&&!url.username&&!url.password&&!url.port&&!url.hash&&
        (url.hostname.endsWith('.blob.core.windows.net')||url.hostname.endsWith('.actions.githubusercontent.com'))&&
        !new Headers(request.headers).has('Authorization'),'ARCHIVE_REDIRECT');
    }
    return fetcher(url.href,request);
  });
}

export {json as readOwner467AuthenticatedJson,readArchive as downloadOwner467VerifiedArchive,decodeReport as decodeOwner467Archive};

async function verifyHandoff(read,scope,run,proof){
  check(proof?.issueId===issueId&&proof.issueNumber===467&&proof.branch===branch&&proof.baseSha===restored.head&&
    proof.productionAuthorized===false,'TASK_SCOPE');
  if(scope.action==='reserve'){
    check(proof.status==='OWNER_467_BRANCH_RECONCILED'&&proof.runId===run.id&&proof.workflowSha===restored.head&&proof.issueUrl===issueUrl&&
      proof.nativeIdentityDigest===nativeIdentityDigest&&proof.branchVerified===true&&proof.crmDispatchVerified===false,'RESTORE_PROOF');
  }else{
    check(proof.schemaVersion===1&&proof.kind==='existing_native_owner_handoff'&&proof.verifiedExisting===true&&proof.githubWrites===0&&
      proof.actualAdoptionVerified===false&&proof.workflowRunId===String(run.id)&&proof.workflowHead===scope.head&&proof.attempt===1&&
      proof.sourceKey==='github:freight-quotes-web:issue:'+issueId&&proof.recordId==='GH-FE-467'&&proof.branchHead===restored.head&&proof.identityDigest===nativeIdentityDigest&&
      digest.test(proof.dispatchRequestDigest??'')&&typeof proof.issueUpdatedAt==='string'&&
      run.display_title==='Owner task '+proof.branch.slice('owner-task/'.length),'NATIVE_PROOF');
  }
  const [protectedMain,issue,ref]=await Promise.all([read('/branches/main'),read('/issues/467'),read('/git/ref/heads/'+proof.branch)]);
  check(protectedMain?.protected===true&&protectedMain.commit?.sha===scope.head&&issue?.id===issueId&&issue.number===467&&
    issue.state==='open'&&!issue.pull_request&&isOwner(issue.user)&&issue.repository_url===api&&issue.html_url===issueUrl&&
    (scope.action==='reserve'||issue.updated_at===proof.issueUpdatedAt)&&ref?.ref==='refs/heads/'+proof.branch&&
    ref.object?.type==='commit'&&ref.object.sha===restored.head,'CURRENT_HANDOFF');
}

export async function verifyOwner467RecoverySource({action,sourceRunId,artifactId,head,token,fetcher=fetch,now=Date.now}){
  const definition=Object.hasOwn(scopes,action)?scopes[action]:null;
  check(definition&&positive(sourceRunId)&&sha40.test(head)&&typeof token==='string'&&token.length>0&&
    (action==='reserve' ? sourceRunId===restored.runId&&artifactId===restored.artifactId : artifactId===undefined),
  'RECOVERY_SOURCE');
  const scope={...definition,action,sourceRunId,artifactId,head};
  const read=path=>json(api+path,token,fetcher);
  const {run,artifact}=await sourceProof(read,scope,now());
  const archiveBytes=await readArchive(artifact,token,fetcher);
  const proof=decodeReport(archiveBytes,scope.member);
  await verifyHandoff(read,scope,run,proof);
  return Object.freeze({run,artifact,archiveBytes,proof});
}

async function purposeToken(env,scope,fetcher){
  let url;
  try{url=new URL(env.ACTIONS_ID_TOKEN_REQUEST_URL);}catch{check(false,'OIDC_REQUEST');}
  check(url.protocol==='https:'&&url.hostname.endsWith('.actions.githubusercontent.com')&&
    !url.username&&!url.password&&!url.port&&!url.hash&&env.ACTIONS_ID_TOKEN_REQUEST_TOKEN,'OIDC_REQUEST');
  url.searchParams.set('audience',scope.audience);
  const signed=await json(url.href,env.ACTIONS_ID_TOKEN_REQUEST_TOKEN,fetcher);
  check(typeof signed?.value==='string'&&signed.value.length<=16000&&/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(signed.value),'OIDC_TOKEN');
  return signed.value;
}

async function postStagingCallback(action,request,binding,fetcher){
  const scope=scopes[action];
  let response;
  try{
    response=await fetcher(callbackBase+scope.callback,{method:'POST',redirect:'error',cache:'no-store',
      signal:AbortSignal.timeout(75000),headers:{Authorization:'Bearer '+request.oidcToken,'Content-Type':'application/zip',
        'X-FQ-Source-Run-Id':String(request.sourceRunId),'X-FQ-Artifact-Id':String(request.artifactId)},body:request.archiveBytes});
  }catch{
    // The server may have acted before a transport failure. Never issue a second POST.
    throw Error('OWNER_467_AUTHORIZER_CALLBACK_OUTCOME_UNVERIFIED');
  }
  check(response.status===200,'CALLBACK_HTTP_'+response.status);
  check(response.body&&/^application\/json(?: *; *charset=utf-8)?$/i.test(response.headers.get('content-type')??''),
    'CALLBACK_CONTENT_TYPE');
  const receipt=await readJsonBody(response,4096,'CALLBACK');
  const fields=['status','runId','requestDigest','phase','epoch','dispatchFinalized','productionAuthorized'];
  const finalize=action==='finalize';
  check(receipt&&Object.keys(receipt).length===fields.length&&fields.every(key=>Object.hasOwn(receipt,key))&&
    receipt.status===scope.receiptStatus&&positive(receipt.runId)&&typeof receipt.requestDigest==='string'&&
    digest.test(receipt.requestDigest)&&receipt.phase==='1'&&receipt.epoch==='1'&&receipt.dispatchFinalized===finalize&&
    receipt.productionAuthorized===false&&(finalize
      ? receipt.runId===request.sourceRunId&&receipt.requestDigest===binding.requestDigest
      : receipt.runId!==request.sourceRunId&&receipt.runId!==binding.authorityRunId),'CALLBACK_RECEIPT');
  return Object.freeze(receipt);
}
export async function inspectOwner467Authority({action,env,event,fetcher=fetch,now=Date.now,invokeVerifiedCallback}){
  const scope=scopeFor(action,env,event);
  check(invokeVerifiedCallback===undefined||typeof invokeVerifiedCallback==='function','CALLBACK_CONFIGURATION');
  const read=path=>json(api+path,env.GITHUB_TOKEN,fetcher);
  const jobId=await activeJob(read,scope);
  const {run,artifact}=await sourceProof(read,scope,now());
  const bytes=await readArchive(artifact,env.GITHUB_TOKEN,fetcher);
  const proof=decodeReport(bytes,scope.member);
  await verifyHandoff(read,scope,run,proof);
  check(await activeJob(read,scope)===jobId,'AUTHORITY_JOB_CHANGED');
  if(invokeVerifiedCallback){
    const oidcToken=await purposeToken(env,scope,fetcher);
    await invokeVerifiedCallback(scope.action,Object.freeze({oidcToken,sourceRunId:scope.sourceRunId,artifactId:scope.artifactId,
      archiveBytes:new Uint8Array(bytes)}),plannedRuntime,Object.freeze({authorityRunId:scope.runId,requestDigest:proof.dispatchRequestDigest}));
  }
  return Object.freeze({status:'OWNER_467_AUTHORITY_EVIDENCE_CHECKED',action,runId:scope.runId,sourceRunId:scope.sourceRunId,
    artifactId:scope.artifactId,artifactDigest:artifact.digest,workflowSha:scope.head,callbackInvoked:invokeVerifiedCallback!==undefined,
    ...plannedRuntime,productionAuthorized:false});
}

export async function runOwner467Authority({action,env,event,fetcher=fetch,now=Date.now}){
  let receipt;
  const verified=await inspectOwner467Authority({action,env,event,fetcher,now,
    invokeVerifiedCallback:async (verifiedAction,request,_runtime,binding)=>{
      receipt=await postStagingCallback(verifiedAction,request,binding,fetcher);
    }});
  return Object.freeze({...verified,status:receipt.status,receipt});
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{
    const checked=await runOwner467Authority({action:process.argv[2],env:process.env,event:JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH,'utf8'))});
    console.log(JSON.stringify(checked));
  }catch(error){
    console.error(/^OWNER_467_AUTHORIZER_[A-Z0-9_]+$/.test(error?.message??'')?error.message:'OWNER_467_AUTHORIZER_FAILED');
    process.exitCode=1;
  }
}
