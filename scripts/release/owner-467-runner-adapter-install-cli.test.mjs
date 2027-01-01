import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {approveOwner467RunnerInstall,requireIdleOwner467Dispatches,installOwner467RunnerWithApproval,prepareOwner467RunnerInstallPins} from './owner-467-runner-adapter-install-cli.mjs';

const repo='hakaru4i-afk/freight-quotes-web',repoId=1437417858,owner={login:'hakaru4i-afk',id:349383214,type:'User'};
const repository={id:repoId,full_name:repo},head='f'.repeat(40),backendSha='26452864a2310982d33738302b7615aa372619a3';
const reusableSha='1c1f949d8f0fbbcc5cfeda5cf59d8cbe509f373d';
const recoveryBackend='4bff33c231c82370c56ff9c18ecc79ce7e814c11';
const recoveryJob='754b88a05e948ad903b8abc74945d7abad59edf3';
const recoveryWorkflow='owner-467-external-dispatch.yml';
const filename='owner-467-runner-adapter-install.yml',workflow='.github/workflows/'+filename,jobName='install-owner-467-runner-adapter';
const project='ibclzdkxiozbzmniiygv',schema='freight_qa_rc20261110',slug='freight-owner-467-runner-dispatch-qa';
const github='https://api.github.com/repos/'+repo+'/',provider=`https://api.supabase.com/v1/projects/${project}/functions`;
const clock=Date.parse('2026-12-29T20:00:00Z');
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const installations=[['owner-467-runner-dispatch.yml',473918043,'Owner 467 protected QA runner dispatch'],
  ['owner-467-bot-sink.yml',473918038,'Owner 467 protected QA bot handoff'],['owner-467-runner-finalize.yml',473918047,'Owner 467 protected QA runner finalization']];
const pins={runnerWorkflowId:installations[0][1],sinkWorkflowId:installations[1][1],finalizerWorkflowId:installations[2][1],
  workflowSha:head,launcherJobSha:reusableSha,finalizerJobSha:reusableSha};
const recoveryPins={legacy:pins,recovery:{execution:{workflowSha:head,reserveJobSha:recoveryJob,finalizeJobSha:recoveryJob},
  reviewedOriginal:{
    claimSha256:'445b83c656fd645637741747461aa456aa3ef7ff4901bfaa2fd9193aa18e4849',
    intentSha256:'47a685823bc93c90724d5c0e7e11151217ceded99117f0137a16972499568267',
    launcherRunId:52694411412,sinkRunId:52694448080,workflowSha:'2bcceae020f6d3fdf61dfeb4ee2559dc0b2c3dc0'}}};
const stepNames=['Verify the exact protected source checkouts','Resolve protected Owner runner adapter pins','Prepare the pinned adapter build tool',
  'Build two isolated Owner runner adapter packages','Bind approved pins and exact package bytes','Create and verify only the isolated Owner runner adapter'];
const uploadStep='Run actions/upload-artifact@b7c566a772e6b6bfb58ed0dc250532a479d7789f';
const selected=phase=>({prepare:1,approve:4,install:5})[phase];
const packagePaths=[...['deno.json','evidence.mjs','handler.mjs','index.ts'].map(name=>'src/owner-467-runner-dispatch-qa/'+name),
  ...['database-target.mjs','native-owner-dispatch.mjs','owner-467-bot-receipt-readback.mjs','owner-467-external-authorization.mjs',
    'owner-dispatch-journal.mjs','owner-package-approval-transport.mjs','task-classification.mjs'].map(name=>'src/transport-application/'+name),
  'scripts/release/build-edge-package.mjs'];
const recoveryPaths=[...packagePaths,
  ...['recovery-index.ts','recovery.mjs'].map(path=>'src/owner-467-runner-dispatch-qa/'+path),
  ...['owner-467-native-readback.mjs','owner-467-recovery-authority.mjs','owner-467-original-outcome-readback.mjs']
    .map(path=>'src/transport-application/'+path)];

function fixture({driftBeforeCreate=false}={}){
  const env={GITHUB_ACTIONS:'true',GITHUB_REPOSITORY:repo,GITHUB_REPOSITORY_ID:String(repoId),GITHUB_WORKFLOW_REF:`${repo}/${workflow}@refs/heads/main`,
    GITHUB_JOB:jobName,GITHUB_REF:'refs/heads/main',GITHUB_REF_PROTECTED:'true',GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_ACTOR:owner.login,
    GITHUB_ACTOR_ID:String(owner.id),GITHUB_TRIGGERING_ACTOR:owner.login,GITHUB_RUN_ATTEMPT:'1',RUNNER_ENVIRONMENT:'github-hosted',
    QA_BROKER_WINDOW:'',GITHUB_RUN_ID:'802',GITHUB_SHA:head,GITHUB_TOKEN:'synthetic-read-token',SUPABASE_ACCESS_TOKEN:'synthetic-provider-token'};
  const event={ref:'main',inputs:{mode:'install'}};
  const run=(id,number)=>({id,run_number:number,workflow_id:845,path:workflow,head_branch:'main',head_sha:head,event:'workflow_dispatch',
    run_attempt:1,display_title:`Owner 467 QA adapter install / ${id}`,actor:owner,triggering_actor:owner,repository,head_repository:repository});
  const activeRun={...run(802,2),status:'in_progress',conclusion:null};
  const priorRun={...run(801,1),status:'completed',conclusion:'failure'};
  const job=(id,runId,overrides)=>({id,name:jobName,run_id:runId,head_sha:head,run_attempt:1,...overrides});
  const list=(key,values)=>({total_count:values.length,[key]:values});
  const priorJob=job(881,801,{status:'completed',conclusion:'failure',steps:[{name:stepNames.at(-1),status:'completed',conclusion:'skipped'}]});
  const responses=new Map([
    ['branches/main',{name:'main',protected:true,commit:{sha:head}}],
    ['actions/workflows/'+filename,{id:845,name:'Install isolated Owner 467 runner adapter',path:workflow,state:'active'}],
    ['actions/workflows/845/runs?per_page=50',list('workflow_runs',[activeRun,priorRun])],
    ['actions/runs/802',activeRun],['actions/runs/801/attempts/1',priorRun],['actions/runs/801/attempts/1/jobs?per_page=100',list('jobs',[priorJob])],
    ['actions/workflows/'+recoveryWorkflow,{id:473882175,name:'Owner 467 protected QA dispatch',
      path:'.github/workflows/'+recoveryWorkflow,state:'active'}],
    ...installations.map(([name,id,title])=>['actions/workflows/'+name,{id,name:title,path:'.github/workflows/'+name,state:'active'}])
  ]);
  let phase='prepare',attempt=false,created=false;
  const operations=[];
  const git={verifySource:sha=>assert.equal(sha,head),verifyHistoricalSource:(old,latest)=>old===head&&latest===head,
    backendFile:path=>Buffer.from(path.endsWith('/deno.json')?'{}\n':path+'\n')};
  const source='Deno.serve(() => new Response("synthetic fixture"));\n';
  const pkg=(entry=Buffer.from(source))=>{
    const rebind=event.inputs.mode==='rebind';
    const files=rebind?recoveryPaths:packagePaths;
    const proof={environment:'isolated-qa-rc20261110',project,function:slug,sourceCommit:rebind?recoveryBackend:backendSha,
      builder:'esbuild@0.25.12 direct ESM; lazy private archives',sourceHashes:Object.fromEntries(files.map(path=>[path,hash(git.backendFile(path))])),
      ...(rebind?{recovery:recoveryPins.recovery,recoverySha256:hash(JSON.stringify(recoveryPins.recovery))}:{}),
      bundleSha256:hash(entry),entrySha256:hash(entry),uncompressedBytes:entry.length,roundtrip:'PASS',qaDataSchema:schema,
      reviewedWorkflows:pins,reviewedWorkflowsSha256:hash(JSON.stringify(pins)),verifyJwt:false,productionAuthorized:false};
    return {entry,bundle:Buffer.from(entry),deno:git.backendFile('src/owner-467-runner-dispatch-qa/deno.json'),packageProofBytes:Buffer.from(JSON.stringify(proof))};
  };
  const current={slug,name:slug,id:'11111111-1111-4111-8111-111111111111',version:0,status:'ACTIVE'};
  const fetcher=async(url,request)=>{
    assert.equal(request.redirect,'error');
    if(url.startsWith(github)){
      assert.equal(request.method,'GET');
      assert.equal(request.headers.Authorization,'Bearer synthetic-read-token');
      const path=url.slice(github.length);
      if(path==='actions/runs/802/attempts/1/jobs?per_page=100'){
        const index=selected(phase);
        return Response.json(list('jobs',[job(882,802,{status:'in_progress',conclusion:null,steps:stepNames.map((name,i)=>
          ({name,status:i<index?'completed':i===index?'in_progress':'queued',conclusion:i<index?'success':null}))})]));
      }
      assert.ok(responses.has(path),path);
      return Response.json(responses.get(path));
    }
    assert.ok(url===provider||url===provider+'/'+slug||url===provider+'/'+slug+'/body',url);
    assert.equal(phase,'install');
    assert.equal(attempt,true);
    assert.equal(request.headers.Authorization,'Bearer synthetic-provider-token');
    operations.push([request.method,url]);
    if(request.method==='POST'){
      assert.equal(url,provider);
      assert.deepEqual(JSON.parse(request.body),{slug,name:slug,body:source,verify_jwt:false});
      created=true;
      return Response.json(current,{status:201});
    }
    if(url===provider){
      if(driftBeforeCreate&&!created)responses.get('branches/main').commit.sha='b'.repeat(40);
      return Response.json(created?[current]:[]);
    }
    if(url===provider+'/'+slug)return created?Response.json(current):new Response(null,{status:404});
    const form=new FormData();
    form.append('file',new Blob([source]),'index.ts');
    return new Response(form);
  };
  const common={env,event,git,fetcher,now:()=>clock};
  const selectedPins=()=>event.inputs.mode==='rebind'?recoveryPins:pins;
  return {responses,operations,priorJob,env,event,activeRun,pkg,run,job,
    prepare:()=>{phase='prepare';return prepareOwner467RunnerInstallPins(common);},
    approve:(options={})=>{phase='approve';return approveOwner467RunnerInstall({...common,pins:selectedPins(),primary:pkg(),rebuild:pkg(),...options});},
    install:(approval,options={})=>{phase='install';return installOwner467RunnerWithApproval({...common,pins:selectedPins(),primary:pkg(),approval,
      claimWriteAttempt:async value=>{
        assert.deepEqual(value,{runId:802,workflowSha:head,mode:'install',jobId:882,workflowId:845,packageProofSha256:approval.packageApproval.packageProofSha256});
        assert.equal(attempt,false);
        attempt=true;
      },...options});}
  };
}

function successorFixture(){
  const f=fixture();
  f.event.inputs.mode='rebind';
  f.activeRun.run_number=7;
  const history=f.responses.get('actions/workflows/845/runs?per_page=50');
  const previous=[
    [52689341267,3,163062089823,'35f42b2fa538d4f1f9a3c7a2255744ab1d3f6036',18214604555,
      'sha256:392a2dac27ad98fdb04c1b4652cf5c9353f751b6c6b8735d5af6967bcb0ed8ae'],
    [52690654988,4,163066385405,'6ea3cd658ab2dfbe52e7f0413e83d490e8c2b32f',18216685284,
      'sha256:080a21005bef52dd6852ecb237a8b197d23f7b80925374b87648c90039b7e01f'],
    [52692791431,5,163073330137,'1f6017d66a04504534af7449e2c74f1f7790da16',18217120931,
      'sha256:fc43d5465adc76bfa929924d1a6791d4726fdab8cd8a36714650877412465d94'],
    [52694215306,6,163078006854,'2bcceae020f6d3fdf61dfeb4ee2559dc0b2c3dc0',18217351279,
      'sha256:c1fa432f754bc81e4ba2399b10b45544e4f123e4fbafa7b3ad6a511a9552f0c1']
  ];
  const skippedRun={...f.run(803,2),status:'completed',conclusion:'skipped'};
  history.workflow_runs.push(skippedRun);
  f.responses.set('actions/runs/803/attempts/1',skippedRun);
  f.responses.set('actions/runs/803/attempts/1/jobs?per_page=100',{total_count:1,jobs:[f.job(883,803,{
    status:'completed',conclusion:'skipped',steps:[]
  })]});
  const reviewed=previous.map(([id,number,jobId,priorHead,artifactId,digest])=>{
    const run={...f.run(id,number),head_sha:priorHead,status:'completed',conclusion:'success'};
    const job=f.job(jobId,id,{head_sha:priorHead,status:'completed',conclusion:'success',
      steps:[...stepNames,uploadStep].map(name=>({name,status:'completed',conclusion:'success'}))});
    const artifact={id:artifactId,name:'owner-467-runner-adapter-install-receipt-attempt-1',expired:false,digest,size_in_bytes:580,
      workflow_run:{id,head_sha:priorHead,head_branch:'main',repository_id:repoId,head_repository_id:repoId}};
    history.workflow_runs.push(run);
    f.responses.set(`actions/runs/${id}/attempts/1`,run);
    f.responses.set(`actions/runs/${id}/attempts/1/jobs?per_page=100`,{total_count:1,jobs:[job]});
    f.responses.set(`actions/runs/${id}/artifacts?per_page=100`,{total_count:1,artifacts:[artifact]});
    return {run,job,artifact};
  });
  history.total_count=history.workflow_runs.length;
  return {...f,history,reviewed};
}

test('three native phases bind registered workflow pins and identical builds to one create and readback',async()=>{
  const f=fixture();
  assert.deepEqual(await f.prepare(),pins);
  const approval=await f.approve();
  assert.equal(approval.workflowId,845);
  assert.equal(approval.jobId,882);
  assert.equal(approval.packageApproval.sourceCommit,backendSha);
  assert.deepEqual(f.operations,[]);
  const receipt=await f.install(approval);
  assert.equal(receipt.status,'OWNER_467_RUNNER_ADAPTER_INSTALLED');
  assert.equal(receipt.adapterReadbackVerified,true);
  assert.equal(receipt.entrySha256,approval.packageApproval.entrySha256);
  for(const field of ['workflowId','jobId','ready','epoch'])assert.equal(Object.hasOwn(receipt,field),false);
  assert.equal(f.operations.filter(([method])=>method==='POST').length,1);
});

test('wrong current protected workflow, repo, actor, or exact native job fail before provider access',async()=>{
  for(const [mutate,error] of [
    [f=>{f.env.GITHUB_ACTOR='github-actions[bot]';},/CONTEXT_DENIED/],
    [f=>{f.event.inputs.mode='CANCEL';},/CONTEXT_DENIED/],
    [f=>{f.env.QA_BROKER_WINDOW='maintenance';},/CONTEXT_DENIED/],
    [f=>{f.responses.get('branches/main').commit.sha='d'.repeat(40);},/PROTECTED_MAIN_CHANGED/],
    [f=>{f.responses.get('actions/workflows/owner-467-bot-sink.yml').id++;},/REGISTERED_WORKFLOW_CHANGED/],
    [f=>{f.activeRun.head_repository={id:1,full_name:repo};},/HISTORY_UNCONFIRMED/]
  ]){
    const f=fixture();mutate(f);
    await assert.rejects(f.prepare(),error);
    assert.deepEqual(f.operations,[]);
  }
});

test('native history must be complete and earlier first attempts must prove the create step was skipped',async()=>{
  for(const [modify,code] of [
    [f=>{const list=f.responses.get('actions/workflows/845/runs?per_page=50');
      list.workflow_runs.pop();list.total_count--;},/INSTALL_HISTORY_GAP/],
    [f=>{f.priorJob.steps[0].conclusion='failure';},/PRIOR_CREATE_POSSIBLE/],
    [f=>{f.responses.get('actions/runs/801/attempts/1').run_attempt=2;},/HISTORY_UNCONFIRMED|PRIOR_INSTALL_RUN_UNCONFIRMED/],
    [f=>{f.priorJob.name='other-job';},/INSTALL_JOB_UNCONFIRMED/]
  ]){
    const f=fixture();modify(f);
    await assert.rejects(f.prepare(),code);
    assert.deepEqual(f.operations,[]);
  }
});

test('successor preparation and approval accept only the exact completed protected predecessors',async()=>{
  const f=successorFixture();
  assert.deepEqual(await f.prepare(),recoveryPins);
  const approval=await f.approve();
  assert.equal(approval.mode,'rebind');
  assert.equal(approval.packageApproval.sourceCommit,recoveryBackend);
  assert.deepEqual(f.operations,[]);
});

test('successor refuses a missing or altered prior success, an extra prior effect and an extra job',async()=>{
  for(const [mutate,code] of [
    [f=>{f.activeRun.run_number--;f.history.workflow_runs.pop();f.history.total_count--;},/REVIEWED_INSTALL_HISTORY_UNVERIFIED/],
    [f=>{f.reviewed[1].run.head_sha='d'.repeat(40);},/REVIEWED_INSTALL_HISTORY_UNVERIFIED/],
    [f=>{f.reviewed[0].job.id++;},/REVIEWED_INSTALL_HISTORY_UNVERIFIED/],
    [f=>{f.reviewed[1].job.steps.at(-1).conclusion='failure';},/REVIEWED_INSTALL_HISTORY_UNVERIFIED/],
    [f=>{const jobs=f.responses.get('actions/runs/52690654988/attempts/1/jobs?per_page=100');
      jobs.jobs.push({...f.reviewed[1].job,id:9});jobs.total_count++;},/INSTALL_JOB_UNCONFIRMED/],
    [f=>{f.priorJob.steps[0].conclusion='success';},/PRIOR_CREATE_POSSIBLE/]
  ]){
    const f=successorFixture();mutate(f);
    await assert.rejects(f.prepare(),code);
    assert.deepEqual(f.operations,[]);
  }
});

test('successor checks each artifact metadata pin before provider or local write claim',async()=>{
  for(const index of [0,1,2,3]){
    const f=successorFixture();
    f.reviewed[index].artifact.digest='sha256:'+'1'.repeat(64);
    const approval=await f.approve();
    await assert.rejects(f.install(approval,{claimWriteAttempt:async()=>assert.fail('write claim before receipt verification')}),/PRIOR_ARTIFACT_UNVERIFIED/);
    assert.deepEqual(f.operations,[]);
  }
});

test('a failed workflow syntax push counts only if verified with no jobs and no artifacts',async()=>{
  for(const [jobs,artifacts] of [[[],[]],[[{id:12345}],[]],[[],[{id:12345}]]]){
    const f=fixture();
    const run=f.responses.get('actions/runs/801/attempts/1');
    Object.assign(run,{name:workflow,event:'push',head_branch:'feature/owner-467'});
    f.responses.set('actions/runs/801/attempts/1/jobs?per_page=100',{total_count:jobs.length,jobs});
    f.responses.set('actions/runs/801/artifacts?per_page=100',{total_count:artifacts.length,artifacts});
    if(jobs.length||artifacts.length)await assert.rejects(f.prepare(),/PRIOR_CREATE_POSSIBLE/);
    else await f.prepare();
    assert.deepEqual(f.operations,[]);
  }
});

test('approved package comparison rejects source, reproducibility, and final approval drift',async()=>{
  const first=fixture();
  await assert.rejects(first.approve({pins:{...pins,runnerWorkflowId:1}}),/REVIEWED_PINS_CHANGED/);
  await assert.rejects(first.approve({rebuild:first.pkg(Buffer.from('different source'))}),/INDEPENDENT_BUILD_MISMATCH/);
  const current=fixture(),approval=await current.approve();
  await assert.rejects(current.install({...approval,observedMs:clock-60001}),/APPROVAL_CHANGED/);
  await assert.rejects(current.install({...approval,jobId:883}),/APPROVAL_CHANGED/);
  await assert.rejects(current.install(approval,{primary:current.pkg(Buffer.from('different source'))}),/APPROVAL_CHANGED/);
  const {packageProofBytes,...primary}=current.pkg(),proof=JSON.parse(packageProofBytes);
  proof.sourceHashes['src/owner-467-runner-dispatch-qa/evidence.mjs']='e'.repeat(64);
  await assert.rejects(current.install(approval,{primary:{...primary,packageProofBytes:Buffer.from(JSON.stringify(proof))}}),/PACKAGE_SOURCE_UNPROVEN/);
  assert.deepEqual(current.operations,[]);
});

test('an exclusive local attempt must be acknowledged before any provider operation',async()=>{
  const f=fixture(),approval=await f.approve();
  await assert.rejects(f.install(approval,{claimWriteAttempt:async()=>{throw Error('already claimed');}}),/already claimed/);
  assert.deepEqual(f.operations,[]);
});

test('moving protected main during provider readback stops before creating the runner slug',async()=>{
  const f=fixture({driftBeforeCreate:true}),approval=await f.approve();
  await assert.rejects(f.install(approval),/PROTECTED_MAIN_CHANGED/);
  assert.deepEqual(f.operations.map(([method])=>method),['GET','GET']);
});

test('the recovery rebind refuses an unregistered workflow or an independently altered recovery proof',async()=>{
  const f=successorFixture();
  f.responses.get('actions/workflows/'+recoveryWorkflow).id++;
  await assert.rejects(f.prepare(),/RECOVERY_WORKFLOW_CHANGED/);
  const g=successorFixture();
  const primary=g.pkg(),proof=JSON.parse(primary.packageProofBytes);
  proof.recovery={...proof.recovery,execution:{...proof.recovery.execution,reserveJobSha:'b'.repeat(40)}};
  proof.recoverySha256=hash(JSON.stringify(proof.recovery));
  await assert.rejects(g.approve({primary:{...primary,packageProofBytes:Buffer.from(JSON.stringify(proof))}}),/PACKAGE_SOURCE_UNPROVEN/);
  assert.deepEqual(g.operations,[]);
});

test('read-only idle preflight refuses a competing Owner dispatch or a truncated inventory',async()=>{
  const urls=[];
  await requireIdleOwner467Dispatches(async url=>{
    urls.push(url);
    return {total_count:1,workflow_runs:[{id:1,workflow_id:20}]};
  });
  assert.equal(urls.length,5);
  await assert.rejects(requireIdleOwner467Dispatches(async url=>
    url.includes('queued')?{total_count:1,workflow_runs:[{id:2,workflow_id:473882175}]}:
      {total_count:0,workflow_runs:[]}),/OWNER_DISPATCH_NOT_IDLE/);
  await assert.rejects(requireIdleOwner467Dispatches(async()=>({total_count:101,workflow_runs:[]})),/GITHUB_INVENTORY_UNCONFIRMED/);
});
