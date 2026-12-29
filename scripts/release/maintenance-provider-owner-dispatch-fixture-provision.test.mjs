import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import test from 'node:test';
import {digest} from './locked-release.mjs';
import {provisionOwnerReceiverFixture as provision} from './maintenance-provider-owner-dispatch-fixture-provision.mjs';

const plannerFile=process.env.FIXTURE_PROVISION_PLANNER;
const joseFile=process.env.FIXTURE_PROVISION_JOSE;
const repo='hakaru4i-afk/freight-quotes-web';
const owner={id:349383214,login:'hakaru4i-afk'};
const repository={id:1437417858,full_name:repo};
const workflow='.github/workflows/maintenance-provider-bundle-only.yml';
const sha='a'.repeat(40);
const runId=52583265795;
const readbackId=runId+1;
const mode='owner-receiver-fixture-provision';
const readbackMode='owner-receiver-fixture-migration-readback';
const job='provider-owner-receiver-fixture-provision';
const audience='freight-owner-dispatch-fixture-provision';
const issuer='https://token.actions.githubusercontent.com';
const workflowRef=repo+'/'+workflow+'@refs/heads/main';
const subject='repo:hakaru4i-afk@349383214/freight-quotes-web@1437417858:environment:isolated-qa';
const title='Maintenance provider '+mode+' ';
const project='ibclzdkxiozbzmniiygv';
const env={GITHUB_ACTIONS:'true',GITHUB_REPOSITORY:repo,GITHUB_REPOSITORY_ID:'1437417858',
  GITHUB_WORKFLOW_REF:workflowRef,GITHUB_JOB:job,GITHUB_REF:'refs/heads/main',GITHUB_REF_PROTECTED:'true',
  GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_ACTOR:owner.login,GITHUB_ACTOR_ID:String(owner.id),
  GITHUB_TRIGGERING_ACTOR:owner.login,RUNNER_ENVIRONMENT:'github-hosted',GITHUB_RUN_ATTEMPT:'1',
  GITHUB_SHA:sha,GITHUB_RUN_ID:String(runId),GH_TOKEN:'fixture-github-read-token',
  FQ_TASK25_DB_READ_TOKEN:'fixture-database-read-token',
  ACTIONS_ID_TOKEN_REQUEST_URL:'https://pipelines.actions.githubusercontent.com/token',ACTIONS_ID_TOKEN_REQUEST_TOKEN:'fixture-oidc-request'};
const event={ref:'main',inputs:{mode}};
const artifactId=123456;
const artifactDigest='sha256:'+'c'.repeat(64);

test('unprotected attempts refuse before fetching credentials or a catalogue',async()=>{
  for(const patch of [{GITHUB_RUN_ATTEMPT:'2'},{GITHUB_REF_PROTECTED:'false'},{GITHUB_JOB:'provider-owner-receiver-fixture-bundle'},
    {GITHUB_ACTOR_ID:'11'},{GITHUB_TRIGGERING_ACTOR:'someone-else'},{FQ_TASK25_DB_READ_TOKEN:''}]){
    await assert.rejects(provision({phase:'prepare',env:{...env,...patch},event,fetcher:()=>assert.fail('provider request')}),/CONTEXT_DENIED/);
  }
  await assert.rejects(provision({phase:'execute',env,event,fetcher:()=>assert.fail('provider request')}),/PHASE_DENIED/);
});

async function fixture(scenario='valid'){
  const planner=await import(pathToFileURL(plannerFile).href);
  const library=await import(pathToFileURL(joseFile).href);
  const {publicKey,privateKey}=await library.generateKeyPair('RS256');
  const publicJwk=await library.exportJWK(publicKey);
  const now=Date.now();
  const token=await new library.SignJWT({environment:'isolated-qa',repository:repo,repository_id:String(repository.id),
    repository_owner_id:String(owner.id),actor:owner.login,actor_id:String(owner.id),event_name:'workflow_dispatch',
    runner_environment:'github-hosted',ref:'refs/heads/main',ref_type:'branch',ref_protected:true,workflow_ref:workflowRef,
    sha,workflow_sha:sha,job_workflow_ref:workflowRef,job_workflow_sha:sha,run_id:String(runId),run_attempt:'1'})
    .setProtectedHeader({alg:'RS256'}).setIssuer(issuer).setAudience(scenario==='wrong-audience'?'other':audience)
    .setSubject(subject).setIssuedAt().setNotBefore('0s').setExpirationTime('60s').sign(privateKey);
  const jose={jwtVerify:library.jwtVerify,createRemoteJWKSet:url=>{
    assert.equal(url.href,issuer+'/.well-known/jwks');
    return library.createLocalJWKSet({keys:[publicJwk]});
  }};
  const run={id:runId,path:workflow,head_branch:'main',head_sha:sha,event:'workflow_dispatch',run_attempt:1,
    run_number:25,status:'in_progress',conclusion:null,display_title:title+runId,
    repository,head_repository:repository,actor:owner,triggering_actor:owner};
  const subjectJob={id:73281,name:job,status:'in_progress',conclusion:null,run_id:runId,run_attempt:1,head_sha:sha};
  const readback={...run,id:readbackId,run_number:26,display_title:'Maintenance provider '+readbackMode+' '+readbackId};
  const readbackJob={...subjectJob,id:73282,run_id:readbackId};
  const saved=new Map();
  const files={read:async name=>saved.get(name),write:async(name,value)=>{
    if(saved.has(name))throw Error('exclusive write blocked');
    saved.set(name,value);
  }};
  const flags={owner:true,isolated_policies:true,restricted_runner:true,restricted_seed:true,
    narrow_grants:true,private_schema:true,single_table:true};
  const absent={observed_ms:String(now-5),database_name:'postgres',database_oid:'12',schema_oid:null,
    table_oid:null,runner_oid:null,seed_oid:null,ownership_proof:null,migration_count:scenario==='history-exists'?1:0};
  const databaseRequests=[];
  let readingBack=false;
  const fetcher=async(url,request)=>{
    const target=new URL(url);
    assert.equal(request.redirect,'error');
    if(target.hostname==='pipelines.actions.githubusercontent.com'){
      assert.equal(target.searchParams.get('audience'),audience);
      if(scenario==='oidc-denied')return Response.json({}, {status:403});
      return Response.json({value:token});
    }
    const root='/repos/'+repo;
    if(target.hostname==='api.github.com'){
      assert.equal(request.headers.Authorization,'Bearer fixture-github-read-token');
      if(target.pathname===root+'/branches/main'){
        if(scenario==='main-denied')return Response.json({}, {status:403});
        return Response.json({name:'main',protected:true,commit:{sha}});
      }
      assert.equal(request.method,'GET');
      const completed={...run,status:'completed',conclusion:'success'};
      if(target.pathname===root+'/actions/runs/'+runId)return Response.json(readingBack?completed:run);
      if(target.pathname===root+'/actions/runs/'+readbackId)return Response.json(readback);
      if(target.pathname===root+'/actions/runs/'+runId+'/attempts/1/jobs'){
        return Response.json({total_count:1,jobs:[readingBack?{...subjectJob,status:'completed',conclusion:'success'}:subjectJob]});
      }
      if(target.pathname===root+'/actions/runs/'+readbackId+'/attempts/1/jobs')return Response.json({total_count:1,jobs:[readbackJob]});
      const old={...completed,id:runId-1,run_number:24,display_title:title+(runId-1),conclusion:scenario==='earlier-closed'?'failure':'success'};
      if(target.pathname===root+'/actions/workflows/maintenance-provider-bundle-only.yml/runs'){
        assert.equal(target.searchParams.get('event'),'workflow_dispatch');
        const runs=readingBack?[readback,completed]:[run];
        if(['earlier','earlier-closed'].includes(scenario))runs.push(old);
        return Response.json({total_count:runs.length,workflow_runs:runs});
      }
      if(target.pathname===root+'/actions/runs/'+old.id)return Response.json(old);
      if(target.pathname===root+'/actions/runs/'+old.id+'/artifacts')return Response.json({total_count:0,artifacts:[]});
      assert.equal(target.pathname,root+'/actions/runs/'+runId+'/artifacts');
      if(scenario==='artifacts-denied')return Response.json({}, {status:403});
      const artifact={id:artifactId,name:'owner-receiver-fixture-migration-plan-'+digest(saved.get('migration.sql'))+'-12',
        expired:false,digest:artifactDigest,workflow_run:{id:runId,repository_id:repository.id,head_repository_id:repository.id,
          head_branch:'main',head_sha:scenario==='artifact-drift'?'d'.repeat(40):sha}};
      return Response.json({total_count:1,artifacts:[artifact]});
    }
    assert.equal(target.origin,'https://api.supabase.com');
    assert.equal(target.pathname,'/v1/projects/'+project+'/database/query/read-only');
    assert.equal(request.method,'POST');
    assert.equal(request.headers.Authorization,'Bearer fixture-database-read-token');
    const body=JSON.parse(request.body);
    assert.deepEqual(Object.keys(body),['query','disable_statement_timeout']);
    assert.equal(body.disable_statement_timeout,false);
    assert.match(body.query,/FROM supabase_migrations\.schema_migrations/);
    databaseRequests.push(body.query);
    if(!readingBack){
      assert.ok(body.query.includes(planner.fixtureHostedMigrationCatalogueQuery));
      if(scenario==='database-denied')return Response.json({}, {status:403});
      return Response.json([absent],{status:201});
    }
    assert.ok(body.query.includes(planner.fixtureHostedMigrationConfirmationQuery));
    assert.ok(body.query.includes(digest(saved.get('migration.sql'))));
    return Response.json([{...absent,observed_ms:String(now),schema_oid:'13',table_oid:'14',runner_oid:'15',seed_oid:'16',
      ownership_proof:scenario==='grant-drift'?{...flags,narrow_grants:false}:flags,initial_markers:scenario!=='marker-drift',
      migration_count:scenario==='duplicate-history'?2:1,migration_version:'20261229192222',migration_sql_matches:scenario!=='sql-drift'}]);
  };
  const runPhase=phase=>{
    readingBack=phase==='readback';
    return provision({phase,env:{...env,GITHUB_RUN_ID:String(readingBack?readbackId:runId)},
      event:readingBack?{ref:'main',inputs:{mode:readbackMode}}:event,files,planner,jose,fetcher,now:()=>now});
  };
  return {runPhase,databaseRequests,saved};
}

test('publishes the immutable QA migration plan and independently confirms prior external application',
  {skip:!plannerFile||!joseFile},async()=>{
    const f=await fixture();
    const {artifactName}=await f.runPhase('prepare');
    const sql=f.saved.get('migration.sql');
    const plan=JSON.parse(f.saved.get('plan.json'));
    assert.match(sql,/^DO \$owner_dispatch_fixture\$/);
    assert.equal(artifactName,'owner-receiver-fixture-migration-plan-'+digest(sql)+'-12');
    assert.equal(plan.migrationSqlSha256,digest(sql));
    assert.equal(plan.productionAuthorized,false);
    assert.equal(f.databaseRequests.length,1);
    assert.deepEqual(await f.runPhase('readback'),{status:'OWNER_DISPATCH_FIXTURE_PROVISION_CONFIRMED'});
    const proof=JSON.parse(f.saved.get('proof.json'));
    assert.equal(proof.initialMarkers,true);
    assert.equal(proof.edgeInstalled,false);
    assert.equal(proof.productionAuthorized,false);
    assert.equal(proof.oids.seed_oid,'16');
    assert.equal(proof.plan.artifactDigest,artifactDigest);
    assert.equal(proof.runId,readbackId);
    assert.equal(proof.jobId,73282);
    assert.equal(f.databaseRequests.length,2);
  });

test('failed unpublished plans can be recovered, while published plans, wrong claims and existing history block preparation',
  {skip:!plannerFile||!joseFile},async()=>{
    const recovered=await fixture('earlier-closed');
    assert.ok((await recovered.runPhase('prepare')).artifactName);
    for(const [scenario,error] of [['earlier',/EARLIER_ATTEMPT/],['wrong-audience',/OIDC_DENIED/],
      ['history-exists',/MIGRATION_HISTORY_PRESENT/]]){
      const f=await fixture(scenario);
      await assert.rejects(f.runPhase('prepare'),error);
      assert.equal(f.saved.size,0);
    }
  });

test('refuses to confirm unbound history, provider rows, drifted provenance or incomplete roles and markers',
  {skip:!plannerFile||!joseFile},async()=>{
    for(const [scenario,error] of [['artifact-drift',/PLAN_ARTIFACT_UNVERIFIED/],['sql-drift',/MIGRATION_READBACK_UNVERIFIED/],
      ['duplicate-history',/MIGRATION_READBACK_UNVERIFIED/],['grant-drift',/MIGRATION_READBACK_UNVERIFIED/],
      ['marker-drift',/MIGRATION_READBACK_UNVERIFIED/]]){
      const f=await fixture(scenario);
      await f.runPhase('prepare');
      await assert.rejects(f.runPhase('readback'),error);
      assert.equal(f.saved.has('proof.json'),false);
    }
  });

test('identifies the denied route without requiring an Edge token or publishing a proof',
  {skip:!plannerFile||!joseFile},async()=>{
    for(const [scenario,error] of [['main-denied',/GITHUB_MAIN_HTTP_403/],['oidc-denied',/OIDC_HTTP_403/],
      ['database-denied',/DATABASE_CATALOGUE_HTTP_403/]]){
      const f=await fixture(scenario);
      await assert.rejects(f.runPhase('prepare'),error);
      assert.equal(f.saved.size,0);
    }
    const f=await fixture('artifacts-denied');
    await f.runPhase('prepare');
    await assert.rejects(f.runPhase('readback'),/GITHUB_PLAN_ARTIFACTS_HTTP_403/);
    assert.equal(f.saved.has('proof.json'),false);
  });
