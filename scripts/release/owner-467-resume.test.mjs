import assert from 'node:assert/strict';
import test from 'node:test';
import {restoreOwner467Branch as restore} from './owner-467-resume.mjs';
import {stagingPairBytes} from './locked-qa-runtime.mjs';

const repo='hakaru4i-afk/freight-quotes-web';
const originalRun=52297025930,originalJob=161734890643,artifactId=18051316815;
const intakeJob=161734275497,intakeArtifactId=18051615996;
const stageRun=52632583448,stageJob=162875282288,stageArtifactId=18190269188;
const stageSha='709b534eb4cdec903dee690a73ca0d0cec630d83';
const originalSha='398e06b8531653f4db42293ac12075da557d01ff',base='a'.repeat(40),runId=52599999901;
const branch='owner-task/17ae1c47-371f-409a-8fea-3b97b21f3a8b',ref='refs/heads/'+branch;
const owner={id:349383214,login:'hakaru4i-afk'},repository={id:1437417858,full_name:repo};
const qaProject='ibclzdkxiozbzmniiygv',qaFunction='freight-api-qa-rc20261110';
const apiId='0d4cedaf-3bcd-487b-b820-7b6a0b8d5a82';
const stagingUrl='https://hakaru4i-afk.github.io/freight-quotes-web/test/';
const stagePair={schemaVersion:1,environment:'staging',productionAuthorized:false,
  frontendSha:'fca0c22ea9fa4f630dc72c3e4997a1cba9304e9a',backendSha:'6cddebe066eebe6d1c07876d7349eae9acf023d2',
  apiProject:qaProject,apiFunction:qaFunction,apiVersion:99,apiDeploymentId:[qaProject,apiId,99].join('_'),
  assets:{'index.html':'a'.repeat(64)}};
const stage={kind:'qa-staging',runId:String(stageRun),attempt:'1',workflowSha:stageSha,frontendSha:stagePair.frontendSha,
  backendSha:stagePair.backendSha,sourceCommit:stagePair.backendSha,function:qaFunction,stagingUrl,version:99,activeRuntimePair:stagePair};
const github='https://api.github.com/repos/'+repo, workflow='.github/workflows/owner-467-resume.yml';
const source='github:freight-quotes-web:issue:6864729242';
const identityDigest='429f22c30514a0a56e6ed30356102ac6b66a1c92927b6b649d812a3e7ac6bb32';
const artifactDigest='sha256:33be3681cd97c297bf680028690133fb9be15a4bf55ca0679792fd3c21375be3';
const intakeDigest='sha256:6fb38bfe70d6e581067ae728e5c4f6fdbfdeda956c64ac5bd393083ccd9e2a28';
const stageDigest='sha256:7da4dd8af19a3ec018e9115f9a406c8cdfce133be9d9db79e9a7f3f258bdb2a9';
const pastPrHead='de2999c56f7ce16fccda77c61349f69943810e7a';
const pastMerge='82f1b016817776bb1926ede9b1b8627e10dbbccd';
const restored={run:52692924323,job:163073766812,base:'1f6017d66a04504534af7449e2c74f1f7790da16',id:18215494327,
  digest:'sha256:6bc263820aec6c6c225ac26bd1faf1f5e58835c7e1e617c68f397e5d8bce4483'};
const workflowId=473538694,workflowTitle='Protected existing Owner 467 branch restoration';
const sourceStep='Verify the exact reviewed sources and exercise the branch guard';
const effectStep='Reconcile the original intake and restore the missing exact ref';
const uploadStep='Record the exact branch and protected base';
const updatePath='/git/refs/heads/'+branch;
const clock=Date.parse('2026-12-30T06:30:00Z');
const scope={GITHUB_ACTIONS:'true',GITHUB_REPOSITORY:repo,GITHUB_REPOSITORY_ID:String(repository.id),
  GITHUB_WORKFLOW_REF:repo+'/'+workflow+'@refs/heads/main',GITHUB_JOB:'restore-owner-467-branch',
  GITHUB_REF:'refs/heads/main',GITHUB_REF_PROTECTED:'true',GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_ACTOR:owner.login,
  GITHUB_ACTOR_ID:String(owner.id),GITHUB_TRIGGERING_ACTOR:owner.login,RUNNER_ENVIRONMENT:'github-hosted',
  GITHUB_RUN_ATTEMPT:'1',GITHUB_RUN_ID:String(runId),GITHUB_SHA:base,GH_TOKEN:'fixture-github-token',
  FQ_TASK25_DB_READ_TOKEN:'fixture-catalogue-token'};
const event={ref:'main',inputs:{confirmation:'RESTORE OWNER 467 BRANCH'}};
const row={record_id:'GH-FE-467',source_key:source,register_name:'developments',deadline:'2027-01-04',decision:'in_progress',
  dispatch_status:'pending',github_branch:branch,github_base_sha:null,github_run_id:null,last_error:'',feedback_status:'in_progress',
  sender_role:'owner',category:'F',priority:'P1',technical_minimum:'full_protected_acceptance',canonical_branch:true,
  identity_digest:identityDigest,journal_exists:false};
const commonRun={head_branch:'main',event:'workflow_dispatch',run_attempt:1,actor:owner,triggering_actor:owner,
  repository,head_repository:repository};
const old={schemaVersion:1,state:'ISOLATED_OWNER_TASK_GITHUB_HANDOFF',productionAuthorized:false,workflowRunId:String(originalRun),
  issue:467,issueId:6864729242,branch,baseSha:originalSha,nativeIdentityDigest:identityDigest};
const intakeTask={issue:467,issueId:6864729242,branch,identityDigest,
  classification:{category:'F',effectiveCategory:'F',priority:'P1',technicalMinimum:'full_protected_acceptance'}};
const intake={schemaVersion:1,state:'ISOLATED_OWNER_TASKS_STARTED',productionAuthorized:false,project:qaProject,apiFunction:qaFunction,
  apiDeploymentId:[qaProject,apiId,97].join('_'),frontendSha:'0f84cf0181ec2cd767b76a5ae111a96a959a662f',
  backendSha:'e5249711718ff587e31fbd3b09fafba9f266b79f',workflowRunId:String(originalRun),workflowHead:originalSha,
  deadline:'2027-01-04',tasks:[{issue:552},intakeTask]};
const jobRecord=(id,name,run,sha)=>({id,name,status:'completed',conclusion:'success',run_id:run,run_attempt:1,head_sha:sha});
const zipRecord=(id,name,digest,size,run,sha)=>({id,name,expired:false,digest,size_in_bytes:size,
  workflow_run:{id:run,head_sha:sha,head_branch:'main',repository_id:repository.id,head_repository_id:repository.id}});

function fixture(scenario='valid',advancing=false){
  const posts=[];
  const observed={catalogue:0,pages:0,artifacts:[]};
  let created=false,mainReads=0,refReads=0;
  const fetcher=async(url,request)=>{
    const parsed=new URL(url);
    assert.equal(request.redirect,'error');
    if(parsed.hostname==='hakaru4i-afk.github.io'){
      assert.equal(parsed.href,stagingUrl+'active-runtime-pair.json?locked-qa='+clock);
      assert.equal(request.headers,undefined);
      assert.equal(request.method,undefined);
      observed.pages++;
      const drift=(scenario==='pages-drift'&&observed.pages===2)||(scenario==='pages-drift-after-create'&&observed.pages===3);
      return new Response(stagingPairBytes(drift?{...stagePair,assets:{}}:stagePair));
    }
    if(parsed.hostname==='api.supabase.com'){
      observed.catalogue++;
      assert.equal(url,'https://api.supabase.com/v1/projects/ibclzdkxiozbzmniiygv/database/query/read-only');
      assert.equal(request.method,'POST');
      assert.equal(request.headers.authorization,'Bearer fixture-catalogue-token');
      const body=JSON.parse(request.body);
      assert.deepEqual(Object.keys(body),['query','disable_statement_timeout']);
      assert.match(body.query,/^SELECT /);
      assert.match(body.query,/FROM freight_qa_rc20261110\.owner_register_execution/);
      assert.doesNotMatch(body.query,/\b(UPDATE|DELETE|INSERT|CREATE|GRANT)\b/);
      const result={...row,...(scenario==='journal'?{journal_exists:true}:{}),...(scenario==='policy'?{priority:'P0'}:{}),
        ...(scenario==='role'?{sender_role:'admin'}:{}),intent_exists:scenario==='intent',
        phase:scenario==='frozen'?'frozen-standard':'1',epoch:scenario==='epoch-drift'?'2':'1'};
      return Response.json([result],{status:201});
    }
    assert.ok(url.startsWith(github+'/'));
    assert.equal(request.headers.authorization,'Bearer fixture-github-token');
    const path=url.slice(github.length);
    if(path===updatePath){
      assert.equal(advancing,true);
      assert.equal(request.method,'PATCH');
      assert.deepEqual(JSON.parse(request.body),{sha:base,force:false});
      assert.equal(observed.catalogue,2);
      assert.equal(refReads,2);
      posts.push(path);
      created=true;
      if(scenario==='advance-unknown')throw Error('response lost');
      if(scenario==='advance-nack')return Response.json({message:'Reference update denied'},{status:422});
      return Response.json({ref,object:{type:'commit',sha:base}});
    }
    if(path==='/git/refs'){
      assert.equal(advancing,false);
      assert.equal(request.method,'POST');
      assert.deepEqual(JSON.parse(request.body),{ref,sha:base});
      assert.equal(observed.pages,2);
      assert.equal(observed.catalogue,2);
      posts.push(path);
      created=true;
      if(scenario==='ambiguous')throw Error('response lost');
      return Response.json({ref},{status:201});
    }
    assert.equal(request.method,'GET');
    if(path==='/git/ref/heads/'+branch&&advancing){
      refReads++;
      const drift=scenario==='already-new'||(scenario==='last-ref-drift'&&refReads===2);
      const sha=drift?base:created&&scenario!=='readback-drift'?base:restored.base;
      return Response.json({ref,object:{type:'commit',sha}});
    }
    if(path==='/git/ref/heads/'+branch)return created||scenario==='occupied'?Response.json({ref,object:{type:'commit',sha:base}}):
      Response.json({}, {status:404});
    if(path==='/branches/main')return Response.json({name:'main',protected:true,
      commit:{sha:++mainReads===2&&scenario==='main-drift'?'b'.repeat(40):base}});
    if(path==='/issues/467')return Response.json({id:6864729242,number:467,html_url:'https://github.com/'+repo+'/issues/467',
      repository_url:github,state:scenario==='closed'?'closed':'open',user:owner,updated_at:'2026-12-29T19:00:00Z'});
    if(path==='/pulls/563')return Response.json({number:563,merged:true,state:'closed',user:owner,
      head:{ref:branch,sha:pastPrHead,repo:repository},merge_commit_sha:pastMerge});
    if(path==='/compare/'+pastMerge+'...'+base+'?per_page=1&page=2')return Response.json({status:'ahead',behind_by:0,
      base_commit:{sha:pastMerge},merge_base_commit:{sha:pastMerge}});
    if(path==='/compare/'+restored.base+'...'+base+'?per_page=1&page=2')return Response.json({status:scenario==='not-descendant'?'diverged':'ahead',
      behind_by:0,base_commit:{sha:restored.base},merge_base_commit:{sha:restored.base}});
    if(path==='/actions/runs/'+runId)return Response.json({...commonRun,id:runId,path:workflow,workflow_id:workflowId,
      display_title:workflowTitle,head_sha:base,status:'in_progress',conclusion:null});
    if(path==='/actions/runs/'+runId+'/attempts/1/jobs?per_page=100')return Response.json({total_count:1,jobs:[{
      ...jobRecord(999,'restore-owner-467-branch',runId,base),status:'in_progress',conclusion:null,steps:[
        {name:sourceStep,status:'completed',conclusion:'success'},
        {name:effectStep,status:scenario==='active-job-drift'?'queued':'in_progress',conclusion:null}]
    }]});
    const restoredPath='/actions/runs/'+restored.run;
    if(path===restoredPath)return Response.json({...commonRun,id:restored.run,path:workflow,workflow_id:workflowId,
      actor:{...owner,type:'User'},triggering_actor:{...owner,type:'User'},display_title:workflowTitle,head_sha:restored.base,
      status:'completed',conclusion:scenario==='prior-run-failed'?'failure':'success'});
    if(path===restoredPath+'/attempts/1/jobs?per_page=100')return Response.json({total_count:1,jobs:[{
      ...jobRecord(restored.job,'restore-owner-467-branch',restored.run,restored.base),steps:[
        {name:effectStep,status:'completed',conclusion:'success'},
        {name:uploadStep,status:'completed',conclusion:scenario==='prior-job-failed'?'failure':'success'}]
    }]});
    if(path===restoredPath+'/artifacts?per_page=100')return Response.json({total_count:1,artifacts:[
      zipRecord(restored.id,'owner-467-branch-proof-attempt-1',scenario==='prior-artifact-drift'?'sha256:'+'1'.repeat(64):restored.digest,
        773,restored.run,restored.base)]});
    const originalPath='/actions/runs/'+originalRun;
    const stagePath='/actions/runs/'+stageRun;
    if(path===originalPath)return Response.json({...commonRun,id:originalRun,path:'.github/workflows/isolated-qa-oidc-browser.yml',
      display_title:'Isolated Owner task intake',head_sha:originalSha,status:'completed',conclusion:'success'});
    if(path===stagePath)return Response.json({...commonRun,id:stageRun,
      path:scenario==='stage-workflow'?workflow:'.github/workflows/locked-qa-staging.yml',
      display_title:'Locked QA staging only',head_sha:stageSha,status:'completed',conclusion:'success'});
    if(path===originalPath+'/attempts/1/jobs?per_page=100')return Response.json({total_count:2,jobs:[
      jobRecord(intakeJob,scenario==='intake-job'?'register-elsewhere':'isolated-owner-task-intake',originalRun,originalSha),
      jobRecord(originalJob,'isolated-owner-task-handoff (467)',originalRun,originalSha)]});
    if(path===stagePath+'/attempts/1/jobs?per_page=100')return Response.json({total_count:1,jobs:[
      jobRecord(stageJob,'verify',scenario==='stage-job'?originalRun:stageRun,stageSha)]});
    if(path===originalPath+'/artifacts?per_page=100')return Response.json({total_count:2,artifacts:[
      zipRecord(artifactId,'isolated-owner-task-handoff-467-52297025930',
        scenario==='artifact'?'sha256:'+'b'.repeat(64):artifactDigest,459,originalRun,originalSha),
      {...zipRecord(intakeArtifactId,'isolated-owner-task-intake-52297025930',intakeDigest,795,originalRun,originalSha),
        expired:scenario==='intake-expired'}]});
    assert.equal(path,stagePath+'/artifacts?per_page=100');
    return Response.json({total_count:1,artifacts:[
      zipRecord(stageArtifactId,'locked-staging-attestation-attempt-1',stageDigest,1674,
        scenario==='stage-zip'?originalRun:stageRun,stageSha)]});
  };
  const loadArtifact=async (artifact,name)=>{
    observed.artifacts.push([artifact.id,name]);
    if(artifact.id===artifactId){
      assert.equal(name,'isolated-owner-task-handoff.json');
      return old;
    }
    if(artifact.id===intakeArtifactId){
      assert.equal(name,'isolated-owner-task-intake.json');
      return scenario==='intake-receipt'?{...intake,tasks:[intake.tasks[0],{...intakeTask,identityDigest:'0'.repeat(64)}]}:intake;
    }
    if(artifact.id===restored.id){
      assert.equal(name,'owner-467-branch-proof.json');
      return {status:'OWNER_467_BRANCH_RECONCILED',runId:restored.run,workflowSha:restored.base,baseSha:restored.base,
        branch,issueId:6864729242,issueNumber:467,issueUrl:'https://github.com/'+repo+'/issues/467',
        nativeIdentityDigest:scenario==='prior-proof-drift'?'0'.repeat(64):identityDigest,
        branchVerified:true,crmDispatchVerified:false,productionAuthorized:false};
    }
    assert.equal(artifact.id,stageArtifactId);
    assert.equal(name,'locked-staging-attestation.json');
    return scenario==='stage-receipt'?{...stage,activeRuntimePair:{...stagePair,apiVersion:97}}:stage;
  };
  const selectedEvent=advancing?{...event,inputs:{confirmation:'FAST-FORWARD OWNER 467 BRANCH'}}:event;
  const run=(patch={})=>restore({env:scope,event:selectedEvent,fetcher,now:()=>clock,loadArtifact,...patch});
  return {run,posts,observed};
}

test('creates only the canonical branch at the protected base and reconciles ambiguous responses',async()=>{
  for(const [scenario,status] of [['valid',201],['ambiguous',null]]){
    const f=fixture(scenario);
    const result=await f.run();
    assert.deepEqual(f.posts,['/git/refs']);
    assert.equal(result.branch,branch);
    assert.equal(result.baseSha,base);
    assert.equal(result.createStatus,status);
    assert.equal(result.crmDispatchVerified,false);
    assert.equal(result.intakeArtifactId,intakeArtifactId);
    assert.equal(result.stagingPages.attestationArtifactId,stageArtifactId);
    assert.equal(f.observed.pages,3);
    assert.equal(f.observed.catalogue,3);
    assert.deepEqual(f.observed.artifacts,[
      [intakeArtifactId,'isolated-owner-task-intake.json'],[artifactId,'isolated-owner-task-handoff.json'],
      [stageArtifactId,'locked-staging-attestation.json']
    ]);
    assert.equal(result.productionAuthorized,false);
  }
});

test('fast-forwards exactly one existing canonical ref after fresh native and Staging checks',async()=>{
  const f=fixture('valid',true);
  const result=await f.run();
  assert.deepEqual(f.posts,[updatePath]);
  assert.equal(result.status,'OWNER_467_BRANCH_RECONCILED');
  assert.equal(result.branch,branch);
  assert.equal(result.baseSha,base);
  assert.equal(result.refOperation,'fast-forward');
  assert.equal(result.previousBaseSha,restored.base);
  assert.equal(result.previousRestoreRunId,restored.run);
  assert.equal(result.previousRestoreArtifactId,restored.id);
  assert.equal(result.updateStatus,200);
  assert.equal(result.crmDispatchVerified,false);
  assert.equal(result.productionAuthorized,false);
  assert.equal(f.observed.catalogue,3);
  assert.deepEqual(f.observed.artifacts.at(-1),[restored.id,'owner-467-branch-proof.json']);
});

test('fast-forward refuses stale evidence, moved refs, non-descendants and existing CRM dispatch state',async()=>{
  const cases=[['not-descendant','RESTORATION_ANCESTRY_CHANGED'],['prior-run-failed','RESTORATION_RUN_CHANGED'],
    ['prior-job-failed','RESTORATION_JOB_CHANGED'],['prior-artifact-drift','RESTORATION_ARTIFACT_CHANGED'],
    ['prior-proof-drift','RESTORATION_RECEIPT_CHANGED'],['already-new','EXISTING_BRANCH_CHANGED'],
    ['last-ref-drift','EXISTING_BRANCH_CHANGED'],['main-drift','MAIN_CHANGED'],['active-job-drift','ACTIVE_RESTORE_JOB_CHANGED'],['journal','CRM_TASK_CHANGED'],
    ['intent','CRM_DISPATCH_STATE_CHANGED'],['frozen','CRM_DISPATCH_STATE_CHANGED'],['epoch-drift','CRM_DISPATCH_STATE_CHANGED']];
  for(const [scenario,code] of cases){
    const f=fixture(scenario,true);
    await assert.rejects(f.run(),new RegExp(code));
    assert.deepEqual(f.posts,[]);
  }
});

test('fast-forward never repeats an uncertain or unverified update',async()=>{
  for(const [scenario,code] of [['advance-unknown','BRANCH_ADVANCE_OUTCOME_UNKNOWN'],['advance-nack','BRANCH_ADVANCE_ACK_UNVERIFIED'],
    ['readback-drift','BRANCH_RECONCILIATION_REQUIRED']]){
    const f=fixture(scenario,true);
    await assert.rejects(f.run(),new RegExp(code));
    assert.deepEqual(f.posts,[updatePath]);
  }
});

test('closed issue, changed policy, existing journal, artifact or main drift fail before any write',async()=>{
  for(const [scenario,code] of [['closed','ISSUE_CHANGED'],['policy','CRM_TASK_CHANGED'],['journal','CRM_TASK_CHANGED'],
    ['artifact','INTAKE_ARTIFACT_CHANGED'],['occupied','EXPECTED_BRANCH_ABSENT'],['main-drift','MAIN_CHANGED']]){
    const f=fixture(scenario);
    await assert.rejects(f.run(),new RegExp(code));
    assert.deepEqual(f.posts,[]);
  }
});

test('rejects changed original identity, non-Owner role and unrelated or expired evidence before any write',async()=>{
  const cases=[['intake-job','INTAKE_JOB_CHANGED'],['intake-expired','INTAKE_ARTIFACT_CHANGED'],
    ['intake-receipt','INTAKE_RECEIPT_CHANGED'],['role','CRM_TASK_CHANGED'],['stage-workflow','STAGING_RUN_CHANGED'],
    ['stage-job','STAGING_RUN_CHANGED'],['stage-zip','STAGING_ARTIFACT_CHANGED'],['stage-receipt','STAGING_RECEIPT_CHANGED'],
    ['pages-drift','SERVED_STAGING_PAIR_CHANGED']];
  for(const [scenario,code] of cases){
    const f=fixture(scenario);
    await assert.rejects(f.run(),new RegExp(code));
    assert.deepEqual(f.posts,[]);
  }
});

test('changed served Staging after creation yields no verified result and performs no additional write',async()=>{
  const f=fixture('pages-drift-after-create');
  await assert.rejects(f.run(),/SERVED_STAGING_PAIR_CHANGED/);
  assert.deepEqual(f.posts,['/git/refs']);
});

test('unprotected or restarted runs perform no provider calls',async()=>{
  for(const env of [{...scope,GITHUB_RUN_ATTEMPT:'2'},{...scope,GITHUB_REF_PROTECTED:'false'}]){
    await assert.rejects(fixture().run({env,fetcher:()=>assert.fail('provider call')}),/CONTEXT_DENIED/);
  }
});
