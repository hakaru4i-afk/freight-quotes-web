import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {backend, digest, qaFunction, qaProject, qaRun, web} from '../scripts/release/locked-release.mjs';
import {admissionInvocation, verifyAdmissionEvidence} from '../scripts/release/mac-prehost-admission.mjs';
import {
  bindOwnerSingleStageEvidence, readOwnerSingleStagingReceipt, reviewedOwnerSingleStagingIssuer,
  verifyActiveGuardedStageBaseline, verifyClosedOwnerSingleStageMarker, verifyUniqueOwnerSingleStageConsumer,
} from '../scripts/release/mac-owner-single-staging.mjs';

const head = 'a'.repeat(40);
const issuerHead = 'b'.repeat(40);
const main = 'refs/heads/main';
const stamp = '2026-12-31T12:30:00.000Z';
const now = Date.parse(stamp);
const issuer = {id: 120, head_sha: issuerHead, run_started_at: '2026-12-31T12:23:00.000Z', updated_at: '2026-12-31T12:28:30.000Z'};
const actor = {login: 'hakaru4i-afk', id: 349383214};
const archiveName = 'owner-single-staging-write-window';
const channels = ['auth','background','edge_functions','external_effects','management_sql','pg_cron','pg_net',
  'postgres_direct','postgres_pooler','postgrest','storage_http_rest','storage_http_signed_tus','storage_http_tus','storage_s3'];
const policy = {workflowId: 110, workflowPath: '.github/workflows/current-source-security.yml',
  workflowSha: issuerHead, workflowBlob: 'c'.repeat(40), jobName: 'Existing private custody job',
  proofStep: 'Verify provider custody evidence', runner: {id: 22, name: 'freight-mac-qa-2'}};
const env = {GITHUB_ACTIONS: 'true', GITHUB_REPOSITORY: web, GITHUB_REPOSITORY_ID: '1437417858',
  GITHUB_ACTOR: actor.login, GITHUB_TRIGGERING_ACTOR: actor.login, GITHUB_ACTOR_ID: String(actor.id),
  GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_REF: main, GITHUB_REF_PROTECTED: 'true', GITHUB_RUN_ATTEMPT: '1',
  GITHUB_RUN_ID: '130', GITHUB_SHA: head, GITHUB_WORKFLOW_REF: web + '/.github/workflows/locked-qa-staging.yml@' + main,
  QA_BROKER_WINDOW: ''};
const baseInputs = {confirmation: 'STAGING ONLY', owner_single_task_staging: 'true',
  owner_single_stage_receipt: '120:121:' + digest('example fixture'), owner_task_staging: 'false', isolated_candidate: 'false'};
const fixtureSource = {frontendSha: 'c'.repeat(40), frontendTree: 'd'.repeat(40), backendSha: 'e'.repeat(40),
  backendTree: 'f'.repeat(40), executionTree: '1'.repeat(40), workflowSha256: digest('workflow'),
  frontendFilesSha256: digest('frontend'), backendInputsSha256: digest('backend')};
const rollbackReview = {scope: 'isolated-storage-all-application-write-rollback', project: qaProject, qaRun, apiFunction: qaFunction,
  apiDeploymentId: `${qaProject}_b3c806fc-41aa-4f22-8151-294af613bc3a_1`, apiBundleSha256: digest('bundle')};

function receiptFixture() {
  return {schemaVersion: 1, kind: archiveName, surface: 'staging', issuerRunId: issuer.id,
    issuerWorkflowSha: issuer.head_sha, stageWorkflowSha: head, observedAt: '2026-12-31T12:28:00.000Z',
    expiresAt: '2026-12-31T12:38:00.000Z', productionAuthorized: false, source: fixtureSource, rollback: rollbackReview,
    observations: Object.fromEntries(['baseline','graph','entryPoints','archivalScope','localChecks',
      'providerIdentity','compatibility','access'].map(key => [key,digest(key)])),
    quota: {spendCapMicros: 0,
      meters: ['github-hosted-minutes','github-artifact-bytes','supabase-edge-invocations','supabase-egress',
        'supabase-log-ingestion','supabase-storage'].map(name => ({name, includedRemaining: 1000, plannedUpperBound: 100,
        observedAt: '2026-12-31T12:27:30.000Z', periodEndsAt: '2027-01-01T00:00:00.000Z', observationSha256: digest(name)}))},
    writeWindow: {project: qaProject, apiFunction: qaFunction, qaRun, windowId: 'staging-window', cutoffId: 'cutoff-7',
      epoch: 7, markerValue: 'closed:7', automaticReopen: false, cutoffEvidenceSha256: digest('cutoff'),
      rollbackPackageSha256: digest('rollback package'), rollbackRestoreEvidenceSha256: digest('rollback verification'),
      writers: channels.map(channel => ({channel, cutoffId: 'cutoff-7', epoch: 7, mode: 'provider_fence', closed: true,
        drained: true, pending: 0, unknown: 0, evidenceSha256: digest(channel+' evidence'),
        inventorySha256: digest(channel+' inventory'), terminalSha256: digest(channel+' terminal'),
        continuitySha256: digest(channel+' continuity')}))},
  };
}

test('only the exact protected first-attempt single Owner staging mode selects a private receipt', () => {
  const qualify = (inputs, context = env) => admissionInvocation('staging', context, {inputs});
  const result = qualify(baseInputs);
  assert.deepEqual(result.ownerSingleStaging, {selector: baseInputs.owner_single_stage_receipt, runId: 120,
    artifactId: 121, archiveSha256: digest('example fixture')});
  assert.equal(result.writes, true);
  for (const changed of [{owner_single_stage_receipt: ''}, {owner_single_task_staging: 'false'},
    {owner_task_staging: 'true'}, {confirmation: 'VERIFY MANUAL STAGING'}, {selection_commit: head}]) {
    assert.throws(() => qualify({...baseInputs, ...changed}), /STAGING_INPUT/);
  }
  assert.throws(() => qualify(baseInputs, {...env, GITHUB_RUN_ATTEMPT: '2'}), /STAGING_INPUT/);
  assert.throws(() => qualify(baseInputs, {...env, QA_BROKER_WINDOW: 'other'}), /STAGING_INPUT/);
  assert.throws(() => reviewedOwnerSingleStagingIssuer(undefined), /STAGING_ISSUER_NOT_REGISTERED/);
  assert.equal(qualify({confirmation: 'STAGING ONLY'}).ownerSingleStaging, undefined);
});

test('the receipt binds actual invocation and retains all existing write-window and quota checks', () => {
  const invocation = admissionInvocation('staging', env, {inputs: baseInputs});
  const verify = receipt => {
    const evidence = bindOwnerSingleStageEvidence({receipt, issuer, invocation, rollbackReview});
    verifyAdmissionEvidence(evidence, fixtureSource, invocation, now, issuer);
    return evidence;
  };
  const receipt = receiptFixture();
  const result = verify(receipt);
  assert.equal(result.consumerRunId, 130);
  assert.equal(result.invocationSha256, invocation.invocationSha256);
  assert.equal(result.productionAuthorized, false);
  assert.equal(result.writeWindow.writers.length, 14);
  assert.equal(result.writeWindow.epoch, 7);
  assert.equal(result.writeWindow.cutoffId, 'cutoff-7');
  assert.equal(result.writeWindow.markerValue, 'closed:7');
  assert.equal(Object.hasOwn(result.writeWindow.writers[0], 'inventorySha256'), false);
  for (const changed of [{stageWorkflowSha: issuerHead}, {issuerRunId: 200}, {productionAuthorized: true}]) {
    assert.throws(() => verify({...receipt, ...changed}), /RECEIPT_SCOPE/);
  }
  assert.throws(() => verify({...receipt, rollback: {...rollbackReview, apiBundleSha256: digest('other')}}), /ROLLBACK_REVIEW/);
  assert.throws(() => verify({...receipt, writeWindow: {...receipt.writeWindow, automaticReopen: true}}), /WRITE_WINDOW/);
  const unknown = receiptFixture();
  unknown.writeWindow.writers.find(writer => writer.channel === 'storage_http_signed_tus').unknown = 1;
  assert.throws(() => verify(unknown), /WRITER_UNVERIFIED/);
  const missing = receiptFixture();
  missing.writeWindow.writers.pop();
  assert.throws(() => verify(missing), /WRITER_SCOPE/);
  assert.throws(() => verify({...receipt, quota: {...receipt.quota, spendCapMicros: 1}}), /BUDGET/);
});

test('private native custody checks exact metadata and bytes, without sharing its bearer with storage', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'stage-private-custody-'));
  t.after(() => rmSync(directory, {recursive: true, force: true}));
  const member = archiveName + '.json';
  writeFileSync(join(directory, member), JSON.stringify(receiptFixture()));
  execFileSync('zip', ['-q', 'proof.zip', member], {cwd: directory});
  const archive = readFileSync(join(directory, 'proof.zip'));
  const archiveSha256 = digest(archive);
  const binding = {runId: issuer.id, artifactId: 121, archiveSha256};
  const repo = {id: 1437232197, full_name: backend, private: true};
  const run = {...issuer, status: 'completed', conclusion: 'success', event: 'workflow_dispatch',
    workflow_id: policy.workflowId, path: policy.workflowPath, head_branch: 'main', run_attempt: 1,
    actor, triggering_actor: actor, repository: repo, head_repository: repo};
  const job = {id: 122, run_id: run.id, run_attempt: 1, head_sha: issuerHead, name: policy.jobName,
    status: 'completed', conclusion: 'success', runner_id: policy.runner.id, runner_name: policy.runner.name,
    labels: ['self-hosted','macOS','ARM64','freight-mac-qa'],
    steps: [{name: policy.proofStep, status: 'completed', conclusion: 'success'}]};
  const artifact = {id: 121, name: archiveName + '-attempt-1', expired: false, expires_at: '2027-01-01T00:00:00.000Z',
    created_at: '2026-12-31T12:28:03.000Z', digest: 'sha256:' + archiveSha256, size_in_bytes: archive.length,
    workflow_run: {id: run.id, head_sha: issuerHead, head_branch: 'main', repository_id: repo.id, head_repository_id: repo.id}};
  const storage = 'https://proof.blob.core.windows.net/mock/proof.zip';
  const options = {policy, binding, token: 'synthetic-private-reader', now: () => now};
  const fetcher = (responseRun = run, files = archive) => async (target, options) => {
    if (target === storage) {
      assert.equal(new Headers(options.headers).has('Authorization'), false);
      return new Response(files);
    }
    assert.match(target, /^https:\/\/api\.github\.com\/repos\/hakaru4i-afk\/freight-quotes\//);
    assert.equal(new Headers(options.headers).get('Authorization'), 'Bearer synthetic-private-reader');
    if (target.endsWith('/branches/main')) return Response.json({name: 'main', protected: true, commit: {sha: issuerHead}});
    if (target.endsWith('/attempts/1/jobs?per_page=20')) return Response.json({total_count: 1, jobs: [job]});
    if (target.endsWith('/artifacts?per_page=10')) return Response.json({total_count: 1, artifacts: [artifact]});
    if (target.endsWith('/artifacts/121/zip')) return new Response(null, {status: 302, headers: {Location: storage}});
    assert.ok(target.endsWith('/actions/runs/120'));
    return Response.json(responseRun);
  };
  assert.deepEqual((await readOwnerSingleStagingReceipt({...options, fetcher: fetcher()})).receipt, receiptFixture());
  await assert.rejects(readOwnerSingleStagingReceipt({...options, fetcher: async () => new Response(null, {status: 403})}),
    /PRIVATE_READ_DENIED/);
  await assert.rejects(readOwnerSingleStagingReceipt({...options, fetcher: fetcher({...run, run_attempt: 2})}), /ISSUER_RUN/);
  const corrupt = Buffer.from(archive);
  corrupt[8] ^= 1;
  await assert.rejects(readOwnerSingleStagingReceipt({...options, fetcher: fetcher(run, corrupt)}), /ARCHIVE_DIGEST/);
});

test('the single native consumer and read-only active guarded baseline must match', async () => {
  const invocation = admissionInvocation('staging', env, {inputs: baseInputs});
  const binding = invocation.ownerSingleStaging;
  const repo = {id: 1437417858, full_name: web};
  const run = {id: invocation.runId, workflow_id: 430050506, path: invocation.workflow, head_sha: head, head_branch: 'main',
    event: 'workflow_dispatch', run_attempt: 1, status: 'in_progress', conclusion: null, actor, triggering_actor: actor,
    repository: repo, head_repository: repo, display_title: 'Protected single Owner Staging / ' + binding.selector,
    created_at: '2026-12-31T12:29:00.000Z'};
  const listing = (runs, revision = head) => async url => {
    if (url.endsWith('/branches/main')) return Response.json({name: 'main', protected: true, commit: {sha: revision}});
    return Response.json(url.includes('/actions/workflows/') ? {total_count: runs.length, workflow_runs: runs} : run);
  };
  await verifyUniqueOwnerSingleStageConsumer(invocation, binding, issuer, 'owner-fixture', listing([run]));
  await assert.rejects(verifyUniqueOwnerSingleStageConsumer(invocation, binding, issuer, 'owner-fixture', listing([run], issuerHead)),
    /CONSUMER_RUN/);
  await assert.rejects(verifyUniqueOwnerSingleStageConsumer(invocation, binding, issuer, 'owner-fixture',
    listing([run, {...run, id: 131}])), /RECEIPT_ALREADY_USED/);
  const [, id, version] = rollbackReview.apiDeploymentId.split('_');
  const provider = bundle => async (url, options) => {
    assert.equal(url, `https://api.supabase.com/v1/projects/${qaProject}/functions/${qaFunction}`);
    assert.equal(options.method, 'GET');
    return Response.json({slug: qaFunction, status: 'ACTIVE', verify_jwt: false, id, version: Number(version), ezbr_sha256: bundle});
  };
  await verifyActiveGuardedStageBaseline(rollbackReview, 'provider-fixture', provider(rollbackReview.apiBundleSha256));
  await assert.rejects(verifyActiveGuardedStageBaseline(rollbackReview, 'provider-fixture', provider(digest('different'))), /GUARDED_BASELINE_DRIFT/);
});

test('a dedicated read-only catalog credential must confirm the exact durable marker', async () => {
  const {writeWindow} = receiptFixture();
  const reads = [];
  const response = rows => async (url, options) => {
    reads.push(url);
    assert.equal(url, `https://api.supabase.com/v1/projects/${qaProject}/database/query/read-only`);
    assert.equal(options.method, 'POST');
    assert.equal(new Headers(options.headers).get('Authorization'), 'Bearer catalog-fixture');
    assert.deepEqual(JSON.parse(options.body), {query: "SELECT value, current_setting('transaction_read_only') = 'on' AS read_only " +
      `FROM "freight_qa_${qaRun}".settings WHERE key = 'storage-upload-admission-v1' LIMIT 2`, disable_statement_timeout: false});
    return Response.json(rows);
  };
  const valid = {value: 'closed:7', read_only: true};
  const verify = (rows, input = writeWindow, token = 'catalog-fixture') =>
    verifyClosedOwnerSingleStageMarker(input, token, 'management-fixture', response(rows));
  await verify([valid]);
  for (const rows of [[], [valid, valid], [{...valid, value: 'open:7'}], [{...valid, value: 'closed:8'}], [{...valid, read_only: false}]]) {
    await assert.rejects(verify(rows), /DURABLE_MARKER_DRIFT/);
  }
  await assert.rejects(verify([valid], {...writeWindow, markerValue: 'closed:6'}), /MARKER_SCOPE/);
  await assert.rejects(verify([valid], writeWindow, 'management-fixture'), /CATALOG_READ_REQUIRED/);
  assert.equal(reads.length, 6);
});
