import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {awaitFixtureProbeSeed,installedFixture,reviewedProbeWrapper} from './owner-receiver-fixture-probe-plan.mjs';

const start=1798579680000;
const state={jobId:914,expiresMs:start+240000,querySha256:'c'.repeat(64),readbackQuery:'SELECT fixture state'};
const active={jobId:914};
const row=(state,observedMs=start)=>[{state,observed_ms:String(observedMs)}];

test('nested seed binds the outer job to the exact immutable reusable wrapper',()=>{
  const source=readFileSync(new URL('../../.github/workflows/owner-register-task-dispatch.yml',import.meta.url),'utf8');
  const expected='ab08b4ee2d72d0edbec23261e07762624a487eda';
  assert.equal(reviewedProbeWrapper(source),expected);
  assert.throws(()=>reviewedProbeWrapper(source.replace('@'+expected,'@main')),/WRAPPER_UNREVIEWED/);
  assert.throws(()=>reviewedProbeWrapper(source.replace('    name: reject-untrusted-ref','    name: probe')),/WRAPPER_UNREVIEWED/);
});

test('only the exact successful isolated installation artifact can bind the connector plan',async()=>{
  const project='ibclzdkxiozbzmniiygv',schema='freight_qa_ownerdispatch20261229',runId=52597527794;
  const workflowSha='91e6c4cfc0a296a416222bcf52be17fbe498672e';
  const repo={id:1437417858,full_name:'hakaru4i-afk/freight-quotes-web'},owner={id:349383214,login:'hakaru4i-afk'};
  const run={id:runId,path:'.github/workflows/isolated-owner-receiver-fixture.yml',head_sha:workflowSha,head_branch:'main',
    run_attempt:1,event:'workflow_dispatch',status:'completed',conclusion:'success',actor:owner,triggering_actor:owner,
    repository:repo,head_repository:repo};
  const job={id:162754651076,run_id:runId,run_attempt:1,head_sha:workflowSha,name:'provider-owner-receiver-fixture-install',
    status:'completed',conclusion:'success'};
  const artifact={id:18175344930,name:'owner-receiver-fixture-install-receipt-attempt-1',expired:false,size_in_bytes:100,
    digest:'sha256:8e1b2db10a224434d726dc9097906e3d4e754c9300f82626f04ed488a1c27929',
    workflow_run:{id:runId,repository_id:repo.id,head_repository_id:repo.id,head_branch:'main',head_sha:workflowSha}};
  const receipt={status:'OWNER_RECEIVER_FIXTURE_INSTALLED',project,schema,slug:'freight-owner-dispatch-receiver-fixture-qa',
    runId,workflowSha,attempt:1,productionAuthorized:false,claimWorkflowSha:'4c7512690ca14c9d992a12a60a8c2afb6890f86b',
    sourceReadbackSha256:'3344920d86a424addc3262edd666b0427d2d65e5d9fdabb865c803dccb5486ff',
    id:'00000000-0000-4000-8000-000000000057',version:0,provisionedOids:'5/123/124/125/126',provisioning:{databaseOid:'5'}};
  const read=async path=>({
    ['/actions/runs/'+runId]:run,
    ['/actions/runs/'+runId+'/attempts/1/jobs?per_page=100']:{total_count:1,jobs:[job]},
    ['/actions/runs/'+runId+'/artifacts?per_page=100']:{total_count:1,artifacts:[artifact]},
  })[path];
  const installed=await installedFixture(read,async observed=>{
    assert.equal(observed.digest,artifact.digest);
    return receipt;
  });
  assert.equal(installed.databaseOid,'5');
  assert.deepEqual(installed.oids,{schema_oid:'123',table_oid:'124',runner_oid:'125',seed_oid:'126'});
  await assert.rejects(installedFixture(read,async()=>({...receipt,provisioning:{databaseOid:'9'}})),/INSTALL_RECEIPT/);
  await assert.rejects(installedFixture(read,async()=>({...receipt,productionAuthorized:true})),/INSTALL_RECEIPT/);
});

test('synthetic seed gate observes pending then exact accepted while the same job remains active',async()=>{
  let now=start,reads=0,jobChecks=0;
  const result=await awaitFixtureProbeSeed({state,now:()=>now,pause:async ms=>{now+=ms;},
    readActive:async()=>{jobChecks++;return active;},readCatalogue:async query=>{
      assert.equal(query,state.readbackQuery);
      return row(++reads===1?'pending':'accepted',now);
    }});
  assert.deepEqual(result,{status:'OWNER_RECEIVER_FIXTURE_PROBE_SEED_CONFIRMED',observedMs:start+5000});
  assert.equal(jobChecks,2);
});

test('expired, ambiguous, stale or wrong-job state cannot enable the claimant',async()=>{
  const resolveWith=(overrides={})=>awaitFixtureProbeSeed({state,now:()=>start,readActive:async()=>active,
    readCatalogue:async()=>row('pending'),pause:async()=>{},...overrides});
  await assert.rejects(resolveWith({now:()=>state.expiresMs}),/SEED_READBACK_TIMEOUT/);
  await assert.rejects(resolveWith({readActive:async()=>({jobId:415})}),/PLAN_JOB_DRIFT/);
  await assert.rejects(resolveWith({readCatalogue:async()=>row('claimed')}),/SEED_READBACK_DRIFT/);
  await assert.rejects(resolveWith({readCatalogue:async()=>row('accepted',start-10000)}),/SEED_READBACK_DRIFT/);
  await assert.rejects(resolveWith({readCatalogue:async()=>[]}),/SEED_READBACK_DRIFT/);
  let reads=0;
  await assert.rejects(resolveWith({readCatalogue:async()=>{reads++;throw Error('catalogue unavailable');}}),/catalogue unavailable/);
  assert.equal(reads,1);
});
