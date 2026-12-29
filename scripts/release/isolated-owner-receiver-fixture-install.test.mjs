import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {installReceiverFixtureWithEvidence,verifyReceiverFixtureInstallEvidence} from './isolated-owner-receiver-fixture-install.mjs';

const workflow='.github/workflows/isolated-owner-receiver-fixture.yml';
const install='provider-owner-receiver-fixture-install';
const step='Install and independently verify the isolated QA receiver';
const repo={id:1437417858,full_name:'hakaru4i-afk/freight-quotes-web'};
const owner={id:349383214,login:'hakaru4i-afk'},sha='a'.repeat(40);
const env={GITHUB_ACTIONS:'true',GITHUB_REPOSITORY:repo.full_name,GITHUB_REPOSITORY_ID:String(repo.id),GITHUB_JOB:install,
  GITHUB_WORKFLOW_REF:repo.full_name+'/'+workflow+'@refs/heads/main',GITHUB_REF:'refs/heads/main',GITHUB_REF_PROTECTED:'true',
  GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_ACTOR:owner.login,GITHUB_ACTOR_ID:String(owner.id),
  GITHUB_TRIGGERING_ACTOR:owner.login,RUNNER_ENVIRONMENT:'github-hosted',GITHUB_RUN_ATTEMPT:'1',GITHUB_SHA:sha,GITHUB_RUN_ID:'7124'};
const event={ref:'main',inputs:{mode:'install'}};
const run=(id,number,overrides={})=>({id,run_number:number,run_attempt:1,head_branch:'main',head_sha:sha,path:workflow,
  event:'workflow_dispatch',status:'in_progress',conclusion:null,display_title:'Isolated Owner receiver fixture install / '+id,
  repository:repo,head_repository:repo,actor:owner,triggering_actor:owner,...overrides});
const current=run(7124,4,{created_at:'2026-12-29T22:20:00Z'});
const prior=run(7120,3,{status:'completed',conclusion:'failure'});
const list=(key,values)=>({total_count:values.length,[key]:values});

function verifyHistory(conclusion,totalCount,{provision=[],jobs=[],artifacts=[],receipt}={}){
  const inventory=list('workflow_runs',[{...prior,run_attempt:2},current]);
  if(totalCount!==undefined)inventory.total_count=totalCount;
  const responses={
    'workflows/isolated-owner-receiver-fixture.yml/runs':inventory,
    'runs/7120/attempts/1':prior,
    'runs/7120/attempts/1/jobs':list('jobs',[{id:914,run_id:prior.id,run_attempt:1,head_sha:sha,name:install,
      status:'completed',conclusion:'failure',steps:[{name:step,conclusion}]}]),
    'workflows/maintenance-provider-bundle-only.yml/runs':list('workflow_runs',provision),
    'runs/7110/attempts/1/jobs':list('jobs',jobs),
    'runs/7110/artifacts':list('artifacts',artifacts),
  };
  return verifyReceiverFixtureInstallEvidence({env,event,token:'synthetic',verifySource:()=>true,
    loadArtifact:artifact=>{
      assert.equal(artifact.id,641);
      assert.ok(receipt,'wrong history cannot reach artifact');
      return receipt;
    },fetcher:async(url,request)=>{
      const target=new URL(url);
      assert.equal(target.origin,'https://api.github.com');
      assert.equal(request.headers.Authorization,'Bearer synthetic');
      assert.equal(request.method,undefined);
      assert.equal(request.redirect,'error');
      const path=target.pathname.replace('/repos/'+repo.full_name+'/actions/','');
      assert.ok(Object.hasOwn(responses,path),'unexpected GitHub request '+path);
      return Response.json(responses[path]);
    }});
}

test('installer refuses ambiguous prior attempts, incomplete history and missing provisioning receipt',async()=>{
  for(const conclusion of ['success','failure','cancelled','timed_out',undefined]){
    await assert.rejects(verifyHistory(conclusion),/INSTALL_PRIOR_WRITE_POSSIBLE/);
  }
  await assert.rejects(verifyHistory('skipped',51),/INVENTORY_INCOMPLETE/);
  await assert.rejects(verifyHistory('skipped'),/PROVISION_RUN_UNPROVEN/);
});

test('one protected migration readback binds the verified artifact, database and all four OIDs',async()=>{
  const head='b'.repeat(40),digest='sha256:'+'c'.repeat(64),id=7110,jobId=915,artifactId=641;
  const provision=run(id,7,{path:'.github/workflows/maintenance-provider-bundle-only.yml',head_sha:head,
    status:'completed',conclusion:'success',display_title:'Maintenance provider owner-receiver-fixture-migration-readback '+id,
    created_at:'2026-12-29T22:00:00Z'});
  const job={id:jobId,run_id:id,run_attempt:1,head_sha:head,name:'provider-owner-receiver-fixture-provision',
    status:'completed',conclusion:'success',steps:[{name:'Read back the isolated migration record and schema',conclusion:'success'}]};
  const artifact={id:artifactId,name:'owner-receiver-fixture-provision-proof-attempt-1',expired:false,digest,size_in_bytes:100,
    workflow_run:{id,repository_id:repo.id,head_repository_id:repo.id,head_branch:'main',head_sha:head}};
  const receipt={status:'OWNER_DISPATCH_FIXTURE_PROVISION_CONFIRMED',project:'ibclzdkxiozbzmniiygv',
    schema:'freight_qa_ownerdispatch20261229',runId:id,jobId,workflowSha:head,databaseOid:'5',observedMs:Date.now(),
    migrationName:'qa_owner_dispatch_receiver_fixture_20261229',migrationVersion:'20261229192205',
    initialMarkers:true,edgeInstalled:false,productionAuthorized:false,
    plan:{runId:7100,jobId:911,workflowSha:head,databaseOid:'5',artifactId:640,artifactDigest:digest,migrationSqlSha256:'d'.repeat(64)},
    oids:{schema_oid:'123',table_oid:'124',runner_oid:'125',seed_oid:'126'}};
  const input={provision:[provision],jobs:[job],artifacts:[artifact],receipt};
  const evidence=await verifyHistory('skipped',undefined,input);
  assert.equal(evidence.provisioning.artifactId,artifactId);
  assert.equal(evidence.provisioning.artifactDigest,digest);
  assert.deepEqual(evidence.provisioning.receipt.oids,receipt.oids);
  await assert.rejects(verifyHistory('skipped',undefined,{...input,artifacts:[{...artifact,digest:null}]}),/PROVISION_ARTIFACT_UNPROVEN/);
  await assert.rejects(verifyHistory('skipped',undefined,{...input,receipt:{...receipt,jobId:920}}),/PROVISION_RECEIPT_IDENTITY/);
  await assert.rejects(verifyHistory('skipped',undefined,{...input,receipt:{...receipt,initialMarkers:false}}),/PROVISIONING_RECEIPT_REQUIRED/);
  await assert.rejects(installReceiverFixtureWithEvidence({env,event,evidence,now:evidence.checkedAt+60001,
    fetcher:async()=>assert.fail('provider touched for stale evidence')}),/INSTALL_EVIDENCE_INVALID/);
});

test('protected workflow scopes package build, receipt verification, catalogue read and the legacy installer',()=>{
  const source=readFileSync(new URL('../../'+workflow,import.meta.url),'utf8');
  assert.match(source,/workflow_dispatch:/);
  assert.match(source,/group: owner-portal-production-release/);
  assert.match(source,/github\.ref_protected/);
  assert.match(source,/github\.run_attempt == 1/);
  assert.match(source,/name: isolated-qa/);
  assert.match(source,/deployment: false/);
  assert.match(source,/ref: 1e35220558013c1ce7da702bdf89033aaa4cc850/);
  assert.match(source,/ref: f2043254b01b57adce97d0481769fa091bfe4ee1/);
  assert.match(source,/vars\.FREIGHT_QA_BROKER_WINDOW == ''/);
  const [before,installer]=source.split('\n      - name: '+step);
  assert.ok(before.includes('isolated-owner-receiver-fixture-install.mjs verify'));
  assert.ok(!before.includes('SUPABASE_ACCESS_TOKEN')&&!before.includes('FQ_TASK25_DB_READ_TOKEN'));
  assert.match(installer,/SUPABASE_ACCESS_TOKEN: \$\{\{ secrets\.SUPABASE_ACCESS_TOKEN \}\}/);
  assert.match(installer,/FQ_TASK25_DB_READ_TOKEN: \$\{\{ secrets\.FQ_TASK25_DB_READ_TOKEN \}\}/);
  assert.match(installer,/isolated-owner-receiver-fixture-install\.mjs install /);
  assert.doesNotMatch(source,/npx supabase|supabase functions deploy|upload-pages-artifact|actions: write/);
});
