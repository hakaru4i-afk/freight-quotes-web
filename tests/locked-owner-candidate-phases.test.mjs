import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {qaGroupDependencies} from '../scripts/release/qa-impact-plan.mjs';
import {
  phaseGroups, requirePhaseOutcomes, reportPhase, requirePhaseRun, requirePhaseReceipt,
  requirePhaseWorkflow,
} from '../scripts/release/locked-owner-candidate-phases.mjs';

const groups = Object.keys(qaGroupDependencies);
const outcomes = phase => Object.fromEntries(groups.map(group => [group,
  phaseGroups(phase).includes(group) ? 'success' : 'skipped']));

test('the protected workflow validates phase inputs before credentials and uses the existing group selectors', () => {
  const workflow = readFileSync('.github/workflows/isolated-qa-oidc-browser.yml', 'utf8');
  const preflight = workflow.split('name: Validate diagnostic selection before credentials')[1]
    .split("<<'JS'\n")[1].split('\n          JS')[0];
  const validate = (mode, phase, overrides = {}) => execFileSync(process.execPath,
    ['--input-type=module', '-e', preflight], {stdio: 'pipe', env: {...process.env,
      DIAGNOSTIC_MODE: mode, QA_OWNER_CANDIDATE_PHASE: phase, SOURCE_RUN_ID: '', SECOND_RUN_ID: '',
      OWNER_QA_REQUEST: '', QA_STANDARD_OWNER_INIT: 'false', GITHUB_RUN_ATTEMPT: '1', ...overrides}});
  validate('owner_candidate_nov14', 'nov14');
  validate('owner_candidate_business', 'business', {SOURCE_RUN_ID: '52455085169'});
  assert.throws(() => validate('owner_candidate_business', 'business'), /QA_SOURCE_RUN_ID_REQUIRED/);
  assert.throws(() => validate('owner_candidate_nov14', 'nov14', {SOURCE_RUN_ID: '52455085169'}), /UNEXPECTED_QA_SOURCE_RUN_ID/);
  assert.throws(() => validate('owner_candidate_nov14', 'nov14', {GITHUB_RUN_ATTEMPT: '2'}), /ISOLATED_CANDIDATE_NEW_DISPATCH_REQUIRED/);
  assert.throws(() => validate('owner_candidate_nov14', 'nov14', {QA_STANDARD_OWNER_INIT: 'true'}), /ISOLATED_CANDIDATE_OWNER_INIT_FORBIDDEN/);
  assert.throws(() => validate('owner_candidate_nov14', 'nov14', {OWNER_QA_REQUEST: 'unrelated'}), /ISOLATED_CANDIDATE_STANDALONE/);
  const selectors = workflow.split('\n').filter(line => line.includes('outputs.groups'));
  for (const group of groups) {
    assert.ok(selectors.some(line => line.includes(`'${group}'`) && line.includes("env.QA_OWNER_CANDIDATE_PHASE == ''")), group);
  }
});

test('both phases cover the existing QA graph with a fresh carrier preflight in each', () => {
  const nov14 = phaseGroups('nov14');
  const business = phaseGroups('business');
  assert.deepEqual(nov14, ['CARRIER_PREFLIGHT', 'CABINET_READ', 'NOV14', 'API_PERFORMANCE', 'PREVIOUS_UI_COMPATIBILITY']);
  assert.deepEqual(nov14.filter(group => business.includes(group)), ['CARRIER_PREFLIGHT']);
  assert.deepEqual([...new Set([...nov14, ...business])].sort(), groups.sort());
  for (const phase of [nov14, business]) {
    for (const group of phase) assert.ok(qaGroupDependencies[group].every(dependency => phase.includes(dependency)));
  }
  assert.deepEqual(reportPhase('nov14-ordinary/browser-results-ordinary.json'), 'nov14');
  assert.deepEqual(reportPhase('nov14-published/browser-results-ved.json'), 'nov14');
  assert.deepEqual(reportPhase('isolated-rc/browser-results-all-cabinet-smoke.json'), 'nov14');
  assert.deepEqual(reportPhase('isolated-rc/browser-results-all-cabinet-read.json'), 'business');
  assert.deepEqual(reportPhase('isolated-rc/browser-results-ved-matrix-retry.json'), 'business');
  assert.deepEqual(reportPhase('isolated-rc/browser-results-owner-alignment.json'), 'business');
  assert.deepEqual(reportPhase('isolated-rc/site-audit-real.json'), 'business');
  assert.throws(() => phaseGroups('verify'));
});

test('only the verified NOV14 run can cross the exact site audit lock repair', () => {
  const source = '639dbff39291eb5d0f45f75fdb035bd8c4a97eb6';
  const target = 'b'.repeat(40);
  const audit = 'tests/site-audit-real.e2e.mjs';
  const control = 'scripts/release/locked-owner-candidate-phases.mjs';
  const checks = 'tests/locked-owner-candidate-phases.test.mjs';
  const latestAudit = readFileSync(audit, 'utf8');
  assert.match(latestAudit, /const lock=readQaStagingLock\(\);/);
  assert.doesNotMatch(latestAudit, /const lock=readLock\(\);/);
  const originalAudit = latestAudit.replace(
    "import {qaProject,qaFunction,requireFreshTime} from '../scripts/release/locked-release.mjs';\n" +
    "import {readQaStagingLock} from '../scripts/release/locked-qa-owner-staging-lock.mjs';",
    "import {qaProject,qaFunction,readLock,requireFreshTime} from '../scripts/release/locked-release.mjs';",
  ).replace('const lock=readQaStagingLock();', 'const lock=readLock();');
  const controlSource = readFileSync(control, 'utf8');
  const testBlob = execFileSync('git', ['hash-object', checks], {encoding: 'utf8'});
  const git = (command, ...args) => {
    if (command === 'merge-base') return '';
    if (command === 'diff') return [audit, control, checks].map(path => 'M\t' + path).join('\n');
    if (command === 'ls-tree') return `100644 blob ${'c'.repeat(40)}\t${args.at(-1)}\n`;
    if (command === 'rev-parse') return testBlob;
    if (command === 'show' && args[0] === `${source}:${audit}`) return originalAudit;
    if (command === 'show' && args[0] === `${target}:${audit}`) return latestAudit;
    if (command === 'show' && args[0] === `${target}:${control}`) return controlSource;
    throw new Error('Unexpected Git lookup');
  };
  requirePhaseWorkflow('nov14', 52496250792, source, target, git);
  requirePhaseWorkflow('business', 1, target, target, git);
  assert.throws(() => requirePhaseWorkflow('business', 52496250792, source, target, git), /UNREVIEWED_PHASE_REUSE/);
  assert.throws(() => requirePhaseWorkflow('nov14', 52500715523, source, target, git), /UNREVIEWED_PHASE_REUSE/);
  const drift = [
    ['diff', () => 'M\trelease/isolated-candidate-lock.json'],
    ['ls-tree', () => `100755 blob ${'c'.repeat(40)}\t${audit}\n`],
    ['rev-parse', () => 'c'.repeat(40)],
    ['show', ref => (ref.endsWith(control) ? controlSource : latestAudit) + '\n'],
  ];
  for (const [command, modified] of drift) {
    const changedGit = (cmd, ...args) => cmd === command && args[0] !== `${source}:${audit}` ? modified(...args) : git(cmd, ...args);
    assert.throws(() => requirePhaseWorkflow('nov14', 52496250792, source, target, changedGit));
  }
});

test('an incomplete phase, an unselected group, or a stale setup cannot pass', () => {
  const actual = outcomes('business');
  requirePhaseOutcomes('business', actual);
  for (const [group, status] of [['CARRIER_PREFLIGHT', 'skipped'], ['BUSINESS_API', 'failure'],
    ['SITE_AUDIT', 'skipped'], ['NOV14', 'success'], ['UNKNOWN', 'success']]) {
    assert.throws(() => requirePhaseOutcomes('business', {...actual, [group]: status}));
  }
  const {NOV14, ...missing} = actual;
  assert.throws(() => requirePhaseOutcomes('business', missing));
});

const repo = {full_name: 'hakaru4i-afk/freight-quotes-web'};
const owner = {id: 349383214, login: 'hakaru4i-afk'};
const workflowSha = 'a'.repeat(40);
const now = Date.parse('2026-12-29T10:00:00Z');
const iso = minutes => new Date(now + minutes * 60_000).toISOString();
const run = {id: 52455085169, run_attempt: 1, head_sha: workflowSha, repository: repo,
  head_repository: repo, head_branch: 'main', event: 'workflow_dispatch', actor: owner, triggering_actor: owner,
  path: '.github/workflows/isolated-qa-oidc-browser.yml', display_title: 'Isolated Owner candidate QA',
  status: 'completed', conclusion: 'success',
  run_started_at: iso(-60), updated_at: iso(-25)};
const passedSteps = ['Verify the live staging assets and deployed isolated API before opening sessions',
  'Verify real QA sessions and role identities', 'Require every independent acceptance result before declaring success',
  'Revoke sessions before protected broker cleanup', 'Close issued synthetic QA credentials and revoke their sessions',
  'Verify revocation and remove private runner files', 'Verify isolated candidate phase after session cleanup'];
const job = {id: 162270219313, run_id: run.id, run_attempt: 1, head_sha: workflowSha,
  name: 'real-qa', status: 'completed', conclusion: 'success',
  steps: passedSteps.map(name => ({name, conclusion: 'success'}))};
const jobs = list => ({total_count: list.length, jobs: list});

test('only the exact successful native protected attempt with confirmed cleanup can supply a phase', () => {
  assert.equal(requirePhaseRun(run.id, run, jobs([job]), workflowSha, now), job);
  for (const changed of [{run_attempt: 2}, {head_sha: 'b'.repeat(40)}, {head_branch: 'candidate'},
    {conclusion: 'failure'}, {triggering_actor: {...owner, id: 1}}, {run_started_at: iso(-1441)}]) {
    assert.throws(() => requirePhaseRun(run.id, {...run, ...changed}, jobs([job]), workflowSha, now));
  }
  for (const altered of [[job, {...job, name: 'unexpected', id: 2}],
    [{...job, steps: job.steps.slice(0, -2)}], [{...job, run_id: 1}], [{...job, run_attempt: 2}]]) {
    assert.throws(() => requirePhaseRun(run.id, run, jobs(altered), workflowSha, now));
  }
});

test('phase receipt binds lock, dispatch, observed runtime, outcomes and time, with Production scope disabled', () => {
  const candidate = {taskIdentity: 'GH-FE-467', dispatchDigest: 'b'.repeat(64),
    lock: {frontendSha: 'c'.repeat(40), backendSha: 'd'.repeat(40)}};
  const identity = {...candidate.lock, scope: 'isolated-candidate', taskIdentity: candidate.taskIdentity,
    dispatchDigest: candidate.dispatchDigest, workflowSha, runId: String(run.id), attempt: '1',
    kind: 'isolated-candidate-phase', productionAuthorized: false};
  const before = {...candidate.lock, sourceCommit: candidate.lock.backendSha, qaInputSha256: 'e'.repeat(64),
    activeRuntimePair: {...candidate.lock, environment: 'staging', productionAuthorized: false},
    observedAt: iso(-59)};
  const receipt = {...identity, phase: 'nov14', sessionCleanupVerified: true, releaseAuthorized: false,
    before, after: {...before, observedAt: iso(-26)}, outcomes: outcomes('nov14')};
  requirePhaseReceipt(receipt, 'nov14', run, candidate, now);
  for (const changed of [{runId: '1'}, {dispatchDigest: 'f'.repeat(64)}, {productionAuthorized: true},
    {phase: 'business'}, {sessionCleanupVerified: false}, {after: {...receipt.after, qaInputSha256: 'a'.repeat(64)}},
    {after: {...receipt.after, observedAt: iso(-61)}}, {outcomes: outcomes('business')}]) {
    assert.throws(() => requirePhaseReceipt({...receipt, ...changed}, 'nov14', run, candidate, now));
  }
});
