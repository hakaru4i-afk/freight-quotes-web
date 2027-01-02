import assert from 'node:assert/strict';
import test from 'node:test';
import './locked-backup-inventory.test.mjs';
import {ordinaryControlFixture} from './helpers/ordinary-control-fixture.mjs';
import {execFileSync, spawnSync} from 'node:child_process';
import {mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import {delimiter, join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {approval, backend, backupRunnerPolicy, backupWorkflow, currentBackupRun, digest, downloadBackupJobLog, parseBackupRestoreProof, evidenceWorkflows, findEvidenceRun, nextVersion, project, qaFunction, qaProject, readLock, stagingUrl, targetFunction, validateLock, verifyBackup, verifyCandidateEvidence, verifyE2eReceipt, verifyEvidenceRun, verifyRegressionReceipt, waitingForBackupGuest, waitForBackupRunIdentity, web} from '../scripts/release/locked-release.mjs';
import {compileE2e} from '../scripts/release/locked-e2e-evidence.mjs';
import {verifyScoringBytes,verifyScoringPair,verifyServedScoring} from '../scripts/release/locked-offer-scoring.mjs';
import {createStagingPair,stagingPairBytes,verifyDownloadedPackage,qaPackageFilename,verifyServedAssets} from '../scripts/release/locked-qa-runtime.mjs';
import {readSchemaVersion, verifyApiEvidence, verifyProductionPackage, verifyAuthContinuity, enableProductionPermanentDelete} from '../scripts/release/locked-release-api.mjs';
import {requireReadySchema,assertProductionLinkedAwardSchema,migrationPath,validateMigrationContext,migrateProductionLinkedAwardSchema,reviewedMigrationSql} from '../scripts/release/locked-linked-award-schema.mjs';
import {assertPreservesEntrypoints, bindAttestedStagingReceipt, bindPages, publicationRecord, validateApiProof} from '../scripts/release/locked-release-pages.mjs';
import {assertTestedBackupSource,cabinetContrastRequired,protectedBackupSafetySource,publishedApiSource,releasePlan,frontendPlan,apiSourceFor} from '../scripts/release/locked-release.mjs';
import {prepareApi} from '../scripts/release/locked-release-api.mjs';

const lock = {frontendSha: 'a'.repeat(40), backendSha: 'b'.repeat(40)};
const bundle = 'c'.repeat(64);
const current = 'SH-01.30.99 v';
const version = 'SH-01.31.00 v';
const apiFunction = targetFunction(lock);
const apiId = '0d4cedaf-3bcd-487b-b820-7b6a0b8d5a82';
const apiDeploymentId = [project, apiId, 3].join('_');
const api = {...lock, apiFunction, releaseVersion: version, apiVersion: 3, apiBundleSha256: bundle, apiDeploymentId};

test('release lock contains exactly two immutable commit SHAs', () => {
  assert.match(readLock().frontendSha, /^[a-f0-9]{40}$/);
  assert.deepEqual(validateLock(lock), lock);
  assert.throws(() => validateLock({...lock, version}), /INVALID_TWO_SHA/);
  assert.throws(() => validateLock({frontendSha: 'main', backendSha: lock.backendSha}), /INVALID_TWO_SHA/);
  assert.equal(nextVersion(current), version);
  assert.match(approval(lock), /^APPROVE FRONTEND=[a-f0-9]{40} BACKEND=[a-f0-9]{40}$/);
});

test('the quota update must back up with the independently tested protected source', () => {
  const quotaUpdate = {
    frontendSha: 'fca0c22ea9fa4f630dc72c3e4997a1cba9304e9a',
    backendSha: '6cddebe066eebe6d1c07876d7349eae9acf023d2'
  };
  const backupControl = '855aaf4081d3e00a620459d747901369214b80f2';
  assert.equal(protectedBackupSafetySource(quotaUpdate), backupControl);
  assert.doesNotThrow(() => assertTestedBackupSource(quotaUpdate, backupControl));
  assert.throws(() => assertTestedBackupSource(quotaUpdate, quotaUpdate.backendSha),
    /PROTECTED_BACKUP_SOURCE_CHANGED_SINCE_QA/);
  assert.equal(protectedBackupSafetySource({...quotaUpdate, frontendSha: lock.frontendSha}), null);
  assert.equal(protectedBackupSafetySource({...quotaUpdate, backendSha: lock.backendSha}), null);
  assert.doesNotThrow(() => assertTestedBackupSource(lock, backupControl));
});

test('a same-backend change without protected review cannot select an API for deployment', () => {
  const patch = {
    frontendSha: 'e30df3503b8ec6d5c80009e3351059d057d12ca9',
    backendSha: '6cddebe066eebe6d1c07876d7349eae9acf023d2'
  };
  const origin = {...patch,frontendSha:'fca0c22ea9fa4f630dc72c3e4997a1cba9304e9a'};
  const baseline = {frontendSourceCommit:origin.frontendSha, backendSourceCommit:origin.backendSha,
    apiFunction:targetFunction(origin),businessVersion:'SH-01.30.92 v'};
  // The actual P001 review can be registered independently of release authorization.
  // Exercise a genuinely unregistered pair and an explicitly missing plan with
  // the original exact P001 identity, and retain the invalid baseline refusal
  // in the newly registered state.
  const absent={...patch,frontendSha:'77c2b7fe43db050b874de224b2689234a377ae56'};
  assert.throws(() => releasePlan(absent,baseline), /FRONTEND_REVIEW_REQUIRED/);
  const registered=frontendPlan(patch);
  if(registered){
    assert.throws(() => releasePlan(patch,baseline), /FRONTEND_BASELINE_MISMATCH/);
  }else{
    assert.throws(() => releasePlan(patch,baseline), /FRONTEND_REVIEW_REQUIRED/);
  }
  assert.throws(() => apiSourceFor(patch,baseline,null), /FRONTEND_REVIEW_REQUIRED/);
  assert.throws(() => publishedApiSource({...baseline, frontendSourceCommit:patch.frontendSha}), /UNREVIEWED_FRONTEND_PATCH/);
  const other = {...patch,backendSha:'e'.repeat(40)};
  assert.equal(releasePlan(other,baseline).function,targetFunction(other));
  assert.throws(() => publishedApiSource({...baseline,frontendPatch:{id:'P-001'}}), /UNREVIEWED_FRONTEND_PATCH/);
});

test('only an exact successful protected backup with real restore allows deployment', () => {
  const run = {id: 51, repository: {full_name: backend}, path: '.github/workflows/' + backupWorkflow,
    head_branch: 'main', event: 'workflow_dispatch', status: 'completed', conclusion: 'success',
    actor: {login: 'hakaru4i-afk'}, triggering_actor: {login: 'hakaru4i-afk'}, run_attempt: 2, display_title: 'Production backup 100'};
  const jobs = {total_count: 1, jobs: [{name: 'capture-and-readback', run_attempt: 2, status: 'completed', conclusion: 'success', labels: ['ubuntu-latest']}]};
  const proof = {result: 'PASS_CAPTURE_PAYLOAD_RESTORE_AND_CIPHERTEXT_READBACK', encrypted: true,
    offsiteReadback: true, ciphertextSha256: bundle, proof: {
      ciphertextSha256: bundle, databaseRestored: true, storageBytesRestored: true, isolationVerified: true,
      sourceCredentialsForwarded: false, ciphertextDecryptionVerified: true, verificationRecipientDestroyed: true
    }};
  const target = {id: 51, parent: '100'};
  assert.doesNotThrow(() => verifyBackup(run, jobs, proof, target));
  assert.throws(() => verifyBackup(run, jobs, proof, {...target, parent: '99'}), /BACKUP_PARENT/);
  assert.throws(() => verifyBackup({...run, conclusion: 'failure'}, jobs, proof, target), /RELEASE_PROOF_RUN/);
  assert.throws(() => verifyBackup({...run, run_attempt: 3}, jobs, proof, target), /CAPTURE_NOT_COMPLETED/);
  assert.throws(() => verifyBackup(run, jobs, {...proof, offsiteReadback: false}, target), /BACKUP_OR_RESTORE_PROOF/);
  assert.throws(() => verifyBackup(run, jobs, {...proof, proof: {...proof.proof, storageBytesRestored: false}}, target), /BACKUP_OR_RESTORE_PROOF/);
});

test('retry selects its original release-bound backup without starting another capture', () => {
  const run = {id: 51, display_title: 'Production backup 100', event: 'workflow_dispatch', head_branch: 'main',
    head_sha: lock.backendSha, actor: {login: 'hakaru4i-afk'}, conclusion: 'success'};
  assert.deepEqual(currentBackupRun([run, {...run, id: 52, conclusion: 'cancelled'}], '100', lock.backendSha), run);
  assert.equal(currentBackupRun([run], '101', lock.backendSha), null);
  assert.throws(() => currentBackupRun([run, {...run, id: 52}], '100', lock.backendSha), /DUPLICATE_RELEASE_BOUND_BACKUP/);
  assert.throws(() => currentBackupRun([run], '100', lock.frontendSha), /UNTRUSTED_EXISTING_RELEASE_BACKUP/);
});

test('hosted fallback is allowed only while the dedicated guest is unassigned and no capture has started', () => {
  const readiness = {name: 'protected-readiness', status: 'queued', runner_name: ''};
  assert.equal(waitingForBackupGuest({total_count: 1, jobs: [readiness]}), true);
  assert.equal(waitingForBackupGuest({total_count: 1, jobs: [{...readiness, runner_name: 'backup'}]}), false);
  assert.equal(waitingForBackupGuest({total_count: 2, jobs: [readiness, {name: 'capture-and-readback', status: 'in_progress', runner_name: 'backup'}]}), false);
  assert.equal(waitingForBackupGuest({total_count: 1, jobs: [{...readiness, name: 'capture-and-readback'}]}), true);
  for(const name of ['offline-safety','synthetic-restore-arm64']) {
    assert.equal(waitingForBackupGuest({total_count:1,jobs:[{...readiness,name}]}),true);
    assert.equal(waitingForBackupGuest({total_count:1,jobs:[{...readiness,name,status:'in_progress',runner_name:'local'}]}),false);
  }
  assert.equal(waitingForBackupGuest({total_count:2,jobs:[readiness,{...readiness,name:'offline-safety',status:'in_progress'}]}),false);
  assert.deepEqual(backupRunnerPolicy(),{initial:'github',fallback:false});
  assert.deepEqual(backupRunnerPolicy('auto'),{initial:'github',fallback:false});
  assert.deepEqual(backupRunnerPolicy('github'),{initial:'github',fallback:false});
  assert.deepEqual(backupRunnerPolicy('mac'),{initial:'mac',fallback:false});
  assert.throws(()=>backupRunnerPolicy('unknown'),/INVALID_BACKUP_RUNNER_POLICY/);
});

test('backup preflight checks exact publication source and reports only a fixed phase and safe GitHub status', t => {
  const directory = mkdtempSync(join(tmpdir(), 'backup-preflight-'));
  t.after(() => rmSync(directory, {recursive: true, force: true}));
  const credential = 'SYNTHETIC_BACKUP_CREDENTIAL';
  const controlSha=ordinaryControlFixture(directory,lock);
  writeFileSync(join(directory, 'gh'), `#!/usr/bin/env node
const path = process.argv[3];
const handler = 'src/transport-application/owner-register-execution.ts';
const source = Buffer.from(process.env.FIXTURE_CUTOVER_SOURCE || 'existing handler');
const [phase, response] = [
  ['CUTOVER_SOURCE', {type: 'file', path: handler, encoding: 'base64', content: source.toString('base64'),
    size: source.length + Number(process.env.FIXTURE_CUTOVER_SIZE_ERROR || '0')}, '/contents/' + handler + '?ref=${lock.backendSha}'],
  ['MAIN_REF', {object: {sha: '${lock.backendSha}'}}, '/git/ref/heads/main'],
  ['RUN_INVENTORY', {total_count: 0, workflow_runs: []}, '/runs?'],
  ['DISPATCH', {}, '/dispatches']
].find(([, , part]) => path.includes(part)) ?? [];
if (!phase) process.exit(2);
if (phase !== process.env.FIXTURE_BACKUP_PHASE) {
  console.log(JSON.stringify(response));
} else {
  const failure = process.env.FIXTURE_BACKUP_FAILURE;
  console.log('untrusted response ' + process.env.GH_TOKEN);
  if (failure === 'INVALID_JSON') process.exit(0);
  const detail = 'untrusted error ' + process.env.GH_TOKEN;
  console.error(failure === 'COMMAND_FAILED' ? detail : 'gh: ' + detail + ' (HTTP ' + failure + ')');
  process.exit(1);
}
`, {mode: 0o700});
  const script = fileURLToPath(new URL('../scripts/release/locked-release.mjs', import.meta.url));
  const invoke = (phase, failure, token = credential, command = 'backup', sourceEnv = {}) =>
    spawnSync(process.execPath, [script, command], {
    cwd: directory, encoding: 'utf8', env: {...process.env, PATH: directory + delimiter + process.env.PATH,
      BACKEND_RELEASE_TOKEN: token, GITHUB_RUN_ID: '100', GITHUB_SHA:controlSha, GITHUB_OUTPUT: '',
      FIXTURE_BACKUP_PHASE: phase, FIXTURE_BACKUP_FAILURE: failure, ...sourceEnv}
  });
  for (const [phase, failure, suffix] of [
    ['MAIN_REF', '401', 'HTTP_401'], ['RUN_INVENTORY', '403', 'HTTP_403'], ['DISPATCH', '422', 'HTTP_422'],
    ['MAIN_REF', 'INVALID_JSON', 'INVALID_JSON'], ['DISPATCH', 'INVALID_JSON', 'INVALID_JSON'],
    ['RUN_INVENTORY', 'COMMAND_FAILED', 'COMMAND_FAILED']
  ]) {
    const result = invoke(phase, failure);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.equal(result.stderr.trim(), 'BACKUP_GITHUB_' + phase + '_' + suffix);
  }
  assert.equal(invoke('MAIN_REF', '401', '').stderr.trim(), 'RELEASE_GITHUB_CREDENTIAL_UNAVAILABLE');
  for (const [phase, status, sourceEnv, expected] of [
    ['MAIN_REF', '401', {}, 'BACKUP_GITHUB_MAIN_REF_HTTP_401'],
    ['MAIN_REF', '401', {FIXTURE_CUTOVER_SOURCE: 'task-classification-storage-version'},
      'CLASSIFICATION_CONTINUOUS_CUTOVER_NOT_IMPLEMENTED'],
    ['MAIN_REF', '401', {FIXTURE_CUTOVER_SIZE_ERROR: '1'}, 'BACKUP_CUTOVER_SOURCE_INVALID'],
    ['CUTOVER_SOURCE', '404', {}, 'BACKUP_GITHUB_CUTOVER_SOURCE_HTTP_404']
  ]) {
    const result = invoke(phase, status, credential, 'publication-backup', sourceEnv);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.equal(result.stderr.trim(), expected);
  }
});

test('validates 37 authenticated scenarios for the exact reviewed pair', () => {
  const reports = {
    pair: {...lock, servedFrontendSha: lock.frontendSha, apiBundleSha256: bundle, servedApiVerified: true},
    regression: {commit: lock.frontendSha, checks: {FAIL: 0, BLOCKED: 0}, scenarios: [11, 26].flatMap((count, j) =>
      Array.from({length: count}, (_, i) => ({id: 'T' + (j + 1) + '-' + String(i + 1).padStart(2, '0'), status: 'PARTIAL'})))},
    security: {status: 'PASS', checks: ['private_tables_and_RLS', 'mutation_rolls_back_rows_and_schema'].map(id => ({id, status: 'PASS'}))},
    e2e: {...lock, environment: 'isolated-qa', authorized: true, criticalDefects: [], scenarios: [11, 26].flatMap((count, j) =>
      Array.from({length: count}, (_, i) => ({
        id: 'T' + (j + 1) + '-' + String(i + 1).padStart(2, '0'), status: 'PASS', mode: 'AUTHENTICATED_QA_API',
        actorRole: 'test-fixture', evidence: {method: 'HTTP_AND_BROWSER', responseVerified: true, traceId: 'test-fixture'}
      })))}
  };
  assert.doesNotThrow(() => verifyCandidateEvidence(lock, reports));
  assert.throws(() => verifyCandidateEvidence(lock, {...reports, pair: {...reports.pair, backendSha: 'd'.repeat(40)}}), /TESTED_RUNTIME_PAIR/);
  reports.e2e.scenarios.pop();
  assert.throws(() => verifyCandidateEvidence(lock, reports), /AUTHENTICATED_37_SCENARIOS/);
});

const now = Date.parse('2026-11-24T12:00:00Z');
const secondsAgo = seconds => new Date(now - seconds * 1000).toISOString();

function actionsFixture(kind) {
  const workflow = evidenceWorkflows[kind];
  const run = {
    id: 196, run_attempt: 2, event: 'workflow_dispatch',
    repository: {full_name: web}, head_repository: {full_name: web},
    path: '.github/workflows/' + workflow.path, head_branch: 'main', head_sha: 'd'.repeat(40),
    actor: {login: 'hakaru4i-afk'}, triggering_actor: {login: 'hakaru4i-afk'},
    status: 'completed', conclusion: 'success', run_started_at: secondsAgo(120), updated_at: secondsAgo(10)
  };
  const jobs = workflow.jobs.map(name => ({name, run_attempt: 2, status: 'completed', conclusion: 'success'}));
  const artifacts = [{id: 17, name: workflow.artifact + '-attempt-2',
    created_at: secondsAgo(12), expired: false, expires_at: secondsAgo(-60)}];
  const receipt = {...lock, kind, runId: '196', attempt: '2', workflowSha: run.head_sha, generatedAt: secondsAgo(13)};
  return {run, jobs: {total_count: jobs.length, jobs}, artifacts: {total_count: artifacts.length, artifacts}, receipt};
}

test('only historical candidates may omit the mandatory contrast suite', () => {
  const cutoff = '314de6502c7b62c7695389aa61f388946349a38a';
  const frontend = 'a'.repeat(40);
  assert.equal(cabinetContrastRequired(frontend, (op, ...args) => {
    assert.equal(op, 'ls-tree');
    assert.deepEqual(args, [frontend, '--', 'tests/portal-cabinet-contrast.test.mjs']);
    return '100644 blob test\t' + args[2];
  }), true);
  assert.equal(cabinetContrastRequired(frontend, (op, ...args) => {
    if (op === 'ls-tree') return '';
    assert.equal(op, 'merge-base');
    assert.deepEqual(args, ['--is-ancestor', frontend, cutoff]);
    return '';
  }), false);
  assert.throws(() => cabinetContrastRequired(frontend, op => {
    if (op === 'ls-tree') return '';
    throw Error('Candidate has no historical exception');
  }), /REQUIRED_CABINET_CONTRAST_SOURCE_MISSING/);
});

test('marked contrast candidates require every locale in the exact attempt before backup', () => {
  const {run, jobs, artifacts} = actionsFixture('frontend');
  const verify = inventory => verifyEvidenceRun('frontend', run, {
    total_count: inventory.length, jobs: inventory
  }, artifacts, run.id, now, {requireCabinetContrast: true});
  assert.equal(verifyEvidenceRun('frontend', run, jobs, artifacts, run.id, now), 'locked-frontend-regression-attempt-2');
  assert.throws(() => verify(jobs.jobs), /REQUIRED_RELEASE_JOB_NOT_PASSED/);
  const contrast = ['ru', 'en', 'zh'].map(language => ({
    name: 'protected-cabinet-contrast-' + language, run_attempt: 2, status: 'completed', conclusion: 'success'
  }));
  assert.equal(verify([...jobs.jobs, ...contrast]), 'locked-frontend-regression-attempt-2');
  assert.throws(() => verify([...jobs.jobs, ...contrast.slice(0, 2), {...contrast[2], run_attempt: 1}]), /REQUIRED_RELEASE_JOB_NOT_PASSED/);
  assert.throws(() => verify([...jobs.jobs, ...contrast.slice(0, 2), {...contrast[2], conclusion: 'failure'}]), /REQUIRED_RELEASE_JOB_NOT_PASSED/);
});

test('dispatch SHA and exact candidate SHA have separate verified identities', () => {
  const {run, jobs, artifacts, receipt} = actionsFixture('frontend');
  const checkRun = (runData = run, jobData = jobs, artifactData = artifacts) =>
    verifyEvidenceRun('frontend', runData, jobData, artifactData, run.id, now);
  assert.notEqual(run.head_sha, lock.frontendSha);
  assert.equal(checkRun(), 'locked-frontend-regression-attempt-2');
  assert.throws(() => checkRun({...run, path: '.github/workflows/sh59-protected-37-audit.yml'}), /RELEASE_PROOF_RUN_MISMATCH/);
  assert.throws(() => checkRun({...run, event: 'pull_request'}), /RELEASE_PROOF_RUN_MISMATCH/);
  assert.throws(() => checkRun({...run, triggering_actor: {login: 'other'}}), /UNTRUSTED_RELEASE_PROOF_RUN/);
  assert.throws(() => checkRun({...run, run_started_at: secondsAgo(86401)}), /RELEASE_EVIDENCE_TIME_MISMATCH/);
  assert.throws(() => checkRun(run, {...jobs, jobs: jobs.jobs.map(job => ({...job, run_attempt: 1}))}), /REQUIRED_RELEASE_JOB_NOT_PASSED/);
  assert.throws(() => checkRun(run, jobs, {total_count: 0, artifacts: []}), /RELEASE_PROOF_ARTIFACT_MISSING_OR_EXPIRED/);
  assert.throws(() => checkRun(run, jobs, {...artifacts, artifacts: [{...artifacts.artifacts[0], expires_at: secondsAgo(1)}]}),
    /RELEASE_PROOF_ARTIFACT_MISSING_OR_EXPIRED/);
  const bytes = Buffer.from('fresh report');
  const proof = {...receipt, sourceSha: lock.frontendSha, reportSha256: digest(bytes)};
  assert.doesNotThrow(() => verifyRegressionReceipt(lock, 'frontend', proof, run, bytes));
  assert.throws(() => verifyRegressionReceipt(lock, 'frontend', {...proof, sourceSha: run.head_sha}, run, bytes),
    /REGRESSION_SOURCE_OR_REPORT_MISMATCH/);
  assert.throws(() => verifyRegressionReceipt(lock, 'frontend', {...proof, attempt: '1'}, run, bytes), /RELEASE_RUN_RECEIPT_MISMATCH/);
  assert.throws(() => verifyRegressionReceipt(lock, 'frontend', proof, run, 'old report'), /REGRESSION_SOURCE_OR_REPORT_MISMATCH/);
});

test('discovery selects the latest exact Owner dispatch and leaves the proof gate in force', () => {
  const {run} = actionsFixture('frontend');
  const different = 'e'.repeat(40);
  const candidates = [run,
    {...run, id: 197, run_started_at: secondsAgo(30), head_sha: different},
    {...run, id: 198, run_started_at: secondsAgo(20), status: 'completed', conclusion: 'failure'},
    {...run, id: 199, run_started_at: secondsAgo(5), event: 'pull_request'},
    {...run, id: 200, run_started_at: secondsAgo(5), actor: {login: 'other'}},
    {...run, id: 201, run_started_at: secondsAgo(86401)}];
  const lookup = sha => sha === different ? {...lock, backendSha: sha} : lock;
  assert.equal(findEvidenceRun(lock, candidates, lookup, now), 198);
  assert.equal(findEvidenceRun(lock, candidates, () => ({frontendSha: different}), now), null);
  assert.throws(() => verifyEvidenceRun('frontend', candidates[2], {}, {}, 198, now), /RELEASE_PROOF_RUN_MISMATCH/);
});

test('isolated load diagnostics and Owner task intake never replace ordinary E2E in release evidence discovery', () => {
  const {run} = actionsFixture('e2e');
  const ordinary={...run,id:198,head_branch:'main',run_started_at:secondsAgo(30),display_title:'Isolated QA browser with GitHub OIDC'};
  const diagnostic={...ordinary,id:199,run_started_at:secondsAgo(5),display_title:'Isolated hosted read-load diagnostic'};
  const intake={...ordinary,id:200,run_started_at:secondsAgo(4),display_title:'Isolated Owner task intake'};
  assert.equal(ordinary.path,'.github/workflows/isolated-qa-oidc-browser.yml');
  assert.equal(findEvidenceRun(lock,[intake,diagnostic,ordinary],()=>lock,now),198);
  assert.equal(findEvidenceRun(lock,[intake,diagnostic,{...ordinary,conclusion:'failure'}],()=>lock,now),198);
  assert.equal(findEvidenceRun(lock,[intake,diagnostic],()=>lock,now),null);
  assert.equal(findEvidenceRun(lock,[{...diagnostic,path:'.github/workflows/locked-backend-regression.yml'},ordinary],()=>lock,now),199);
  const w=readFileSync('.github/workflows/locked-release-readiness.yml','utf8');
  assert.ok(w.includes(`!contains(fromJSON('["Isolated task 2.5 / full","Isolated task 2.5 / probe","Isolated task 2.5 / readback","Isolated hosted read-load diagnostic","Isolated Owner task intake"]'), github.event.workflow_run.display_title)`));
});

test('E2E report and runtime must match the attested run and API regression package', () => {
  const {run, receipt} = actionsFixture('e2e');
  const sources = [{file: 'isolated-rc/browser-results-owner-create.json', sha256: bundle}];
  const e2e = JSON.stringify({...receipt, scenarios: [{evidence: {sources, traceId: digest(JSON.stringify(sources))}}]});
  const backendReceipt = {qaEntrySha256: bundle};
  const pair = {...receipt, stagingUrl, qaProject, apiFunction: qaFunction, apiVersion: 9, qaEntrySha256: bundle,
    servedIndexSha256: bundle, servedAppSha256: bundle, e2eReportSha256: digest(e2e)};
  assert.doesNotThrow(() => verifyE2eReceipt(lock, pair, e2e, run, backendReceipt));
  assert.throws(() => verifyE2eReceipt(lock, {...pair, stagingUrl: 'https://other.test/'}, e2e, run, backendReceipt),
    /E2E_RUNTIME_RECEIPT_MISMATCH/);
  assert.throws(() => verifyE2eReceipt(lock, pair, e2e, run, {qaEntrySha256: 'f'.repeat(64)}), /E2E_RUNTIME_RECEIPT_MISMATCH/);
  const inputSha = 'e'.repeat(64);
  assert.doesNotThrow(() => verifyE2eReceipt(lock, {...pair, qaInputSha256: inputSha}, e2e, run, {qaInputSha256: inputSha}));
  assert.throws(() => verifyE2eReceipt(lock, {...pair, qaInputSha256: inputSha}, e2e, run, backendReceipt), /E2E_RUNTIME_RECEIPT_MISMATCH/);
  const stale = JSON.stringify({...receipt, runId: '100'});
  assert.throws(() => verifyE2eReceipt(lock, {...pair, e2eReportSha256: digest(stale)}, stale, run, backendReceipt),
    /E2E_REPORT_RUN_MISMATCH/);
});

test('E2E compiler refuses runtime drift, stale receipts and incomplete evidence', t => {
  const reports = mkdtempSync(join(tmpdir(), 'locked-e2e-test-'));
  t.after(() => rmSync(reports, {recursive: true, force: true}));
  const {receipt} = actionsFixture('e2e');
  const runtime = {...lock, function: qaFunction, stagingUrl, version: 1, bundle, qaEntrySha256: bundle,
    qaInputSha256: bundle,
    sourceCommit: lock.backendSha, servedHashes: {'index.html': bundle, 'app.js': bundle, 'style.css': bundle},
    observedAt: secondsAgo(100)};
  const after = {...runtime, observedAt: secondsAgo(5)};
  const compile = proof => compileE2e(lock, runtime, proof, reports, receipt, now - 100000, now);
  assert.throws(() => compile({...after, version: 2}), /STAGING_RUNTIME_CHANGED_DURING_E2E/);
  assert.throws(() => compile(after), /ENOENT/);
  mkdirSync(join(reports, 'isolated-rc'));
  writeFileSync(join(reports, 'isolated-rc/issue99-real-performance.json'), JSON.stringify({runId: 'old-run', runAttempt: '1'}));
  assert.throws(() => compile(after), /WRONG_RECEIPT_RUN/);
});

test('provider download must reproduce the exact built bytes with no unexpected files', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'locked-api-test-'));
  t.after(() => rmSync(directory, {recursive: true, force: true}));
  const expected = {'index.ts': 'source bytes', 'deno.json': '{}'};
  const form = new FormData();
  for (const [name, bytes] of Object.entries(expected)) {
    writeFileSync(join(directory, name), bytes);
    form.append(name, new Blob([bytes]), name);
  }
  await verifyDownloadedPackage(await new Response(form).formData(), directory);
  form.set('index.ts', new Blob(['older bytes']), 'index.ts');
  await assert.rejects(verifyDownloadedPackage(form, directory), /SERVED_QA_API_SOURCE_MISMATCH/);
  form.set('unexpected.ts', new Blob(['unexpected']), 'unexpected.ts');
  await assert.rejects(verifyDownloadedPackage(form, directory), /UNEXPECTED_QA_API_DOWNLOAD_PART/);
});

test('API health, access control and provider identity must prove the same locked pair', () => {
  const metadata = {id: apiId, slug: apiFunction, status: 'ACTIVE', verify_jwt: false, version: 3, ezbr_sha256: bundle};
  const health = {...lock, apiFunction, environment: 'production', projectRef: project, ok: true, release: version,
    contract: 'carrier-remedy-v1', deploymentId: apiDeploymentId};
  assert.deepEqual(verifyApiEvidence(lock, version, metadata, health, 403), api);
  assert.throws(() => verifyApiEvidence(lock, version, metadata, health, 200), /LOCKED_API_HEALTH_OR_ACCESS/);
  assert.throws(() => verifyApiEvidence(lock, version, metadata, {...health, frontendSha: 'f'.repeat(40)}, 403), /LOCKED_API_HEALTH_OR_ACCESS/);
  assert.throws(() => verifyApiEvidence(lock, version, metadata, {...health, deploymentId: 'old'}, 403), /LOCKED_API_HEALTH_OR_ACCESS/);
  assert.throws(() => validateApiProof(lock, {...api, apiFunction: 'freight-api'}, version), /PAGES_REQUIRES/);
});

test('production API readback rejects old bytes, incomplete packages and a different provider deployment', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'production-api-test-'));
  t.after(() => rmSync(directory, {recursive: true, force: true}));
  const form = new FormData();
  for (const [name, bytes] of [['index.ts', 'source'], ['deno.json', '{}'], ['task.ts', 'module']]) {
    writeFileSync(join(directory, name), bytes);
    form.set(name, new Blob([bytes]), '/tmp/user_fn_' + apiDeploymentId + '/source/' + name);
  }
  await verifyProductionPackage(form, directory, apiDeploymentId);
  await assert.rejects(verifyProductionPackage(form, directory, apiDeploymentId.replace(/3$/, '2')), /DOWNLOAD_PART/);
  form.delete('task.ts');
  await assert.rejects(verifyProductionPackage(form, directory, apiDeploymentId), /SOURCE_MISSING/);
  form.set('task.ts', new Blob(['old']), 'task.ts');
  await assert.rejects(verifyProductionPackage(form, directory, apiDeploymentId), /SOURCE_MISMATCH/);
});

test('schema is observed from production migration history', async () => {
  const migration = version => ({version});
  const read = data => async url => {
    assert.match(url, new RegExp(project + '/database/migrations$'));
    return Response.json(data);
  };
  assert.equal(await readSchemaVersion('fixture', read([migration('20261124111013'), migration('20261125081126')])), '20261125081126');
  await assert.rejects(readSchemaVersion('fixture', read([migration('stale')])), /MIGRATION_HISTORY_INVALID/);
  await assert.rejects(readSchemaVersion('fixture', async () => new Response(null, {status: 403})), /MIGRATION_HISTORY_HTTP_403/);
});

test('Pages bind the new route while retaining staging and the release history', () => {
  const files = new Map(Object.entries({
    'app.js': 'import {stagingRegionalUrl} from "./staging-api-region.mjs?v='+'0'.repeat(20)+'"; const x="https://'+project+'.supabase.co/functions/v1/freight-api"; const info={currentVersion:"'+'0'.repeat(20)+'"};',
    'staging-api-region.mjs': 'reviewed region module',
    'staging-transport-20261111.js': 'reviewed wrapper',
    'index.html': '<script src="./app.js?v='+'0'.repeat(20)+'"></script>' +
      '<script src="./portal-feedback-center-20261107.js?v='+'0'.repeat(12)+'"></script>' +
      '<script src="./staging-transport-20261111.js?v='+'0'.repeat(20)+'"></script>',
    'portal-feedback-center-20261107.js': 'previous Owner center',
    'test/portal-feedback-center-20261107.js': 'attested Owner center',
    'build-info.json': '{}',
    'site-status.json': '{}',
    'release-status.json': '{}',
    'test/app.js': 'staging script',
    'test/index.html': '<script src="./app.js"></script>',
    'test/staging-manifest.json': '{}'
  }).map(([name, bytes]) => [name, Buffer.from(bytes)]));
  const history = {release: {version: current}, releases: [{version: current, title: 'Previous'}]};
  const proof = {...api, schemaVersion: '20261124111013'};
  const actions = {runId: '200', attempt: '2', workflowSha: lock.frontendSha};
  const evidence = Object.fromEntries(['frontend', 'backend', 'e2e'].map((kind, index) => [kind, {...actions, runId: String(196 + index)}]));
  const backup = {runId: '199', attempt: '1', ciphertextSha256: bundle};
  const publication = publicationRecord(proof, actions, evidence, backup);
  assert.throws(() => publicationRecord(proof, actions, {...evidence, e2e: null}, backup), /PRODUCTION_ACTION_RECEIPTS_MISSING/);
  assert.throws(() => publicationRecord({...proof, apiDeploymentId: 'old'}, actions, evidence, backup), /PRODUCTION_API_OR_SCHEMA_RECEIPT_MISSING/);
  const notes = {schemaVersion:1,restore:[],next:{version,frontendSha:lock.frontendSha,backendSha:lock.backendSha,title:'Reviewed release',changes:['Verified changes']}};
  assert.throws(() => bindPages(files, lock, proof, {businessVersion: current}, history, publication), /RELEASE_NOTES_CONFIG_INVALID/);
  const manifest = bindPages(files, lock, proof, {businessVersion: current}, history, publication, new Date(), notes);
  assert.deepEqual(JSON.parse(files.get('release-status.json')).changes, notes.next.changes);
  assert.deepEqual(JSON.parse(files.get('site-status.json')).release.changes, notes.next.changes);
  assert.equal(manifest.businessVersion, version);
  assert.equal(manifest.apiFunction, apiFunction);
  assert.equal(manifest.databaseSchemaVersion, proof.schemaVersion);
  assert.deepEqual(manifest.actions, actions);
  assert.deepEqual(manifest.evidence, evidence);
  assert.deepEqual(manifest.backup, {runId: '199', attempt: '1'});
  assert.equal(manifest.previous.businessVersion, current);
  assert.equal(files.get('portal-feedback-center-20261107.js').toString(), 'attested Owner center');
  assert.ok(files.get('index.html').includes(digest(files.get('portal-feedback-center-20261107.js')).slice(0, 12)));
  assert.ok(files.get('app.js').includes(apiFunction));
  assert.ok(files.get('app.js').includes(digest(files.get('staging-api-region.mjs')).slice(0,20)));
  assert.ok(files.get('index.html').includes(digest(files.get('staging-transport-20261111.js')).slice(0,20)));
  assert.equal(files.get('test/app.js').toString(), 'staging script');
  assert.deepEqual(JSON.parse(files.get('site-status.json')).releases[1], history.releases[0]);
  assert.throws(() => assertPreservesEntrypoints(files.get('index.html').toString(), '<script src="./current.js"></script>'),
    /LOCKED_FRONTEND_OMITS_LIVE_ASSET/);
});

test('the deployment graph puts confirmed backup and API health before publishing Pages', () => {
  const workflow = readFileSync('.github/workflows/owner-portal-release.yml', 'utf8');
  const legacy = readFileSync('.github/workflows/controlled-sh59-publish.yml', 'utf8');
  assert.match(workflow, /release_runner:\n[\s\S]*?default: github/);
  assert.match(workflow, /backup_runner:\n[\s\S]*?default: auto/);
  assert.equal((workflow.match(/inputs\.release_runner == 'mac'/g)||[]).length,2);
  assert.match(workflow, /fromJSON\('\["self-hosted","macOS","ARM64","freight-mac-qa"\]'\)/);
  assert.match(workflow, /RELEASE_BACKUP_RUNNER: /);
  assert.match(workflow,/cancel-in-progress: \$\{\{ github.event_name == 'pull_request' \}\}/);
  const verification=workflow.split('\n  verify:\n')[1].split('\n  backup:\n')[0];
  assert.match(verification,/fromJSON\('\["ubuntu-24\.04"\]'\)/);
  assert.doesNotMatch(verification,/ubuntu-latest/);
  const production=workflow.split('\n  deploy-pages:')[1];
  assert.match(production,/fromJSON\('\["ubuntu-24\.04"\]'\)/);
  assert.match(legacy,/cancel-in-progress: true/);
  assert.match(legacy,/runs-on: [^\n]*registration-source-admission != ''[^\n]*freight-mac-qa[^\n]*ubuntu-latest/);
  assert.doesNotMatch(legacy,/runs-on: \[self-hosted/);
  const privacy=readFileSync('.github/workflows/qa-publication-security.yml','utf8');
  assert.match(privacy,/runs-on: [^\n]*registration-source-admission != ''[^\n]*freight-mac-qa[^\n]*ubuntu-latest/);
  assert.doesNotMatch(privacy,/runs-on: \[self-hosted/);
  assert.match(workflow,/mac-route-smoke:[\s\S]*?runs-on: [^\n]*registration-source-admission != ''[^\n]*freight-mac-qa[^\n]*ubuntu-24\.04-arm/);
  assert.match(workflow, /verify:\n    if: [^\n]+\n    runs-on: [^\n]+inputs\.release_runner/);
  assert.match(workflow, /deploy-pages:\n    needs: \[mac-prehost-admission, verify, backup, attest-staging\]\n    if: [^\n]+\n    runs-on: [^\n]+inputs\.release_runner/);
  // The coordinator must not occupy the only Mac runner while awaiting backend offline-safety.
  const backupJob = workflow.split('\n  backup:\n')[1].split('\n  attest-staging:')[0];
  assert.match(backupJob, /runs-on: ubuntu-latest/);
  assert.doesNotMatch(backupJob, /self-hosted|Check native Mac release toolchain/);
  assert.match(workflow,/release-tests:\n    if: [^\n]*outputs\.admission-digest != ''[^\n]*registration-source-admission != ''[^\n]*merge-sha == github.sha[^\n]*github.event_name == 'pull_request'\)\n    runs-on: [^\n]*registration-source-admission != ''[^\n]*freight-mac-qa[^\n]*ubuntu-latest/);
  const attestation=workflow.split('\n  attest-staging:\n')[1].split('\n  deploy-pages:')[0];
  assert.match(attestation,/needs: \[mac-prehost-admission, verify, backup\]/);
  assert.match(attestation,/environment: isolated-qa/);
  assert.match(attestation,/github.event_name == 'workflow_dispatch'/);
  assert.match(attestation,/github.ref == 'refs\/heads\/main'/);
  assert.match(attestation,/secrets\.BACKEND_QA_READ_TOKEN/);
  assert.doesNotMatch(attestation,/BACKEND_RELEASE_TOKEN|pages: write|id-token: write/);
  assert.match(attestation,/select-and-attest candidate-web candidate-backend/);
  assert.match(attestation,/steps\.attest\.outputs\.receipt/);
  assert.match(production,/needs\.attest-staging\.result == 'success'/);
  assert.match(production,/needs\.attest-staging\.outputs\.receipt/);
  assert.match(production,/RELEASE_STAGING_RECEIPT_MISSING_OR_STALE/);
  assert.doesNotMatch(production,/select-and-attest|BACKEND_QA_READ_TOKEN/);
  assert.match(workflow, /verify:\n    if: .*github.actor == 'hakaru4i-afk'.*github.ref == 'refs\/heads\/main'.*workflow_dispatch/);
  assert.match(workflow, /if: inputs.publish\n[\s\S]*?node scripts\/release\/locked-release.mjs evidence/);
  assert.match(workflow, /needs\.backup\.result == 'success'/);
  assert.doesNotMatch(workflow, /continue-on-error/);
  const deploy = workflow.search(/uses: actions\/deploy-pages@[0-9a-f]{40}\b/);
  const publish = workflow.indexOf('locked-release-api.mjs publish');
  assert.ok(publish >= 0 && publish < deploy);
  assert.ok(workflow.includes('snapshot-attested candidate-web'));
  assert.ok(workflow.indexOf('select-and-attest candidate-web candidate-backend') < workflow.indexOf('snapshot-attested candidate-web'));
  assert.ok(workflow.indexOf('snapshot-attested candidate-web') < workflow.indexOf('locked-release-api.mjs publish'));
  assert.ok(workflow.includes('RELEASE_STAGE_PROOF:'));

  assert.match(workflow, /failure\(\) && steps.deployment.outcome == 'success' && steps.readback.outcome == 'failure'/);
  assert.match(workflow, /artifact_name: rollback-pages/);
  assert.doesNotMatch(legacy, /actions\/deploy-pages@|^  workflow_dispatch:/m);
});

test('QA reads the private backend with separate environment credential and fails closed', async () => {
  const {checkQaCredentials}=await import('../scripts/release/check-qa-credentials.mjs');
  const env={BACKEND_QA_READ_TOKEN:'synthetic-not-real',SUPABASE_ACCESS_TOKEN:'synthetic-not-real'};
  const mock=async()=>({ok:true,json:async()=>({sha:lock.backendSha})});
  assert.equal(await checkQaCredentials('e2e',env,mock,lock),'BACKEND_QA_EXACT_SOURCE_READ_PASS');
  await assert.rejects(checkQaCredentials('e2e',{},mock,lock),/MISSING_QA_SECRET:BACKEND_QA_READ_TOKEN,SUPABASE_ACCESS_TOKEN/);
  await assert.rejects(checkQaCredentials('backend',env,async()=>({ok:false,status:403}),lock),/BACKEND_QA_READ_HTTP_403/);
  await assert.rejects(checkQaCredentials('backend',env,async()=>({ok:true,json:async()=>({sha:'0'.repeat(40)})}),lock),/BACKEND_QA_READ_SHA_MISMATCH/);
  for(const path of ['.github/workflows/locked-backend-regression.yml','.github/workflows/isolated-qa-oidc-browser.yml']){
    const workflow=readFileSync(path,'utf8');
    assert.match(workflow,/environment: isolated-qa/);
    assert.match(workflow,/secrets\.BACKEND_QA_READ_TOKEN/);
    assert.doesNotMatch(workflow,/secrets\.BACKEND_RELEASE_TOKEN/);
    assert.match(workflow,/check-qa-credentials\.mjs/);
  }
});


test('Provider qualified source paths normalize only for the exact deployment', () => {
 const metadata={id:'0d4cedaf-3bcd-487b-b820-7b6a0b8d5a82',version:45};
 const prefix='/tmp/user_fn_'+[qaProject,metadata.id,metadata.version].join('_')+'/';
 assert.equal(qaPackageFilename(prefix+'source/index.ts',metadata),'index.ts');
 assert.equal(qaPackageFilename('source/deno.json',metadata),'deno.json');
 assert.equal(qaPackageFilename('index.ts',metadata),'index.ts');
 for(const path of [prefix+'source/../index.ts',prefix+'source/extra.ts','wrong/index.ts','/tmp/other/source/index.ts'])assert.throws(()=>qaPackageFilename(path,metadata),/UNEXPECTED_QA_API_DOWNLOAD_PART/);
 assert.throws(()=>qaPackageFilename(prefix+'source/index.ts',{...metadata,version:46}),/UNEXPECTED_QA_API_DOWNLOAD_PART/);
});
test('Provider-qualified package verifies every byte and rejects duplicate aliases',async t=>{
 const directory=mkdtempSync(join(tmpdir(),'qa-paths-'));t.after(()=>rmSync(directory,{recursive:true,force:true}));
 const metadata={id:'0d4cedaf-3bcd-487b-b820-7b6a0b8d5a82',version:45};
 const prefix='/tmp/user_fn_'+[qaProject,metadata.id,metadata.version].join('_')+'/source/';
 const form=new FormData();for(const [name,bytes] of Object.entries({'index.ts':'source bytes','deno.json':'{}'})){writeFileSync(join(directory,name),bytes);form.append('file',new Blob([bytes]),prefix+name)}
 await verifyDownloadedPackage(form,directory,metadata);
 form.append('file',new Blob(['source bytes']),'index.ts');await assert.rejects(verifyDownloadedPackage(form,directory,metadata),/UNEXPECTED_QA_API_DOWNLOAD_PART/);
});

test('independent served asset reads start together and preserve exact hashes', async t => {
  const root = mkdtempSync(join(tmpdir(), 'locked-parallel-assets-'));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  mkdirSync(join(root, 'test'));
  const names = ['index.html', 'app.js', 'style.css'];
  for (const name of names) writeFileSync(join(root, 'test', name), name);
  const started = [], finish = [];
  const result = verifyServedAssets(root, url => new Promise(resolve => {
    const name = new URL(url).pathname.split('/').pop();
    started.push(name);
    finish.push(() => resolve(new Response(name)));
  }));
  assert.deepEqual(started, names);
  finish.forEach(done => done());
  assert.deepEqual(await result, Object.fromEntries(names.map(name => [name, digest(name)])));
  await assert.rejects(verifyServedAssets(root, async url => {
    const name = new URL(url).pathname.split('/').pop();
    return new Response(name === 'app.js' ? 'wrong bytes' : name);
  }), /SERVED_STAGING_ASSET_MISMATCH:app.js/);
});

test('P001 checks every reviewed staging byte and keeps only the three browser hashes', async t => {
  const patch = {frontendSha:'e30df3503b8ec6d5c80009e3351059d057d12ca9',
    backendSha:'6cddebe066eebe6d1c07876d7349eae9acf023d2'};
  const plan = frontendPlan(patch);
  const root = mkdtempSync(join(tmpdir(), 'locked-p001-projection-'));
  t.after(() => rmSync(root, {recursive:true, force:true}));
  mkdirSync(join(root, 'test'));
  const browser = ['index.html', 'app.js', 'style.css'];
  const names = new Set([...browser, ...Object.keys(plan.stage)]);
  const bytes = new Map();
  for (const name of names) {
    const file = execFileSync('git', ['show', patch.frontendSha + ':test/' + name], {maxBuffer:32*1024*1024});
    bytes.set(name, file);
    writeFileSync(join(root, 'test', name), file);
  }
  const seen = [];
  const read = async url => {
    const name = url.pathname.split('/').pop();
    seen.push(name);
    return new Response(bytes.get(name));
  };
  const servedHashes = await verifyServedAssets(root, read, patch);
  assert.deepEqual(seen, [...names]);
  assert.deepEqual(servedHashes, Object.fromEntries(browser.map(name => [name, digest(bytes.get(name))])));
  for (const name of names) {
    const changed = async url => url.pathname.endsWith('/' + name) ? new Response('changed') : read(url);
    await assert.rejects(verifyServedAssets(root, changed, patch), {message:'SERVED_STAGING_ASSET_MISMATCH:' + name});
  }
  // Even when the checkout and the live response agree, the protected digest must match.
  const image = 'p001-workspace.jpg';
  bytes.set(image, Buffer.from('changed'));
  writeFileSync(join(root, 'test', image), bytes.get(image));
  await assert.rejects(verifyServedAssets(root, read, patch), {message:'SERVED_STAGING_PROJECTION_MISMATCH:' + image});
});


test('backup proof log follows signed HTTPS redirect without forwarding credential', async () => {
  const calls = [];
  const credential = 'SYNTHETIC_SECRET';
  const log = '2026-11-26T11:12:42.5908397Z CAPTURE_RESTORE_PROOF {"result":"PASS"}\n';
  const fetcher = async (url, options) => {
    calls.push({url, options});
    return calls.length === 1 ? new Response(null, {status: 302, headers: {location: 'https://logs.example.test/signed'}}) : new Response(log);
  };
  assert.equal(await downloadBackupJobLog(123, credential, fetcher), log);
  assert.equal(calls[0].options.headers.Authorization, 'Bearer ' + credential);
  assert.equal(calls[1].options.headers, undefined);
  assert.equal(calls[1].options.redirect, 'error');
  assert.deepEqual(parseBackupRestoreProof(log), {result: 'PASS'});
  assert.throws(() => parseBackupRestoreProof(log + log), /BACKUP_RESTORE_PROOF_MISSING/);
  assert.throws(() => parseBackupRestoreProof('2026-11-26T11:12:42Z CAPTURE_RESTORE_PROOF {broken'), /BACKUP_RESTORE_PROOF_INVALID_JSON/);
  await assert.rejects(downloadBackupJobLog(123, credential, async () => new Response(null, {status:403}), async () => {}), /BACKUP_GITHUB_LOG_HTTP_403/);
  await assert.rejects(downloadBackupJobLog(123, credential, async () => new Response(null, {status:302,headers:{location:'http://logs.example.test/'}}), async () => {}), /BACKUP_GITHUB_LOG_REDIRECT_INVALID/);
});

test('backup proof log retries delayed availability and reports transport failure without secrets', async () => {
  let calls = 0;
  const pauses = [];
  const log = await downloadBackupJobLog(123, 'secret', async () => {
    calls++;
    if (calls === 1) return new Response(null, {status:404});
    if (calls === 2) return new Response(null, {status:302,headers:{location:'https://logs.example.test/signed'}});
    return new Response('proof');
  }, async ms => pauses.push(ms));
  assert.equal(log, 'proof');
  assert.deepEqual(pauses, [2000]);
  await assert.rejects(downloadBackupJobLog(123, 'secret', async () => { throw Error('private signed URL secret'); }, async () => {}), {message:'BACKUP_GITHUB_LOG_TRANSPORT_FAILED'});
});


test('backup dispatch waits for exact identity without creating another run', async () => {
  const run = {id: 51, head_sha: lock.backendSha, display_title: 'Production backup 100',
    repository: {full_name: backend}, path: '.github/workflows/' + backupWorkflow,
    head_branch: 'main', event: 'workflow_dispatch', actor: {login: 'hakaru4i-afk'}, status: 'queued'};
  const target = {id: 51, parent: '100', workflowSha: lock.backendSha};
  let reads = 0;
  const delays = [];
  assert.deepEqual(await waitForBackupRunIdentity(id => {
    assert.equal(id, 51);
    reads++;
    if (reads === 1) throw Error('BACKUP_GITHUB_RUN_READBACK_HTTP_404');
    if (reads === 2) return {...run, display_title: ''};
    return run;
  }, target, async ms => delays.push(ms)), run);
  assert.equal(reads, 3);
  assert.deepEqual(delays, [5000, 5000]);
  for (const bad of [{id: 52}, {head_sha: lock.frontendSha}, {display_title: 'Production backup 99'},
    {repository: {full_name: web}}, {path: '.github/workflows/other.yml'},
    {head_branch: 'other'}, {event: 'push'}, {actor: {login: 'other'}}]) {
    let count = 0;
    await assert.rejects(waitForBackupRunIdentity(() => {count++; return {...run, ...bad};}, target, async () => {}), /BACKUP_DISPATCH_IDENTITY_CHANGED/);
    assert.equal(count, 7);
  }
  await assert.rejects(waitForBackupRunIdentity(() => {throw Error('BACKUP_GITHUB_RUN_READBACK_HTTP_403');}, target, async () => {assert.fail('must not retry forbidden access');}), /HTTP_403/);
});


test('direct production snapshot CLI exits successfully and preserves exact root and candidate staging', t => {
  const dir = mkdtempSync(join(tmpdir(), 'locked-pages-cli-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const candidate = join(dir, 'candidate'), out = join(dir, 'rollback');
  mkdirSync(candidate); mkdirSync(join(candidate, 'test'));
  const root = {'index.html':'<script src="./app.js"></script>', 'app.js':'live application', 'style.css':'live style',
    'build-info.json':'{}','site-status.json':'{}'};
  const manifest = {environment:'production',publicationState:'PUBLISHED',
    assets:Object.fromEntries(Object.entries(root).map(([name,value])=>[name,digest(Buffer.from(value))]))};
  root['production-release-manifest.json'] = JSON.stringify(manifest);
  const files = {...root,'app.js':'candidate root must not replace live root','release-status.json':'{}',
    'test/index.html':'candidate staging html','test/app.js':'candidate staging script','test/style.css':'candidate staging style',
    'test/staging-manifest.json':'{}','test/staging-transport-20261111.js':'LOCKED_STAGING_ISOLATION_V1'};
  for (const [name,value] of Object.entries(files)) writeFileSync(join(candidate,name),value);
  const git = (...args) => {
    const result = spawnSync('git',['-C',candidate,...args],{encoding:'utf8'});
    assert.equal(result.status,0,result.stderr);
    return result.stdout.trim();
  };
  git('init','-q'); git('add','.'); git('-c','user.name=Fixture','-c','user.email=fixture@example.invalid','commit','-qm','fixture');
  const controlSha=ordinaryControlFixture(dir,{frontendSha:git('rev-parse','HEAD'),backendSha:lock.backendSha});
  const preload = 'globalThis.fetch = async url => { const root = ' + JSON.stringify(root) +
    '; const name = new URL(url).pathname.split("/freight-quotes-web/")[1]; return Object.hasOwn(root,name) ? new Response(root[name]) : new Response("",{status:404}); };';
  const script = fileURLToPath(new URL('../scripts/release/locked-release-pages.mjs',import.meta.url));
  const result = spawnSync(process.execPath,['--import','data:text/javascript,'+encodeURIComponent(preload),script,'snapshot',candidate,out],
    {cwd:dir,encoding:'utf8',timeout:15000,env:{...process.env,GITHUB_SHA:controlSha}});
  assert.equal(result.status,0,result.stderr || String(result.error));
  assert.equal(readFileSync(join(out,'app.js'),'utf8'),root['app.js']);
  assert.equal(readFileSync(join(out,'production-release-manifest.json'),'utf8'),root['production-release-manifest.json']);
  assert.equal(readFileSync(join(out,'test/app.js'),'utf8'),files['test/app.js']);
});

test('release rejects any unreviewed live login, password hash, session or database contract change',()=>{
 const live=[
  'var DATA_SCHEMA = "freight";','var DEPLOYMENT_ENV = "production";','var sql = postgres(Deno.env.get("SUPABASE_DB_URL"));',
  'async function passwordHash2(password,salt){return hash(password,salt)}',
  'async function createSession2(userId){return session(userId)}','async function lookupSiteUser2(){return user}',
  'const route_auth = loginHandler;','const route_bids = bidsHandler;',
  'const route_session = sessionHandler;','const route_shipments = shipmentsHandler;'
 ].join('\n');
 assert.doesNotThrow(()=>verifyAuthContinuity(live,live.replace('bidsHandler','updatedBidsHandler')));
 for(const [from,to] of [['loginHandler','changedLogin'],['hash(password,salt)','newHash(password,salt)'],['session(userId)','newSession(userId)'],['sessionHandler','changedSession'],['"freight"','"other"'],['"production"','"staging"']])
  assert.throws(()=>verifyAuthContinuity(live,live.replace(from,to)),/AUTH_CONTINUITY_/);
});
test('direct Owner API smoke performs one real login, fails closed, and never forwards credentials to browser',async()=>{
 const {loginProductionOwner}=await import('../scripts/release/production-owner-login.mjs');
 const endpoint='https://ooclsrndeygojtofuyte.supabase.co/functions/v1/freight-api-release-'+'a'.repeat(32);
 const credentials={endpoint,login:'synthetic-owner',password:' synthetic-test-password '};
 const session='a'.repeat(64);
 let calls=0;
 const fetchImpl=async(url,options)=>{
  calls++;
  assert.equal(url,endpoint+'/api/auth?forceFunctionRegion=eu-central-1');
  assert.equal(options.method,'POST');
  assert.equal(options.redirect,'error');
  assert.equal(options.headers.Authorization,undefined);
  assert.deepEqual(JSON.parse(options.body),{action:'login',login:credentials.login,password:credentials.password});
  return new Response(JSON.stringify({ok:true,sessionToken:session}),{status:200});
 };
 assert.equal(await loginProductionOwner({...credentials,fetchImpl}),session);
 assert.equal(calls,1);
 for(const [status,code] of [[401,'PRODUCTION_LOGIN_REJECTED_401'],[429,'PRODUCTION_LOGIN_RATE_LIMIT_429'],[500,'PRODUCTION_LOGIN_HTTP_500']]){
  let count=0;
  await assert.rejects(loginProductionOwner({...credentials,fetchImpl:async()=>{count++;return new Response(null,{status});}}),new RegExp(code));
  assert.equal(count,1);
 }
 await assert.rejects(loginProductionOwner({...credentials,fetchImpl:async()=>{throw Error('synthetic network error');}}),/PRODUCTION_LOGIN_NETWORK_FAILURE/);
 await assert.rejects(loginProductionOwner({...credentials,fetchImpl:async()=>new Response('{"ok":true}',{status:200})}),/NORMAL_LOGIN_DID_NOT_ISSUE_SESSION/);
 await assert.rejects(loginProductionOwner({...credentials,password:'',fetchImpl:async()=>{assert.fail('missing credentials must not issue a request');}}),/PRODUCTION_SMOKE_OWNER_CREDENTIALS_REQUIRED/);
 await assert.rejects(loginProductionOwner({...credentials,endpoint:'https://example.com',fetchImpl:async()=>{assert.fail('credentials must not leave the exact API');}}),/PRODUCTION_SMOKE_ENDPOINT_INVALID/);
 const source=readFileSync('scripts/release/production-authenticated-browser.mjs','utf8');
 assert.match(source,/chromium\.launch\(\{headless:true\}\)/);
 assert.match(source,/delete process\.env\.SMOKE_OWNER_PASSWORD/);
 assert.match(source,/profile\.role,'owner'/);
 assert.match(source,/PRODUCTION_SMOKE_SESSION_REVOKED/);
 assert.doesNotMatch(source,/PRODUCTION_SMOKE_OWNER_LOGIN_REQUIRED_ON_MAC|bringToFront\(/);
 assert.doesNotMatch(source,/console\.(?:log|error)\([^\n]*(?:postDataJSON|sessionToken|password)\b/);
});


test('published staging QA and production/staging deploy share one non-preemptive concurrency group', () => {
  for (const name of ['isolated-qa-oidc-browser','isolated-qa-published-browser','task12-observer','locked-qa-staging','owner-portal-release']) {
    const yaml=readFileSync('.github/workflows/'+name+'.yml','utf8');
    const block=yaml.match(/^concurrency:\n((?:  [^\n]*\n)+)/m)?.[1] || '';
    assert.match(block,/group:.*owner-portal-production-release/,name);
    assert.match(block,/cancel-in-progress: (?:false|\$\{\{ github.event_name == 'pull_request' \}\})/,name);
    assert.doesNotMatch(block,/group: task12-staging-observer/,name);
  }
});

test('exact runtime candidate requires reviewed browser-fixture hashes, never substitutes a runtime SHA',async()=>{
 const {expectedFixtureRepair,verifyFixtureRepair,repairedFrontend}=await import('../scripts/release/locked-browser-fixtures.mjs');
 const proof=expectedFixtureRepair(repairedFrontend);
 assert.doesNotThrow(()=>verifyFixtureRepair(repairedFrontend,proof));
 assert.throws(()=>verifyFixtureRepair(repairedFrontend,undefined),/FIXTURE_REPAIR_RECEIPT_MISMATCH/);
 assert.throws(()=>verifyFixtureRepair(repairedFrontend,{...proof,files:{...proof.files,'test/app.js':'a'.repeat(40)}}),/FIXTURE_REPAIR_RECEIPT_MISMATCH/);
 assert.throws(()=>verifyFixtureRepair(repairedFrontend,{...proof,revision:'a'.repeat(40)}),/FIXTURE_REPAIR_RECEIPT_MISMATCH/);
 assert.throws(()=>verifyFixtureRepair('a'.repeat(40),proof),/UNEXPECTED_FIXTURE_REPAIR/);
 assert.doesNotThrow(()=>verifyFixtureRepair('a'.repeat(40),null));
});

test('scoring release gate compares exact bytes and rejects all diverging copies',()=>{
 const good=Buffer.from('canonical');
 assert.equal(verifyScoringBytes(good,good,good),digest(good));
 assert.throws(()=>verifyScoringBytes(good,Buffer.from('old test'),good),/OFFER_SCORING_FRONTEND_STAGING_MISMATCH/);
 assert.throws(()=>verifyScoringBytes(good,good,Buffer.from('old API')),/OFFER_SCORING_FRONTEND_API_MISMATCH/);
 assert.throws(()=>verifyScoringBytes(Buffer.alloc(0),good,good),/OFFER_SCORING_SOURCE_MISSING/);
});
test('existing protected staging, E2E and production gates enforce scoring parity',()=>{
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 const staging=read('.github/workflows/locked-qa-staging.yml');
 const production=read('.github/workflows/owner-portal-release.yml');
 const e2e=read('scripts/release/locked-qa-runtime.mjs');
 assert.ok(staging.indexOf('locked-offer-scoring.mjs candidate-web candidate-backend')<staging.indexOf('locked-staging.mjs prepare-api'));
 assert.ok(production.indexOf('locked-offer-scoring.mjs candidate-web candidate-backend')<production.indexOf('locked-release-api.mjs publish'));
 assert.match(e2e,/await verifyServedScoring\(frontend,backend,lock\)/);
});


test('linked-award production schema gate fails closed for absent, partial or invalid catalog evidence', async () => {
 const ready={linked_column:true,expected_indexes:3,expected_triggers:5,linked_fk:true};
 assert.deepEqual(requireReadySchema([ready]),{linkedColumn:true,indexes:3,triggers:5,foreignKey:true});
 for(const partial of [{...ready,linked_column:false},{...ready,expected_indexes:2},{...ready,expected_triggers:4},{...ready,linked_fk:false},null]){
  assert.throws(()=>requireReadySchema(partial?[partial]:[]),/PRODUCTION_LINKED_AWARD_SCHEMA_NOT_READY/);
 }
 const dir=mkdtempSync(join(tmpdir(),'linked-award-schema-'));
 try{
  let calls=0;
  assert.deepEqual(await assertProductionLinkedAwardSchema(dir,'fixture',async()=>{calls++;throw Error('unexpected network');}),{required:false});
  assert.equal(calls,0);
  mkdirSync(join(dir,'src','transport-application'),{recursive:true});
  writeFileSync(join(dir,'src','transport-application','existing-round-auction.mjs'),'export function linkedAwardSchemaReady(){}');
  await assert.rejects(assertProductionLinkedAwardSchema(dir,'fixture'),/MIGRATION_SOURCE_MISSING/);
  mkdirSync(join(dir,'staging','linked-auction-award'),{recursive:true});
  writeFileSync(join(dir,migrationPath),'-- test fixture');
  const read=async(url,options)=>{
   assert.match(url,/\/database\/query\/read-only$/);
   assert.equal(options.method,'POST');
   assert.match(JSON.parse(options.body).query.trim(),/^SELECT/);
   return Response.json([ready]);
  };
  assert.deepEqual(await assertProductionLinkedAwardSchema(dir,'fixture',read),{required:true,linkedColumn:true,indexes:3,triggers:5,foreignKey:true});
  await assert.rejects(assertProductionLinkedAwardSchema(dir,'fixture',async()=>new Response(null,{status:403})),/SCHEMA_READBACK_HTTP_403/);
 }finally{rmSync(dir,{recursive:true,force:true});}
});


test('linked-award migration accepts only the protected Owner release and verified-job receipt context', async () => {
 const env={
  GITHUB_ACTIONS:'true',GITHUB_REPOSITORY:'hakaru4i-afk/freight-quotes-web',GITHUB_REF:'refs/heads/main',
  GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_WORKFLOW_REF:'hakaru4i-afk/freight-quotes-web/.github/workflows/owner-portal-release.yml@refs/heads/main',
  GITHUB_JOB:'deploy-pages',GITHUB_ACTOR:'hakaru4i-afk',GITHUB_TRIGGERING_ACTOR:'hakaru4i-afk',
  GITHUB_RUN_ID:'1234567890',RELEASE_PUBLISH:'true',RELEASE_APPROVAL:approval(lock),
  RELEASE_BACKUP:JSON.stringify({runId:'1234567891',attempt:'1',ciphertextSha256:'c'.repeat(64)}),
  RELEASE_EVIDENCE:JSON.stringify(Object.fromEntries(['frontend','backend','e2e'].map((k,i)=>[k,{runId:String(1234567892+i),attempt:'1',workflowSha:'d'.repeat(40)}])))
 };
 assert.deepEqual(validateMigrationContext(lock,env),{backupRunId:'1234567891',e2eRunId:'1234567894'});
 for(const key of Object.keys(env)){
  const invalid={...env};delete invalid[key];
  assert.throws(()=>validateMigrationContext(lock,invalid),/LINKED_AWARD_PROTECTED_RELEASE_REQUIRED/,key);
 }
 const dir=mkdtempSync(join(tmpdir(),'linked-award-migration-'));
 try{
  mkdirSync(join(dir,'src','transport-application'),{recursive:true});
  writeFileSync(join(dir,'src','transport-application','existing-round-auction.mjs'),'export function linkedAwardSchemaReady(){}');
  mkdirSync(join(dir,'staging','linked-auction-award'),{recursive:true});
  writeFileSync(join(dir,migrationPath),'-- deliberately unreviewed fixture');
  const ready={linked_column:true,expected_indexes:3,expected_triggers:5,linked_fk:true};
  const old={linked_column:false,expected_indexes:0,expected_triggers:2,linked_fk:false};
  const calls=[];
  const mock=row=>async(url,options)=>{
   calls.push(url);assert.match(url,/\/database\/query\/read-only$/);
   assert.equal(options.method,'POST');return Response.json([row]);
  };
  await assert.rejects(migrateProductionLinkedAwardSchema(dir,lock,'fixture',{},mock(ready)),/PROTECTED_RELEASE_REQUIRED/);
  assert.equal(calls.length,0);
  assert.deepEqual(await migrateProductionLinkedAwardSchema(dir,lock,'fixture',env,mock(ready)),{required:true,applied:false,linkedColumn:true,indexes:3,triggers:5,foreignKey:true});
  assert.equal(calls.length,1);
  await assert.rejects(migrateProductionLinkedAwardSchema(dir,lock,'fixture',env,mock({...old,expected_triggers:3})),/PARTIAL_SCHEMA_MANUAL_REVIEW_REQUIRED/);
  await assert.rejects(migrateProductionLinkedAwardSchema(dir,lock,'fixture',env,mock(old)),/PAIR_NOT_REVIEWED/);
  const reviewed={...lock,backendSha:'911bea7866b738e3515139dd9cde11b352c97849'};
  assert.throws(()=>reviewedMigrationSql(dir,reviewed),/SOURCE_MISMATCH/);
  assert.equal(calls.length,3,'no write request for a ready, partial or unreviewed schema');
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test('package 94 permits only the exact complete reviewed native auth audit delta',()=>{
 const live="var DATA_SCHEMA = \"freight\";\nvar DEPLOYMENT_ENV = \"production\";\nvar sql = postgres(Deno.env.get(\"SUPABASE_DB_URL\"));\nasync function passwordHash2(password,salt){return hash(password,salt)}\nfunction createSession2(){\n      await env.DB.prepare(\"DELETE FROM sessions WHERE user_id=? AND expires<=?\").bind(userId, now).run();\n      await env.DB.prepare(\"DELETE FROM sessions WHERE user_id=? AND hash<>? AND hash NOT IN (SELECT hash FROM sessions WHERE user_id=? AND hash<>? ORDER BY expires DESC,hash DESC LIMIT 1)\").bind(userId, hash, userId, hash).run();\nreturn token2;\n}\nconst cookie = \"Max-Age=604800\";\nasync function lookupSiteUser2(){return user}\nconst route_auth = (()=>{\nreturn failed;\n})();\nconst route_bids = bidsHandler;\nconst route_session = (()=>{\nreturn {authenticated: !!user};\n})();\nconst route_shipments = shipmentsHandler;\n";
 const candidate="var DATA_SCHEMA = \"freight\";\nvar DEPLOYMENT_ENV = \"production\";\nvar sql = postgres(Deno.env.get(\"SUPABASE_DB_URL\"));\nasync function passwordHash2(password,salt){return hash(password,salt)}\nfunction createSession2(){\n      const expired=await env.DB.prepare(\"DELETE FROM sessions WHERE user_id=? AND expires<=?\").bind(userId, now).run();\n      const active=await env.DB.prepare(\"SELECT COUNT(*) AS n FROM sessions WHERE user_id=?\").bind(userId).first();\n      const pruned=await env.DB.prepare(\"DELETE FROM sessions WHERE user_id=? AND hash<>? AND hash NOT IN (SELECT hash FROM sessions WHERE user_id=? AND hash<>? ORDER BY expires DESC,hash DESC LIMIT 1)\").bind(userId, hash, userId, hash).run();\n      if(Number(expired.meta.changes)>0)await recordNative('auth','expired_sessions_cleaned',{userId});\n      if(Number(active?.n)>0)await recordNative('auth','parallel_session_started',{userId});\n      if(Number(pruned.meta.changes)>0)await recordNative('auth','session_limit_pruned',{userId});\nreturn token2;\n}\nconst cookie = \"Max-Age=604800\";\nasync function lookupSiteUser2(){return user}\nconst route_auth = (()=>{\n          if(Number(failed?.failed_login_count)===3)await recordNative('auth','failed_three_times',{subject:login});\nreturn failed;\n})();\nconst route_bids = bidsHandler;\nconst route_session = (()=>{\n      if(!user&&/^[a-f0-9]{64}$/.test(token)){\n        await auditWithSavepoint(db,async tx=>{\n          const expired=await tx.unsafe(\"SELECT a.login FROM sessions s JOIN accounts a ON a.user_id=s.user_id WHERE s.hash=$1 AND s.expires<=$2 AND a.enabled=1\",[await digest(token),new Date().toISOString()]);\n          if(expired[0])await recordNative('auth','session_expired',{subject:expired[0].login,dedupe:true});\n        });\n      }\nreturn {authenticated: !!user};\n})();\nconst route_shipments = shipmentsHandler;\n";
 assert.doesNotThrow(()=>verifyAuthContinuity(live,candidate));
 for(const [from,to] of [["hash(password,salt)","newHash(password,salt)"],["ORDER BY expires DESC,hash DESC LIMIT 1","ORDER BY expires DESC,hash DESC LIMIT 2"],["failed_login_count)===3","failed_login_count)===4"],["subject:expired[0].login,dedupe:true","subject:expired[0].login,dedupe:false"],["authenticated: !!user","authenticated: true"],["Max-Age=604800","Max-Age=1209600"]]){
  assert.ok(candidate.includes(from));assert.throws(()=>verifyAuthContinuity(live,candidate.replace(from,to)),/AUTH_CONTINUITY_CHANGED_/);
 }
 assert.throws(()=>verifyAuthContinuity(live,candidate.replace("          if(Number(failed?.failed_login_count)===3)await recordNative('auth','failed_three_times',{subject:login});\n",'')),/AUTH_CONTINUITY_CHANGED_/);
});

test('SH84 fixture repair authorizes only the pinned Owner browser test',async()=>{
 const {expectedFixtureRepair,verifyFixtureRepair,ownerEditorFrontend}=await import('../scripts/release/locked-browser-fixtures.mjs');
 const proof=expectedFixtureRepair(ownerEditorFrontend);
 assert.deepEqual(proof,{revision:'24f7cd8a91fe25d6bfefac84edff0e651994d777',files:{'tests/owner-registers-browser.test.mjs':'93fcd204a3ec024f1bea3d9fab336a41abc47aee'}});
 assert.doesNotThrow(()=>verifyFixtureRepair(ownerEditorFrontend,proof));
 assert.throws(()=>verifyFixtureRepair(ownerEditorFrontend,{...proof,files:{...proof.files,'test/app.js':'a'.repeat(40)}}),/FIXTURE_REPAIR_RECEIPT_MISMATCH/);
});


test('cumulative acceptance retains verified groups and refuses missing audit or changed runtime', async () => {
  const {carriedGroups,retryGroups,verifyGroupOutcomes,sourceScope,verifyRuntime}=await import('../scripts/release/locked-cumulative-evidence.mjs');
  const all=[...carriedGroups,...retryGroups], base=Object.fromEntries(all.map(x=>['QA_RESULT_'+x,carriedGroups.includes(x)?'success':'failure']));
  const retry=Object.fromEntries(all.map(x=>['QA_RESULT_'+x,retryGroups.includes(x)?'success':'skipped']));
  assert.equal(new Set(all).size,24);
  assert.doesNotThrow(()=>verifyGroupOutcomes(base,retry));
  assert.throws(()=>verifyGroupOutcomes(base,{...retry,QA_RESULT_SITE_AUDIT:'skipped'}),/RETRY_GROUP_NOT_PASSED/);
  assert.throws(()=>verifyGroupOutcomes({...base,QA_RESULT_NOV14:'failure'},retry),/CARRIED_GROUP_NOT_PASSED/);
  assert.equal(sourceScope('nov14-published/browser-results-owner-select.json'),'base');
  assert.equal(sourceScope('isolated-rc/browser-results-all-cabinet-read.json'),'base');
  assert.equal(sourceScope('isolated-rc/browser-results-owner-cabinet-read.json'),'retry');
  assert.equal(sourceScope('isolated-rc/business-api-real.json'),'retry');
  assert.throws(()=>sourceScope('../untrusted.json'),/UNKNOWN_CUMULATIVE_RECEIPT/);
  assert.doesNotThrow(()=>verifyRuntime({version:1,observedAt:'old'},{version:1,observedAt:'new'}));
  assert.throws(()=>verifyRuntime({version:1},{version:2}),/CUMULATIVE_RUNTIME_CHANGED/);
});

test('release rejects cumulative receipts when source identities are altered or omitted',()=>{
  const {run,receipt}=actionsFixture('e2e');
  const cumulativeSources=[{scope:'base',runId:'101',attempt:'1',workflowSha:'a'.repeat(40),artifactId:'301',artifactDigest:'sha256:'+bundle},{scope:'retry',runId:'102',attempt:'1',workflowSha:'b'.repeat(40),artifactId:'302',artifactDigest:'sha256:'+bundle}];
  const sources=cumulativeSources.map((x,i)=>({file:'isolated-rc/browser-results-'+i+'.json',sha256:bundle,sourceRunId:x.runId,sourceAttempt:x.attempt,sourceWorkflowSha:x.workflowSha}));
  const render=(refs,provenance=cumulativeSources)=>JSON.stringify({...receipt,cumulativeSources:provenance,scenarios:[{evidence:{sources:refs,traceId:digest(JSON.stringify(refs))}}]});
  const proof=e2e=>({...receipt,cumulativeSources,stagingUrl,qaProject,apiFunction:qaFunction,apiVersion:9,qaEntrySha256:bundle,servedIndexSha256:bundle,servedAppSha256:bundle,e2eReportSha256:digest(e2e)});
  const good=render(sources);
  assert.doesNotThrow(()=>verifyE2eReceipt(lock,proof(good),good,run,{qaEntrySha256:bundle}));
  const bad=render([{...sources[0],sourceAttempt:'2'},sources[1]]);
  assert.throws(()=>verifyE2eReceipt(lock,proof(bad),bad,run,{qaEntrySha256:bundle}),/CUMULATIVE_SCENARIO_SOURCE_MISMATCH/);
  const missing=render(sources.slice(0,1));
  assert.throws(()=>verifyE2eReceipt(lock,proof(missing),missing,run,{qaEntrySha256:bundle}),/CUMULATIVE_SOURCE_NOT_USED/);
});


test('complete staging readback rejects stale, missing and unsafe assets',async()=>{
 const {stagingInventory,verifyStagingInventory}=await import('../scripts/release/locked-pages-assets.mjs');
 const assets=Object.fromEntries(['test/index.html','test/app.js','test/style.css','test/staging-manifest.json','test/carrier-template.js'].map(x=>[x,digest(x)]));
 const manifest={environment:'production',publicationState:'PUBLISHED',assets};
 const bytes=Buffer.from(JSON.stringify(manifest));
 const read=async name=>name==='production-release-manifest.json'?bytes:Buffer.from(name);
 assert.equal(stagingInventory(manifest).length,5);
 assert.deepEqual(await verifyStagingInventory(manifest,read),{status:'PASS',checked:5});
 await assert.rejects(verifyStagingInventory(manifest,async name=>name==='test/carrier-template.js'?Buffer.from('stale template'):read(name)),/LIVE_STAGING_READBACK_FAILED.*STAGING_ASSET_DIGEST_MISMATCH/);
 const invalid={...manifest,assets:{...assets,'test/../secret.json':bundle}};
 assert.throws(()=>stagingInventory(invalid),/UNSAFE_STAGING_INVENTORY_ENTRY/);
 const missing={...manifest,assets:Object.fromEntries(Object.entries(assets).filter(([x])=>x!=='test/app.js'))};
 assert.throws(()=>stagingInventory(missing),/INCOMPLETE_STAGING_INVENTORY/);
 await assert.rejects(verifyStagingInventory({...manifest,businessVersion:'different'},read),/STAGING_READBACK_PAIR_MISMATCH/);
});


test('cumulative source download verifies immutable archive digest, byte count and credential isolation',async()=>{
  const {downloadVerifiedArtifact}=await import('../scripts/release/locked-cumulative-evidence.mjs');
  const bytes=Buffer.from('test artifact bytes');
  const artifact={id:12345,expired:false,size_in_bytes:bytes.length,digest:'sha256:'+digest(bytes)};
  const calls=[];
  const mock=(payload=bytes,location='https://storage.example.test/signed')=>async(url,options)=>{
    calls.push({url,options});
    if(url.startsWith('https://api.github.com/'))return new Response(null,{status:302,headers:{location}});
    return new Response(payload,{status:200});
  };
  assert.deepEqual(await downloadVerifiedArtifact(artifact,'synthetic-token',mock()),bytes);
  assert.match(calls[0].url,/\/actions\/artifacts\/12345\/zip$/);
  assert.equal(calls[0].options.headers.Authorization,'Bearer synthetic-token');
  assert.equal(calls[1].options.headers,undefined);
  await assert.rejects(downloadVerifiedArtifact({...artifact,digest:'sha256:'+'0'.repeat(64)},'synthetic-token',mock()),/SOURCE_ARTIFACT_DIGEST_MISMATCH/);
  await assert.rejects(downloadVerifiedArtifact({...artifact,expired:true},'synthetic-token',mock()),/SOURCE_ARTIFACT_EXPIRED/);
  await assert.rejects(downloadVerifiedArtifact({...artifact,size_in_bytes:bytes.length+1},'synthetic-token',mock()),/SOURCE_ARTIFACT_SIZE_MISMATCH/);
  await assert.rejects(downloadVerifiedArtifact(artifact,'synthetic-token',mock(Buffer.concat([bytes,bytes]))),/SOURCE_ARTIFACT_SIZE_MISMATCH/);
  await assert.rejects(downloadVerifiedArtifact(artifact,'synthetic-token',mock(bytes,'http://storage.example.test/')),/SOURCE_ARTIFACT_REDIRECT_INVALID/);
  await assert.rejects(downloadVerifiedArtifact(artifact,'synthetic-token',mock(bytes,'https://user:pass@storage.example.test/')),/SOURCE_ARTIFACT_REDIRECT_INVALID/);
});


test('release gate requires all dynamic group assignments and exact report origin',async()=>{
 const {qaGroups}=await import('../scripts/release/qa-group-evidence.mjs');
 const {run,receipt}=actionsFixture('e2e');
 const assignments=Object.fromEntries(qaGroups.map(n=>[n,n==='CABINET_MATRIX'?'retry':'base']));
 const cumulativeSources=['base','retry'].map((scope,i)=>({scope,runId:String(101+i),attempt:'1',workflowSha:receipt.workflowSha,artifactId:String(301+i),artifactDigest:'sha256:'+bundle,metaArtifactId:String(401+i),metaArtifactDigest:'sha256:'+bundle,groups:qaGroups.filter(n=>assignments[n]===scope)}));
 const refs=cumulativeSources.map((x,i)=>({file:i?'isolated-rc/browser-results-all-cabinet-read.json':'isolated-rc/browser-results-owner-create.json',sha256:bundle,sourceRunId:x.runId,sourceAttempt:x.attempt,sourceWorkflowSha:x.workflowSha}));
 const check=(sources=cumulativeSources,groups=assignments,files=refs)=>{
  const e2e=JSON.stringify({...receipt,cumulativeSources:sources,cumulativeGroupSources:groups,scenarios:[{evidence:{sources:files,traceId:digest(JSON.stringify(files))}}]});
  const pair={...receipt,cumulativeSources:sources,cumulativeGroupSources:groups,stagingUrl,qaProject,apiFunction:qaFunction,apiVersion:9,qaEntrySha256:bundle,servedIndexSha256:bundle,servedAppSha256:bundle,e2eReportSha256:digest(e2e)};
  return verifyE2eReceipt(lock,pair,e2e,run,{qaEntrySha256:bundle});
 };
 assert.doesNotThrow(()=>check());
 assert.throws(()=>check(cumulativeSources,{...assignments,UNKNOWN:'base'}),/QA_GROUP_COVERAGE_MISMATCH/);
 assert.throws(()=>check([{...cumulativeSources[0],metaArtifactId:'302'},cumulativeSources[1]]),/DYNAMIC_CUMULATIVE_PROVENANCE_INVALID/);
 assert.throws(()=>check(cumulativeSources,assignments,[refs[0],{...refs[1],file:'isolated-rc/browser-results-owner-create.json'}]),/DYNAMIC_SCENARIO_GROUP_SOURCE_MISMATCH/);
 assert.throws(()=>check([{...cumulativeSources[0],workflowSha:'f'.repeat(40)},cumulativeSources[1]]),/DYNAMIC_CUMULATIVE_PROVENANCE_INVALID/);
});


test('compiler-only recovery permits exactly the reviewed live source pair and rejects harness changes',async()=>{
 const {verifyDynamicCompilerRevision}=await import('../scripts/release/locked-release.mjs');
 const old='6959fe5baa75543735a3c79d00d2ac805154f960',next='d'.repeat(40);
 const files=['scripts/release/locked-cumulative-evidence.mjs','scripts/release/locked-dynamic-cumulative.mjs','scripts/release/locked-release.mjs','tests/locked-release.test.mjs'];
 const git=(...args)=>args[0]==='diff'?files.join('\n'):'';
 assert.doesNotThrow(()=>verifyDynamicCompilerRevision(old,next,'46804452896','46813249753',git));
 assert.throws(()=>verifyDynamicCompilerRevision(old,next,'123','46813249753',git),/DYNAMIC_CUMULATIVE_HARNESS_CHANGED/);
 assert.throws(()=>verifyDynamicCompilerRevision(old,next,'46804452896','46813249753',(...a)=>a[0]==='diff'?[...files,'tests/task12-isolated-browser.e2e.mjs'].join('\n'):''),/DYNAMIC_COMPILER_MIGRATION_UNREVIEWED_CHANGE/);
 assert.throws(()=>verifyDynamicCompilerRevision('f'.repeat(40),next,'46804452896','46813249753',git),/DYNAMIC_CUMULATIVE_HARNESS_CHANGED/);
});

test('cumulative CLI reaches the dynamic compiler rather than hanging in circular module evaluation',()=>{
 const root=mkdtempSync(join(tmpdir(),'qa-compiler-cli-'));
 try{
  const gh=join(root,'gh');
  writeFileSync(gh,'#!/bin/sh\ncase "$*" in *"/artifacts?"*) echo \'{"total_count":1,"artifacts":[{"name":"qa-retry-source-attempt-1"}]}\';; *) echo \'{"head_sha":"invalid"}\';; esac\n',{mode:0o755});
  const before=join(root,'before.json'),after=join(root,'after.json');
  writeFileSync(before,'{}');writeFileSync(after,'{}');
  const cli=fileURLToPath(new URL('../scripts/release/locked-cumulative-evidence.mjs',import.meta.url));
  const r=spawnSync(process.execPath,[cli,before,after,join(root,'out')],{encoding:'utf8',timeout:10000,env:{...process.env,PATH:root+delimiter+process.env.PATH,GH_TOKEN:'mock',GITHUB_ACTIONS:'true',GITHUB_REPOSITORY:web,GITHUB_REF:'refs/heads/main',GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_ACTOR:'hakaru4i-afk',GITHUB_TRIGGERING_ACTOR:'hakaru4i-afk',GITHUB_RUN_ID:'333',GITHUB_RUN_ATTEMPT:'1',GITHUB_SHA:'d'.repeat(40),CUMULATIVE_BASE_RUN_ID:'111',CUMULATIVE_RETRY_RUN_ID:'222'}});
  assert.equal(r.status,1,r.stderr);assert.match(r.stderr,/DYNAMIC_CUMULATIVE_HARNESS_CHANGED/);assert.doesNotMatch(r.stderr,/unsettled top-level await/);
 }finally{rmSync(root,{recursive:true,force:true});}
});


test('locked QA readback retries only transient GET failures and never treats HTTP errors as evidence',async()=>{
 const {request}=await import('../scripts/release/locked-qa-runtime.mjs');
 let calls=0;const pause=async()=>{};
 const good=await request('https://example.invalid/health',{}, {read:async(_url,options)=>{assert.equal(options.method,'GET');assert.equal(options.redirect,'error');assert.equal(options.cache,'no-store');return new Response(null,{status:++calls<3?502:200});},pause});
 assert.equal(good.status,200);assert.equal(calls,3);
 calls=0;await assert.rejects(request('https://example.invalid/health',{}, {read:async()=>{calls++;return new Response(null,{status:502});},pause}),/LOCKED_QA_HTTP_502/);assert.equal(calls,3);
 for(const status of [401,403,404,409,546]){calls=0;await assert.rejects(request('https://example.invalid/health',{}, {read:async()=>{calls++;return new Response(null,{status});},pause}),new RegExp('LOCKED_QA_HTTP_'+status));assert.equal(calls,1);}
 calls=0;const recovered=await request('https://example.invalid/health',{}, {read:async()=>{if(++calls===1)throw new TypeError('fetch failed');return new Response(null,{status:200});},pause});assert.equal(recovered.status,200);assert.equal(calls,2);
});


// SH88 schema gate: fail closed on partial schema and reject non-protected staging.
test('RFQ migration scope and catalog checks fail closed',async()=>{
 const {rfqCatalog,rfqState,validateRfqStagingContext,ensureRfqSchema}=await import('../scripts/release/locked-rfq-schema.mjs');
 const columns='id:uuid:true,request_key:uuid:true,created_by:text:true,supplier_login:text:true,title:text:true,requirements:text:true,state:text:true,proposal:text:false,created_at:timestamp with time zone:true,answered_at:timestamp with time zone:false';
 const ready={present:true,private_table:true,columns,checks:7,keys:2,indexes:2,denied:true};
 assert.equal(rfqState([{present:false}]),'absent');
 assert.equal(rfqState([ready]),'ready');
 for(const patch of [{private_table:false},{columns:'wrong'},{checks:6},{keys:1},{indexes:1},{denied:false}])assert.throws(()=>rfqState([{...ready,...patch}]),/RFQ_SCHEMA_DRIFT/);
 assert.throws(()=>rfqState([]),/RFQ_SCHEMA_READBACK_INVALID/);
 assert.ok(rfqCatalog('staging').includes("to_regclass('freight_qa_rc20261110.supplier_rfq_requests')"));
 assert.ok(rfqCatalog('production').includes("to_regclass('freight.supplier_rfq_requests')"));
 assert.throws(()=>rfqCatalog('other'),/RFQ_INVALID_SCHEMA_TARGET/);
 assert.throws(()=>validateRfqStagingContext(lock,{}),/RFQ_PROTECTED_STAGING_REQUIRED/);
 const dir=mkdtempSync(join(tmpdir(),'rfq-schema-'));
 try{
  assert.deepEqual(await ensureRfqSchema(dir,lock,'staging','fixture',{},()=>{throw Error('NETWORK_MUST_NOT_BE_USED')}),{required:false});
  mkdirSync(join(dir,'src','transport-application'),{recursive:true});writeFileSync(join(dir,'src','transport-application','supplier-rfq.mjs'),'fixture');
  await assert.rejects(ensureRfqSchema(dir,lock,'staging','fixture',{},()=>{throw Error('NETWORK_MUST_NOT_BE_USED')}),/RFQ_PROTECTED_STAGING_REQUIRED/);
 }finally{rmSync(dir,{recursive:true,force:true})}
});


test('release and rollback package preserve the exact attested generated staging receipt, not a reconstructed or stale candidate',()=>{
 const v='SH-01.30.87 v',id='d'.repeat(20),json=x=>Buffer.from(JSON.stringify(x));
 const assets={'index.html':Buffer.from('index'),'app.js':Buffer.from('app'),'style.css':Buffer.from('css'),
  'build-info.json':json({environment:'staging',primaryBusinessVersion:v,stagingAssetBuildId:id,version:id}),
  'staging-manifest.json':json({environment:'staging',primaryBusinessVersion:v}),
  'site-status.json':json({environment:'staging',version:id,release:{version:v}}),'release-status.json':json({version:v}),
  'staging-transport-20261111.js':Buffer.from('LOCKED_STAGING_ISOLATION_V1')};
 const stage=()=>new Map(Object.entries(assets).map(([name,bytes])=>['test/'+name,bytes]));
 const deployment={project:qaProject,function:qaFunction,id:apiId,version:54,bundle};
 const pair=createStagingPair(lock,deployment,assets),bytes=stagingPairBytes(pair);
 const runtime={...lock,sourceCommit:lock.backendSha,deployment,activeRuntimePair:pair};
 const rollback=stage(),published=stage();
 bindAttestedStagingReceipt(rollback,lock,runtime,bytes);
 bindAttestedStagingReceipt(published,lock,runtime,rollback.get('test/active-runtime-pair.json'));
 assert.deepEqual(published.get('test/active-runtime-pair.json'),bytes);
 assert.equal(digest(published.get('test/active-runtime-pair.json')),digest(bytes));
 assert.throws(()=>bindAttestedStagingReceipt(stage(),lock,runtime,undefined),/RELEASE_STAGING_RECEIPT_MISSING_OR_DRIFTED/);
 assert.throws(()=>bindAttestedStagingReceipt(stage(),lock,runtime,Buffer.from('{}')),/RELEASE_STAGING_RECEIPT_MISSING_OR_DRIFTED/);
 assert.throws(()=>bindAttestedStagingReceipt(stage(),lock,{...runtime,backendSha:'f'.repeat(40)},bytes),/RELEASE_STAGING_ATTESTATION_MISMATCH/);
 assert.throws(()=>bindAttestedStagingReceipt(stage(),lock,{...runtime,deployment:{...deployment,version:55}},bytes),/RELEASE_STAGING_PAIR_MISMATCH/);
 const drift=stage();drift.set('test/app.js',Buffer.from('unreviewed'));
 assert.throws(()=>bindAttestedStagingReceipt(drift,lock,runtime,bytes),/RELEASE_STAGING_PAIR_MISMATCH/);
 const conflicting=stage();conflicting.set('test/active-runtime-pair.json',Buffer.from('{}'));
 assert.throws(()=>bindAttestedStagingReceipt(conflicting,lock,runtime,bytes),/RELEASE_STAGING_SOURCE_RECEIPT_CONFLICT/);

 const manualFiles=['test/manual/index.html','test/manual-transport.js','test/manual-app.js','test/manual-chat.js'];
 const withManual=new Map([...stage(),...manualFiles.map(name=>[name,readFileSync(new URL('../'+name,import.meta.url))])]);
 const manualStaging={schemaVersion:1,scope:'manual-staging-publication',url:new URL('manual/',stagingUrl).href,
  productionAuthorized:false,verifiedAssets:4,assets:Object.fromEntries(manualFiles.map(name=>[name,digest(withManual.get(name))])),
  api:{project:qaProject,function:'freight-api',id:apiId,version:51,bundleSha256:bundle,verifyJwt:false,importMap:true}};
 assert.throws(()=>bindAttestedStagingReceipt(withManual,lock,runtime,bytes),/MANUAL_STAGING_PUBLICATION_PROOF_MISSING/);
 bindAttestedStagingReceipt(withManual,lock,{...runtime,manualStaging},bytes);
 assert.deepEqual(withManual.get('test/active-runtime-pair.json'),bytes);
 withManual.set('test/manual-chat.js',Buffer.from('drift'));
 assert.throws(()=>bindAttestedStagingReceipt(withManual,lock,{...runtime,manualStaging},bytes),/MANUAL_STAGING_RELEASE_ASSET_DRIFT/);
});


test('manual release form retains exact approval and compacts three optional evidence IDs into one validated field',()=>{
 const w=readFileSync('.github/workflows/owner-portal-release.yml','utf8');
 const header=w.split('\npermissions:')[0];
 const inputs=[...header.matchAll(/^      ([a-z0-9_]+):/gm)].map(m=>m[1]);
 assert.deepEqual(inputs,['ordinary_ui_mode','publish','approval','workflow_sha','evidence_run_ids','release_runner','backup_runner','task_id','request_id']);
 assert.match(header,/^      ordinary_ui_mode:\n        description: [^\n]+\n        type: string\n        required: false\n        default: ''$/m);
 // This optional declaration is consumed by the independently reviewed native
 // Mac admission, and does not replace the exact release approval/lock.
 const mac=readFileSync('scripts/release/mac-prehost-admission.mjs','utf8');
 const ui=readFileSync('scripts/release/mac-ordinary-ui-admission.mjs','utf8');
 assert.match(mac,/policy\.ordinaryUi&&event\.inputs\?\.ordinary_ui_mode/);
 assert.match(ui,/verifyOrdinaryMode\(inputs\.ordinary_ui_mode,policy\.ordinaryUi/);
 assert.match(ui,/readProtectedReview\(control,invocation\.checkout,lock\)/);
 assert.match(w,/verify:\n    if: needs\.mac-prehost-admission\.result == 'success' && needs\.mac-prehost-admission\.outputs\.admission-digest != ''/);
 assert.ok(w.includes('RELEASE_APPROVAL: ${{ inputs.approval }}'));
 assert.ok(w.includes('APPROVED_WORKFLOW_SHA: ${{ inputs.workflow_sha }}'));
 const block=w.match(/          if \[\[ "\$ORDINARY_UI_MODE" == 'INTERFACE ONLY' \]\]; then\n[\s\S]*?          fi\n(?=          receipt=)/)?.[0];
 assert.ok(block,'missing real input parser');
 const run=(value,mode='')=>spawnSync('bash',['-c','set -euo pipefail\n'+block+'\nprintf "%s|%s|%s" "${FRONTEND_RUN_ID:-}" "${BACKEND_RUN_ID:-}" "${E2E_RUN_ID:-}"'],{encoding:'utf8',env:{...process.env,ORDINARY_UI_MODE:mode,EVIDENCE_RUN_IDS:value,FRONTEND_RUN_ID:'',BACKEND_RUN_ID:'',E2E_RUN_ID:''}});
 assert.equal(run('','INTERFACE ONLY').status,0);
 assert.notEqual(run('12,34,56','INTERFACE ONLY').status,0);
 for(const [input,expected] of [['','||'],['12,34,56','12|34|56'],[',,56','||56'],['12,,','12||'],[',34,','|34|'],['12,,56','12||56']]){const result=run(input);assert.equal(result.status,0,result.stderr);assert.equal(result.stdout,expected);}
 for(const input of ['123','1,2','1,2,3,4','1,2,-3','1,2,0','1,2,3;echo bad',' 1,2,3'])assert.notEqual(run(input).status,0,input);
});

test('ordinary interface evidence cannot replace approval, change the lock or accept mixed evidence',async()=>{
 const {publicationEvidence}=await import('../scripts/release/locked-release.mjs');
 const lock=readLock();
 const env={ORDINARY_UI_MODE:'INTERFACE ONLY',RELEASE_APPROVAL:approval(lock)};
 await assert.rejects(publicationEvidence(lock,{...env,RELEASE_APPROVAL:''}),/OWNER_APPROVAL_FOR_EXACT_LOCK_REQUIRED/);
 await assert.rejects(publicationEvidence({...lock,backendSha:'f'.repeat(40)},env),/OWNER_APPROVAL_FOR_EXACT_LOCK_REQUIRED/);
 await assert.rejects(publicationEvidence(lock,{...env,ORDINARY_UI_MODE:'OTHER'}),/INVALID_RELEASE_EVIDENCE_MODE/);
 await assert.rejects(publicationEvidence(lock,{...env,GITHUB_REF:'refs/heads/other'}),/ORDINARY_UI_RELEASE_CONTEXT/);
 const backendJobs=readFileSync('.github/workflows/locked-backend-regression.yml','utf8');
 for(const job of ['regression','schema-transition']){
  const condition=backendJobs.split('\n  '+job+':\n')[1].split(/\n  [a-z-]+:\n/)[0];
  assert.match(condition,/if: inputs\.ordinary_ui_mode != 'INTERFACE ONLY' && needs\.mac-prehost-admission\.result == 'success'/);
 }
 const safety=backendJobs.split('\n  backup-safety:\n')[1].split('\n  schema-transition:\n')[0];
 assert.match(safety,/if: needs\.mac-prehost-admission\.result == 'success' && needs\.mac-prehost-admission\.outputs\.admission-digest != ''/);
 assert.match(safety,/Bind the tested controller after backup and recovery checks/);
});


test('release repeat evidence verifier has complete workflow history before API preparation',()=>{
 const w=readFileSync('.github/workflows/owner-portal-release.yml','utf8');
 const block=name=>{const start=w.indexOf('  '+name+':\n');assert.ok(start>=0);const tail=w.slice(start+name.length+4);const next=tail.search(/^  [a-z][a-z-]+:\s*$/m);return next<0?tail:tail.slice(0,next);};
 for(const job of ['verify','deploy-pages']){
  const body=block(job),checkout=body.match(/      - uses: actions\/checkout@[^\n]+\n        with:\n((?:          [^\n]+\n)+)/)?.[1];
  assert.ok(checkout,job+' workflow checkout missing');
  assert.match(checkout,/^          fetch-depth: \$\{\{ inputs\.ordinary_ui_mode == 'INTERFACE ONLY' && 1 \|\| 0 \}\}$/m);
  assert.match(body,/if: inputs\.ordinary_ui_mode == 'INTERFACE ONLY'\n        env:\n          SOURCE_READ_TOKEN: \$\{\{ github\.token \}\}\n        run: node scripts\/release\/ordinary-ui-checkout\.mjs control/);
  assert.ok(body.indexOf('ordinary-ui-checkout.mjs control')<body.indexOf('Materialize the exact reviewed Frontend'));
  assert.match(checkout,/^          persist-credentials: false$/m);
  assert.doesNotMatch(checkout,/^          path:/m,job+' must check the workflow root checkout, not candidate-web');
 }
 const deploy=block('deploy-pages'),guard=deploy.indexOf('Verify release evidence history before preparing any Production API');
 assert.ok(guard>=0&&guard<deploy.indexOf('Publish and verify the immutable API before updating Pages'));
 assert.match(deploy,/git rev-parse --is-shallow-repository/);
 assert.match(deploy,/git cat-file -e "\$sha:release-lock\.json"/);
 const repeat=deploy.indexOf('Revalidate the same protected evidence and Owner package approval before deployment');
 assert.ok(repeat>guard&&repeat<deploy.indexOf('id: deployment'));
});

test('SH90 startup fixture repair is limited to five reviewed test files and rejects tampered receipts',async()=>{
 const {expectedFixtureRepair,verifyFixtureRepair,sh90StartupFrontend}=await import('../scripts/release/locked-browser-fixtures.mjs');
 assert.equal(sh90StartupFrontend,'f04b50b74b158707753e28d4e94c23cb560ed943');
 const proof=expectedFixtureRepair(sh90StartupFrontend);
 assert.equal(proof.revision,'8ea2650f7dee7fbb1d8263c0e3b6b18ee2bf8cf8');
 assert.deepEqual(Object.keys(proof.files).sort(),[
  'tests/issue49-staging-check.test.mjs','tests/owner-offer-scoring-r3.test.mjs',
  'tests/portal-contrast-accessibility-browser.test.mjs','tests/task1-create-form-browser.test.mjs',
  'tests/task12-role-robots.test.mjs'
 ]);
 assert.doesNotThrow(()=>verifyFixtureRepair(sh90StartupFrontend,proof));
 assert.throws(()=>verifyFixtureRepair(sh90StartupFrontend,null),/FIXTURE_REPAIR_RECEIPT_MISMATCH/);
 assert.throws(()=>verifyFixtureRepair(sh90StartupFrontend,{...proof,revision:'0'.repeat(40)}),/FIXTURE_REPAIR_RECEIPT_MISMATCH/);
 assert.throws(()=>verifyFixtureRepair(sh90StartupFrontend,{...proof,files:{...proof.files,'app.js':'a'.repeat(40)}}),/FIXTURE_REPAIR_RECEIPT_MISMATCH/);
 assert.throws(()=>verifyFixtureRepair(sh90StartupFrontend,{...proof,files:{...proof.files,'tests/task12-role-robots.test.mjs':'a'.repeat(40)}}),/FIXTURE_REPAIR_RECEIPT_MISMATCH/);
 assert.throws(()=>verifyFixtureRepair('a'.repeat(40),proof),/UNEXPECTED_FIXTURE_REPAIR/);
});


test('P0 owner permanent delete: production and staging allowed, other environments denied, guards preserved', () => {
 const before = [
  'async function drainLegacyStorageDeletionQueue() {',
  '  if (DEPLOYMENT_ENV !== "staging" || DATA_SCHEMA !== "freight") return;',
  '  return true;',
  '}',
  '  const route_registry = (() => {',
  '    async function POST(req2) {',
  '      if (req2.headers.get("origin") !== new URL(req2.url).origin || await getRole() !== "owner" || !actor) return reply({},403);',
  '      if (!reason) return reply({},400);',
  '      if (b.action === "delete") {',
  '        if (DEPLOYMENT_ENV !== "staging")',
  '          return reply({ error: "Физическое удаление пока доступно только в тестовой среде" }, 403);',
  '        return one("SELECT freight.purge_order_data_v1(?) AS storage_keys", order);',
  '      }',
  '    }',
  '    return {POST};',
  '  })();'
 ].join('\n');
 const after=enableProductionPermanentDelete(before);
 assert.ok(after.includes('req2.headers.get("origin") !== new URL(req2.url).origin || await getRole() !== "owner" || !actor'));
 assert.ok(after.includes('if (!reason)'));
 assert.ok(after.includes('SELECT freight.purge_order_data_v1(?) AS storage_keys'));
 assert.doesNotMatch(after,/Физическое удаление пока доступно только в тестовой среде/);
 const gate=after.match(/if \((!\["staging","production"\]\.includes\(DEPLOYMENT_ENV\))\)\n/)[1];
 const retry=after.match(/if \((!\["staging","production"\]\.includes\(DEPLOYMENT_ENV\) \|\| DATA_SCHEMA !== "freight")\) return;/)[1];
 const deny=new Function('DEPLOYMENT_ENV','return '+gate);
 const skip=new Function('DEPLOYMENT_ENV','DATA_SCHEMA','return '+retry);
 for(const env of ['production','staging']){
   assert.equal(deny(env),false);
   assert.equal(skip(env,'freight'),false);
   assert.equal(skip(env,'other'),true);
 }
 assert.equal(deny('unknown'),true);
 assert.equal(skip('unknown','freight'),true);
 assert.throws(()=>enableProductionPermanentDelete(before.replace('if (!reason)','if (false)')),/PERMANENT_DELETE_OWNER_CONTRACT_CHANGED/);
 assert.throws(()=>enableProductionPermanentDelete(before.replace('await getRole() !== "owner"','false')),/PERMANENT_DELETE_OWNER_CONTRACT_CHANGED/);
 assert.throws(()=>enableProductionPermanentDelete(before.replace('Физическое удаление пока доступно только в тестовой среде','changed')),/UNREVIEWED_PERMANENT_DELETE_TRANSFORMATION/);
});

test('release evidence retries transient 502 and timeouts with safe diagnostics', async () => {
  const {evidenceRead} = await import('../scripts/release/locked-release.mjs');
  const delays=[], warnings=[]; let attempts=0, resets=0;
  const result=evidenceRead('BACKEND_JOBS',{execute:()=>{
    attempts++;
    if(attempts===1)throw Object.assign(Error('private command'),{stderr:'gh: Bad Gateway (HTTP 502)'});
    if(attempts===2)throw Object.assign(Error('private command'),{code:'ETIMEDOUT'});
    return 'verified';
  },pause:ms=>delays.push(ms),warn:s=>warnings.push(s),reset:()=>resets++});
  assert.equal(result,'verified'); assert.equal(attempts,3); assert.equal(resets,2);
  assert.deepEqual(delays,[2000,4000]);
  assert.match(warnings[0],/BACKEND_JOBS:HTTP_502/);
  assert.match(warnings[1],/NETWORK_TRANSIENT/);
  assert.ok(warnings.every(s=>!s.includes('private command')));
});

test('release evidence exhausts bounded retries and never accepts failure', async () => {
  const {evidenceRead} = await import('../scripts/release/locked-release.mjs');
  const delays=[]; let attempts=0;
  assert.throws(()=>evidenceRead('FRONTEND_DOWNLOAD',{execute:()=>{attempts++;throw Object.assign(Error('failure'),{stderr:'HTTP 503'});},pause:ms=>delays.push(ms),warn:()=>{}}),/RELEASE_EVIDENCE_FRONTEND_DOWNLOAD_HTTP_503/);
  assert.equal(attempts,6); assert.deepEqual(delays,[2000,4000,8000,16000,32000]);
});

test('release evidence respects bounded Retry-After and fails closed on authorization or integrity errors', async () => {
  const {evidenceRead} = await import('../scripts/release/locked-release.mjs');
  let attempts=0; const delays=[];
  assert.equal(evidenceRead('E2E_RUN',{execute:()=>{if(++attempts===1)throw Object.assign(Error('rate'),{stderr:'HTTP 429\nRetry-After: 10'});return 1;},pause:ms=>delays.push(ms),warn:()=>{}}),1);
  assert.deepEqual(delays,[10000]);
  for(const stderr of ['HTTP 401','HTTP 403','HTTP 404','invalid archive','HTTP 429\nRetry-After: 120']){
    let calls=0;
    assert.throws(()=>evidenceRead('E2E_DOWNLOAD',{execute:()=>{calls++;throw Object.assign(Error('secret'),{stderr});},pause:()=>assert.fail('unexpected retry'),warn:()=>{}}),/RELEASE_EVIDENCE_E2E_DOWNLOAD_/);
    assert.equal(calls,1);
  }
});

test('release preflight reports named missing evidence, not a masked generic error', async () => {
  const {safeEvidenceError} = await import('../scripts/release/locked-release.mjs');
  for (const kind of ['frontend','backend','e2e']) {
    const code = 'FRESH_EXACT_PAIR_RUN_NOT_FOUND:' + kind;
    assert.equal(safeEvidenceError(Error(code)),code);
  }
  assert.equal(safeEvidenceError(Error('RELEASE_PROOF_RUN_MISMATCH:release-stabilization.yml')),'RELEASE_PROOF_RUN_MISMATCH:release-stabilization.yml');
  assert.equal(safeEvidenceError(Error('RELEASE_EVIDENCE_FILE_MISSING:run-receipt.json')),'RELEASE_EVIDENCE_FILE_MISSING:run-receipt.json');
  assert.equal(safeEvidenceError(Error('private credential token=value')),'LOCKED_RELEASE_PREFLIGHT_FAILED');
  assert.equal(safeEvidenceError(new SyntaxError('private report contents')),'RELEASE_EVIDENCE_INVALID_JSON');
});

test('readiness discovers every missing group without approving release or retrying tests', async () => {
  const root=mkdtempSync(join(tmpdir(),'release-readiness-'));
  try {
    writeFileSync(join(root,'gh'),'#!/bin/sh\ncase "$1 $2" in "api repos/"*/actions/workflows/*/runs*) printf \'%s\\n\' \'{"total_count":0,"workflow_runs":[]}\';; *) exit 99;; esac\n',{mode:0o700});
    const env={...process.env,PATH:root+delimiter+process.env.PATH,WEB_TOKEN:'mock-read-only',RUNNER_TEMP:root,RELEASE_APPROVAL:'',FRONTEND_RUN_ID:'',BACKEND_RUN_ID:'',E2E_RUN_ID:''};
    const cli=fileURLToPath(new URL('../scripts/release/locked-release.mjs',import.meta.url));
    const fullSha=ordinaryControlFixture(root,lock);
    const r=spawnSync(process.execPath,[cli,'readiness'],{cwd:root,encoding:'utf8',timeout:10000,env:{...env,GITHUB_SHA:fullSha}});
    assert.equal(r.status,1,r.stderr);
    assert.equal(r.stdout,'');
    for(const kind of ['frontend','backend','e2e']) {
      assert.ok(r.stderr.includes('FRESH_EXACT_PAIR_RUN_NOT_FOUND:'+kind),r.stderr);
    }
    assert.match(r.stderr,/RELEASE_EVIDENCE_BLOCKED:FRONTEND:BACKEND:E2E/);
    const {isReviewedSh92Pair}=await import('../scripts/release/locked-candidate-source-scope.mjs');
    if(isReviewedSh92Pair(readLock())){
      const context={...env,GITHUB_ACTIONS:'true',GITHUB_REPOSITORY:web,GITHUB_REPOSITORY_ID:'1437417858',
        GITHUB_REF:'refs/heads/main',GITHUB_REF_PROTECTED:'true',GITHUB_EVENT_NAME:'workflow_run',
        GITHUB_WORKFLOW_REF:web+'/.github/workflows/locked-release-readiness.yml@refs/heads/main',
        GITHUB_SHA:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim()};
      const ordinary=spawnSync(process.execPath,[cli,'readiness'],{encoding:'utf8',timeout:10000,env:context});
      assert.equal(ordinary.status,1,ordinary.stderr);
      assert.match(ordinary.stderr,/ORDINARY_UI_RUN_MISSING/);
      assert.equal(ordinary.stdout,'');
    }
    const release=spawnSync(process.execPath,[cli,'evidence'],{encoding:'utf8',timeout:10000,env});
    assert.equal(release.status,1);
    assert.match(release.stderr,/OWNER_APPROVAL_FOR_EXACT_LOCK_REQUIRED/);
    assert.doesNotMatch(release.stderr,/RELEASE_EVIDENCE_STATUS/);
  } finally {rmSync(root,{recursive:true,force:true});}
});

test('automatic readiness workflow has no publishing or dispatch privileges',()=>{
  const w=readFileSync('.github/workflows/locked-release-readiness.yml','utf8');
  assert.match(w,/workflow_run:/);
  assert.match(w,/types: \[completed\]/);
  assert.match(w,/actions: read/);
  assert.match(w,/contents: read/);
  assert.match(w,/locked-release\.mjs readiness/);
  assert.doesNotMatch(w,/(?:actions|contents|pages|id-token): write|secrets\.|gh workflow run|deploy-pages/);
});


test('replacement release credential is wired only to existing protected release consumers',()=>{
  const expected={".github/workflows/owner-portal-release.yml":3,".github/workflows/owner-sh88-rollback.yml":1,".github/workflows/maintenance-provider-bundle-only.yml":1};
  const workflowPaths=readdirSync('.github/workflows').filter(name=>/\.ya?ml$/.test(name)).map(name=>'.github/workflows/'+name);
  const observed=Object.fromEntries(workflowPaths.map(path=>[path,readFileSync(path,'utf8').split('secrets.BACKEND_RELEASE_TOKEN_V2 }}').length-1]).filter(([,n])=>n));
  assert.deepEqual(observed,expected,'unexpected protected backend token consumer');
  // Two legacy rollback/staging mechanisms are deliberately retained until their
  // protected replacement is accepted. No one-off direct publication remains.
  assert.deepEqual(workflowPaths.filter(path=>/\bpages:\s*write\b/.test(readFileSync(path,'utf8'))).sort(),[
    '.github/workflows/locked-qa-staging.yml',
    '.github/workflows/owner-portal-release.yml',
    '.github/workflows/owner-sh88-rollback.yml',
    '.github/workflows/sh59-staging-only-pages.yml',
    '.github/workflows/sh73-restore-previous-pages.yml'
  ]);
  for(const [path,count] of Object.entries(expected)){
    const w=readFileSync(path,'utf8');
    assert.equal(w.split('secrets.BACKEND_RELEASE_TOKEN_V2 }}').length-1,count,path);
    assert.equal(w.includes('secrets.BACKEND_RELEASE_TOKEN }}'),false,path);
  }
  const release=readFileSync('.github/workflows/owner-portal-release.yml','utf8');
  const deployment=release.split('\n  deploy-pages:\n')[1].split(/\n  [a-z][a-z0-9-]*:\n/)[0];
  assert.equal(deployment.split('secrets.BACKEND_RELEASE_TOKEN_V2 }}').length-1,2);
  assert.match(deployment,/if: inputs\.ordinary_ui_mode == 'INTERFACE ONLY'\n        working-directory: \.\n        env:\n          EXPECTED_BACKEND: \$\{\{ needs\.verify\.outputs\.backend \}\}\n          SOURCE_READ_TOKEN: \$\{\{ secrets\.BACKEND_RELEASE_TOKEN_V2 \}\}\n        run: node scripts\/release\/ordinary-ui-checkout\.mjs backend candidate-backend/);
  assert.match(deployment,/if: inputs\.ordinary_ui_mode != 'INTERFACE ONLY'\n        uses: actions\/checkout@[^\n]+\n        with:\n          repository: hakaru4i-afk\/freight-quotes\n          path: candidate-backend\n          ref: \$\{\{ needs\.verify\.outputs\.backend \}\}\n          token: \$\{\{ secrets\.BACKEND_RELEASE_TOKEN_V2 \}\}/);
  assert.ok(release.includes('BACKEND_RELEASE_TOKEN: $'+'{{ secrets.BACKEND_RELEASE_TOKEN_V2 }}'));
  assert.ok(release.includes('secrets.BACKEND_QA_READ_TOKEN'));
});
