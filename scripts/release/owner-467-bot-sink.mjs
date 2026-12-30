import {requireCheck,sha40,web} from './locked-release.mjs';

const workflowPath='.github/workflows/owner-467-bot-sink.yml';
const jobName='verify-owner-467-bot-sink';
const audience='freight-owner-467-bot-sink';
const repoId=1437417858;
const botLogin='github-actions[bot]';
const botId=41898282;
const main='refs/heads/main';
const api='https://api.github.com/repos/'+web;
const issueNumber=467;
const issueId=6864729242;
const issueUrl='https://github.com/'+web+'/issues/'+issueNumber;
const branch='owner-task/17ae1c47-371f-409a-8fea-3b97b21f3a8b';
const positive=value=>Number.isSafeInteger(value)&&value>0;
const decimal=/^[1-9][0-9]{0,15}$/;
const noncePattern=/^[A-Za-z0-9_-]{22,128}$/;
const jwt=/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const isBot=value=>value?.login===botLogin&&value.id===botId;
const sameRepository=value=>value?.id===repoId&&value.full_name===web;
const check=(value,code)=>requireCheck(value,'OWNER_467_BOT_SINK_'+code);
const exactFields=(value,names)=>value&&Object.keys(value).length===names.length&&names.every(name=>Object.hasOwn(value,name));

function protectedContext(reviewed,env,event){
  const inputs=event?.inputs;
  const launcherRunId=Number(inputs?.source_launcher_run_id);
  const sinkRunId=Number(env?.GITHUB_RUN_ID);
  const head=reviewed.workflowSha;
  check(env?.GITHUB_ACTIONS==='true'&&env.GITHUB_REPOSITORY===web&&env.GITHUB_REPOSITORY_ID===String(repoId)&&
    env.GITHUB_REF===main&&env.GITHUB_REF_PROTECTED==='true'&&env.GITHUB_SHA===head&&env.GITHUB_WORKFLOW_SHA===head&&
    env.GITHUB_WORKFLOW_REF===web+'/'+workflowPath+'@'+main&&env.GITHUB_JOB===jobName&&
    env.GITHUB_EVENT_NAME==='workflow_dispatch'&&env.GITHUB_RUN_ATTEMPT==='1'&&env.RUNNER_ENVIRONMENT==='github-hosted'&&
    env.GITHUB_ACTOR===botLogin&&env.GITHUB_ACTOR_ID===String(botId)&&env.GITHUB_TRIGGERING_ACTOR===botLogin&&
    ['main',main].includes(event?.ref)&&decimal.test(env.GITHUB_RUN_ID)&&positive(sinkRunId)&&
    exactFields(inputs,['nonce','source_launcher_run_id'])&&typeof inputs.nonce==='string'&&noncePattern.test(inputs.nonce)&&
    typeof inputs.source_launcher_run_id==='string'&&decimal.test(inputs.source_launcher_run_id)&&
    positive(launcherRunId)&&launcherRunId!==sinkRunId,'CONTEXT_UNVERIFIED');
  return {head,sinkRunId,launcherRunId,nonce:inputs.nonce};
}

async function activeJob(read,reviewed,scope){
  const path='/actions/runs/'+scope.sinkRunId;
  const [run,inventory]=await Promise.all([read(path),read(path+'/attempts/1/jobs?per_page=100')]);
  check(run?.id===scope.sinkRunId&&run.workflow_id===reviewed.workflowId&&run.path===workflowPath&&
    run.head_sha===scope.head&&run.head_branch==='main'&&run.event==='workflow_dispatch'&&run.run_attempt===1&&
    run.display_title==='Owner 467 bot handoff / '+scope.launcherRunId+' / '+scope.sinkRunId&&
    sameRepository(run.repository)&&sameRepository(run.head_repository)&&isBot(run.actor)&&isBot(run.triggering_actor)&&
    run.status==='in_progress'&&run.conclusion===null,'GITHUB_RUN_UNVERIFIED');
  const jobs=inventory?.jobs;
  const job=jobs?.[0];
  check(Array.isArray(jobs)&&inventory.total_count===1&&jobs.length===1&&job?.name===jobName&&positive(job.id)&&
    job.run_id===scope.sinkRunId&&job.run_attempt===1&&job.head_sha===scope.head&&job.status==='in_progress'&&
    job.conclusion===null,'GITHUB_JOB_UNVERIFIED');
  return job.id;
}

function verifyEligibility(eligibility,scope){
  check(exactFields(eligibility,['status','sinkRunId','launcherRunId','nonce','workflowSha','requestDigest','branch',
    'phase','epoch','productionAuthorized'])&&eligibility.status==='OWNER_467_BOT_HANDOFF_ELIGIBLE'&&
    eligibility.sinkRunId===scope.sinkRunId&&eligibility.launcherRunId===scope.launcherRunId&&eligibility.nonce===scope.nonce&&
    eligibility.workflowSha===scope.head&&eligibility.branch===branch&&typeof eligibility.requestDigest==='string'&&
    /^[a-f0-9]{64}$/.test(eligibility.requestDigest)&&eligibility.phase==='1'&&typeof eligibility.epoch==='string'&&
    decimal.test(eligibility.epoch)&&eligibility.productionAuthorized===false,'ELIGIBILITY_UNVERIFIED');
  return {requestDigest:eligibility.requestDigest,phase:eligibility.phase,epoch:eligibility.epoch};
}

/*
 * No CLI, workflow or configured endpoint. A future protected entry point must
 * pin the review from trusted source, expose only GitHub GETs to readGitHub,
 * and source requestOidc from GitHub's issuer for the requested audience.
 * The launcher must finish its protected ACK before requesting that OIDC token.
 * readEligibility must verify the OIDC signature, job claims and the server's
 * durable ACK for this exact sink run before it returns an eligible receipt.
 */
export function createOwner467BotSinkVerifier({reviewed,readGitHub,requestOidc,readEligibility,waitForLauncherAcknowledgement}={}){
  check(positive(reviewed?.workflowId)&&typeof reviewed.workflowSha==='string'&&sha40.test(reviewed.workflowSha)&&
    typeof readGitHub==='function'&&typeof requestOidc==='function'&&typeof readEligibility==='function'&&
    typeof waitForLauncherAcknowledgement==='function','CONFIGURATION_UNVERIFIED');
  const review=Object.freeze({workflowId:reviewed.workflowId,workflowSha:reviewed.workflowSha});
  const read=async path=>{
    try{return await readGitHub(path);}
    catch{throw Error('OWNER_467_BOT_SINK_GITHUB_READ_FAILED');}
  };

  return async function verify({env,event}={}){
    const scope=protectedContext(review,env,event);
    const jobId=await activeJob(read,review,scope);
    await waitForLauncherAcknowledgement();
    check(await activeJob(read,review,scope)===jobId,'GITHUB_JOB_CHANGED');
    let oidcToken;
    try{oidcToken=await requestOidc(audience);}
    catch{throw Error('OWNER_467_BOT_SINK_OIDC_REQUEST_FAILED');}
    check(typeof oidcToken==='string'&&oidcToken.length<=16000&&jwt.test(oidcToken),'OIDC_TOKEN_UNVERIFIED');

    let eligible;
    try{
      eligible=await readEligibility(Object.freeze({oidcToken,nonce:scope.nonce,launcherRunId:scope.launcherRunId,
        sinkRunId:scope.sinkRunId}));
    }catch{
      throw Error('OWNER_467_BOT_SINK_ELIGIBILITY_READ_FAILED');
    }
    const acknowledgement=verifyEligibility(eligible,scope);

    const [protectedMain,issue,ref]=await Promise.all([
      read('/branches/main'),read('/issues/'+issueNumber),read('/git/ref/heads/'+branch)
    ]);
    check(protectedMain?.name==='main'&&protectedMain.protected===true&&protectedMain.commit?.sha===scope.head&&
      issue?.id===issueId&&issue.number===issueNumber&&issue.state==='open'&&!issue.pull_request&&
      issue.user?.id===349383214&&issue.user.login==='hakaru4i-afk'&&issue.html_url===issueUrl&&issue.repository_url===api&&
      ref?.ref==='refs/heads/'+branch&&ref.object?.type==='commit'&&ref.object.sha===scope.head,'NATIVE_BRANCH_UNVERIFIED');
    check(await activeJob(read,review,scope)===jobId,'GITHUB_JOB_CHANGED');

    return Object.freeze({status:'OWNER_467_BOT_HANDOFF_READBACK_VERIFIED',issueId,issueNumber,branch,workflowSha:scope.head,
      launcherRunId:scope.launcherRunId,sinkRunId:scope.sinkRunId,jobId,...acknowledgement,
      githubWrites:0,crmWrites:0,dispatchFinalized:false,productionAuthorized:false});
  };
}
