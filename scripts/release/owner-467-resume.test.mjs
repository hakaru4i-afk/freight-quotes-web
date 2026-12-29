import assert from 'node:assert/strict';
import test from 'node:test';
import {restoreOwner467Branch as restore} from './owner-467-resume.mjs';

const repo='hakaru4i-afk/freight-quotes-web';
const originalRun=52297025930,originalJob=161734890643,artifactId=18051316815;
const originalSha='398e06b8531653f4db42293ac12075da557d01ff',base='a'.repeat(40),runId=52599999901;
const branch='owner-task/17ae1c47-371f-409a-8fea-3b97b21f3a8b',ref='refs/heads/'+branch;
const owner={id:349383214,login:'hakaru4i-afk'},repository={id:1437417858,full_name:repo};
const wire={frontendSha:'1f1e84b959ddef51684f522e80f081692888a70b',backendSha:'c7115d838505feae0421122c97033a9e29df4764'};
const github='https://api.github.com/repos/'+repo, workflow='.github/workflows/owner-467-resume.yml';
const source='github:freight-quotes-web:issue:6864729242';
const identityDigest='429f22c30514a0a56e6ed30356102ac6b66a1c92927b6b649d812a3e7ac6bb32';
const artifactDigest='sha256:33be3681cd97c297bf680028690133fb9be15a4bf55ca0679792fd3c21375be3';
const pastPrHead='de2999c56f7ce16fccda77c61349f69943810e7a';
const pastMerge='82f1b016817776bb1926ede9b1b8627e10dbbccd';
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

function fixture(scenario='valid'){
  const posts=[];
  let created=false,mainReads=0;
  const fetcher=async(url,request)=>{
    const parsed=new URL(url);
    assert.equal(request.redirect,'error');
    if(parsed.hostname==='api.supabase.com'){
      assert.equal(url,'https://api.supabase.com/v1/projects/ibclzdkxiozbzmniiygv/database/query/read-only');
      assert.equal(request.method,'POST');
      assert.equal(request.headers.authorization,'Bearer fixture-catalogue-token');
      const body=JSON.parse(request.body);
      assert.deepEqual(Object.keys(body),['query','disable_statement_timeout']);
      assert.match(body.query,/^SELECT /);
      assert.match(body.query,/FROM freight_qa_rc20261110\.owner_register_execution/);
      assert.doesNotMatch(body.query,/\b(UPDATE|DELETE|INSERT|CREATE|GRANT)\b/);
      return Response.json([{...row,...(scenario==='journal'?{journal_exists:true}:{}),...(scenario==='policy'?{priority:'P0'}:{})}],{status:201});
    }
    assert.ok(url.startsWith(github+'/'));
    assert.equal(request.headers.authorization,'Bearer fixture-github-token');
    const path=url.slice(github.length);
    if(path==='/git/refs'){
      assert.equal(request.method,'POST');
      assert.deepEqual(JSON.parse(request.body),{ref,sha:base});
      posts.push(path);
      created=true;
      if(scenario==='ambiguous')throw Error('response lost');
      return Response.json({ref},{status:201});
    }
    assert.equal(request.method,'GET');
    if(path==='/git/ref/heads/'+branch)return created||scenario==='occupied'?Response.json({ref,object:{type:'commit',sha:base}}):
      Response.json({}, {status:404});
    if(path==='/branches/main')return Response.json({name:'main',protected:true,
      commit:{sha:++mainReads===2&&scenario==='main-drift'?'b'.repeat(40):base}});
    if(path==='/issues/467')return Response.json({id:6864729242,number:467,html_url:'https://github.com/'+repo+'/issues/467',
      repository_url:github,state:scenario==='closed'?'closed':'open',user:owner,updated_at:'2026-12-29T19:00:00Z'});
    if(path==='/pulls/563')return Response.json({number:563,merged:true,state:'closed',user:owner,
      head:{ref:branch,sha:pastPrHead,repo:repository},merge_commit_sha:pastMerge});
    if(path==='/compare/'+pastMerge+'...'+base+'?per_page=1')return Response.json({status:'ahead',behind_by:0,
      base_commit:{sha:pastMerge},merge_base_commit:{sha:pastMerge}});
    if(path==='/actions/runs/'+runId)return Response.json({...commonRun,id:runId,path:workflow,head_sha:base,status:'in_progress',conclusion:null});
    const originalPath='/actions/runs/'+originalRun;
    if(path===originalPath)return Response.json({...commonRun,id:originalRun,path:'.github/workflows/isolated-qa-oidc-browser.yml',
      head_sha:originalSha,status:'completed',conclusion:'success'});
    if(path===originalPath+'/attempts/1/jobs?per_page=100')return Response.json({total_count:1,jobs:[{id:originalJob,
      name:'isolated-owner-task-handoff (467)',status:'completed',conclusion:'success',run_id:originalRun,run_attempt:1,head_sha:originalSha}]});
    assert.equal(path,originalPath+'/artifacts?per_page=100');
    return Response.json({total_count:1,artifacts:[{id:artifactId,name:'isolated-owner-task-handoff-467-52297025930',
      expired:false,digest:scenario==='artifact'?'sha256:'+'b'.repeat(64):artifactDigest,size_in_bytes:459,
      workflow_run:{id:originalRun,head_sha:originalSha,head_branch:'main',repository_id:repository.id,head_repository_id:repository.id}}]});
  };
  const run=(patch={})=>restore({env:scope,event,lock:wire,fetcher,now:()=>Date.parse('2026-12-29T20:00:00Z'),
    loadArtifact:async artifact=>{assert.equal(artifact.id,artifactId);return old;},...patch});
  return {run,posts};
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
    assert.equal(result.productionAuthorized,false);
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

test('unprotected or restarted runs perform no provider calls',async()=>{
  for(const env of [{...scope,GITHUB_RUN_ATTEMPT:'2'},{...scope,GITHUB_REF_PROTECTED:'false'}]){
    await assert.rejects(fixture().run({env,fetcher:()=>assert.fail('provider call')}),/CONTEXT_DENIED/);
  }
});
