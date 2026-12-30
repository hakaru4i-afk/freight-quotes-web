import {setTimeout as sleep} from 'node:timers/promises';
import {digest,qaProject,requireCheck,sha40,web} from './locked-release.mjs';
import {isOwner467RunnerGithubToken} from './owner-467-runner-github.mjs';

const workflow='.github/workflows/owner-467-runner-dispatch.yml';
const sinkWorkflow='.github/workflows/owner-467-bot-sink.yml';
const job='authorize-launch';
const githubJob='launch-owner-467 / '+job;
const uploadStep='Run actions/upload-artifact@b7c566a772e6b6bfb58ed0dc250532a479d7789f';
export const owner467RunnerDispatchArtifact='owner-467-github-dispatch-receipt-attempt-1';
export const owner467RunnerDispatchMember='github-post-receipt.json';
const owner={login:'hakaru4i-afk',id:349383214};
const repoId=1437417858;
const main='refs/heads/main';
const api='https://api.github.com/repos/'+web;
const sinkPath='/actions/workflows/owner-467-bot-sink.yml';
const schema='freight_qa_rc20261110';
const dispatchKey='17ae1c47-371f-409a-8fea-3b97b21f3a8b';
const decimal=/^[1-9][0-9]{0,15}$/;
const sha256=/^[a-f0-9]{64}$/;
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const jwt=/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const positive=value=>Number.isSafeInteger(value)&&value>0;
const sameRepository=value=>value?.id===repoId&&value.full_name===web;
const isOwner=value=>value?.id===owner.id&&value.login===owner.login;
const check=(condition,code)=>requireCheck(condition,'OWNER_467_RUNNER_LAUNCH_'+code);
const exactFields=(value,names)=>value&&!Array.isArray(value)&&Object.keys(value).length===names.length&&
  names.every(name=>Object.hasOwn(value,name));

function protectedLauncher(review,env,event){
  const head=review.workflowSha;
  const runId=Number(env?.GITHUB_RUN_ID);
  check(env?.GITHUB_ACTIONS==='true'&&env.GITHUB_REPOSITORY===web&&env.GITHUB_REPOSITORY_ID===String(repoId)&&
    env.GITHUB_WORKFLOW_REF===web+'/'+workflow+'@'+main&&env.GITHUB_WORKFLOW_SHA===head&&env.GITHUB_SHA===head&&
    env.GITHUB_JOB===job&&env.GITHUB_REF===main&&env.GITHUB_REF_PROTECTED==='true'&&env.GITHUB_EVENT_NAME==='workflow_dispatch'&&
    env.GITHUB_ACTOR===owner.login&&env.GITHUB_ACTOR_ID===String(owner.id)&&env.GITHUB_TRIGGERING_ACTOR===owner.login&&
    env.RUNNER_ENVIRONMENT==='github-hosted'&&env.GITHUB_RUN_ATTEMPT==='1'&&decimal.test(env.GITHUB_RUN_ID)&&positive(runId)&&
    isOwner467RunnerGithubToken(env.GITHUB_TOKEN),'CONTEXT_UNVERIFIED');

  const inputs=event?.inputs;
  check(['main',main].includes(event?.ref)&&exactFields(inputs,['source_run_id','artifact_id','confirmation'])&&
    inputs.confirmation==='DISPATCH OWNER 467 IN QA'&&[inputs.source_run_id,inputs.artifact_id].every(value=>
      typeof value==='string'&&decimal.test(value)&&positive(Number(value)))&&Number(inputs.source_run_id)!==runId,
    'RESTORATION_SOURCE_UNVERIFIED');
  return {runId,sourceRunId:Number(inputs.source_run_id),artifactId:Number(inputs.artifact_id)};
}

async function activeLauncher(read,review,runId,requireUpload=false){
  const runPath='/actions/runs/'+runId;
  const [run,inventory]=await Promise.all([read(runPath),read(runPath+'/attempts/1/jobs?per_page=100')]);
  check(run?.id===runId&&run.workflow_id===review.runnerWorkflowId&&run.path===workflow&&run.head_sha===review.workflowSha&&
    run.head_branch==='main'&&run.event==='workflow_dispatch'&&run.run_attempt===1&&sameRepository(run.repository)&&
    sameRepository(run.head_repository)&&isOwner(run.actor)&&isOwner(run.triggering_actor)&&run.status==='in_progress'&&
    run.conclusion===null&&run.display_title==='Owner 467 runner dispatch / '+runId,'GITHUB_RUN_UNVERIFIED');
  const jobs=inventory?.jobs;
  check(Array.isArray(jobs)&&inventory.total_count===jobs.length&&jobs.length<=100&&
    new Set(jobs.map(entry=>entry?.id)).size===jobs.length&&jobs.every(entry=>positive(entry?.id)&&
      entry.run_id===runId&&entry.run_attempt===1&&entry.head_sha===review.workflowSha),'GITHUB_JOBS_UNVERIFIED');
  const active=jobs.filter(entry=>entry.name===githubJob&&entry.status==='in_progress'&&entry.conclusion===null);
  check(active.length===1&&jobs.every(entry=>entry===active[0]||(entry.status==='completed'&&entry.conclusion==='skipped')),
    'GITHUB_JOB_UNVERIFIED');
  if(requireUpload){
    const uploads=active[0].steps?.filter(step=>step?.name===uploadStep);
    check(uploads?.length===1&&uploads[0].status==='completed'&&uploads[0].conclusion==='success','UPLOAD_UNVERIFIED');
  }
  return active[0].id;
}

async function verifyGitHubTarget(read,review){
  const [ref,sink]=await Promise.all([read('/branches/main'),read(sinkPath)]);
  check(ref?.name==='main'&&ref.protected===true&&ref.commit?.sha===review.workflowSha,'GITHUB_MAIN_CHANGED');
  check(sink?.id===review.sinkWorkflowId&&sink.path===sinkWorkflow&&sink.state==='active','GITHUB_SINK_UNVERIFIED');
}

function projectReservation(receipt,review,runId,jobId){
  const fields=['project','schema','kind','workflowSha','nonce','requestDigest','generation','reservedMs','firstDispatchAtMs',
    'expiresMs','sender','launcher','sendExpiresAtMs','dispatchDigest','dispatchKey','dispatchBody'];
  const launcher=receipt?.launcher;
  const generation=receipt?.generation;
  check(exactFields(receipt,fields)&&receipt.project===qaProject&&receipt.schema===schema&&receipt.kind==='dispatch'&&
    receipt.sender==='protected-runner'&&receipt.workflowSha===review.workflowSha&&
    exactFields(launcher,['runId','jobId','workflowSha','jobWorkflowSha'])&&launcher.runId===runId&&launcher.jobId===jobId&&
    launcher.workflowSha===review.workflowSha&&launcher.jobWorkflowSha===review.launcherJobSha&&
    typeof receipt.nonce==='string'&&uuid.test(receipt.nonce)&&typeof receipt.requestDigest==='string'&&sha256.test(receipt.requestDigest)&&
    exactFields(generation,['phase','epoch'])&&generation.phase==='1'&&typeof generation.epoch==='string'&&decimal.test(generation.epoch)&&
    receipt.dispatchKey===dispatchKey&&positive(receipt.reservedMs)&&positive(receipt.firstDispatchAtMs)&&
    receipt.firstDispatchAtMs===Math.ceil(receipt.reservedMs/1000)*1000&&positive(receipt.sendExpiresAtMs)&&positive(receipt.expiresMs)&&
    receipt.expiresMs===receipt.reservedMs+240000&&receipt.firstDispatchAtMs<receipt.sendExpiresAtMs&&
    receipt.sendExpiresAtMs<=receipt.expiresMs,'RESERVATION_UNVERIFIED');

  const dispatchBody=receipt.dispatchBody;
  check(exactFields(dispatchBody,['ref','inputs'])&&dispatchBody.ref==='main'&&
    exactFields(dispatchBody.inputs,['nonce','source_launcher_run_id'])&&dispatchBody.inputs.nonce===receipt.nonce&&
    dispatchBody.inputs.source_launcher_run_id===String(runId),'DISPATCH_BODY_UNVERIFIED');
  const inputs=Object.freeze({nonce:receipt.nonce,source_launcher_run_id:String(runId)});
  check(receipt.dispatchDigest===digest(JSON.stringify({inputs,ref:'main'}))&&receipt.dispatchDigest!==receipt.requestDigest,
    'DISPATCH_DIGEST_UNVERIFIED');

  return Object.freeze({nonce:receipt.nonce,requestDigest:receipt.requestDigest,epoch:generation.epoch,
    firstDispatchAtMs:receipt.firstDispatchAtMs,sendExpiresAtMs:receipt.sendExpiresAtMs,expiresMs:receipt.expiresMs,
    body:JSON.stringify({ref:'main',inputs,return_run_details:true})});
}

function memberLabelCount(json){
  let count=0;
  let inString=false;
  for(let index=0;index<json.length;index++){
    if(inString&&json[index]==='\\')index++;
    else if(json[index]==='"'){
      if(inString&&json.slice(index+1).trimStart()[0]===':')count++;
      inString=!inString;
    }
  }
  return count;
}

async function providerReceipt(response,launcherRunId,restorationRunId){
  check(response?.status===200&&response.body,'PROVIDER_OUTCOME_UNVERIFIED');
  const chunks=[];
  let length=0;
  try{
    for await(const chunk of response.body){
      length+=chunk.byteLength;
      check(length<=4096,'PROVIDER_RESPONSE_LIMIT');
      chunks.push(chunk);
    }
  }catch(error){
    if(error?.message==='OWNER_467_RUNNER_LAUNCH_PROVIDER_RESPONSE_LIMIT')throw error;
    throw Error('OWNER_467_RUNNER_LAUNCH_PROVIDER_OUTCOME_UNVERIFIED');
  }
  check(length>0,'PROVIDER_RESPONSE_UNVERIFIED');
  return validateProviderBytes(Buffer.concat(chunks,length),launcherRunId,restorationRunId);
}

function validateProviderBytes(rawBytes,launcherRunId,restorationRunId){
  check(rawBytes instanceof Uint8Array&&rawBytes.length>0&&rawBytes.length<=4096,'PROVIDER_RESPONSE_UNVERIFIED');
  let json;
  let parsed;
  try{
    json=new TextDecoder('utf-8',{fatal:true}).decode(rawBytes);
    parsed=JSON.parse(json);
  }
  catch{throw Error('OWNER_467_RUNNER_LAUNCH_PROVIDER_RESPONSE_JSON');}
  const runId=parsed?.workflow_run_id;
  // Reject duplicate member names before carrying the untouched wire bytes to ACK.
  check(exactFields(parsed,['workflow_run_id','run_url','html_url'])&&positive(runId)&&runId!==launcherRunId&&runId!==restorationRunId&&
    memberLabelCount(json)===3&&parsed.run_url===api+'/actions/runs/'+runId&&parsed.html_url==='https://github.com/'+web+'/actions/runs/'+runId,
    'PROVIDER_RESPONSE_UNVERIFIED');
  return {runId,rawBytes:new Uint8Array(rawBytes)};
}

function verifyUploadedReceipt(artifact,state,scope,review){
  check(exactFields(state,['runId','sourceRunId','artifactId','jobId','workflowSha','launcherJobSha','nonce','requestDigest','epoch',
    'firstDispatchAtMs','sendExpiresAtMs','expiresMs','reserveOidcSha256','publishedSha256'])&&
    state.runId===scope.runId&&state.sourceRunId===scope.sourceRunId&&state.artifactId===scope.artifactId&&positive(state.jobId)&&
    state.workflowSha===review.workflowSha&&state.launcherJobSha===review.launcherJobSha&&uuid.test(state.nonce??'')&&
    [state.requestDigest,state.reserveOidcSha256,state.publishedSha256].every(value=>typeof value==='string'&&sha256.test(value))&&
    typeof state.epoch==='string'&&decimal.test(state.epoch)&&[state.firstDispatchAtMs,state.sendExpiresAtMs,state.expiresMs].every(positive)&&
    state.firstDispatchAtMs<state.sendExpiresAtMs&&state.sendExpiresAtMs<=state.expiresMs,'PENDING_ACK_UNVERIFIED');
  check(exactFields(artifact,['kind','githubStatus','workflowSha','launcherRunId','sinkRunId','postedAtMs','acknowledgedAtMs',
    'githubResponseSha256','githubResponseBase64'])&&artifact.kind==='owner-runner-github-post-receipt-v1'&&artifact.githubStatus===200&&
    artifact.workflowSha===review.workflowSha&&artifact.launcherRunId===scope.runId&&positive(artifact.sinkRunId)&&
    typeof artifact.githubResponseBase64==='string'&&artifact.githubResponseBase64.length<=Math.ceil(4096/3)*4&&
    digest(JSON.stringify(artifact))===state.publishedSha256,'UPLOADED_RECEIPT_UNVERIFIED');
  const raw=Buffer.from(artifact.githubResponseBase64,'base64');
  check(raw.toString('base64')===artifact.githubResponseBase64&&digest(raw)===artifact.githubResponseSha256,'UPLOADED_RECEIPT_UNVERIFIED');
  const receipt=validateProviderBytes(raw,scope.runId,scope.sourceRunId);
  check(receipt.runId===artifact.sinkRunId,'UPLOADED_RECEIPT_UNVERIFIED');
  return receipt;
}

function verifyServerAck(ack,receipt,reservation){
  check(exactFields(ack,['status','runId','requestDigest','phase','epoch','dispatchFinalized','productionAuthorized','sender'])&&
    ack.status==='OWNER_467_EXTERNAL_DISPATCH_ACK_RECORDED'&&ack.sender==='protected-runner'&&ack.runId===receipt.runId&&
    ack.requestDigest===reservation.requestDigest&&ack.phase==='1'&&ack.epoch===reservation.epoch&&
    ack.dispatchFinalized===false&&ack.productionAuthorized===false,'SERVER_ACK_UNVERIFIED');
}

/*
 * An immutable workflow entry point must pin the verified workflows and provide
 * the exact restoration ZIP and trusted journal bindings for reserve and ACK.
 * The runner's short-lived GitHub token is only used for the fixed GitHub POST.
 */
export function createOwner467RunnerLauncher({reviewed,readGitHub,requestOidc,reserve,acknowledge,postGitHub,
  now=Date.now,wait=sleep}={}){
  check(positive(reviewed?.runnerWorkflowId)&&positive(reviewed.sinkWorkflowId)&&reviewed.runnerWorkflowId!==reviewed.sinkWorkflowId&&
    [reviewed.workflowSha,reviewed.launcherJobSha].every(sha=>typeof sha==='string'&&sha40.test(sha)&&!/^0+$/.test(sha))&&
    [readGitHub,requestOidc,reserve,acknowledge,postGitHub,now,wait].every(callback=>typeof callback==='function'),
    'CONFIGURATION_UNVERIFIED');
  const review=Object.freeze({workflowSha:reviewed.workflowSha,launcherJobSha:reviewed.launcherJobSha,
    runnerWorkflowId:reviewed.runnerWorkflowId,sinkWorkflowId:reviewed.sinkWorkflowId});
  const read=async path=>{
    try{return await readGitHub(path);}
    catch{throw Error('OWNER_467_RUNNER_LAUNCH_GITHUB_READ_FAILED');}
  };
  const identity=async purpose=>{
    let token;
    try{token=await requestOidc('freight-owner-467-runner-'+purpose);}
    catch{throw Error('OWNER_467_RUNNER_LAUNCH_OIDC_REQUEST_FAILED');}
    check(typeof token==='string'&&token.length<=16000&&jwt.test(token),'OIDC_UNVERIFIED');
    return token;
  };

  let started=false;
  let acknowledged=false;
  async function send({env,event,source}={}){
    const scope=protectedLauncher(review,env,event);
    const {runId,sourceRunId,artifactId}=scope;
    check(exactFields(source,['sourceRunId','artifactId','archiveBytes'])&&source.sourceRunId===sourceRunId&&
      source.artifactId===artifactId&&source.archiveBytes instanceof Uint8Array&&source.archiveBytes.byteLength>0&&
      source.archiveBytes.byteLength<=65536,'RESTORATION_SOURCE_UNVERIFIED');
    check(!started,'ALREADY_INVOKED');
    started=true;
    const providerToken=env.GITHUB_TOKEN;
    const archiveBytes=new Uint8Array(source.archiveBytes);
    const [jobId]=await Promise.all([activeLauncher(read,review,runId),verifyGitHubTarget(read,review)]);
    const reserveOidc=await identity('reserve');

    let issued;
    try{issued=await reserve(Object.freeze({oidcToken:reserveOidc,sourceRunId,artifactId,archiveBytes}));}
    catch{throw Error('OWNER_467_RUNNER_LAUNCH_RESERVATION_UNVERIFIED');}
    const reservation=projectReservation(issued,review,runId,jobId);

    // GitHub records whole seconds. Wait only for the first covered second.
    const delay=reservation.firstDispatchAtMs-now();
    check(Number.isSafeInteger(delay)&&delay<=5000,'SEND_WINDOW_UNVERIFIED');
    if(delay>0)await wait(delay);
    const [currentJobId]=await Promise.all([activeLauncher(read,review,runId),verifyGitHubTarget(read,review)]);
    check(currentJobId===jobId,'GITHUB_JOB_CHANGED');
    const postedAtMs=now();
    check(positive(postedAtMs)&&postedAtMs>=reservation.firstDispatchAtMs&&postedAtMs<reservation.sendExpiresAtMs,
      'SEND_WINDOW_UNVERIFIED');

    let response;
    try{
      response=await postGitHub(api+sinkPath+'/dispatches',{method:'POST',redirect:'error',cache:'no-store',
        signal:AbortSignal.timeout(Math.min(10000,reservation.sendExpiresAtMs-postedAtMs)),headers:{
          Authorization:'Bearer '+providerToken,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28',
          'Content-Type':'application/json'},body:reservation.body});
    }catch{throw Error('OWNER_467_RUNNER_LAUNCH_PROVIDER_OUTCOME_UNVERIFIED');}
    const receipt=await providerReceipt(response,runId,sourceRunId);
    const acknowledgedAtMs=now();
    const published=Object.freeze({kind:'owner-runner-github-post-receipt-v1',githubStatus:200,workflowSha:review.workflowSha,
      launcherRunId:runId,sinkRunId:receipt.runId,postedAtMs,acknowledgedAtMs,githubResponseSha256:digest(receipt.rawBytes),
      githubResponseBase64:Buffer.from(receipt.rawBytes).toString('base64')});
    const pending=Object.freeze({...scope,jobId,workflowSha:review.workflowSha,launcherJobSha:review.launcherJobSha,
      nonce:reservation.nonce,requestDigest:reservation.requestDigest,epoch:reservation.epoch,firstDispatchAtMs:reservation.firstDispatchAtMs,
      sendExpiresAtMs:reservation.sendExpiresAtMs,expiresMs:reservation.expiresMs,reserveOidcSha256:digest(reserveOidc),
      publishedSha256:digest(JSON.stringify(published))});
    return {published,pending};
  }

  async function confirm({env,event,pending,artifact}={}){
    const scope=protectedLauncher(review,env,event);
    check(!acknowledged,'ACK_ALREADY_INVOKED');
    acknowledged=true;
    const receipt=verifyUploadedReceipt(artifact,pending,scope,review);
    const {postedAtMs,acknowledgedAtMs}=artifact;
    check(positive(postedAtMs)&&positive(acknowledgedAtMs)&&postedAtMs>=pending.firstDispatchAtMs&&
      acknowledgedAtMs>=postedAtMs&&acknowledgedAtMs-postedAtMs<=10000&&acknowledgedAtMs<=pending.sendExpiresAtMs,'ACK_WINDOW_UNVERIFIED');
    const [jobId]=await Promise.all([activeLauncher(read,review,scope.runId,true),verifyGitHubTarget(read,review)]);
    check(jobId===pending.jobId,'GITHUB_JOB_CHANGED');
    const ackOidc=await identity('ack');
    check(digest(ackOidc)!==pending.reserveOidcSha256&&now()<pending.expiresMs,'ACK_AUTHORITY_UNVERIFIED');
    let ack;
    try{
      ack=await acknowledge(Object.freeze({oidcToken:ackOidc,nonce:pending.nonce,requestDigest:pending.requestDigest,
        dispatchKey,epoch:pending.epoch,githubStatus:200,postedAtMs,acknowledgedAtMs,githubResponseBytes:receipt.rawBytes}));
    }catch{throw Error('OWNER_467_RUNNER_LAUNCH_SERVER_ACK_OUTCOME_UNVERIFIED');}
    verifyServerAck(ack,receipt,pending);
    return Object.freeze({status:ack.status,launcherRunId:scope.runId,sinkRunId:receipt.runId,requestDigest:pending.requestDigest,
      phase:'1',epoch:pending.epoch,dispatchFinalized:false,productionAuthorized:false});
  }
  return Object.freeze({send,confirm});
}
