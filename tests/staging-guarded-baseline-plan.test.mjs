import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {digest, qaFunction, qaProject, qaRun, web} from '../scripts/release/locked-release.mjs';
import {
  baselinePlanInvocation, buildGuardedBaselinePlan, installGuardedBaseline, validateBaselinePlanReview, verifyFreshPagesHandoff, verifyGuardedBaselinePackage, verifyInstalledPublicApi,
} from '../scripts/release/staging-guarded-baseline-plan.mjs';

const workflowSha = 'a'.repeat(40);
const issuerCommit = 'b'.repeat(40);
const workflow = '.github/workflows/locked-qa-staging.yml';
const ref = 'refs/heads/main';
const owner = {login: 'hakaru4i-afk', id: 349383214};
const repo = {full_name: web, id: 1437417858};
const now = Date.parse('2027-01-01T12:15:00Z');
const selector = '80:90:' + digest('native artifact');
const env = {
  GITHUB_ACTIONS: 'true', GITHUB_REPOSITORY: web, GITHUB_REPOSITORY_ID: String(repo.id),
  GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_REF: ref, GITHUB_REF_PROTECTED: 'true',
  GITHUB_ACTOR: owner.login, GITHUB_ACTOR_ID: String(owner.id), GITHUB_TRIGGERING_ACTOR: owner.login,
  GITHUB_SHA: workflowSha, GITHUB_WORKFLOW_SHA: workflowSha, GITHUB_WORKFLOW_REF: web + '/' + workflow + '@' + ref,
  GITHUB_JOB: 'plan-guarded-baseline', GITHUB_RUN_ID: '123', GITHUB_RUN_ATTEMPT: '1', RUNNER_ENVIRONMENT: 'self-hosted',
  RUNNER_OS: 'macOS', RUNNER_ARCH: 'ARM64', QA_BROKER_WINDOW: '',
};
const inputs = {confirmation: 'STAGING ONLY', guarded_baseline_receipt: selector, owner_single_task_staging: 'false'};
const invocation = baselinePlanInvocation(env, {ref, inputs});
const entry = Buffer.from('guarded target');
const config = Buffer.from('{"imports":{}}');
const target = {
  frontendSha: '1'.repeat(40), frontendTree: '2'.repeat(40), backendSha: '3'.repeat(40), backendTree: '4'.repeat(40),
  entrySha256: digest(entry), configSha256: digest(config),
};
const baseline = {
  schemaVersion: 1, scope: 'isolated-storage-legacy-predecessor', project: qaProject, apiFunction: qaFunction, qaRun,
  frontendSha: '5'.repeat(40), backendSha: '6'.repeat(40),
  apiDeploymentId: qaProject + '_b3c806fc-41aa-4f22-8151-294af613bc3a_99', apiBundleSha256: digest('legacy bundle'),
  entrySha256: digest('legacy entry'), configSha256: digest('legacy config'),
};
const review = {
  schemaVersion: 1, issuerCommit, baseline, target,
  issuer: {sourceFiles: [{path: 'scripts/release/staging-write-window-evidence.mjs', blob: 'c'.repeat(40)}]},
};
const nativeRun = {
  id: invocation.runId, workflow_id: 430050506, path: workflow, head_sha: workflowSha, head_branch: 'main',
  event: 'workflow_dispatch', run_attempt: 1, status: 'in_progress', conclusion: null, created_at: '2027-01-01T12:14:00Z',
  display_title: 'Guarded Staging baseline plan / ' + selector,
  repository: repo, head_repository: repo, actor: owner, triggering_actor: owner,
};

function authority() {
  return structuredClone({
    run: {id: invocation.issuerRunId, head_sha: issuerCommit, run_attempt: 1, conclusion: 'success',
      run_started_at: '2027-01-01T12:08:00Z', updated_at: '2027-01-01T12:13:00Z'},
    cutoff: {purpose: 'baseline-bootstrap', id: 'cutoff-42', epoch: 42, windowId: 'window-8',
      observedAt: '2027-01-01T12:12:00Z', expiresAt: '2027-01-01T12:20:00Z',
      stageWorkflowSha: workflowSha, consumerRunId: null},
    baseline, target,
    writeWindow: {cutoffId: 'cutoff-42', epoch: 42, windowId: 'window-8', markerValue: 'closed:42',
      cutoffEvidenceSha256: digest('cutoff'), rollbackPackageSha256: digest('prior archive'),
      rollbackRestoreEvidenceSha256: digest('verified restoration')},
    quota: {spendCapMicros: 0, meters: [{name: 'github-artifact-bytes', plannedUpperBound: 8192, includedRemaining: 8192}]},
  });
}

function readConsumer(runs = [nativeRun]) {
  return async path => {
    if (path === '/actions/runs/' + invocation.runId) return nativeRun;
    assert.match(path, /^\/actions\/workflows\/430050506\/runs\?/);
    return {total_count: runs.length, workflow_runs: runs};
  };
}

function plan(evidence = authority(), overrides = {}) {
  return buildGuardedBaselinePlan({
    review, invocation, loadEvidence: async (policy, binding) => {
      assert.equal(policy, review.issuer);
      assert.equal(binding, invocation);
      return evidence;
    }, verifyLive: async value => value, readConsumer: readConsumer(), now: () => now, ...overrides,
  });
}

test('the first guarded baseline selector requires a distinct native protected Owner Mac attempt', () => {
  assert.equal(invocation.artifactId, 90);
  for (const changed of [{confirmation: 'RECOVER STAGING'}, {owner_single_task_staging: 'true'},
    {owner_single_stage_receipt: '467:' + selector}, {guarded_baseline_receipt: '467:' + selector},
    {isolated_candidate: true}, {recovery_run: '123'}, {selection_commit: issuerCommit}]) {
    assert.throws(() => baselinePlanInvocation(env, {ref, inputs: {...inputs, ...changed}}), /PLAN_CONTEXT/);
  }
  for (const changed of [{GITHUB_RUN_ATTEMPT: '2'}, {GITHUB_REF_PROTECTED: 'false'}, {GITHUB_ACTOR_ID: '5'},
    {GITHUB_TRIGGERING_ACTOR: 'somebody'}, {GITHUB_JOB: 'mac-prehost-admission'}, {QA_BROKER_WINDOW: 'recovery'}]) {
    assert.throws(() => baselinePlanInvocation({...env, ...changed}, {ref, inputs}), /PLAN_CONTEXT/);
  }
  assert.throws(() => validateBaselinePlanReview(undefined), /PLAN_REVIEW/);
});

test('authentic scoped evidence and current matching boundary produce only a pinned installation plan', async () => {
  const result = await plan();
  assert.equal(result.state, 'AUTHENTICATED_BASELINE_INSTALL_PLAN');
  assert.deepEqual(result.target, target);
  assert.deepEqual(result.baseline, baseline);
  assert.deepEqual(result.cutoff, {id: 'cutoff-42', epoch: 42, windowId: 'window-8', expiresAt: '2027-01-01T12:20:00Z'});
  assert.equal(result.issuerArchiveSha256, invocation.archiveSha256);
  assert.equal(result.packageBytesVerified, false);
  assert.equal(result.applyAuthorized, false);
  assert.equal(result.productionAuthorized, false);
});

test('a changed target, ordinary custody cutoff, duplicate receipt, bad marker or missing quota fail before provider read', async () => {
  const reads = {verifyLive: () => assert.fail('provider verification should not be attempted')};
  const changed = authority();
  changed.target.backendTree = '7'.repeat(40);
  await assert.rejects(plan(changed, reads), /PLAN_EXACT_PACKAGE/);
  const wrongScope = authority();
  wrongScope.cutoff.purpose = 'owner-single';
  await assert.rejects(plan(wrongScope, reads), /PLAN_CUTOFF/);
  await assert.rejects(plan(authority(), {...reads, readConsumer: readConsumer([nativeRun, {...nativeRun, id: 124}])}),
    /PLAN_RECEIPT_ALREADY_USED/);
  const wrongMarker = authority();
  wrongMarker.writeWindow.markerValue = 'open';
  await assert.rejects(plan(wrongMarker, reads), /PLAN_WRITE_WINDOW/);
  const noAllowance = authority();
  noAllowance.quota.meters[0].plannedUpperBound = 0;
  await assert.rejects(plan(noAllowance, reads), /PLAN_ARTIFACT_BUDGET/);
});

test('the plan fails closed on an unconfirmed live observation or an expired cutoff', async () => {
  await assert.rejects(plan(authority(), {verifyLive: async () => undefined}), /PLAN_LIVE_BOUNDARY/);
  let current = now;
  await assert.rejects(plan(authority(), {now: () => current, verifyLive: async evidence => {
    current = Date.parse(evidence.cutoff.expiresAt);
    return evidence;
  }}), /PLAN_CUTOFF/);
});

test('the independent local package check compares both exact bytes', () => {
  assert.deepEqual(verifyGuardedBaselinePackage(target, entry, config),
    {entrySha256: target.entrySha256, configSha256: target.configSha256});
  assert.throws(() => verifyGuardedBaselinePackage(target, Buffer.from('different code'), config), /PLAN_PACKAGE_BYTES/);
  assert.throws(() => verifyGuardedBaselinePackage(target, entry, Buffer.from('{}')), /PLAN_PACKAGE_BYTES/);
});

test('the workflow keeps baseline plans isolated from generic staging, custody and Pages writes', () => {
  const document = readFileSync(new URL('../.github/workflows/locked-qa-staging.yml', import.meta.url), 'utf8');
  const job = name => document.split('\n  ' + name + ':\n')[1].split(/\n  [\w-]+:\n/)[0];
  const bootstrap = job('plan-guarded-baseline');
  assert.match(bootstrap, /github.run_attempt == 1 && inputs.confirmation == 'STAGING ONLY'/);
  assert.match(bootstrap, /name: guarded-baseline-install-plan-attempt-1/);
  assert.doesNotMatch(bootstrap, /actions\/deploy-pages|admission-digest|locked-staging-attestation|prepare-api|pages: write/);
  assert.match(job('mac-prehost-admission'), /inputs.guarded_baseline_receipt == ''/);
  assert.match(job('prepare-owner467-selection'), /inputs.guarded_baseline_receipt == ''/);
  for (const existing of ['prepare', 'deploy', 'verify', 'rollback-api', 'rollback-pages']) {
    assert.match(job(existing), /needs:.*mac-prehost-admission/);
  }
});

function executorFixture() {
  const evidence = authority();
  evidence.cutoff.expiresAt = '2027-01-01T12:25:00Z';
  evidence.applyLease = {
    mode:'exclusive-staging-api-and-pages-writer', releaseMode:'explicit-after-terminal-readback',
    expectedDeploymentId:baseline.apiDeploymentId, cutoffId:evidence.cutoff.id, epoch:evidence.cutoff.epoch,
    stageWorkflowSha:workflowSha, targetBundleSha256:digest('new provider blob'),
    evidenceSha256:digest('actual native authority fixture'), exclusiveUntil:'2027-01-01T12:26:00Z',
    pagesWindow:{mode:'staging-pages-native-review-v1',repositoryId:1437417858,environmentId:25601666917,
      stageWorkflowSha:workflowSha,cutoffId:evidence.cutoff.id,epoch:evidence.cutoff.epoch,controlSha256:digest('native Pages fixture')},
    qaPatWindow:{mode:'staging-qa-pat-native-review-v1',repositoryId:1437417858,environmentId:26931716941,
      stageWorkflowSha:workflowSha,cutoffId:evidence.cutoff.id,epoch:evidence.cutoff.epoch,controlSha256:digest('native QA PAT fixture')},

  };
  const deployment = {project:qaProject,function:qaFunction,id:baseline.apiDeploymentId.split('_')[1],
    version:100,bundle:evidence.applyLease.targetBundleSha256};
  const calls = [];
  return {
    evidence, invocation:{...invocation, apply:true}, entry, config, now:()=>now, calls, deployment,
    preflight:async ()=>calls.push('preflight'), recordAttempt:async ()=>calls.push('reserve'),
    submit:async ()=>calls.push('submit'), readInstalled:async ()=>{calls.push('read');return deployment;},
  };
}

test('executor rejects absent authority, stale lease, altered package, and lost reservation before POST', async () => {
  const missing = executorFixture();
  delete missing.evidence.applyLease;
  await assert.rejects(installGuardedBaseline(missing), /PROVIDER_EXCLUSIVE_LEASE_REQUIRED/);
  assert.deepEqual(missing.calls, []);
  const badMode = executorFixture();
  badMode.evidence.applyLease.releaseMode = 'automatic-on-timeout';
  await assert.rejects(installGuardedBaseline(badMode), /PROVIDER_EXCLUSIVE_LEASE_REQUIRED/);
  assert.deepEqual(badMode.calls, []);
  const stale = executorFixture();
  stale.evidence.cutoff.expiresAt = new Date(now+1000).toISOString();
  await assert.rejects(installGuardedBaseline(stale), /PROVIDER_EXCLUSIVE_LEASE_REQUIRED/);
  assert.deepEqual(stale.calls, []);
  const modified = executorFixture();
  modified.entry = Buffer.from('unreviewed API');
  await assert.rejects(installGuardedBaseline(modified), /PACKAGE_BYTES/);
  assert.deepEqual(modified.calls, []);
  const existing = executorFixture();
  existing.recordAttempt = async () => {throw Error('attempt already recorded');};
  await assert.rejects(installGuardedBaseline(existing), /already recorded/);
  assert.deepEqual(existing.calls, ['preflight']);
});

test('executor submits once and trusts only terminal read-back for the exact next provider version', async () => {
  const fixture = executorFixture();
  fixture.submit = async () => {fixture.calls.push('submit');throw Error('connection lost');};
  assert.equal(await installGuardedBaseline(fixture), fixture.deployment);
  assert.deepEqual(fixture.calls, ['preflight','reserve','submit','read']);
  for (const replace of [{version:99}, {version:101}, {bundle:digest('unexpected')}]) {
    const uncertain = executorFixture();
    Object.assign(uncertain.deployment,replace);
    await assert.rejects(installGuardedBaseline(uncertain), /INSTALL_OUTCOME_UNVERIFIED/);
    assert.deepEqual(uncertain.calls, ['preflight','reserve','submit','read']);
  }
});

test('executor mode is explicit and cannot reuse an ordinary plan invocation', () => {
  const applyInputs = {...inputs, guarded_baseline_apply:'true'};
  assert.throws(() => baselinePlanInvocation(env,{ref, inputs:applyInputs}), /PLAN_CONTEXT/);
  assert.equal(baselinePlanInvocation({...env,GITHUB_JOB:'apply-guarded-baseline'},{ref,inputs:applyInputs}).apply,true);
  const stableTarget = Object.fromEntries(Object.entries(review.target).slice(0,4));
  assert.equal(validateBaselinePlanReview({...review,target:stableTarget}).target,stableTarget);
});

test('API mutation requires a Pages lease for the same cutoff, epoch and protected revision', async () => {
  for (const edit of [binding => delete binding.controlSha256, binding => binding.epoch++,
    binding => binding.stageWorkflowSha = 'd'.repeat(40)]) {
    const fixture = executorFixture();
    edit(fixture.evidence.applyLease.pagesWindow);
    await assert.rejects(installGuardedBaseline(fixture), /STAGING_PAGES_WINDOW_INVALID_CUTOFF_BINDING/);
    assert.deepEqual(fixture.calls,[]);
  }
});

test('API install stops before reservation when the QA PAT window is missing or belongs to another cutoff', async () => {
  for (const change of [undefined,{cutoffId:'another-cutoff'},{environmentId:25601666917}]) {
    const fixture = executorFixture();
    fixture.evidence.applyLease.qaPatWindow = change && {...fixture.evidence.applyLease.qaPatWindow,...change};
    await assert.rejects(installGuardedBaseline(fixture), /STAGING_QA_PAT_INVALID_CUTOFF_BINDING/);
    assert.deepEqual(fixture.calls,[]);
  }
});

test('Pages rejects an older database and API readback after a separate approval delay', () => {
  const valid = {checkedAt:new Date(now-30_000).toISOString(),expiresAt:new Date(now+240_000).toISOString()};
  verifyFreshPagesHandoff(valid,now);
  for (const value of [{checkedAt:new Date(now-180_001).toISOString()},
    {checkedAt:new Date(now+1).toISOString()},{expiresAt:new Date(now+119_999).toISOString()}]) {
    assert.throws(()=>verifyFreshPagesHandoff({...valid,...value},now),/PAGES_HANDOFF_EXPIRED_OR_CHANGED/);
  }
});

test('Pages readback rejects a different public Staging API before publication', async () => {
  const handoff = {backendSha:target.backendSha,deploymentId:baseline.apiDeploymentId};
  const exact = {ok:true,projectRef:qaProject,qaRun,environment:'staging',...handoff};
  const read = value => async url => {
    assert.equal(url,'https://'+qaProject+'.supabase.co/functions/v1/'+qaFunction+'/health');
    return new Response(JSON.stringify(value));
  };
  await verifyInstalledPublicApi(handoff,read(exact));
  for (const wrong of [{deploymentId:'previous'}, {backendSha:baseline.backendSha}, {environment:'production'}]) {
    await assert.rejects(verifyInstalledPublicApi(handoff,read({...exact,...wrong})),/PUBLISH_API_IDENTITY_DRIFT/);
  }
});
