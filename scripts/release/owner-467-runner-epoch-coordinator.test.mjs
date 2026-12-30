import assert from 'node:assert/strict';
import test from 'node:test';
import { createOwner467RunnerEpochCoordinator } from './owner-467-runner-epoch-coordinator.mjs';

const repo = 'hakaru4i-afk/freight-quotes-web';
const project = 'ibclzdkxiozbzmniiygv';
const scope = { project, schema: 'freight_qa_rc20261110', runtime: 'freight-api-qa-rc20261110',
  adapterSlug: 'freight-owner-467-runner-dispatch-qa', issueId: 6864729242 };
const management = 'https://api.supabase.com/v1/projects/' + project + '/database/query';
const workflowFile = 'owner-467-runner-epoch-initialize.yml';
const path = '.github/workflows/' + workflowFile;
const jobName = 'initialize-owner-467-runner-epoch';
const workflowId = 432100005;
const runId = 52600000012;
const review = { ...scope, frontendSha: 'a'.repeat(40), backendSha: 'b'.repeat(40), workflowSha: 'c'.repeat(40),
  runtimeBundleSha256: 'd'.repeat(64), adapterBundleSha256: 'e'.repeat(64) };
const install = { workflowId: 432100004, runId: 52600000011, artifactId: 100123, artifactDigest: 'sha256:' + 'f'.repeat(64) };
const owner = { login: 'hakaru4i-afk', id: 349383214, type: 'User' };
const repository = { full_name: repo, id: 1437417858 };
const writeToken = 'fixture_management_token';
const readOnlyToken = 'fixture_readonly_token';
const time = Date.parse('2026-12-29T20:45:00Z');
const oids = { databaseOid: '101', schemaOid: '102', settingsOid: '103', runnerOid: '104' };

function fixture() {
  const calls = [];
  const env = { GITHUB_ACTIONS: 'true', GITHUB_REPOSITORY: repo, GITHUB_REPOSITORY_ID: '1437417858', GITHUB_REF: 'refs/heads/main',
    GITHUB_REF_PROTECTED: 'true', GITHUB_SHA: review.workflowSha, GITHUB_WORKFLOW_REF: repo + '/' + path + '@refs/heads/main',
    GITHUB_WORKFLOW_SHA: review.workflowSha, GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_RUN_ATTEMPT: '1', GITHUB_JOB: jobName,
    GITHUB_ACTOR: owner.login, GITHUB_ACTOR_ID: String(owner.id), GITHUB_TRIGGERING_ACTOR: owner.login,
    RUNNER_ENVIRONMENT: 'github-hosted', GITHUB_RUN_ID: String(runId) };
  const event = { ref: 'main', inputs: { installation_run_id: String(install.runId), installation_artifact_id: String(install.artifactId),
    confirmation: 'INITIALIZE OWNER 467 RUNNER EPOCH' } };
  const run = { workflow_id: workflowId, id: runId, path, head_sha: review.workflowSha, head_branch: 'main',
    event: 'workflow_dispatch', run_attempt: 1, display_title: 'Owner 467 QA runner epoch / ' + runId,
    repository, head_repository: repository, actor: owner, triggering_actor: owner, status: 'in_progress', conclusion: null };
  const job = { id: 45324, name: jobName, run_id: runId, run_attempt: 1, head_sha: review.workflowSha,
    status: 'in_progress', conclusion: null, steps: [
      { name: 'Verify the reviewed epoch sources', status: 'completed', conclusion: 'success' },
      { name: 'Initialize only the isolated Owner runner epoch', status: 'in_progress', conclusion: null }
    ] };
  const main = { name: 'main', protected: true, commit: { sha: review.workflowSha } };
  const proof = { ...review, status: 'OWNER_467_RUNNER_ADAPTER_READY', workflowRunId: install.runId, workflowAttempt: 1,
    protectedOwnerVerified: true, runtimeReadbackVerified: true, adapterReadbackVerified: true, syntheticProbe: false,
    productionAuthorized: false, catalogue: { phase: '1', epoch: null, dispatchEntries: 0, externalIntents: 0, ...oids, observedAtMs: time } };
  const plan = { ...scope, status: 'OWNER_467_RUNNER_EPOCH_REQUEST_READY', workflowSha: review.workflowSha,
    workflowRunId: install.runId, productionAuthorized: false, expectedCatalogue: { ...oids },
    request: { method: 'POST', url: management, body: { query: 'BEGIN;\n-- fixture planner\nCOMMIT;', read_only: false } },
    confirmation: { method: 'POST', url: management + '/read-only', body: { query: 'SELECT 1' } } };
  const confirmation = { phase: '1', epoch: '1', ...oids };
  const args = { env, event, managementToken: writeToken, readOnlyToken };
  const providers = { submit: () => Response.json([]), confirm: () => Response.json([confirmation]) };
  const github = {
    ['actions/workflows/' + workflowFile]: { id: workflowId, path, state: 'active' }, ['actions/runs/' + runId]: run,
    ['actions/runs/' + runId + '/attempts/1/jobs?per_page=100']: { jobs: [job], total_count: 1 }, 'branches/main': main
  };
  const ownedByVerifier = () => assert.fail('the readiness fixture owns all authenticated reads');
  const options = { reviewedAdapter: review, reviewedInstall: { ...install }, reviewedRuntime: { version: 99 },
    epochWorkflowId: workflowId, now: () => time,
    async readGithub(route) { calls.push(route); assert.ok(Object.hasOwn(github, route), route); return github[route]; },
    readInstallArchive: ownedByVerifier, readStageDeployment: ownedByVerifier, readStageCatalogue: ownedByVerifier,
    createReadinessVerifier(bindings) {
      assert.deepEqual(bindings.reviewedAdapter, review);
      assert.deepEqual(bindings.reviewedInstall, install);
      for (const key of ['readGithub', 'readInstallArchive', 'readStageDeployment', 'readStageCatalogue']) {
        assert.equal(typeof bindings[key], 'function');
      }
      return async (evidence, expectedReview) => {
        calls.push('ready');
        assert.deepEqual(evidence, { runId: install.runId, artifactId: install.artifactId });
        assert.deepEqual(expectedReview, review);
        return proof;
      };
    },
    createManagementPlan({ reviewedAdapter, verifyReadiness }) {
      assert.deepEqual(reviewedAdapter, review);
      return async evidence => {
        assert.deepEqual(await verifyReadiness(evidence, { ...review }), proof);
        calls.push('plan');
        return plan;
      };
    },
    async fetcher(url, options) {
      assert.equal(options.method, 'POST');
      assert.equal(options.redirect, 'error');
      assert.equal(options.cache, 'no-store');
      if (url === management) {
        calls.push('write');
        assert.equal(options.headers.Authorization, 'Bearer ' + writeToken);
        assert.deepEqual(JSON.parse(options.body), plan.request.body);
        return providers.submit();
      }
      assert.equal(url, management + '/read-only');
      calls.push('confirm');
      assert.equal(options.headers.Authorization, 'Bearer ' + readOnlyToken);
      assert.deepEqual(JSON.parse(options.body), plan.confirmation.body);
      return providers.confirm();
    }
  };
  return { calls, env, event, run, job, main, proof, plan, confirmation, args, providers, options,
    initialize: () => createOwner467RunnerEpochCoordinator(options)(args) };
}

test('reuses one install readiness proof and writes once before independent confirmation', async () => {
  const f = fixture();
  const initialize = createOwner467RunnerEpochCoordinator(f.options);
  const receipt = await initialize(f.args);
  assert.deepEqual(receipt, { status: 'OWNER_467_RUNNER_QA_EPOCH_CONFIRMED', ...scope, workflowRunId: runId,
    workflowSha: review.workflowSha, installRunId: install.runId, installArtifactId: install.artifactId,
    installArtifactDigest: install.artifactDigest, phase: '1', epoch: '1', ...oids, productionAuthorized: false });
  assert.equal(f.calls.filter(call => call === 'ready').length, 1);
  assert.deepEqual(f.calls.slice(-2), ['write', 'confirm']);
  assert.equal(f.calls.filter(call => call === 'branches/main').length, 2);
  await assert.rejects(initialize(f.args), /WRITE_ALREADY_ATTEMPTED/);
  assert.equal(f.calls.filter(call => call === 'write').length, 1);
});

test('rejects exogenous authority, foreign plans and stale readiness before the write', async () => {
  for (const [change, fault] of [
    [f => { f.env.GITHUB_RUN_ATTEMPT = '2'; }, /PROTECTED_CONTEXT/],
    [f => { f.env.GITHUB_TRIGGERING_ACTOR = 'github-actions[bot]'; }, /PROTECTED_CONTEXT/],
    [f => { f.env.GITHUB_WORKFLOW_SHA = review.frontendSha; }, /PROTECTED_CONTEXT/],
    [f => { f.event.inputs.extra = 'choose-a-sql'; }, /PROTECTED_CONTEXT/],
    [f => { f.event.inputs.installation_artifact_id = '999'; }, /INSTALL_SELECTION/],
    [f => { f.args.readOnlyToken = undefined; }, /PROVIDER_IDENTITY/],
    [f => { f.run.triggering_actor = { ...owner, id: 33 }; }, /ACTIVE_AUTHORITY/],
    [f => { f.job.conclusion = 'cancelled'; }, /ACTIVE_JOB/],
    [f => { f.job.steps[0].conclusion = 'skipped'; }, /ACTIVE_JOB/],
    [f => { f.job.steps[1].status = 'queued'; }, /ACTIVE_JOB/],
    [f => { f.main.protected = false; }, /ACTIVE_AUTHORITY/],
    [f => { f.proof.syntheticProbe = true; }, /READINESS_UNCONFIRMED/],
    [f => { f.proof.catalogue.observedAtMs -= 60001; }, /READINESS_EXPIRED/],
    [f => { f.plan.request.url = management + '/read-only'; }, /PLAN/],
    [f => { f.plan.request.body.read_only = true; }, /PLAN/],
    [f => { f.plan.expectedCatalogue.runnerOid = '999'; }, /PLAN/],
    [f => { f.plan.confirmation.url = management; }, /PLAN/],
    [f => { f.options.createManagementPlan = () => async () => f.plan; }, /PLAN_READINESS/]
  ]) {
    const f = fixture();
    change(f);
    await assert.rejects(f.initialize(), fault);
    assert.ok(!f.calls.includes('write') && !f.calls.includes('confirm'));
  }
});

test('rechecks the live protected job immediately after proof collection', async () => {
  const f = fixture();
  const read = f.options.readGithub;
  let jobReads = 0;
  f.options.readGithub = route => {
    if (route.endsWith('/attempts/1/jobs?per_page=100') && ++jobReads === 2) f.job.id++;
    return read(route);
  };
  await assert.rejects(f.initialize(), /AUTHORITY_CHANGED/);
  assert.ok(!f.calls.includes('write'));
});

test('unknown write and separate readback failures never retry or expose response text', async () => {
  for (const [change, fault, shouldConfirm] of [
    [f => { f.providers.submit = () => Promise.reject(Error(writeToken)); }, /WRITE_OUTCOME_UNKNOWN/, false],
    [f => { f.providers.submit = () => Response.json({ error: writeToken }, { status: 500 }); }, /WRITE_OUTCOME_UNKNOWN/, false],
    [f => { f.providers.submit = () => Response.json({ error: writeToken }); }, /WRITE_OUTCOME_UNKNOWN/, false],
    [f => { f.providers.submit = () => Response.json(['x'.repeat(4096)]); }, /WRITE_OUTCOME_UNKNOWN/, false],
    [f => { f.providers.confirm = () => Response.json({ error: readOnlyToken }, { status: 500 }); }, /CONFIRMATION_FAILED/, true],
    [f => { f.confirmation.settingsOid = '999'; }, /CONFIRMATION_FAILED/, true],
    [f => { f.confirmation.epoch = null; }, /CONFIRMATION_FAILED/, true]
  ]) {
    const f = fixture();
    change(f);
    const initialize = createOwner467RunnerEpochCoordinator(f.options);
    await assert.rejects(initialize(f.args), error => fault.test(error.message) &&
      !error.message.includes(writeToken) && !error.message.includes(readOnlyToken));
    await assert.rejects(initialize(f.args), /WRITE_ALREADY_ATTEMPTED/);
    assert.equal(f.calls.filter(call => call === 'write').length, 1);
    assert.equal(f.calls.includes('confirm'), shouldConfirm);
  }
});
