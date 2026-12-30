import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync,readFileSync,readdirSync,rmSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {crc32} from 'node:zlib';
import test,{after} from 'node:test';
import {runOwner467RunnerEntrypoint} from './owner-467-runner-entrypoint.mjs';
import {createOwner467RunnerGitHub} from './owner-467-runner-github.mjs';
import {owner467RunnerDispatchArtifact,owner467RunnerDispatchMember} from './owner-467-runner-launcher.mjs';

const repo={id:1437417858,full_name:'hakaru4i-afk/freight-quotes-web'};
const owner={id:349383214,login:'hakaru4i-afk',type:'User'};
const bot={id:41898282,login:'github-actions[bot]',type:'Bot'};
const root='https://api.github.com/repos/'+repo.full_name;
const stage='https://ibclzdkxiozbzmniiygv.supabase.co/functions/v1/freight-owner-467-runner-dispatch-qa';
const issuer='https://pipelines.actions.githubusercontent.com';
const regionalIssuer='https://run-actions-2-azure-eastus.actions.githubusercontent.com';
const storage='https://productionresultssa0.blob.core.windows.net';
const token='synthetic-actions.'+'x'.repeat(768)+'.fixture';
const requestToken='synthetic_oidc_request_token';
const nonce='0b255cac-8a46-48f4-83fa-22654d4aa692';
const dispatchKey='17ae1c47-371f-409a-8fea-3b97b21f3a8b';
const branch='owner-task/'+dispatchKey;
const issueUrl='https://github.com/'+repo.full_name+'/issues/467';
const identityDigest='429f22c30514a0a56e6ed30356102ac6b66a1c92927b6b649d812a3e7ac6bb32';
const head='a'.repeat(40),launcherPin='b'.repeat(40),finalizerPin='c'.repeat(40),requestDigest='d'.repeat(64);
const ids={launch:5101,sink:5102,finalize:5103,restore:5104};
const workflowIds={launch:4101,sink:4102,finalize:4103,restore:4104};
const jobIds={launch:6101,sink:6102,finalize:6103,restore:6104};
const artifactIds={restore:8101,sink:8102};
const paths={launch:'.github/workflows/owner-467-runner-dispatch.yml',sink:'.github/workflows/owner-467-bot-sink.yml',
  finalize:'.github/workflows/owner-467-runner-finalize.yml',restore:'.github/workflows/owner-467-resume.yml'};
const inner={launch:'authorize-launch',sink:'verify-owner-467-bot-sink',finalize:'authorize-finalization'};
const jobs={launch:'launch-owner-467 / authorize-launch',sink:inner.sink,finalize:'finalize-owner-467 / authorize-finalization',
  restore:'restore-owner-467-branch'};
const titles={launch:'Owner 467 runner dispatch / '+ids.launch,sink:'Owner 467 bot handoff / '+ids.launch+' / '+ids.sink,
  finalize:'Owner 467 runner finalize / '+ids.finalize,restore:'Protected existing Owner 467 branch restoration'};
const archiveNames={restore:'owner-467-branch-proof-attempt-1',sink:'owner-467-bot-handoff-attempt-1'};
const members={restore:'owner-467-branch-proof.json',sink:'owner-467-bot-handoff.json'};
const proof={restore:{status:'OWNER_467_BRANCH_RECONCILED',runId:ids.restore,workflowSha:head,baseSha:head,branch,
  issueId:6864729242,issueNumber:467,issueUrl,nativeIdentityDigest:identityDigest,branchVerified:true,crmDispatchVerified:false,productionAuthorized:false},
  sink:{status:'OWNER_467_BOT_HANDOFF_READBACK_VERIFIED',issueId:6864729242,issueNumber:467,branch,workflowSha:head,
    launcherRunId:ids.launch,sinkRunId:ids.sink,jobId:jobIds.sink,requestDigest,phase:'1',epoch:'2',githubWrites:0,crmWrites:0,
    dispatchFinalized:false,productionAuthorized:false}};
const verifyStep={restore:'Reconcile the original intake and restore the missing exact ref',sink:'Verify exact Owner 467 bot handoff'};
const uploadStep={restore:'Record the exact branch and protected base',
  sink:'Run actions/upload-artifact@b7c566a772e6b6bfb58ed0dc250532a479d7789f'};
const launcherSteps=['Submit one protected Owner 467 dispatch to isolated QA',uploadStep.sink,
  'Acknowledge the verified Owner 467 dispatch in isolated QA'];
const now=Date.parse('2026-12-30T04:50:05Z');
const iso=offset=>new Date(now+offset).toISOString().replace('.000Z','Z');
const sha256=buffer=>createHash('sha256').update(buffer).digest('hex');
const oidc=aud=>'eyJhbGciOiJSUzI1NiJ9.'+Buffer.from(JSON.stringify({aud})).toString('base64url')+'.synthetic';
const launcherTemps=[];
after(()=>{for(const directory of launcherTemps)rmSync(directory,{recursive:true,force:true});});

function zip(value,name){
  const data=Buffer.from(JSON.stringify(value)),member=Buffer.from(name),checksum=crc32(data);
  const local=Buffer.alloc(30),directory=Buffer.alloc(46),end=Buffer.alloc(22);
  local.writeUInt32LE(0x04034b50);local.writeUInt32LE(checksum,14);local.writeUInt32LE(data.length,18);
  local.writeUInt32LE(data.length,22);local.writeUInt16LE(member.length,26);
  directory.writeUInt32LE(0x02014b50);directory.writeUInt32LE(checksum,16);directory.writeUInt32LE(data.length,20);
  directory.writeUInt32LE(data.length,24);directory.writeUInt16LE(member.length,28);
  end.writeUInt32LE(0x06054b50);end.writeUInt16LE(1,8);end.writeUInt16LE(1,10);
  end.writeUInt32LE(directory.length+member.length,12);end.writeUInt32LE(local.length+member.length+data.length,16);
  return Buffer.concat([local,member,data,directory,member,end]);
}

function fixture(action,{envPatch={},inputPatch={},runPatch={},proofPatch={},artifactPatch={},badCaller=false,oidcIssuer=issuer,
  badStorageRedirect=false,stageFinalizePatch={},stageAckFailure=false,launcherDelayMs=0,launcherRunPatch={},
  launcherStepNames=launcherSteps,stageEligibilityPending=false,pendingLauncherReferences}={}){
  const requests=[],written=[];
  const principal=action==='sink'?bot:owner;
  const runnerTemp=action==='launch'?mkdtempSync(join(tmpdir(),'owner-runner-receipt-test-')):'/runner-temporary';
  if(action==='launch')launcherTemps.push(runnerTemp);
  const launchDirectory=join(runnerTemp,'owner-467-dispatch-'+ids.launch);
  let uploaded;
  let elapsed=0;
  const env={GITHUB_ACTIONS:'true',GITHUB_REPOSITORY:repo.full_name,GITHUB_REPOSITORY_ID:String(repo.id),GITHUB_REF:'refs/heads/main',
    GITHUB_REF_PROTECTED:'true',GITHUB_WORKFLOW_SHA:head,GITHUB_SHA:head,GITHUB_WORKFLOW_REF:repo.full_name+'/'+paths[action]+'@refs/heads/main',
    GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_RUN_ATTEMPT:'1',GITHUB_JOB:inner[action],GITHUB_ACTOR:principal.login,
    GITHUB_ACTOR_ID:String(principal.id),GITHUB_TRIGGERING_ACTOR:principal.login,GITHUB_RUN_ID:String(ids[action]),
    RUNNER_ENVIRONMENT:'github-hosted',RUNNER_TEMP:runnerTemp,GITHUB_TOKEN:token,
    ACTIONS_ID_TOKEN_REQUEST_URL:oidcIssuer+'/example/oidctoken?api-version=2',ACTIONS_ID_TOKEN_REQUEST_TOKEN:requestToken,...envPatch};
  const inputs=action==='sink'?{nonce,source_launcher_run_id:String(ids.launch)}:action==='launch'?
    {source_run_id:String(ids.restore),artifact_id:String(artifactIds.restore),confirmation:'DISPATCH OWNER 467 IN QA'}:
    {launcher_run_id:String(ids.launch),source_run_id:String(ids.sink),artifact_id:String(artifactIds.sink),confirmation:'FINALIZE OWNER 467 IN QA'};
  const event={ref:'main',inputs:{...inputs,...inputPatch}};
  const primarySource=action==='launch'?'restore':'sink';
  const sourceBytes=zip({...proof[primarySource],...proofPatch},members[primarySource]);
  const archive={id:artifactIds[primarySource],name:archiveNames[primarySource],size_in_bytes:sourceBytes.length,
    digest:'sha256:'+sha256(sourceBytes),expired:false,created_at:iso(-16000),expires_at:iso(600000),
    workflow_run:{id:ids[primarySource],head_sha:head,head_branch:'main',repository_id:repo.id,head_repository_id:repo.id},...artifactPatch};
  const nativeResponse={workflow_run_id:ids.sink,run_url:root+'/actions/runs/'+ids.sink,
    html_url:'https://github.com/'+repo.full_name+'/actions/runs/'+ids.sink};
  const body={ref:'main',inputs:{nonce,source_launcher_run_id:String(ids.launch)}};
  const reserve={project:'ibclzdkxiozbzmniiygv',schema:'freight_qa_rc20261110',kind:'dispatch',workflowSha:head,nonce,requestDigest,
    generation:{phase:'1',epoch:'2'},reservedMs:now-1000,firstDispatchAtMs:now-1000,expiresMs:now+239000,sender:'protected-runner',
    launcher:{runId:ids.launch,jobId:jobIds.launch,workflowSha:head,jobWorkflowSha:launcherPin},
    sendExpiresAtMs:now+89000,dispatchDigest:sha256(JSON.stringify({inputs:body.inputs,ref:'main'})),dispatchKey,dispatchBody:body};
  const finalized={status:'OWNER_467_EXTERNAL_DISPATCH_FINALIZED',runId:ids.sink,baseSha:head,requestDigest,phase:'1',
    epoch:'2',productionAuthorized:false,sender:'protected-runner'};

  const fetcher=async(url,options)=>{
    const parsed=new URL(url),headers=new Headers(options.headers);
    const site=parsed.origin;
    requests.push({site,path:parsed.pathname,method:options.method??'GET',headers,body:options.body,elapsed});
    if(site===oidcIssuer){
      assert.equal(headers.get('Authorization'),'Bearer '+requestToken);
      assert.equal(options.redirect,'error');
      assert.equal(parsed.searchParams.get('api-version'),'2');
      return Response.json({value:oidc(parsed.searchParams.get('audience'))});
    }
    if(site===storage){
      assert.equal(headers.has('Authorization'),false);
      return new Response(parsed.pathname==='/dispatch.zip'?uploaded.bytes:sourceBytes);
    }
    if(url.startsWith(stage+'/')){
      const route=url.slice(stage.length);
      assert.equal(options.method,'POST');
      assert.equal(options.redirect,'error');
      if(route==='/reserve'){
        assert.equal(headers.get('Authorization'),'Bearer '+oidc('freight-owner-467-runner-reserve'));
        assert.equal(headers.get('X-FQ-Source-Run-Id'),String(ids.restore));
        assert.equal(headers.get('X-FQ-Artifact-Id'),String(artifactIds.restore));
        assert.deepEqual(Buffer.from(options.body),sourceBytes);
        return Response.json(reserve);
      }
      if(route==='/ack'){
        assert.equal(headers.get('Authorization'),'Bearer '+oidc('freight-owner-467-runner-ack'));
        assert.deepEqual(JSON.parse(options.body),{nonce,requestDigest,dispatchKey,epoch:'2',githubStatus:200,
          postedAtMs:now,acknowledgedAtMs:now,githubResponseBase64:Buffer.from(JSON.stringify(nativeResponse)).toString('base64')});
        if(stageAckFailure)return Response.json({error:'RUNNER_EVIDENCE_UNCONFIRMED'},{status:409});
        return Response.json({status:'OWNER_467_EXTERNAL_DISPATCH_ACK_RECORDED',runId:ids.sink,requestDigest,phase:'1',
          epoch:'2',dispatchFinalized:false,productionAuthorized:false,sender:'protected-runner'});
      }
      if(route==='/eligible'){
        assert.equal(headers.get('Authorization'),'Bearer '+oidc('freight-owner-467-bot-sink'));
        assert.deepEqual(JSON.parse(options.body),{nonce,launcherRunId:ids.launch,sinkRunId:ids.sink});
        if(stageEligibilityPending)return Response.json({error:'RUNNER_ACK_PENDING'},{status:409});
        return Response.json({status:'OWNER_467_BOT_HANDOFF_ELIGIBLE',nonce,launcherRunId:ids.launch,sinkRunId:ids.sink,
          workflowSha:head,branch,requestDigest,phase:'1',epoch:'2',productionAuthorized:false});
      }
      assert.equal(route,'/finalize');
      assert.equal(headers.get('Authorization'),'Bearer '+oidc('freight-owner-467-runner-finalize'));
      assert.equal(headers.get('X-FQ-Source-Run-Id'),String(ids.sink));
      assert.equal(headers.get('X-FQ-Launcher-Run-Id'),String(ids.launch));
      assert.equal(headers.get('X-FQ-Artifact-Id'),String(artifactIds.sink));
      assert.deepEqual(Buffer.from(options.body),sourceBytes);
      return Response.json({...finalized,...stageFinalizePatch});
    }
    assert.ok(url.startsWith(root+'/'));
    assert.equal(headers.get('Authorization'),'Bearer '+token);
    const route=url.slice(root.length);
    if(route==='/branches/main')return Response.json({name:'main',protected:true,commit:{sha:head}});
    if(route==='/issues/467')return Response.json({id:6864729242,number:467,html_url:issueUrl,repository_url:root,state:'open',user:owner});
    if(route==='/git/ref/heads/'+branch)return Response.json({ref:'refs/heads/'+branch,object:{type:'commit',sha:head}});
    for(const [name,file] of Object.entries(paths)){
      if(route==='/actions/workflows/'+file.split('/').at(-1))return Response.json({id:workflowIds[name],path:file,state:'active'});
    }
    if(route.startsWith('/contents/')){
      assert.equal(parsed.searchParams.get('ref'),head);
      assert.equal(headers.get('Accept'),'application/vnd.github.raw+json');
      const launch=parsed.pathname.endsWith('/owner-467-runner-dispatch.yml');
      const caller=launch?'launch-owner-467':'finalize-owner-467';
      const suffix=launch?'authority':'finalize-authority';
      const pin=launch?launcherPin:finalizerPin;
      const uses='    uses: '+repo.full_name+'/.github/workflows/owner-467-runner-'+suffix+'.yml@'+pin+'\n';
      return new Response('jobs:\n  '+caller+':\n'+uses+(badCaller?uses:''));
    }
    if(route==='/actions/workflows/owner-467-bot-sink.yml/dispatches'){
      assert.equal(options.method,'POST');
      assert.equal(options.redirect,'error');
      assert.deepEqual(JSON.parse(options.body),{...body,return_run_details:true});
      return Response.json(nativeResponse);
    }
    if(route==='/actions/runs/'+ids.launch+'/artifacts?per_page=100'){
      return Response.json({total_count:uploaded?1:0,artifacts:uploaded?[uploaded.metadata]:[]});
    }
    if(route==='/actions/artifacts/8103/zip'){
      assert.ok(uploaded);
      return new Response(null,{status:302,headers:{location:storage+'/dispatch.zip?sig=fixture'}});
    }
    if(route==='/actions/runs/'+ids[primarySource]+'/artifacts?per_page=100'){
      return Response.json({total_count:1,artifacts:[archive]});
    }
    if(route==='/actions/artifacts/'+artifactIds[primarySource]+'/zip'){
      return new Response(null,{status:302,headers:{location:(badStorageRedirect?'https://untrusted.invalid':storage)+'/archive.zip?sig=fixture'}});
    }
    const found=route.match(/^\/actions\/runs\/(\d+)(?:\/(attempts\/1\/jobs\?per_page=100))?$/);
    assert.ok(found,'unrecognized GitHub route '+route);
    const name=Object.keys(ids).find(key=>ids[key]===Number(found[1]));
    assert.ok(name);
    const active=name===action||(name==='launch'&&action==='sink'&&elapsed<launcherDelayMs);
    const actor=name==='sink'?bot:owner;
    const common={run_attempt:1,head_sha:head,status:active?'in_progress':'completed',conclusion:active?null:'success'};
    if(found[2]){
      const steps=verifyStep[name]?[verifyStep[name],uploadStep[name]].map(step=>({name:step,status:'completed',conclusion:'success'})):[];
      if(name==='launch'&&uploaded)steps.push({name:uploadStep.sink,status:'completed',conclusion:'success'});
      if(name==='launch'&&!active)steps.push(...launcherStepNames.map(step=>({name:step,status:'completed',conclusion:'success'})));
      return Response.json({total_count:1,jobs:[{...common,name:jobs[name],id:jobIds[name],run_id:ids[name],steps,
        started_at:iso(-17000),completed_at:iso(-15000)}]});
    }
    return Response.json({...common,id:ids[name],workflow_id:workflowIds[name],path:paths[name],head_branch:'main',event:'workflow_dispatch',
      display_title:titles[name],repository:repo,head_repository:repo,actor,triggering_actor:actor,
      run_started_at:iso(-18000),updated_at:iso(-14000),...(name===primarySource?runPatch:{}),
      ...(name==='launch'?{referenced_workflows:active&&pendingLauncherReferences!==undefined?pendingLauncherReferences:
        [{path:repo.full_name+'/.github/workflows/owner-467-runner-authority.yml@'+launcherPin,sha:launcherPin,ref:null}],
        ...launcherRunPatch}:{})});
  };
  const invoke=(mode=action,extra={})=>runOwner467RunnerEntrypoint({action:mode,env:{...env,...extra},event,fetcher,now:()=>now+elapsed,
    wait:async ms=>{elapsed+=ms;},
    saveReceipt:(filename,data,options)=>written.push({filename,data,options})});
  const publish=(transform=value=>value)=>{
    const path=join(launchDirectory,owner467RunnerDispatchMember);
    assert.deepEqual(readdirSync(launchDirectory),[owner467RunnerDispatchMember]);
    assert.equal(statSync(path).mode&0o777,0o600);
    const original=JSON.parse(readFileSync(path,'utf8'));
    const bytes=zip(transform(original),owner467RunnerDispatchMember);
    uploaded={bytes,metadata:{id:8103,name:owner467RunnerDispatchArtifact,size_in_bytes:bytes.length,
      digest:'sha256:'+sha256(bytes),expired:false,created_at:iso(0),expires_at:iso(600000),
      workflow_run:{id:ids.launch,head_sha:head,head_branch:'main',repository_id:repo.id,head_repository_id:repo.id}}};
    return original;
  };
  const acknowledge=()=>invoke('launch-ack',{OWNER_467_DISPATCH_ARTIFACT_ID:'8103'});
  return {invoke,publish,acknowledge,requests,written,finalized,async run(){
    const result=await invoke();
    if(action!=='launch')return result;
    publish();
    return acknowledge();
  }};
}

test('launch wires exact GitHub restoration bytes, distinct-purpose OIDC and the native Actions token',async()=>{
  const {run,requests,written}=fixture('launch');
  assert.deepEqual(await run(),{status:'OWNER_467_EXTERNAL_DISPATCH_ACK_RECORDED',launcherRunId:ids.launch,sinkRunId:ids.sink,
    requestDigest,phase:'1',epoch:'2',dispatchFinalized:false,productionAuthorized:false});
  assert.equal(requests.filter(request=>request.method==='POST'&&request.site==='https://api.github.com').length,1);
  assert.equal(requests.filter(request=>request.site===issuer).length,2);
  assert.deepEqual(written,[]);
});

test('native regional GitHub Actions OIDC preserves the launcher audiences and request headers',async()=>{
  const {run,requests}=fixture('launch',{oidcIssuer:regionalIssuer});
  assert.equal((await run()).status,'OWNER_467_EXTERNAL_DISPATCH_ACK_RECORDED');
  const issued=requests.filter(item=>item.site===regionalIssuer);
  assert.equal(issued.length,2);
  assert.ok(issued.every(item=>item.method==='GET'&&item.headers.get('Authorization')==='Bearer '+requestToken));
});

test('requires a published exact receipt and keeps its non-secret original bytes after a denied ACK',async()=>{
  const noUpload=fixture('launch');
  assert.equal((await noUpload.invoke()).status,'OWNER_467_GITHUB_DISPATCH_RECEIPT_READY');
  await assert.rejects(noUpload.acknowledge(),/DISPATCH_ARTIFACT_UNVERIFIED/);
  assert.ok(!noUpload.requests.some(item=>item.path.endsWith('/ack')));

  const changed=fixture('launch');
  await changed.invoke();
  changed.publish(value=>({...value,postedAtMs:value.postedAtMs+1}));
  await assert.rejects(changed.acknowledge(),/UPLOADED_RECEIPT_UNVERIFIED/);
  assert.ok(!changed.requests.some(item=>item.path.endsWith('/ack')));

  const denied=fixture('launch',{stageAckFailure:true});
  await denied.invoke();
  assert.ok(!denied.requests.some(item=>item.path.endsWith('/ack')));
  const published=denied.publish();
  assert.equal(published.githubStatus,200);
  assert.equal(published.githubResponseSha256,sha256(Buffer.from(published.githubResponseBase64,'base64')));
  for(const secret of [token,requestToken,nonce,requestDigest]) assert.ok(!JSON.stringify(published).includes(secret));
  await assert.rejects(denied.acknowledge(),/SERVER_ACK_OUTCOME_UNVERIFIED/);
  await assert.rejects(denied.acknowledge(),/PENDING_ACK_UNVERIFIED/);
  assert.deepEqual(denied.publish(),published);
  assert.equal(denied.requests.filter(item=>item.path.endsWith('/ack')).length,1);
  assert.equal(denied.requests.filter(item=>item.path.endsWith('/dispatches')).length,1);
});

test('OIDC bearer stays within the approved GitHub HTTPS origins and purposes',async()=>{
  const audience='freight-owner-467-runner-reserve';
  let requests=0;
  const github=(url,credential=requestToken)=>createOwner467RunnerGitHub({
    env:{GITHUB_TOKEN:token,ACTIONS_ID_TOKEN_REQUEST_URL:url,ACTIONS_ID_TOKEN_REQUEST_TOKEN:credential},
    async fetcher(target,options){
      requests++;
      assert.equal(new URL(target).origin,new URL(url).origin);
      assert.equal(new URL(target).searchParams.get('audience'),audience);
      assert.equal(new Headers(options.headers).get('Authorization'),'Bearer '+requestToken);
      assert.equal(options.redirect,'error');
      return Response.json({value:oidc(audience)});
    }
  });
  for(const url of [
    regionalIssuer+'.example.test/id',regionalIssuer.replace('https:','http:')+'/id',regionalIssuer+':8443/id',
    regionalIssuer+'/id#fragment',regionalIssuer.replace('https://','https://user:pass@')+'/id',
    regionalIssuer.replace('run-actions-2','run-actions-extra')+'/id',
    regionalIssuer.replace('azure-eastus','azure-eastus.other')+'/id',
    regionalIssuer.replace('azure-eastus','other-eastus')+'/id','https://foreign.actions.githubusercontent.com/id'
  ]) await assert.rejects(github(url).requestOidc(audience),/OIDC_URL_UNVERIFIED/);
  await assert.rejects(github(regionalIssuer+'/id','').requestOidc(audience),/OIDC_URL_UNVERIFIED/);
  await assert.rejects(github(regionalIssuer+'/id').requestOidc('other-purpose'),/OIDC_PURPOSE_UNVERIFIED/);
  assert.equal(requests,0);
  for(const origin of [issuer,'https://token.actions.githubusercontent.com',regionalIssuer,
    'https://run-actions-3-azure-westus2.actions.githubusercontent.com']){
    assert.equal(await github(origin+'/id').requestOidc(audience),oidc(audience));
  }
  assert.equal(requests,4);
});

test('sink only uses eligibility and same-repo reads, then writes exactly the credential-free artifact member',async()=>{
  const {run,requests,written}=fixture('sink');
  assert.deepEqual(await run(),proof.sink);
  assert.deepEqual(written,[{filename:'/runner-temporary/'+members.sink,data:JSON.stringify(proof.sink)+'\n',
    options:{flag:'wx',mode:0o600}}]);
  assert.equal(requests.filter(item=>item.method==='POST').length,1);
});

test('the bot waits through a slow upload on GitHub and makes one Stage read with a fresh OIDC token',async()=>{
  const {run,requests}=fixture('sink',{launcherDelayMs:12000,pendingLauncherReferences:[]});
  assert.deepEqual(await run(),proof.sink);
  const launcherReads=requests.filter(item=>item.path.endsWith('/actions/runs/'+ids.launch));
  assert.deepEqual(launcherReads.map(item=>item.elapsed),[0,2000,6000,14000]);
  const oidcRequests=requests.filter(item=>item.site===issuer);
  assert.equal(oidcRequests.length,1);
  assert.equal(oidcRequests[0].elapsed,14000);
  const stageRequests=requests.filter(item=>item.method==='POST');
  assert.equal(stageRequests.length,1);
  assert.ok(stageRequests[0].path.endsWith('/eligible'));
  assert.equal(stageRequests[0].elapsed,14000);
});

test('an unfinished, failed or mismatched launcher cannot cause a Stage request',async()=>{
  for(const [options,error] of [
    [{launcherDelayMs:120000},/LAUNCHER_ACK_TIMEOUT/],
    [{launcherRunPatch:{conclusion:'failure'}},/LAUNCHER_RUN_UNVERIFIED/],
    [{launcherRunPatch:{run_attempt:2}},/LAUNCHER_RUN_UNVERIFIED/],
    [{launcherRunPatch:{referenced_workflows:[]}},/LAUNCHER_PIN_UNVERIFIED/],
    [{launcherDelayMs:12000,pendingLauncherReferences:[{path:'wrong',sha:launcherPin}]},/LAUNCHER_PIN_UNVERIFIED/],
    [{launcherStepNames:[launcherSteps[0],launcherSteps[2],launcherSteps[1]]},/LAUNCHER_ACK_STEPS_UNVERIFIED/],
    [{launcherStepNames:launcherSteps.slice(0,2)},/LAUNCHER_ACK_STEPS_UNVERIFIED/]
  ]){
    const f=fixture('sink',options);
    await assert.rejects(f.run(),error);
    assert.ok(!f.requests.some(item=>item.method==='POST'||item.site===issuer));
    assert.deepEqual(f.written,[]);
  }
});

test('a Stage conflict after the verified launcher ACK terminates the bot without a retry',async()=>{
  const f=fixture('sink',{stageEligibilityPending:true});
  await assert.rejects(f.run(),/ELIGIBILITY_READ_FAILED/);
  assert.equal(f.requests.filter(item=>item.method==='POST').length,1);
  assert.deepEqual(f.written,[]);
});

test('finalize sends only a completed bot sink artifact to the exact owner endpoint and validates the resulting projection',async()=>{
  const good=fixture('finalize');
  assert.deepEqual(await good.run(),good.finalized);
  assert.equal(good.requests.filter(item=>item.method==='POST').length,1);
  assert.deepEqual(good.written,[]);
  const wrong=fixture('finalize',{stageFinalizePatch:{requestDigest:'0'.repeat(64)}});
  await assert.rejects(wrong.run(),/FINALIZE_RECEIPT_UNVERIFIED/);
  assert.equal(wrong.requests.filter(item=>item.method==='POST').length,1);
});

test('wrong event, raw immutable reference or OIDC origin cannot reach a Stage endpoint',async()=>{
  for(const [action,opts,error] of [
    ['launch',{inputPatch:{confirmation:'CANCEL'}},/CONFIRMATION_UNVERIFIED/],
    ['finalize',{envPatch:{GITHUB_RUN_ATTEMPT:'2'}},/CONTEXT_UNVERIFIED/],
    ['sink',{envPatch:{GITHUB_ACTOR:owner.login,GITHUB_ACTOR_ID:String(owner.id)}},/CONTEXT_UNVERIFIED/],
    ['launch',{badCaller:true},/REUSABLE_PIN_UNVERIFIED/],
    ['sink',{envPatch:{ACTIONS_ID_TOKEN_REQUEST_URL:'https://foreign.actions.githubusercontent.com/id'}},/OIDC_REQUEST_FAILED/],
    ['sink',{envPatch:{ACTIONS_ID_TOKEN_REQUEST_URL:'https://other.example@pipelines.actions.githubusercontent.com/id'}},/OIDC_REQUEST_FAILED/]
  ]){
    const f=fixture(action,opts);
    await assert.rejects(f.run(),error);
    assert.ok(!f.requests.some(item=>item.method==='POST'));
    assert.deepEqual(f.written,[]);
  }
});

test('rejects unsafe and overlong Actions credentials before any authenticated request',async()=>{
  for(const invalid of ['a'.repeat(7),'a'.repeat(8193),token+'\n',token+'\r\nInjected: header',
    'Bearer '+token,'opaque<fixture>','opaque=fixture',new String(token)]){
    const f=fixture('launch',{envPatch:{GITHUB_TOKEN:invalid}});
    await assert.rejects(f.run(),/GITHUB_CONFIGURATION/);
    assert.deepEqual(f.requests,[]);
    assert.deepEqual(f.written,[]);
  }
});

test('wrong run, ZIP digest, ZIP redirection or archived proof fails before any OIDC or Stage write',async()=>{
  for(const [action,opts,error] of [
    ['launch',{runPatch:{conclusion:'failure'}},/SOURCE_RUN_UNVERIFIED/],
    ['launch',{artifactPatch:{digest:'sha256:'+'0'.repeat(64)}},/ARCHIVE_UNVERIFIED/],
    ['launch',{badStorageRedirect:true},/ARCHIVE_UNVERIFIED/],
    ['launch',{proofPatch:{nativeIdentityDigest:'0'.repeat(64)}},/RESTORE_PROOF_UNVERIFIED/],
    ['finalize',{artifactPatch:{expired:true}},/SOURCE_ARTIFACT_UNVERIFIED/],
    ['finalize',{proofPatch:{crmWrites:1}},/SINK_PROOF_UNVERIFIED/]
  ]){
    const f=fixture(action,opts);
    await assert.rejects(f.run(),error);
    assert.ok(!f.requests.some(item=>item.method==='POST'||item.site===issuer||item.site==='https://untrusted.invalid'));
    assert.deepEqual(f.written,[]);
  }
});
