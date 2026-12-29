import assert from 'node:assert/strict';
import {existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {readJson, runReceipt} from './locked-evidence-run.mjs';
import {downloadVerifiedArtifact, extractVerifiedReports, verifyRuntime} from './locked-cumulative-evidence.mjs';
import {candidateRequiresRoleReports, compileE2e} from './locked-e2e-evidence.mjs';
import {readIsolatedCandidate} from './locked-qa-owner-staging-lock.mjs';
import {ghJson, requireFreshTime, sha64, validId, web} from './locked-release.mjs';
import {qaGroupDependencies} from './qa-impact-plan.mjs';

const workflow = '.github/workflows/isolated-qa-oidc-browser.yml';
const phaseKind = 'isolated-candidate-phase';
const sharedSetup = 'CARRIER_PREFLIGHT';
const nov14Groups = [sharedSetup, 'CABINET_READ', 'NOV14', 'API_PERFORMANCE', 'PREVIOUS_UI_COMPATIBILITY'];
const allGroups = Object.keys(qaGroupDependencies);
const day = 24 * 60 * 60 * 1000;

export function phaseGroups(phase) {
  if (phase === 'nov14') return [...nov14Groups];
  assert.equal(phase, 'business', 'INVALID_ISOLATED_CANDIDATE_PHASE');
  return allGroups.filter(group => group === sharedSetup || !nov14Groups.includes(group));
}

export function requirePhaseOutcomes(phase, outcomes) {
  const selected = new Set(phaseGroups(phase));
  assert.deepEqual(Object.keys(outcomes).sort(), [...allGroups].sort(), 'PHASE_OUTCOME_SET_MISMATCH');
  for (const group of allGroups) {
    assert.equal(outcomes[group], selected.has(group) ? 'success' : 'skipped', 'PHASE_OUTCOME_MISMATCH:' + group);
  }
}

export function reportPhase(file) {
  if (/^nov14-(ordinary|published)\/browser-results-[\w-]+\.json$/.test(file)) return 'nov14';
  if (/^isolated-rc\/(browser-results-all-cabinet-smoke|previous-production-ui-compatibility|issue99-real-performance)\.json$/.test(file)) return 'nov14';
  assert.match(file, /^isolated-rc\/(browser-results-[\w-]+|business-api-real|security-gate-real|site-audit-real)\.json$/,
    'UNKNOWN_ISOLATED_CANDIDATE_REPORT');
  return 'business';
}

export function requirePhaseRun(id, run, inventory, workflowSha, now) {
  assert.ok(validId(id), 'ISOLATED_CANDIDATE_RUN_ID_REQUIRED');
  assert.equal(run.id, Number(id));
  assert.equal(run.run_attempt, 1, 'ISOLATED_CANDIDATE_NEW_DISPATCH_REQUIRED');
  assert.deepEqual([run.repository?.full_name, run.head_repository?.full_name, run.path, run.head_branch, run.event, run.head_sha],
    [web, web, workflow, 'main', 'workflow_dispatch', workflowSha], 'ISOLATED_CANDIDATE_SOURCE_MISMATCH');
  for (const actor of [run.actor, run.triggering_actor]) {
    assert.deepEqual([actor?.login, actor?.id], ['hakaru4i-afk', 349383214], 'ISOLATED_CANDIDATE_SOURCE_OWNER_REQUIRED');
  }
  assert.deepEqual([run.status, run.conclusion], ['completed', 'success'], 'ISOLATED_CANDIDATE_PHASE_NOT_PASSED');
  assert.equal(run.display_title, 'Isolated Owner candidate QA', 'ISOLATED_CANDIDATE_PHASE_TITLE_MISMATCH');
  requireFreshTime(run.run_started_at, now - day, now);
  requireFreshTime(run.updated_at, Date.parse(run.run_started_at), now);
  assert.equal(inventory.total_count, inventory.jobs.length, 'ISOLATED_CANDIDATE_JOB_LIST_INCOMPLETE');
  const completed = inventory.jobs.filter(job => job.conclusion !== 'skipped');
  assert.equal(completed.length, 1, 'ISOLATED_CANDIDATE_UNEXPECTED_JOBS');
  const [job] = completed;
  assert.deepEqual([job.name, job.run_id, job.run_attempt, job.head_sha, job.status, job.conclusion],
    ['real-qa', run.id, 1, workflowSha, 'completed', 'success'], 'ISOLATED_CANDIDATE_JOB_MISMATCH');
  for (const name of [
    'Verify the live staging assets and deployed isolated API before opening sessions',
    'Verify real QA sessions and role identities',
    'Require every independent acceptance result before declaring success',
    'Revoke sessions before protected broker cleanup',
    'Close issued synthetic QA credentials and revoke their sessions',
    'Verify revocation and remove private runner files',
    'Verify isolated candidate phase after session cleanup',
  ]) {
    const steps = job.steps.filter(step => step.name === name);
    assert.equal(steps.length, 1, 'ISOLATED_CANDIDATE_PHASE_STEP_NOT_UNIQUE:' + name);
    assert.equal(steps[0].conclusion, 'success', 'ISOLATED_CANDIDATE_PHASE_STEP_NOT_PASSED:' + name);
  }
  return job;
}

export function requirePhaseReceipt(receipt, phase, run, candidate, now) {
  const {before, after} = receipt;
  assert.deepEqual([receipt.kind, receipt.scope, receipt.phase, receipt.runId, receipt.attempt, receipt.workflowSha],
    [phaseKind, 'isolated-candidate', phase, String(run.id), '1', run.head_sha], 'ISOLATED_CANDIDATE_PHASE_RECEIPT_MISMATCH');
  assert.deepEqual([receipt.taskIdentity, receipt.dispatchDigest, receipt.frontendSha, receipt.backendSha],
    [candidate.taskIdentity, candidate.dispatchDigest, candidate.lock.frontendSha, candidate.lock.backendSha],
    'ISOLATED_CANDIDATE_PHASE_LOCK_MISMATCH');
  assert.deepEqual([receipt.sessionCleanupVerified, receipt.releaseAuthorized, receipt.productionAuthorized],
    [true, false, false], 'ISOLATED_CANDIDATE_PHASE_SCOPE_INVALID');
  requirePhaseOutcomes(phase, receipt.outcomes);
  assert.deepEqual([before.frontendSha, before.backendSha, before.sourceCommit],
    [receipt.frontendSha, receipt.backendSha, receipt.backendSha], 'ISOLATED_CANDIDATE_RUNTIME_PAIR_MISMATCH');
  assert.deepEqual([before.activeRuntimePair.environment, before.activeRuntimePair.frontendSha,
    before.activeRuntimePair.backendSha, before.activeRuntimePair.productionAuthorized],
    ['staging', receipt.frontendSha, receipt.backendSha, false], 'ISOLATED_CANDIDATE_RUNTIME_SCOPE_INVALID');
  assert.match(before.qaInputSha256, sha64, 'ISOLATED_CANDIDATE_INPUT_ATTESTATION_REQUIRED');
  verifyRuntime(before, after);
  requireFreshTime(run.run_started_at, now - day, now);
  requireFreshTime(before.observedAt, Date.parse(run.run_started_at), Date.parse(run.updated_at));
  requireFreshTime(after.observedAt, Date.parse(before.observedAt), Date.parse(run.updated_at));
}

async function loadPhase(id, phase, candidate, workflowSha, root, token, now, {withReports = true} = {}) {
  assert.ok(validId(id), 'ISOLATED_CANDIDATE_RUN_ID_REQUIRED');
  const path = `repos/${web}/actions/runs/${id}`;
  const run = ghJson(path, token);
  const jobs = ghJson(path + '/attempts/1/jobs?per_page=100', token);
  requirePhaseRun(id, run, jobs, workflowSha, now);
  const inventory = ghJson(path + '/artifacts?per_page=100', token);
  assert.equal(inventory.total_count, inventory.artifacts.length);
  const artifact = name => {
    const matches = inventory.artifacts.filter(item => item.name === name);
    assert.equal(matches.length, 1, 'ISOLATED_CANDIDATE_ARTIFACT_NOT_UNIQUE:' + name);
    requireFreshTime(matches[0].created_at, Date.parse(run.run_started_at), Date.parse(run.updated_at));
    return matches[0];
  };
  const receiptArtifact = artifact('isolated-candidate-phase-' + phase + '-attempt-1');
  const reportArtifact = artifact('isolated-qa-redacted-evidence-attempt-1');
  const receiptFiles = join(root, phase, 'receipt');
  const reports = join(root, phase, 'reports');
  const archives = [[receiptArtifact, receiptFiles]];
  if (withReports) archives.push([reportArtifact, reports]);
  for (const [source, target] of archives) {
    mkdirSync(target, {recursive: true, mode: 0o700});
    extractVerifiedReports(await downloadVerifiedArtifact(source, token), target);
  }
  const receipt = readJson(join(receiptFiles, 'isolated-candidate-phase.json'));
  requirePhaseReceipt(receipt, phase, run, candidate, now);
  return {receipt, path,
    source: {reports: existsSync(join(reports, 'reports')) ? join(reports, 'reports') : reports,
      runtime: receipt.before, runId: receipt.runId, attempt: receipt.attempt,
      workflowSha: receipt.workflowSha, startedAt: Date.parse(run.run_started_at), endedAt: Date.parse(run.updated_at)},
    provenance: {phase, runId: receipt.runId, attempt: receipt.attempt, workflowSha: receipt.workflowSha,
      receiptArtifactId: receiptArtifact.id, receiptArtifactDigest: receiptArtifact.digest,
      reportArtifactId: reportArtifact.id, reportArtifactDigest: reportArtifact.digest}};
}

async function compose(candidate, run, [nov14Id, businessId, output]) {
  assert.ok(output && [nov14Id, businessId, run.runId].every(validId) &&
    new Set([nov14Id, businessId, run.runId]).size === 3, 'ISOLATED_CANDIDATE_DISTINCT_RUNS_REQUIRED');
  const root = mkdtempSync(join(tmpdir(), 'isolated-candidate-phases-'));
  const token = process.env.GH_TOKEN;
  try {
    const now = Date.now();
    const phases = {
      nov14: await loadPhase(nov14Id, 'nov14', candidate, run.workflowSha, root, token, now),
      business: await loadPhase(businessId, 'business', candidate, run.workflowSha, root, token, now),
    };
    const nov14 = phases.nov14.receipt, business = phases.business.receipt;
    assert.equal(business.baseRunId, nov14.runId, 'ISOLATED_CANDIDATE_PREVIOUS_PHASE_MISMATCH');
    assert.ok(Date.parse(nov14.after.observedAt) <= Date.parse(business.before.observedAt),
      'ISOLATED_CANDIDATE_PHASE_ORDER_INVALID');
    verifyRuntime(nov14.before, business.after);
    const provenance = Object.values(phases).map(phase => phase.provenance);
    const {report, pair} = compileE2e(candidate.lock, nov14.before, business.after, null, run,
      Date.parse(nov14.before.observedAt), Date.now(), candidateRequiresRoleReports(candidate.lock.frontendSha),
      {reuse: true, sourceFor: file => phases[reportPhase(file)].source, provenance});
    for (const phase of Object.values(phases)) {
      const end = ghJson(phase.path, token);
      assert.deepEqual([end.run_attempt, end.head_sha, end.status, end.conclusion],
        [1, run.workflowSha, 'completed', 'success'], 'ISOLATED_CANDIDATE_PHASE_CHANGED');
      requireFreshTime(end.run_started_at, Date.now() - day, Date.now());
    }
    mkdirSync(output);
    writeFileSync(join(output, 'isolated-candidate-authenticated-e2e.json'), report, {flag: 'wx', mode: 0o600});
    writeFileSync(join(output, 'isolated-candidate-phase-result.json'), JSON.stringify({...pair,
      groupCount: allGroups.length, scenarioCount: JSON.parse(report).scenarios.length,
      releaseAuthorized: false, productionAuthorized: false}) + '\n', {flag: 'wx', mode: 0o600});
    console.log('Isolated candidate evidence verified for 24 groups and 37 authenticated scenarios.');
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
}

async function main([command, ...args]) {
  const candidate = readIsolatedCandidate();
  assert.ok(candidate, 'ISOLATED_CANDIDATE_REQUIRED');
  assert.equal(process.env.GITHUB_WORKFLOW_REF, `${web}/${workflow}@refs/heads/main`);
  const run = runReceipt(candidate.lock, phaseKind);
  assert.equal(run.attempt, '1', 'ISOLATED_CANDIDATE_NEW_DISPATCH_REQUIRED');
  if (command === 'verify') return compose(candidate, {...run, kind: 'isolated-candidate-phased-e2e'}, args);

  const [phase, dir] = args;
  if (command === 'select') {
    console.log('groups=' + JSON.stringify(phaseGroups(phase)));
  } else if (command === 'check-base') {
    assert.equal(phase, 'business');
    const baseId = args[2];
    assert.notEqual(baseId, run.runId);
    const root = mkdtempSync(join(tmpdir(), 'isolated-candidate-base-'));
    try {
      const base = await loadPhase(baseId, 'nov14', candidate, run.workflowSha, root, process.env.GH_TOKEN,
        Date.now(), {withReports: false});
      const before = readJson(join(dir, 'before.json'));
      verifyRuntime(base.receipt.after, before);
      assert.ok(Date.parse(base.receipt.after.observedAt) <= Date.parse(before.observedAt),
        'ISOLATED_CANDIDATE_PHASE_ORDER_INVALID');
      writeFileSync(join(dir, 'phase-base.json'), JSON.stringify({runId: base.receipt.runId}), {flag: 'wx', mode: 0o600});
    } finally {
      rmSync(root, {recursive: true, force: true});
    }
  } else if (command === 'check-outcomes') {
    const outcomes = Object.fromEntries(allGroups.map(group => [group, process.env['QA_RESULT_' + group]]));
    requirePhaseOutcomes(phase, outcomes);
    writeFileSync(join(dir, 'phase-outcomes.json'), JSON.stringify(outcomes), {flag: 'wx', mode: 0o600});
  } else {
    assert.equal(command, 'record', 'ISOLATED_CANDIDATE_COMMAND_INVALID');
    const before = readJson(join(dir, 'before.json')), after = readJson(join(dir, 'phase-after.json'));
    verifyRuntime(before, after);
    const outcomes = readJson(join(dir, 'phase-outcomes.json'));
    requirePhaseOutcomes(phase, outcomes);
    const baseRunId = phase === 'business' ? readJson(join(dir, 'phase-base.json')).runId : null;
    writeFileSync(join(dir, 'isolated-candidate-phase.json'), JSON.stringify({...run, phase, baseRunId, before, after, outcomes,
      sessionCleanupVerified: true, releaseAuthorized: false}) + '\n', {flag: 'wx', mode: 0o600});
  }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  main(process.argv.slice(2)).catch(error => { console.error(error); process.exitCode = 1; });
}
