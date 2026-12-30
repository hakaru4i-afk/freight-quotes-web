import assert from 'node:assert/strict';
import test from 'node:test';
import {createOwner467BotSinkVerifier} from './owner-467-bot-sink.mjs';

const repository={id:1437417858,full_name:'hakaru4i-afk/freight-quotes-web'};
const bot={id:41898282,login:'github-actions[bot]'};
const owner={id:349383214,login:'hakaru4i-afk'};
const path='.github/workflows/owner-467-bot-sink.yml';
const jobName='verify-owner-467-bot-sink';
const nonce='0b255cac-8a46-48f4-83fa-22654d4aa692';
const oidcToken='synthetic.signed.jwt';
const reviewed={workflowSha:'a'.repeat(40),workflowId:471001};
const sinkRunId=50000021;
const launcherRunId=50000010;
const jobId=61000031;
const branch='owner-task/17ae1c47-371f-409a-8fea-3b97b21f3a8b';
const requestDigest='c'.repeat(64);
const env={GITHUB_ACTIONS:'true',GITHUB_REPOSITORY:repository.full_name,GITHUB_REPOSITORY_ID:String(repository.id),
  GITHUB_REF:'refs/heads/main',GITHUB_REF_PROTECTED:'true',GITHUB_SHA:reviewed.workflowSha,
  GITHUB_WORKFLOW_SHA:reviewed.workflowSha,GITHUB_WORKFLOW_REF:repository.full_name+'/'+path+'@refs/heads/main',
  GITHUB_JOB:jobName,GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_RUN_ATTEMPT:'1',RUNNER_ENVIRONMENT:'github-hosted',
  GITHUB_ACTOR:bot.login,GITHUB_ACTOR_ID:String(bot.id),GITHUB_TRIGGERING_ACTOR:bot.login,GITHUB_RUN_ID:String(sinkRunId)};
const event={ref:'refs/heads/main',inputs:{nonce,source_launcher_run_id:String(launcherRunId)}};
const run={id:sinkRunId,workflow_id:reviewed.workflowId,path,head_sha:reviewed.workflowSha,head_branch:'main',event:'workflow_dispatch',
  run_attempt:1,display_title:'Owner 467 bot handoff / '+launcherRunId+' / '+sinkRunId,repository,head_repository:repository,
  actor:bot,triggering_actor:bot,status:'in_progress',conclusion:null};
const job={id:jobId,name:jobName,run_id:sinkRunId,run_attempt:1,head_sha:reviewed.workflowSha,status:'in_progress',conclusion:null};
const eligible={status:'OWNER_467_BOT_HANDOFF_ELIGIBLE',sinkRunId,launcherRunId,nonce,workflowSha:reviewed.workflowSha,
  requestDigest,branch,phase:'1',epoch:'2',productionAuthorized:false};
const runPath='/actions/runs/'+sinkRunId;
const jobsPath=runPath+'/attempts/1/jobs?per_page=100';
const acknowledgedLauncher=[runPath,jobsPath,'launcher-ack',runPath,jobsPath];

function fixture({runPatch={},jobPatch={},secondJobPatch={},thirdJobPatch={},extraJob=false,eligibilityPatch={},issuePatch={},refPatch={},
  mainPatch={},token=oidcToken,eligibilityFailure=false,oidcFailure=false,launcherFailure=false}={}){
  const calls=[];
  let jobsReads=0;
  const verify=createOwner467BotSinkVerifier({reviewed,
    async readGitHub(route){
      calls.push(route);
      if(route===runPath)return {...run,...runPatch};
      if(route===jobsPath){
        jobsReads++;
        const entries=[{...job,...jobPatch,...(jobsReads===2&&secondJobPatch),...(jobsReads===3&&thirdJobPatch)}];
        if(extraJob)entries.push({...job,id:jobId+1});
        return {total_count:entries.length,jobs:entries};
      }
      assert.ok(calls.includes('eligibility'),'do not read any Owner issue or branch before the ACK boundary');
      if(route==='/branches/main')return {name:'main',protected:true,commit:{sha:reviewed.workflowSha},...mainPatch};
      if(route==='/issues/467')return {id:6864729242,number:467,state:'open',user:owner,
        html_url:'https://github.com/'+repository.full_name+'/issues/467',repository_url:'https://api.github.com/repos/'+repository.full_name,
        ...issuePatch};
      if(route==='/git/ref/heads/'+branch)return {ref:'refs/heads/'+branch,object:{type:'commit',sha:reviewed.workflowSha},...refPatch};
      assert.fail('unexpected GitHub path');
    },
    async waitForLauncherAcknowledgement(){
      calls.push('launcher-ack');
      if(launcherFailure)throw Error('OWNER_467_RUNNER_ENTRY_LAUNCHER_ACK_TIMEOUT');
    },
    async requestOidc(audience){
      calls.push('oidc');
      assert.equal(audience,'freight-owner-467-bot-sink');
      if(oidcFailure)throw Error(oidcToken);
      return token;
    },
    async readEligibility(request){
      calls.push('eligibility');
      assert.deepEqual(request,{oidcToken,nonce,launcherRunId,sinkRunId});
      if(eligibilityFailure)throw Error(oidcToken+' '+nonce);
      return {...eligible,...eligibilityPatch};
    },
  });
  return {calls,verify:(patch={})=>verify({env,event,...patch})};
}

test('real bot role and native jobs precede one signed eligibility request and read-only handoff evidence',async()=>{
  const f=fixture();
  const proof=await f.verify();
  assert.deepEqual(f.calls,[...acknowledgedLauncher,'oidc','eligibility','/branches/main','/issues/467','/git/ref/heads/'+branch,runPath,jobsPath]);
  assert.deepEqual(proof,{status:'OWNER_467_BOT_HANDOFF_READBACK_VERIFIED',issueId:6864729242,issueNumber:467,branch,
    workflowSha:reviewed.workflowSha,launcherRunId,sinkRunId,jobId,requestDigest,phase:'1',epoch:'2',
    githubWrites:0,crmWrites:0,dispatchFinalized:false,productionAuthorized:false});
  assert.doesNotMatch(JSON.stringify(proof),/synthetic\.signed\.jwt|0b255cac/);
});

test('rejects other actors, scopes, attempts, lanes and nonopaque or extra inputs before asking GitHub or OIDC',async()=>{
  for(const patch of [
    {env:{...env,GITHUB_ACTOR:owner.login,GITHUB_ACTOR_ID:String(owner.id),GITHUB_TRIGGERING_ACTOR:owner.login}},
    {env:{...env,GITHUB_TRIGGERING_ACTOR:owner.login}},{env:{...env,GITHUB_ACTOR_ID:'1'}},
    {env:{...env,GITHUB_REPOSITORY_ID:'1'}},{env:{...env,GITHUB_REF_PROTECTED:'false'}},
    {env:{...env,GITHUB_WORKFLOW_SHA:'b'.repeat(40)}},{env:{...env,GITHUB_SHA:'b'.repeat(40)}},
    {env:{...env,GITHUB_EVENT_NAME:'pull_request'}},{env:{...env,GITHUB_WORKFLOW_REF:repository.full_name+'/'+path+'@refs/heads/probe'}},
    {env:{...env,GITHUB_RUN_ATTEMPT:'2'}},{env:{...env,RUNNER_ENVIRONMENT:'self-hosted'}},
    {event:{...event,inputs:{...event.inputs,task_title:'untrusted detail'}}},
    {event:{...event,inputs:{...event.inputs,source_launcher_run_id:'0'+launcherRunId}}},
    {event:{...event,inputs:{...event.inputs,source_launcher_run_id:String(sinkRunId)}}},
    {event:{...event,inputs:{...event.inputs,nonce:'short'}}},
  ]){
    const f=fixture();
    await assert.rejects(f.verify(patch),/CONTEXT_UNVERIFIED/);
    assert.deepEqual(f.calls,[]);
  }
});

test('cannot mint a token for a different native workflow, source tree, actor or second job',async()=>{
  for(const [patch,error] of [[{runPatch:{workflow_id:99}},/GITHUB_RUN_UNVERIFIED/],
    [{runPatch:{display_title:'Owner 467 bot handoff / 1 / '+sinkRunId}},/GITHUB_RUN_UNVERIFIED/],
    [{runPatch:{head_repository:{...repository,id:99}}},/GITHUB_RUN_UNVERIFIED/],
    [{runPatch:{triggering_actor:owner}},/GITHUB_RUN_UNVERIFIED/],
    [{jobPatch:{head_sha:'b'.repeat(40)}},/GITHUB_JOB_UNVERIFIED/],
    [{jobPatch:{run_id:launcherRunId}},/GITHUB_JOB_UNVERIFIED/],[{extraJob:true},/GITHUB_JOB_UNVERIFIED/]]){
    const f=fixture(patch);
    await assert.rejects(f.verify(),error);
    assert.deepEqual(f.calls,[runPath,jobsPath]);
  }
});

test('a failed launcher wait or a changed sink job cannot request an eligibility token',async()=>{
  const failed=fixture({launcherFailure:true});
  await assert.rejects(failed.verify(),/LAUNCHER_ACK_TIMEOUT/);
  assert.deepEqual(failed.calls,[runPath,jobsPath,'launcher-ack']);
  const changed=fixture({secondJobPatch:{id:jobId+1}});
  await assert.rejects(changed.verify(),/GITHUB_JOB_CHANGED/);
  assert.deepEqual(changed.calls,acknowledgedLauncher);
});

test('an opaque nonce never substitutes for the eligibility ACK bound to this launcher and exact sink run',async()=>{
  for(const eligibilityPatch of [
    {status:'PENDING_ACK'},{sinkRunId:sinkRunId+1},{launcherRunId:launcherRunId+1},{nonce:'a'.repeat(32)},
    {workflowSha:'b'.repeat(40)},{branch:'owner-task/00000000-0000-4000-8000-000000000000'},
    {requestDigest:'not-a-digest'},{phase:'0'},{epoch:'0'},{epoch:2},{productionAuthorized:true},{debug:oidcToken}
  ]){
    const f=fixture({eligibilityPatch});
    await assert.rejects(f.verify(),/ELIGIBILITY_UNVERIFIED/);
    assert.deepEqual(f.calls,[...acknowledgedLauncher,'oidc','eligibility']);
  }
});

test('authority failures never disclose the bearer or nonce and never read a branch',async()=>{
  for(const [opts,error,expected] of [
    [{oidcFailure:true},/OIDC_REQUEST_FAILED/,[...acknowledgedLauncher,'oidc']],
    [{token:'not-signed'},/OIDC_TOKEN_UNVERIFIED/,[...acknowledgedLauncher,'oidc']],
    [{eligibilityFailure:true},/ELIGIBILITY_READ_FAILED/,[...acknowledgedLauncher,'oidc','eligibility']]
  ]){
    const f=fixture(opts);
    await assert.rejects(f.verify(),err=>{
      assert.match(err.message,error);
      assert.doesNotMatch(err.message,/synthetic\.signed\.jwt|0b255cac/);
      return true;
    });
    assert.deepEqual(f.calls,expected);
  }
});

test('the reviewed main, open Owner issue, canonical branch and still-current native job are required for readback',async()=>{
  for(const opts of [
    {mainPatch:{protected:false}},{mainPatch:{commit:{sha:'b'.repeat(40)}}},{issuePatch:{state:'closed'}},
    {issuePatch:{user:bot}},{refPatch:{ref:'refs/heads/other'}},{refPatch:{object:{type:'commit',sha:'b'.repeat(40)}}}
  ]){
    const f=fixture(opts);
    await assert.rejects(f.verify(),/NATIVE_BRANCH_UNVERIFIED/);
    assert.equal(f.calls.filter(x=>x==='eligibility').length,1);
  }
  const f=fixture({thirdJobPatch:{id:jobId+1}});
  await assert.rejects(f.verify(),/GITHUB_JOB_CHANGED/);
  assert.equal(f.calls.filter(x=>x==='eligibility').length,1);
});
