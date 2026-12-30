import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {createOwner467RunnerLauncher} from './owner-467-runner-launcher.mjs';

const repository={id:1437417858,full_name:'hakaru4i-afk/freight-quotes-web'};
const owner={id:349383214,login:'hakaru4i-afk'};
const repoApi='https://api.github.com/repos/'+repository.full_name;
const runnerPath='.github/workflows/owner-467-runner-dispatch.yml';
const sinkPath='.github/workflows/owner-467-bot-sink.yml';
const reviewed={runnerWorkflowId:40101,sinkWorkflowId:40102,workflowSha:'a'.repeat(40),launcherJobSha:'b'.repeat(40)};
const runId=501001,jobId=601001,sourceRunId=501000,artifactId=701001,sinkRunId=501002;
const nonce='0b255cac-8a46-48f4-83fa-22654d4aa692';
const dispatchKey='17ae1c47-371f-409a-8fea-3b97b21f3a8b';
const requestDigest='c'.repeat(64);
const reserveToken='synthetic.reserve.jwt',ackToken='synthetic.ack.jwt',githubToken='provider-only.opaque_fixture';
const reservedMs=1798532700101,firstDispatchAtMs=1798532701000,sendExpiresAtMs=reservedMs+90000;
const dispatchBody={ref:'main',inputs:{nonce,source_launcher_run_id:String(runId)}};
const dispatchDigest=createHash('sha256').update(JSON.stringify({inputs:dispatchBody.inputs,ref:'main'})).digest('hex');
const reservation={project:'ibclzdkxiozbzmniiygv',schema:'freight_qa_rc20261110',kind:'dispatch',workflowSha:reviewed.workflowSha,
  nonce,requestDigest,generation:{phase:'1',epoch:'2'},reservedMs,firstDispatchAtMs,expiresMs:reservedMs+240000,
  sender:'protected-runner',launcher:{runId,jobId,workflowSha:reviewed.workflowSha,jobWorkflowSha:reviewed.launcherJobSha},
  sendExpiresAtMs,dispatchDigest,dispatchKey,dispatchBody};
const providerReceipt={workflow_run_id:sinkRunId,run_url:repoApi+'/actions/runs/'+sinkRunId,
  html_url:'https://github.com/'+repository.full_name+'/actions/runs/'+sinkRunId};
const ack={status:'OWNER_467_EXTERNAL_DISPATCH_ACK_RECORDED',runId:sinkRunId,requestDigest,phase:'1',epoch:'2',
  dispatchFinalized:false,productionAuthorized:false,sender:'protected-runner'};
const source={sourceRunId,artifactId,archiveBytes:Uint8Array.of(80,75,3,4)};
const event={ref:'main',inputs:{source_run_id:String(sourceRunId),artifact_id:String(artifactId),confirmation:'DISPATCH OWNER 467 IN QA'}};
const env={GITHUB_ACTIONS:'true',GITHUB_REPOSITORY:repository.full_name,GITHUB_REPOSITORY_ID:String(repository.id),
  GITHUB_WORKFLOW_REF:repository.full_name+'/'+runnerPath+'@refs/heads/main',GITHUB_WORKFLOW_SHA:reviewed.workflowSha,
  GITHUB_SHA:reviewed.workflowSha,GITHUB_JOB:'authorize-launch',GITHUB_REF:'refs/heads/main',GITHUB_REF_PROTECTED:'true',
  GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_ACTOR:owner.login,GITHUB_ACTOR_ID:String(owner.id),GITHUB_TRIGGERING_ACTOR:owner.login,
  RUNNER_ENVIRONMENT:'github-hosted',GITHUB_RUN_ATTEMPT:'1',GITHUB_RUN_ID:String(runId),GITHUB_TOKEN:githubToken};
const run={id:runId,workflow_id:reviewed.runnerWorkflowId,path:runnerPath,head_sha:reviewed.workflowSha,head_branch:'main',
  event:'workflow_dispatch',run_attempt:1,repository,head_repository:repository,actor:owner,triggering_actor:owner,status:'in_progress',
  conclusion:null,display_title:'Owner 467 runner dispatch / '+runId};
const job={id:jobId,name:'launch-owner-467 / authorize-launch',run_id:runId,run_attempt:1,head_sha:reviewed.workflowSha,
  status:'in_progress',conclusion:null};
const runRoute='/actions/runs/'+runId,jobsRoute=runRoute+'/attempts/1/jobs?per_page=100';
const sinkRoute='/actions/workflows/owner-467-bot-sink.yml';
const providerBytes=Buffer.from(JSON.stringify(providerReceipt,null,2)+'\n');

function fixture({reservationPatch={},runPatch={},jobPatch={},sinkPatch={},mainDrift=false,jobDrift=false,initialTime=reservedMs+50,
  providerPatch={},providerVariant,ackPatch={},ackFailure=false,identicalOidc=false,reserveFailure=false,uploadCompleted=true,
  mainDriftAfterUpload=false}={}){
  let time=initialTime,refReads=0,jobReads=0,uploaded=false;
  const calls=[];
  const launch=createOwner467RunnerLauncher({reviewed,now:()=>time,
    async wait(milliseconds){calls.push('wait:'+milliseconds);time+=milliseconds;},
    async readGitHub(route){
      calls.push(route);
      if(route===runRoute)return {...run,...runPatch};
      if(route===jobsRoute){
        const entry={...job,...jobPatch,...(++jobReads===2&&jobDrift?{id:jobId+1}:{})};
        if(uploaded)entry.steps=[{name:'Run actions/upload-artifact@b7c566a772e6b6bfb58ed0dc250532a479d7789f',
          status:'completed',conclusion:'success'}];
        return {total_count:1,jobs:[entry]};
      }
      if(route==='/branches/main')return {name:'main',protected:true,
        commit:{sha:(++refReads===2&&mainDrift)||(uploaded&&mainDriftAfterUpload)?'d'.repeat(40):reviewed.workflowSha}};
      if(route===sinkRoute)return {id:reviewed.sinkWorkflowId,path:sinkPath,state:'active',...sinkPatch};
      assert.fail('unexpected route');
    },
    async requestOidc(aud){
      calls.push(aud);
      if(aud==='freight-owner-467-runner-reserve')return reserveToken;
      assert.equal(aud,'freight-owner-467-runner-ack');
      return identicalOidc?reserveToken:ackToken;
    },
    async reserve(request){
      calls.push('reserve');
      assert.deepEqual(request,{...source,oidcToken:reserveToken});
      assert.notEqual(request.archiveBytes,source.archiveBytes);
      if(reserveFailure)throw Error(githubToken);
      return {...reservation,...reservationPatch};
    },
    async postGitHub(url,options){
      calls.push('post');
      assert.equal(url,repoApi+sinkRoute+'/dispatches');
      assert.equal(options.method,'POST');
      assert.equal(options.redirect,'error');
      assert.equal(options.cache,'no-store');
      assert.ok(options.signal instanceof AbortSignal);
      assert.deepEqual(options.headers,{Authorization:'Bearer '+githubToken,Accept:'application/vnd.github+json',
        'X-GitHub-Api-Version':'2022-11-28','Content-Type':'application/json'});
      assert.deepEqual(JSON.parse(options.body),{...dispatchBody,return_run_details:true});
      time+=providerVariant==='late'?10001:50;
      if(providerVariant==='transport')throw Error(githubToken);
      if(providerVariant==='redirect')return new Response(null,{status:302,headers:{location:'https://safe.example/path'}});
      if(providerVariant==='empty')return new Response(null,{status:204});
      if(providerVariant==='json')return new Response(githubToken);
      if(providerVariant==='utf8')return new Response(Uint8Array.of(255));
      if(providerVariant==='oversized')return new Response('x'.repeat(4097));
      if(providerVariant==='duplicate')return new Response('{"run_url":"'+githubToken+'",'+JSON.stringify(providerReceipt).slice(1));
      return new Response(JSON.stringify({...providerReceipt,...providerPatch},null,2)+'\n');
    },
    async acknowledge(evidence){
      calls.push('ack');
      assert.deepEqual(evidence,{
        oidcToken:ackToken,nonce,requestDigest,dispatchKey,epoch:'2',githubStatus:200,postedAtMs:firstDispatchAtMs,
        acknowledgedAtMs:firstDispatchAtMs+50,githubResponseBytes:new Uint8Array(providerBytes)
      });
      if(ackFailure)throw Error(ackToken+' '+githubToken);
      return {...ack,...ackPatch};
    },
  });
  const send=(patch={})=>launch.send({env,event,source,...patch});
  const confirm=(pending,artifact)=>{
    uploaded=uploadCompleted;
    return launch.confirm({env,event,pending,artifact});
  };
  return {calls,send,confirm,async launch(patch){
    const {pending,published}=await send(patch);
    return confirm(pending,published);
  }};
}

test('sends the exact reserved opaque input once with only the local Actions token, then uses a separate OIDC for the raw ACK',async()=>{
  const f=fixture();
  assert.deepEqual(await f.launch(),{status:ack.status,launcherRunId:runId,sinkRunId,requestDigest,phase:'1',epoch:'2',
    dispatchFinalized:false,productionAuthorized:false});
  assert.deepEqual(f.calls,[runRoute,jobsRoute,'/branches/main',sinkRoute,'freight-owner-467-runner-reserve','reserve','wait:849',
    runRoute,jobsRoute,'/branches/main',sinkRoute,'post',runRoute,jobsRoute,'/branches/main',sinkRoute,'freight-owner-467-runner-ack','ack']);
  await assert.rejects(f.launch(),/ALREADY_INVOKED/);
  assert.equal(f.calls.filter(call=>call==='post').length,1);
  assert.equal(f.calls.filter(call=>call==='ack').length,1);
});

test('preserves actual bytes before any ACK and rejects an unverified upload or changed receipt',async()=>{
  for(const [options,modify,error] of [
    [{uploadCompleted:false},value=>value,/UPLOAD_UNVERIFIED/],
    [{mainDriftAfterUpload:true},value=>value,/GITHUB_MAIN_CHANGED/],
    [{},value=>({...value,githubResponseBase64:Buffer.from(JSON.stringify(providerReceipt)).toString('base64')}),/UPLOADED_RECEIPT_UNVERIFIED/],
    [{},value=>({...value,workflowSha:'d'.repeat(40)}),/UPLOADED_RECEIPT_UNVERIFIED/]
  ]){
    const f=fixture(options);
    const {published,pending}=await f.send();
    assert.deepEqual(Buffer.from(published.githubResponseBase64,'base64'),providerBytes);
    assert.equal(published.githubResponseSha256,createHash('sha256').update(providerBytes).digest('hex'));
    for(const secret of [nonce,requestDigest,reserveToken,ackToken,githubToken]){
      assert.equal(JSON.stringify(published).includes(secret),false);
    }
    assert.ok(!f.calls.includes('freight-owner-467-runner-ack'));
    await assert.rejects(f.confirm(pending,modify(published)),error);
    await assert.rejects(f.confirm(pending,published),/ACK_ALREADY_INVOKED/);
    assert.equal(f.calls.filter(call=>call==='post').length,1);
    assert.ok(!f.calls.includes('ack'));
  }
});

test('only the first exact protected Owner launcher with affirmative inputs may ask for a reservation',async()=>{
  for(const patch of [
    {env:{...env,GITHUB_ACTOR:'github-actions[bot]',GITHUB_ACTOR_ID:'41898282'}},{env:{...env,GITHUB_RUN_ATTEMPT:'2'}},
    {env:{...env,GITHUB_WORKFLOW_SHA:'d'.repeat(40)}},{env:{...env,GITHUB_REF_PROTECTED:'false'}},
    {env:{...env,GITHUB_TOKEN:''}},{env:{...env,GITHUB_TOKEN:githubToken+'\n'}},
    {event:{...event,inputs:{...event.inputs,confirmation:'CANCEL'}}},
    {event:{...event,inputs:{...event.inputs,dispatch_key:dispatchKey}}},
    {event:{...event,inputs:{...event.inputs,source_run_id:String(sinkRunId)}}},
    {source:{...source,archiveBytes:new Uint8Array(65537)}}
  ]){
    const f=fixture();
    await assert.rejects(f.launch(patch),/CONTEXT_UNVERIFIED|RESTORATION_SOURCE_UNVERIFIED/);
    assert.deepEqual(f.calls,[]);
  }
  for(const [opts,error] of [[{runPatch:{workflow_id:0}},/GITHUB_RUN_UNVERIFIED/],
    [{jobPatch:{head_sha:'d'.repeat(40)}},/GITHUB_JOBS_UNVERIFIED/],
    [{sinkPatch:{id:reviewed.runnerWorkflowId}},/GITHUB_SINK_UNVERIFIED/]]){
    const f=fixture(opts);
    await assert.rejects(f.launch(),error);
    assert.ok(!f.calls.includes('reserve'));
    assert.ok(!f.calls.includes('post'));
  }
});

test('rejects changed reservation, body, clock and source before using actions:write',async()=>{
  for(const [opts,error] of [
    [{reservationPatch:{project:'production'}},/RESERVATION_UNVERIFIED/],
    [{reservationPatch:{schema:'freight'}},/RESERVATION_UNVERIFIED/],
    [{reservationPatch:{launcher:{...reservation.launcher,jobWorkflowSha:'d'.repeat(40)}}},/RESERVATION_UNVERIFIED/],
    [{reservationPatch:{firstDispatchAtMs:reservedMs}},/RESERVATION_UNVERIFIED/],
    [{reservationPatch:{requestDigest:'invalid'}},/RESERVATION_UNVERIFIED/],
    [{reservationPatch:{requestDigest:dispatchDigest}},/DISPATCH_DIGEST_UNVERIFIED/],
    [{reservationPatch:{dispatchDigest:'d'.repeat(64)}},/DISPATCH_DIGEST_UNVERIFIED/],
    [{reservationPatch:{dispatchBody:{...dispatchBody,ref:'other'}}},/DISPATCH_BODY_UNVERIFIED/],
    [{reservationPatch:{dispatchBody:{...dispatchBody,inputs:{...dispatchBody.inputs,source_launcher_run_id:'1'}}}},/DISPATCH_BODY_UNVERIFIED/],
    [{reservationPatch:{dispatchBody:{...dispatchBody,inputs:{...dispatchBody.inputs,override:'other'}}}},/DISPATCH_BODY_UNVERIFIED/],
    [{reserveFailure:true},/RESERVATION_UNVERIFIED/],[{mainDrift:true},/GITHUB_MAIN_CHANGED/],[{jobDrift:true},/GITHUB_JOB_CHANGED/],
    [{initialTime:sendExpiresAtMs},/SEND_WINDOW_UNVERIFIED/]
  ]){
    const f=fixture(opts);
    await assert.rejects(f.launch(),error);
    assert.equal(f.calls.filter(call=>call==='reserve').length,1);
    assert.ok(!f.calls.includes('post'));
  }
});

test('a missing or ambiguous GitHub response never produces a server ACK or a second POST',async()=>{
  for(const [opts,error] of [
    [{providerVariant:'transport'},/PROVIDER_OUTCOME_UNVERIFIED/],[{providerVariant:'redirect'},/PROVIDER_OUTCOME_UNVERIFIED/],
    [{providerVariant:'empty'},/PROVIDER_OUTCOME_UNVERIFIED/],[{providerVariant:'oversized'},/PROVIDER_RESPONSE_LIMIT/],
    [{providerVariant:'json'},/PROVIDER_RESPONSE_JSON/],[{providerVariant:'utf8'},/PROVIDER_RESPONSE_JSON/],
    [{providerVariant:'duplicate'},/PROVIDER_RESPONSE_UNVERIFIED/],
    [{providerPatch:{workflow_run_id:sourceRunId}},/PROVIDER_RESPONSE_UNVERIFIED/],
    [{providerPatch:{run_url:repoApi+'/actions/runs/'+runId}},/PROVIDER_RESPONSE_UNVERIFIED/],
    [{providerPatch:{html_url:'https://github.com/other/repo/actions/runs/'+sinkRunId}},/PROVIDER_RESPONSE_UNVERIFIED/],
    [{providerVariant:'late'},/ACK_WINDOW_UNVERIFIED/]
  ]){
    const f=fixture(opts);
    await assert.rejects(f.launch(),err=>{
      assert.match(err.message,error);
      assert.doesNotMatch(err.message,/synthetic_provider_only/);
      return true;
    });
    await assert.rejects(f.launch(),/ALREADY_INVOKED/);
    assert.equal(f.calls.filter(call=>call==='post').length,1);
    assert.ok(!f.calls.includes('ack'));
  }
});

test('an ambiguous ACK, wrong receipt or reused OIDC neither grants completion nor retries',async()=>{
  for(const [opts,error,ackCalls] of [
    [{ackFailure:true},/SERVER_ACK_OUTCOME_UNVERIFIED/,1],[{ackPatch:{runId:sourceRunId}},/SERVER_ACK_UNVERIFIED/,1],
    [{ackPatch:{dispatchFinalized:true}},/SERVER_ACK_UNVERIFIED/,1],[{ackPatch:{sender:'other'}},/SERVER_ACK_UNVERIFIED/,1],
    [{identicalOidc:true},/ACK_AUTHORITY_UNVERIFIED/,0]
  ]){
    const f=fixture(opts);
    await assert.rejects(f.launch(),err=>{
      assert.match(err.message,error);
      assert.doesNotMatch(err.message,/synthetic\.ack\.jwt|synthetic_provider_only/);
      return true;
    });
    await assert.rejects(f.launch(),/ALREADY_INVOKED/);
    assert.equal(f.calls.filter(call=>call==='post').length,1);
    assert.equal(f.calls.filter(call=>call==='ack').length,ackCalls);
  }
});
