import assert from 'node:assert/strict';
import test from 'node:test';
import {admissionInvocation} from '../scripts/release/mac-prehost-admission.mjs';
import {issueOwner472MacEvidence, parseOwner472Budget} from '../scripts/release/mac-owner472-admission.mjs';
import {qaFunction, qaProject, web} from '../scripts/release/locked-release.mjs';

const time = Date.parse('2026-12-31T08:02:00Z');
const lock = {frontendSha:'a'.repeat(40), backendSha:'b'.repeat(40)};
const source = {...lock, executionTree:'e'.repeat(40), workflowSha256:'c'.repeat(64)};
const repo = {id:1437417858, full_name:web, default_branch:'main', private:false};
const issue = {id:6867685641, number:472, state:'open', repository_url:'https://api.github.com/repos/'+web,
  user:{id:349383214, login:'hakaru4i-afk'}};
const env = {GITHUB_ACTIONS:'true',GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_REF:'refs/heads/main',
  GITHUB_REF_PROTECTED:'true',GITHUB_WORKFLOW_REF:web+'/.github/workflows/isolated-qa-oidc-browser.yml@refs/heads/main',
  GITHUB_REPOSITORY:web,GITHUB_REPOSITORY_ID:'1437417858',GITHUB_ACTOR:'hakaru4i-afk',GITHUB_ACTOR_ID:'349383214',
  GITHUB_TRIGGERING_ACTOR:'hakaru4i-afk',GITHUB_RUN_ID:'101',GITHUB_RUN_ATTEMPT:'1',GITHUB_SHA:'f'.repeat(40)};

function fixture() {
  const report = {schemaVersion:1,...lock,spec:'472:A:P1',deadline:'2026-12-31',stagingRunId:100,spendCapMicros:0,
    meters:['github-hosted-minutes','github-artifact-bytes','supabase-edge-invocations','supabase-egress',
      'supabase-log-ingestion','supabase-storage'].map(name=>({name,includedRemaining:60,plannedUpperBound:57,
      observedAt:'2026-12-31T08:00:00Z',periodEndsAt:'2027-01-01T00:00:00Z',observationSha256:'d'.repeat(64)}))};
  const inputs = {diagnostic_mode:'owner_task_intake',owner_task_confirmation:'ONE NEW OWNER TASK',
    owner_task_specs:report.spec,owner_task_deadline:report.deadline,owner_472_native_dispatch:'true',
    owner_472_budget_evidence:JSON.stringify(report)};
  const invocation = admissionInvocation('isolated-e2e',env,{inputs});
  const budget = parseOwner472Budget(inputs.owner_472_budget_evidence,lock,invocation.owner472,time);
  const live = {...lock,qaInputSha256:'b'.repeat(64),activeRuntimePair:{...lock,environment:'staging',productionAuthorized:false,
    apiProject:qaProject,apiFunction:qaFunction,apiDeploymentId:'fixture-deployment'}};
  const staging = {runId:'100',attempt:'1',live};
  const dependencies = {now:()=>time,read:async path=>{
    assert.ok(path === '' || path === '/issues/472');
    return path ? issue : repo;
  },attest:async ({lock:actual,budget:approved})=>{
    assert.deepEqual(actual,lock);
    assert.equal(approved.stagingRunId,100);
    return staging;
  }};
  const issuer = {invocation,source,lock,budget,frontend:'fixture-fe',backend:'fixture-be',env};
  return {inputs,report,staging,dependencies,issuer};
}

test('only the exact protected Owner 472 invocation selects same-run admission',()=>{
  const {inputs,issuer} = fixture();
  assert.equal(issuer.invocation.owner472.spec,'472:A:P1');
  for (const change of [
    {owner_task_specs:'467:A:P1'}, {owner_task_specs:'472:A:P3'}, {owner_task_deadline:'2026-02-31'},
    {owner_472_budget_evidence:''}, {broker_proof:'unexpected'}, {source_run_id:'100'},
    {owner_472_ack_payload:'unexpected'}, {diagnostic_mode:'owner_472_native_ack_courier'},
  ]) assert.throws(()=>admissionInvocation('isolated-e2e',env,{inputs:{...inputs,...change}}),/OWNER_472_INPUT/);
  assert.throws(()=>admissionInvocation('isolated-e2e',{...env,GITHUB_RUN_ATTEMPT:'2'},{inputs}),/OWNER_472_CONTEXT/);
  assert.throws(()=>admissionInvocation('isolated-e2e',{...env,GITHUB_REF_PROTECTED:'false'},{inputs}),/UNPROTECTED_REF/);
  assert.throws(()=>admissionInvocation('isolated-e2e',env,{inputs:{...inputs,owner_472_native_dispatch:'false'}}),/OWNER_SINGLE_JOB_CONTRACT/);
});

test('budget requires the exact staged pair, scope, free cap, all meters and a fresh manual observation',()=>{
  const {report,issuer} = fixture();
  const validate = change => parseOwner472Budget(JSON.stringify({...report,...change}),lock,issuer.invocation.owner472,time);
  assert.equal(validate({}).expiresAt,'2026-12-31T08:15:00.000Z');
  assert.throws(()=>validate({backendSha:'d'.repeat(40)}),/OWNER_472_BUDGET/);
  assert.throws(()=>validate({spendCapMicros:1}),/OWNER_472_BUDGET/);
  assert.throws(()=>validate({stagingRunId:0}),/OWNER_472_BUDGET/);
  assert.throws(()=>validate({meters:report.meters.slice(1)}),/OWNER_472_BUDGET/);
  assert.throws(()=>validate({meters:report.meters.map((meter,i)=>i?meter:{...meter,plannedUpperBound:56})}),/HOSTED_BUDGET/);
  assert.throws(()=>validate({meters:report.meters.map((meter,i)=>i?meter:{...meter,observedAt:'2026-12-31T07:00:00Z'})}),/BUDGET_STALE/);
});

test('same-run receipt binds the read-back exact Staging deployment and current protected invocation',async()=>{
  const {issuer,dependencies} = fixture();
  const proof = await issueOwner472MacEvidence(issuer,dependencies);
  assert.equal(proof.headSha,issuer.invocation.executionSha);
  assert.equal(proof.consumerRunId,101);
  assert.equal(proof.issue,472);
  assert.equal(proof.staging.runId,'100');
  assert.equal(proof.budgetDigest,issuer.budget.digest);
  assert.equal(proof.productionAuthorized,false);
  assert.deepEqual(proof.source,source);
});

test('same-run receipt rejects wrong provider scope or aged budget before granting admission',async()=>{
  const {issuer,dependencies,staging} = fixture();
  await assert.rejects(issueOwner472MacEvidence(issuer,{...dependencies,
    read:async path=>path?{...issue,state:'closed'}:repo}),/OWNER_472_ISSUE/);
  await assert.rejects(issueOwner472MacEvidence(issuer,{...dependencies,
    read:async path=>path?issue:{...repo,private:true}}),/OWNER_472_REPOSITORY/);
  for (const invalid of [
    {...staging,runId:'99'},
    {...staging,live:{...staging.live,activeRuntimePair:{...staging.live.activeRuntimePair,productionAuthorized:true}}},
    {...staging,live:{...staging.live,backendSha:'e'.repeat(40)}},
  ]) await assert.rejects(issueOwner472MacEvidence(issuer,{...dependencies,attest:async()=>invalid}),/STAGING_PROOF/);
  await assert.rejects(issueOwner472MacEvidence(issuer,{...dependencies,now:()=>Date.parse(issuer.budget.expiresAt)+1}),/BUDGET_STALE/);
});
