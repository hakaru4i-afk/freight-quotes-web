import {manifestIdentity,productionReviewPaths,readProtectedReview} from './a04-release-contract.mjs';
import {evidenceGroup,verifyGroupProvenance} from './qa-group-evidence.mjs';
import {verifyReuseRelease} from './qa-reuse-policy.mjs';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {appendFileSync, mkdtempSync, readFileSync, readdirSync, rmSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {verifyFixtureRepair} from './locked-browser-fixtures.mjs';
import {assertOrdinaryProductionCutover, assertSupportedClassificationHandler, classificationHandler} from './locked-classification-cutover-admission.mjs';

export const web = 'hakaru4i-afk/freight-quotes-web';
export const backend = 'hakaru4i-afk/freight-quotes';
export const project = 'ooclsrndeygojtofuyte';
export const site = 'https://hakaru4i-afk.github.io/freight-quotes-web/';
export const stagingUrl = new URL('test/', site).href;
export const qaProject = 'ibclzdkxiozbzmniiygv';
export const qaRun = 'rc20261110';
export const qaFunction = 'freight-api-qa-' + qaRun;
const maxEvidenceAge = 24 * 60 * 60 * 1000;
export const backupWorkflow = 'issue29-production-backup-gate.yml';
export const digest = bytes => createHash('sha256').update(bytes).digest('hex');
export const sha40 = /^[a-f0-9]{40}$/;
export const sha64 = /^[a-f0-9]{64}$/;
const releasePattern = /^SH-(\d{2})\.(\d{2})\.(\d{2}) v$/;
const ids = [
  ...Array.from({length: 11}, (_, i) => 'T1-' + String(i + 1).padStart(2, '0')),
  ...Array.from({length: 26}, (_, i) => 'T2-' + String(i + 1).padStart(2, '0'))
];

export function requireCheck(ok, code) {
  if (!ok) throw Error(code);
}

export function validateLock(lock) {
  requireCheck(lock && Object.keys(lock).sort().join(',') === 'backendSha,frontendSha' &&
    sha40.test(lock.frontendSha) && sha40.test(lock.backendSha), 'INVALID_TWO_SHA_RELEASE_LOCK');
  return lock;
}

export function readLock(path = 'release-lock.json') {
  return validateLock(JSON.parse(readFileSync(path, 'utf8')));
}

// A UI-only release is selected by the independently reviewed source contract
// on the workflow commit. Candidate files, a draft and dispatch inputs cannot
// select this mode. The same scope is checked again against the actual bytes.
const generatedStage = ['app.js', 'build-info.json', 'site-status.json'];
const uiAsset = /^(?:index\.html|lw-premium-landing-20261108\.js|[\w-]+\.(?:css|png|jpe?g|webp))$/;
const exactKeys = (map, keys) => map && Object.keys(map).sort().join(',') === [...keys].sort().join(',');

export function frontendPlan(lock) {
  validateLock(lock);
  const path = productionReviewPaths(lock).contract;
  const workflowSha = process.env.GITHUB_SHA ?? 'HEAD';
  requireCheck(workflowSha === 'HEAD' || sha40.test(workflowSha), 'A04_WORKFLOW_IDENTITY_REQUIRED');
  if (!execFileSync('git', ['ls-tree', workflowSha, '--', path], {encoding:'utf8'}).trim()) return null;
  const commit = workflowSha === 'HEAD' ? execFileSync('git', ['rev-parse', 'HEAD'], {encoding:'utf8'}).trim() : workflowSha;
  const review = readProtectedReview(process.cwd(), commit, lock);
  if (!Object.hasOwn(review, 'frontendOnly')) return null;
  return validateFrontendPlan(lock, review);
}

export function validateFrontendPlan(lock, review) {
  const plan = review?.frontendOnly;
  requireCheck(plan && review.candidate?.frontendSha === lock.frontendSha &&
    review.candidate.backendSha === lock.backendSha && review.baseline?.backendSha === lock.backendSha &&
    sha40.test(review.baseline.frontendSha) && review.baseline.frontendSha !== lock.frontendSha &&
    sha64.test(review.baseline.manifestSha256) && sha40.test(plan.sourceCommit) &&
    sha40.test(plan.backupControlSha) && sha40.test(plan.api?.frontendSha) &&
    plan.api.backendSha === lock.backendSha && plan.api.apiFunction === targetFunction({
      frontendSha:plan.api.frontendSha, backendSha:lock.backendSha
    }) && sha64.test(plan.api.backendApiBundleSha256) && Number.isSafeInteger(plan.api.backendApiVersion) &&
    plan.api.backendApiVersion > 0 && /^\d{14}$/.test(plan.api.databaseSchemaVersion) &&
    releasePattern.test(plan.api.businessVersion) && new RegExp('^' + project + '_[a-f0-9-]{36}_[1-9][0-9]*$').test(plan.api.apiDeploymentId) &&
    plan.api.apiDeploymentId.endsWith('_' + plan.api.backendApiVersion),
    'FRONTEND_REVIEW_IDENTITY_INVALID');
  const qa = plan.qa;
  requireCheck(/^[a-f0-9-]{36}$/.test(qa?.id) && Number.isSafeInteger(qa.version) && qa.version > 0 &&
    [qa.bundle,qa.entrySha256,qa.configSha256].every(hash => sha64.test(hash)) &&
    qa.project === qaProject && qa.function === qaFunction, 'FRONTEND_QA_IDENTITY_INVALID');
  const names = Object.keys(plan.root ?? {});
  const stage = [...names, ...generatedStage];
  const changedPaths = [...names, ...stage.map(name => 'test/' + name)];
  requireCheck(names.length > 0 && names.every(name => uiAsset.test(name)) &&
    exactKeys(plan.stage, stage) && exactKeys(plan.published, names) &&
    [...Object.values(plan.root), ...Object.values(plan.stage), ...Object.values(plan.published)].every(hash => sha64.test(hash)) &&
    names.every(name => name === 'index.html' || (plan.root[name] === plan.stage[name] && plan.root[name] === plan.published[name])) &&
    Array.isArray(review.changes) && review.changes.length === changedPaths.length &&
    review.changes.every(change => /^100644:[a-f0-9]{40}$/.test(change.after)) &&
    changedPaths.every(path => review.changes.some(change => change.path === path && change.after && change.after !== change.before)),
    'FRONTEND_CHANGE_SCOPE_INVALID');
  return {...plan, baseline:review.baseline};
}

export const isFrontendOnly = lock => Boolean(frontendPlan(lock));

export function verifyFrontendProjection(lock, baseline, files, plan = frontendPlan(lock)) {
  requireCheck(plan, 'FRONTEND_REVIEW_REQUIRED');
  apiSourceFor(lock, baseline, plan);
  for (const [prefix, projection] of [['',plan.root],['test/',plan.stage]]) {
    for (const [name, hash] of Object.entries(projection)) {
      const bytes = files.get(prefix + name);
      requireCheck(Buffer.isBuffer(bytes) && digest(bytes) === hash, 'FRONTEND_SOURCE_CHANGED:' + prefix + name);
    }
  }
  for (const [path, expected] of Object.entries(baseline.assets)) {
    if (!path.startsWith('test/') || Object.hasOwn(plan.stage, path.slice(5)) ||
        path === 'test/active-runtime-pair.json') continue;
    const bytes = files.get(path);
    requireCheck(Buffer.isBuffer(bytes) && digest(bytes) === expected, 'FRONTEND_STAGE_CHANGED:' + path);
  }
  for (const path of files.keys()) {
    if (path.startsWith('test/')) requireCheck(Object.hasOwn(baseline.assets, path) ||
      Object.hasOwn(plan.stage, path.slice(5)), 'FRONTEND_UNEXPECTED_SOURCE_INVENTORY');
  }
  const build = JSON.parse(files.get('test/build-info.json'));
  const status = JSON.parse(files.get('test/site-status.json'));
  const app = files.get('test/app.js').toString('utf8');
  requireCheck(/^[a-f0-9]{20}$/.test(build.stagingAssetBuildId) && status.version === build.stagingAssetBuildId &&
    build.version === status.version && app.includes('currentVersion:"' + status.version + '"') &&
    build.currentAssetSha256?.['app.js'] === plan.stage['app.js'], 'FRONTEND_STAGE_BUILD_MISMATCH');
  return plan;
}

function checkApiIdentity(manifest, plan) {
  const {frontendSha,backendSha,...identity} = plan.api;
  requireCheck(manifest?.backendSourceCommit === backendSha && Object.entries(identity)
    .every(([name, value]) => manifest[name] === value), 'FRONTEND_API_IDENTITY_CHANGED');
  return {frontendSha,backendSha};
}

export function apiSourceFor(lock, baseline, plan = frontendPlan(lock)) {
  validateLock(lock);
  if (!plan) {
    requireCheck(!baseline || baseline.backendSourceCommit !== lock.backendSha ||
      baseline.frontendSourceCommit === lock.frontendSha, 'FRONTEND_REVIEW_REQUIRED');
    return lock;
  }
  requireCheck(baseline?.environment === 'production' && baseline.publicationState === 'PUBLISHED' &&
    baseline.frontendSourceCommit === plan.baseline.frontendSha &&
    baseline.backendSourceCommit === lock.backendSha && manifestIdentity(baseline) === plan.baseline.manifestSha256,
    'FRONTEND_BASELINE_MISMATCH');
  const source = checkApiIdentity(baseline,plan);
  const published = publishedApiSource(baseline);
  requireCheck(source.frontendSha === published.frontendSha && source.backendSha === published.backendSha,
    'FRONTEND_API_SOURCE_CHANGED');
  return source;
}

export function publishedApiSource(manifest) {
  const lock = validateLock({frontendSha: manifest.frontendSourceCommit, backendSha: manifest.backendSourceCommit});
  const patch = manifest.frontendPatch;
  if (!patch) {
    requireCheck(manifest.apiFunction === targetFunction(lock), 'UNREVIEWED_FRONTEND_PATCH');
    return lock;
  }
  const plan = frontendPlan(lock);
  requireCheck(plan, 'UNREVIEWED_FRONTEND_PATCH');
  requireCheck(patch.sourceCommit === plan.sourceCommit &&
    patch.baselineSha256 === plan.baseline.manifestSha256 && patch.apiSourceFrontendCommit === plan.api.frontendSha &&
    JSON.stringify(patch.changedAssets) === JSON.stringify(Object.keys(plan.root)) &&
    Object.entries(plan.published).every(([name, hash]) => manifest.assets?.[name] === hash) &&
    Object.entries(plan.stage).every(([name, hash]) => manifest.assets?.['test/' + name] === hash),
    'FRONTEND_PUBLICATION_MISMATCH');
  return checkApiIdentity(manifest, plan);
}

export function releasePlan(lock, current) {
  requireCheck(current.frontendSourceCommit !== lock.frontendSha || current.backendSourceCommit !== lock.backendSha,
    'EXACT_PAIR_ALREADY_SERVED_VERIFY_PRODUCTION');
  const plan = frontendPlan(lock);
  const source = apiSourceFor(lock, current, plan);
  return {...lock, function: targetFunction(source), releaseVersion: plan ? current.businessVersion : nextVersion(current.businessVersion)};
}

export function protectedBackupSafetySource(lock) {
  const {frontendSha, backendSha} = validateLock(lock);
  const plan = frontendPlan(lock);
  if (plan) return plan.backupControlSha;
  if (frontendSha === 'fca0c22ea9fa4f630dc72c3e4997a1cba9304e9a' && backendSha === '6cddebe066eebe6d1c07876d7349eae9acf023d2') {
    return '855aaf4081d3e00a620459d747901369214b80f2';
  }
  return null;
}

export function assertTestedBackupSource(lock, workflowSha) {
  const testedSource = protectedBackupSafetySource(lock);
  requireCheck(!testedSource || workflowSha === testedSource, 'PROTECTED_BACKUP_SOURCE_CHANGED_SINCE_QA');
}

export const targetFunction = lock => 'freight-api-release-' + digest(validateLock(lock).frontendSha + lock.backendSha).slice(0, 32);

export function nextVersion(current) {
  const match = releasePattern.exec(current);
  requireCheck(match, 'INVALID_PUBLISHED_RELEASE_VERSION');
  const serial = Number(match.slice(1).join('')) + 1;
  requireCheck(serial <= 999999, 'RELEASE_VERSION_SPACE_EXHAUSTED');
  return 'SH-' + String(serial).padStart(6, '0').match(/../g).join('.') + ' v';
}

export const approval = lock => 'APPROVE FRONTEND=' + lock.frontendSha + ' BACKEND=' + lock.backendSha;

export async function readCurrentSite(fetcher = fetch) {
  const options = {cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(20000)};
  const fetchJson = async path => {
    const url = new URL(path, site);
    url.searchParams.set('verify', String(Date.now()));
    const response = await fetcher(url, options);
    requireCheck(response.ok, 'LIVE_PAGES_METADATA_HTTP_' + response.status);
    return response.json();
  };
  const [manifest, build] = await Promise.all([fetchJson('production-release-manifest.json'), fetchJson('build-info.json')]);
  requireCheck(manifest.environment === 'production' && build.environment === 'production' &&
    manifest.businessVersion === build.releaseVersion && manifest.frontendBuild === build.build,
  'LIVE_PAGES_RELEASE_RECEIPT_MISMATCH');
  if (manifest.frontendPatch) {
    const source = publishedApiSource(manifest);
    requireCheck(build.frontendSourceCommit === source.frontendSha && build.backendSourceCommit === source.backendSha &&
      build.apiFunction === manifest.apiFunction && build.backendApiBundleSha256 === manifest.backendApiBundleSha256,
    'FRONTEND_LIVE_BUILD_BINDING_CHANGED');
  }
  return manifest;
}

function verifyFrontendReport(lock, regression) {
  requireCheck(regression?.commit === lock.frontendSha && regression?.checks?.FAIL === 0 &&
    regression?.checks?.BLOCKED === 0 && Array.isArray(regression.scenarios) &&
    regression.scenarios.length === ids.length && ids.every(id =>
      regression.scenarios.some(x => x.id === id && ['PARTIAL', 'PASS'].includes(x.status))), 'FRONTEND_REGRESSION_MISSING');
}

function verifyBackendReport(security) {
  requireCheck(security?.status === 'PASS' && Array.isArray(security.checks) &&
    security.checks.every(check => check.status === 'PASS') &&
    ['private_tables_and_RLS', 'mutation_rolls_back_rows_and_schema'].every(id => security.checks.some(check => check.id === id)),
  'BACKEND_SECURITY_OR_SCHEMA_PROOF_MISSING');
}

function verifyRuntimeReport(lock, pair, e2e) {
  requireCheck(pair?.frontendSha === lock.frontendSha && pair?.servedFrontendSha === lock.frontendSha &&
    pair?.backendSha === lock.backendSha && sha64.test(pair?.apiBundleSha256) && pair?.servedApiVerified === true,
  'TESTED_RUNTIME_PAIR_MISMATCH');
  const list = e2e?.scenarios;
  requireCheck(e2e?.frontendSha === lock.frontendSha && e2e?.backendSha === lock.backendSha &&
    e2e?.environment === 'isolated-qa' && e2e?.authorized === true && Array.isArray(e2e.criticalDefects) &&
    e2e.criticalDefects.length === 0 && Array.isArray(list) && list.length === ids.length &&
    new Set(list.map(x => x.id)).size === ids.length && ids.every(id => list.some(x =>
      x.id === id && x.status === 'PASS' && x.mode === 'AUTHENTICATED_QA_API' && x.actorRole &&
      x.evidence?.method === 'HTTP_AND_BROWSER' && x.evidence?.responseVerified === true && x.evidence?.traceId)),
  'AUTHENTICATED_37_SCENARIOS_MISSING');
}

export function verifyCandidateEvidence(lock, {pair, regression, security, e2e}) {
  verifyFrontendReport(lock, regression);
  verifyBackendReport(security);
  verifyRuntimeReport(lock, pair, e2e);
}

// Retry only evidence reads. Never replay a mutating command or reuse a partial ZIP.
export function safeEvidenceError(error) {
  const message = String(error?.message ?? '');
  if (/^[A-Z0-9_:.-]+$/.test(message)) return message;
  if (/^(?:FRESH_EXACT_PAIR_RUN_NOT_FOUND|UNTRUSTED_RELEASE_PROOF_RUN|RELEASE_PROOF_ARTIFACT_MISSING_OR_EXPIRED|RELEASE_RUN_RECEIPT_MISMATCH|REGRESSION_SOURCE_OR_REPORT_MISMATCH):(frontend|backend|e2e)$/.test(message)) return message;
  if (/^RELEASE_PROOF_RUN_MISMATCH:(?:release-stabilization|locked-backend-regression|isolated-qa-oidc-browser|issue29-production-backup-gate)\.yml$/.test(message)) return message;
  if (/^RELEASE_EVIDENCE_FILE_MISSING:(?:task12-robot-matrix|schema-transition-rehearsal|run-receipt|release-gate-pair|private-authenticated-e2e)\.json$/.test(message)) return message;
  if (error instanceof SyntaxError) return 'RELEASE_EVIDENCE_INVALID_JSON';
  return 'LOCKED_RELEASE_PREFLIGHT_FAILED';
}

export function evidenceFailure(error) {
  const stderr = String(error.stderr ?? '');
  const status = /\bHTTP ([1-5]\d{2})\b/i.exec(stderr)?.[1];
  const retryAfter = /^retry-after:\s*(\d+)\s*$/im.exec(stderr)?.[1];
  if (status) return {code: 'HTTP_' + status, retry: ['429','502','503','504'].includes(status), retryAfter: retryAfter === undefined ? 0 : Number(retryAfter) * 1000};
  const retry = error.code === 'ETIMEDOUT' || /\b(?:i\/o timeout|timed out|connection reset|unexpected EOF|TLS handshake timeout)\b/i.test(stderr);
  return {code: retry ? 'NETWORK_TRANSIENT' : 'COMMAND_FAILED', retry, retryAfter: 0};
}

export function evidenceRead(operation, {execute, pause = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,ms), warn = message => console.error(message), reset = () => {}}) {
  const delays = [2000,4000,8000,16000,32000];
  for (let attempt = 0; ; attempt++) {
    try { return execute(); }
    catch (error) {
      const failure = evidenceFailure(error);
      if (!failure.retry || attempt === delays.length || failure.retryAfter > 60000)
        throw Error('RELEASE_EVIDENCE_' + operation + '_' + failure.code);
      const delay = Math.max(delays[attempt], failure.retryAfter);
      warn('RELEASE_EVIDENCE_RETRY:' + operation + ':' + failure.code + ':' + (attempt + 1) + ':DELAY_MS=' + delay);
      reset();
      pause(delay);
    }
  }
}

export function gh(args, token, opts = {}) {
  requireCheck(token, 'RELEASE_GITHUB_CREDENTIAL_UNAVAILABLE');
  const {captureStderr = false, ...commandOptions} = opts;
  return execFileSync('gh', args, {
    ...commandOptions, env: {...process.env, GH_TOKEN: token}, encoding: 'utf8',
    stdio: [commandOptions.input ? 'pipe' : 'ignore', 'pipe', captureStderr ? 'pipe' : 'ignore'],
    timeout: 60000, maxBuffer: 8 * 1024 * 1024
  });
}


function evidenceGithubJson(operation, path, token) {
  const output = evidenceRead(operation, {execute: () => gh(['api', path], token, {captureStderr:true})});
  try { return JSON.parse(output); }
  catch { throw Error('RELEASE_EVIDENCE_' + operation + '_INVALID_JSON'); }
}

export const ghJson = (path, token, opts) => JSON.parse(gh(['api', path, ...opts?.args ?? []], token, opts));
export const validId = id => /^[1-9][0-9]*$/.test(String(id)) && Number.isSafeInteger(Number(id));

function verifyRun(run, {repo, path, id, sha}) {
  requireCheck(run?.id === Number(id) && run.repository?.full_name === repo && run.path === '.github/workflows/' + path &&
    run.head_branch === 'main' && (!sha || run.head_sha === sha) && run.event === 'workflow_dispatch' &&
    run.status === 'completed' && run.conclusion === 'success', 'RELEASE_PROOF_RUN_MISMATCH:' + path);
}

export function requireFreshTime(value, start, end) {
  const time = Date.parse(value);
  requireCheck(Number.isFinite(time) && time >= start && time <= end, 'RELEASE_EVIDENCE_TIME_MISMATCH');
}

export function verifyRunReceipt(lock, kind, receipt, run) {
  requireCheck(!['isolated-candidate','isolated-owner-intake-v2'].includes(receipt?.scope), 'ISOLATED_CANDIDATE_CANNOT_AUTHORIZE_RELEASE');
  requireCheck(receipt?.kind === kind && receipt.frontendSha === lock.frontendSha &&
    receipt.backendSha === lock.backendSha && receipt.runId === String(run.id) &&
    receipt.attempt === String(run.run_attempt) && receipt.workflowSha === run.head_sha,
  'RELEASE_RUN_RECEIPT_MISMATCH:' + kind);
  requireFreshTime(receipt.generatedAt, Date.parse(run.run_started_at), Date.parse(run.updated_at));
}


export const evidenceWorkflows = {
  frontend: {path: 'release-stabilization.yml', jobs: ['lock', 'regression', 'complete-regression'], artifact: 'locked-frontend-regression'},
  backend: {path: 'locked-backend-regression.yml', jobs: ['regression', 'backup-safety', 'schema-transition'], artifact: 'locked-backend-regression'},
  e2e: {path: 'isolated-qa-oidc-browser.yml', jobs: ['real-qa'], artifact: 'locked-release-evidence'}
};

const cabinetContrastJobs = ['protected-cabinet-contrast-ru', 'protected-cabinet-contrast-en', 'protected-cabinet-contrast-zh'];
const cabinetContrastLegacyBase = '314de6502c7b62c7695389aa61f388946349a38a';

export function cabinetContrastRequired(frontendSha, git = (...args) => execFileSync('git', args, {encoding: 'utf8'})) {
  requireCheck(sha40.test(frontendSha), 'INVALID_CONTRAST_FRONTEND_SHA');
  if (git('ls-tree', frontendSha, '--', 'tests/portal-cabinet-contrast.test.mjs').trim()) return true;
  try {
    git('merge-base', '--is-ancestor', frontendSha, cabinetContrastLegacyBase);
  } catch {
    throw new Error('REQUIRED_CABINET_CONTRAST_SOURCE_MISSING');
  }
  return false;
}

export function verifyEvidenceRun(kind, run, jobs, artifacts, id, now = Date.now(), {requireCabinetContrast = false} = {}) {
  const {path, jobs: baseJobs, artifact} = evidenceWorkflows[kind];
  const required = kind === 'frontend' && requireCabinetContrast ? [...baseJobs, ...cabinetContrastJobs] : baseJobs;
  verifyRun(run, {repo: web, path, id});
  requireCheck(run.head_repository?.full_name === web && sha40.test(run.head_sha) &&
    run.actor?.login === 'hakaru4i-afk' && run.triggering_actor?.login === 'hakaru4i-afk' &&
    validId(run.run_attempt), 'UNTRUSTED_RELEASE_PROOF_RUN:' + kind);
  requireFreshTime(run.run_started_at, now - maxEvidenceAge, now);
  requireFreshTime(run.updated_at, Date.parse(run.run_started_at), now);
  // Required non-matrix job names must be unique in the exact attempt inventory.
  // Counting only successful matches would hide an additional failed/cancelled job.
  requireCheck(Array.isArray(jobs?.jobs) && jobs.total_count === jobs.jobs.length && required.every(name => {
    const matches = jobs.jobs.filter(job => job?.name === name);
    return matches.length === 1 && matches[0].run_attempt === run.run_attempt &&
      matches[0].status === 'completed' && matches[0].conclusion === 'success';
  }), 'REQUIRED_RELEASE_JOB_NOT_PASSED');
  const label = artifact + '-attempt-' + run.run_attempt;
  const matches = artifacts?.artifacts?.filter(item => item.name === label);
  requireCheck(Array.isArray(artifacts?.artifacts) && artifacts.total_count === artifacts.artifacts.length && matches?.length === 1 &&
    validId(matches[0].id) && matches[0].expired === false && Date.parse(matches[0].expires_at) > now,
  'RELEASE_PROOF_ARTIFACT_MISSING_OR_EXPIRED:' + kind);
  requireFreshTime(matches[0].created_at, Date.parse(run.run_started_at), Date.parse(run.updated_at));
  return label;
}

export function verifyRegressionReceipt(lock, kind, receipt, run, bytes) {
  verifyRunReceipt(lock, kind, receipt, run);
  const expected = kind === 'frontend' ? lock.frontendSha : lock.backendSha;
  requireCheck(receipt.sourceSha === expected && receipt.reportSha256 === digest(bytes), 'REGRESSION_SOURCE_OR_REPORT_MISMATCH:' + kind);
  if (kind === 'frontend') verifyFixtureRepair(lock.frontendSha,receipt.fixtureRepair);
  if (kind === 'backend' && protectedBackupSafetySource(lock)) {
    requireCheck(receipt.backupControlSha === protectedBackupSafetySource(lock), 'BACKUP_SAFETY_SOURCE_NOT_ATTESTED');
  }
}

// A dispatch can run a newer workflow than the immutable candidate it tests.
export function findEvidenceRun(lock, runs, readRunLock, now = Date.now()) {
  // The hosted read-only diagnostic intentionally never produces a release receipt.
  // Keep the newest exact ordinary dispatch (even a failed one) fail-closed; exclude only this distinct diagnostic.
  const recent = runs.filter(run => !(run.path === '.github/workflows/isolated-qa-oidc-browser.yml' &&
    ['Isolated hosted read-load diagnostic', 'Isolated Owner task intake'].includes(run.display_title)) &&
    run.display_title !== 'Isolated Owner candidate QA' &&
    run.head_branch === 'main' && run.event === 'workflow_dispatch' &&
    run.actor?.login === 'hakaru4i-afk' && sha40.test(run.head_sha) && validId(run.id) &&
    Date.parse(run.run_started_at) >= now - maxEvidenceAge && Date.parse(run.run_started_at) <= now);
  const runLocks = new Map();
  for (const run of recent.sort((a, b) => Date.parse(b.run_started_at) - Date.parse(a.run_started_at) || b.id - a.id)) {
    if (!runLocks.has(run.head_sha)) runLocks.set(run.head_sha, readRunLock(run.head_sha));
    const candidate = runLocks.get(run.head_sha);
    if (candidate?.frontendSha === lock.frontendSha && candidate?.backendSha === lock.backendSha) return run.id;
  }
  return null;
}

// Narrowly reviewed migration of the two live #339 receipts. The original
// browser harness, workflow, candidate pair and runtime must remain unchanged.
// A compiler-only repair is not a reason to repeat a successful browser suite.
export function verifyDynamicCompilerRevision(sourceSha,currentSha,baseId,retryId,git=(...args)=>execFileSync('git',args,{encoding:'utf8',timeout:30000}).trim()){
  if(sourceSha===currentSha)return;
  requireCheck(sourceSha==='6959fe5baa75543735a3c79d00d2ac805154f960' &&
    String(baseId)==='46804452896' && String(retryId)==='46813249753' &&
    sha40.test(currentSha),'DYNAMIC_CUMULATIVE_HARNESS_CHANGED');
  git('merge-base','--is-ancestor',sourceSha,currentSha);
  const changed=git('diff','--name-only',sourceSha,currentSha).split('\n').filter(Boolean).sort();
  const reviewed=['scripts/release/locked-cumulative-evidence.mjs','scripts/release/locked-dynamic-cumulative.mjs','scripts/release/locked-release.mjs','tests/locked-release.test.mjs'].sort();
  requireCheck(JSON.stringify(changed)===JSON.stringify(reviewed),'DYNAMIC_COMPILER_MIGRATION_UNREVIEWED_CHANGE');
}

export function verifyE2eReceipt(lock, pair, e2eBytes, run, backendReceipt) {
  verifyRunReceipt(lock, 'e2e', pair, run);
  const e2e = JSON.parse(e2eBytes);
  requireCheck(e2e.runId === pair.runId && e2e.attempt === pair.attempt && e2e.workflowSha === pair.workflowSha,
    'E2E_REPORT_RUN_MISMATCH');
  requireCheck(Array.isArray(e2e.scenarios) && e2e.scenarios.every(scenario => {
    const evidence = scenario.evidence;
    return Array.isArray(evidence?.sources) &&
      evidence.sources.every(source => sha64.test(source.sha256)) &&
      evidence.sources.some(source => /^.+\/browser-results-.+\.json$/.test(source.file)) &&
      evidence.traceId === digest(JSON.stringify(evidence.sources));
  }), 'E2E_SCENARIO_RECEIPT_MISMATCH');
  const cumulative = pair.cumulativeSources;
  const groupSources=pair.cumulativeGroupSources;
  const dynamic=groupSources!==undefined||e2e.cumulativeGroupSources!==undefined;
  const reuse=pair.cumulativeReuse;
  requireCheck(JSON.stringify(reuse)===JSON.stringify(e2e.cumulativeReuse)&&(!reuse||dynamic),'CUMULATIVE_REUSE_PROVENANCE_MISMATCH');
  if (dynamic || cumulative !== undefined || e2e.cumulativeSources !== undefined ||
      e2e.scenarios.some(s => s.evidence.sources.some(ref => ref.sourceRunId !== undefined))) {
    requireCheck(Array.isArray(cumulative) && cumulative.length === 2 &&
      JSON.stringify(cumulative) === JSON.stringify(e2e.cumulativeSources) &&
      cumulative.map(x=>x.scope).sort().join(',') === 'base,retry' &&
      new Set(cumulative.map(x=>x.runId)).size === 2 &&
      cumulative.every(x=>validId(x.runId) && x.runId !== pair.runId && validId(x.attempt) &&
        sha40.test(x.workflowSha) && validId(x.artifactId) && /^sha256:[a-f0-9]{64}$/.test(x.artifactDigest)),
      'CUMULATIVE_SOURCE_PROVENANCE_INVALID');
    if(dynamic){
      requireCheck(groupSources && JSON.stringify(groupSources)===JSON.stringify(e2e.cumulativeGroupSources) &&
        cumulative.every(x=>validId(x.metaArtifactId) && /^sha256:[a-f0-9]{64}$/.test(x.metaArtifactDigest)) &&
        new Set(cumulative.flatMap(x=>[x.artifactId,x.metaArtifactId])).size===4,'DYNAMIC_CUMULATIVE_PROVENANCE_INVALID');
      const base=cumulative.find(x=>x.scope==='base'),retry=cumulative.find(x=>x.scope==='retry');
      if(reuse){
        requireCheck(base.workflowSha!==retry.workflowSha&&retry.workflowSha===pair.workflowSha,'CUMULATIVE_REUSE_WORKFLOW_MISMATCH');
        verifyReuseRelease({proof:reuse,sourceWorkflowSha:base.workflowSha,targetWorkflowSha:retry.workflowSha,
          sourceRunId:base.runId,sourceAttempt:base.attempt,lock,groupSources});
      }else{
        requireCheck(base.workflowSha===retry.workflowSha,'DYNAMIC_CUMULATIVE_PROVENANCE_INVALID');
        verifyDynamicCompilerRevision(base.workflowSha,pair.workflowSha,base.runId,retry.runId);
      }
      verifyGroupProvenance(cumulative,groupSources);
    }else requireCheck(cumulative.every(x=>x.groups===undefined&&x.metaArtifactId===undefined&&x.metaArtifactDigest===undefined),'UNEXPECTED_DYNAMIC_PROVENANCE');
    const used=new Set();
    for(const scenario of e2e.scenarios)for(const ref of scenario.evidence.sources){
      const source=cumulative.find(x=>x.runId===ref.sourceRunId);
      requireCheck(source && source.attempt===ref.sourceAttempt && source.workflowSha===ref.sourceWorkflowSha,
        'CUMULATIVE_SCENARIO_SOURCE_MISMATCH');
      if(dynamic)requireCheck(groupSources[evidenceGroup(ref.file)]===source.scope,'DYNAMIC_SCENARIO_GROUP_SOURCE_MISMATCH');
      used.add(source.runId);
    }
    // Groups such as CABINET_READ are mandatory at the group gate even when
    // the 37-scenario matrix does not directly reference their report.
    requireCheck(dynamic?used.size>=1:used.size===2,'CUMULATIVE_SOURCE_NOT_USED');
  }
  const usesInputReceipt = pair.qaInputSha256 !== undefined || backendReceipt.qaInputSha256 !== undefined;
  const packageMatches = usesInputReceipt
    ? sha64.test(pair.qaInputSha256) && pair.qaInputSha256 === backendReceipt.qaInputSha256
    : pair.qaEntrySha256 === backendReceipt.qaEntrySha256;
  requireCheck(pair.e2eReportSha256 === digest(e2eBytes) &&
    pair.stagingUrl === stagingUrl && pair.qaProject === qaProject && pair.apiFunction === qaFunction && validId(pair.apiVersion) &&
    packageMatches && sha64.test(pair.qaEntrySha256) &&
    sha64.test(pair.servedIndexSha256) && sha64.test(pair.servedAppSha256), 'E2E_RUNTIME_RECEIPT_MISMATCH');
}

export function fetchEvidence(lock, env, {report = () => {}} = {}) {
  const token = env.WEB_TOKEN;
  const root = mkdtempSync(resolve(env.RUNNER_TEMP, 'locked-candidate-evidence-'));
  try {
    const runs = {};
    const failures = [];
    const record = (kind, error) => {
      const code = safeEvidenceError(error);
      failures.push(kind);
      report({kind, status:'BLOCKED', code});
    };
    for (const [kind, workflow] of Object.entries(evidenceWorkflows)) {
      try {
      const given = env[kind.toUpperCase() + '_RUN_ID'];
      const id = given || findEvidenceRun(lock, evidenceGithubJson(kind.toUpperCase() + '_DISCOVERY', 'repos/' + web + '/actions/workflows/' + workflow.path +
        '/runs?branch=main&event=workflow_dispatch&per_page=30', token).workflow_runs, sha => {
        const file = evidenceGithubJson(kind.toUpperCase() + '_LOCK', 'repos/' + web + '/contents/release-lock.json?ref=' + sha, token);
        requireCheck(file.encoding === 'base64' && typeof file.content === 'string', 'EVIDENCE_SOURCE_LOCK_UNAVAILABLE');
        return JSON.parse(Buffer.from(file.content, 'base64').toString('utf8'));
      });
      requireCheck(validId(id), 'FRESH_EXACT_PAIR_RUN_NOT_FOUND:' + kind);
      const base = 'repos/' + web + '/actions/runs/' + id;
      const run = evidenceGithubJson(kind.toUpperCase() + '_RUN', base, token);
      requireCheck(validId(run.run_attempt), 'INVALID_RELEASE_PROOF_ATTEMPT');
      const jobs = evidenceGithubJson(kind.toUpperCase() + '_JOBS', base + '/attempts/' + run.run_attempt + '/jobs?per_page=100', token);
      const artifacts = evidenceGithubJson(kind.toUpperCase() + '_ARTIFACTS', base + '/artifacts?per_page=100', token);
      const artifactName = verifyEvidenceRun(kind, run, jobs, artifacts, id, Date.now(), {
        requireCabinetContrast: env.REQUIRE_CABINET_CONTRAST === 'true'
      });
      evidenceRead(kind.toUpperCase() + '_DOWNLOAD', {
        execute: () => gh(['run', 'download', id, '--repo', web, '--name', artifactName, '--dir', resolve(root, kind)], token, {captureStderr:true}),
        reset: () => rmSync(resolve(root, kind), {recursive:true, force:true})
      });
      const current = evidenceGithubJson(kind.toUpperCase() + '_READBACK', base, token);
      requireCheck(current.run_attempt === run.run_attempt && current.status === 'completed' &&
        current.conclusion === 'success', 'RELEASE_PROOF_RUN_CHANGED:' + kind);
      runs[kind] = run;
      } catch (error) { record(kind, error); }
    }
    const bytes = (kind, name) => {
      const files = readdirSync(resolve(root, kind), {withFileTypes: true});
      requireCheck(files.some(file => file.isFile() && file.name === name), 'RELEASE_EVIDENCE_FILE_MISSING:' + name);
      return readFileSync(resolve(root, kind, name));
    };
    const read = (kind, name) => JSON.parse(bytes(kind, name));
    let regression, security, backendReceipt, pair, e2e;
    const check = (kind, verify) => {
      if (!runs[kind]) return;
      try {
        verify();
        report({kind, status:'VERIFIED_INDEPENDENT', runId:String(runs[kind].id)});
      } catch (error) { record(kind, error); }
    };
    check('frontend', () => {
      regression = bytes('frontend', 'task12-robot-matrix.json');
      verifyRegressionReceipt(lock, 'frontend', read('frontend', 'run-receipt.json'), runs.frontend, regression);
      verifyFrontendReport(lock, JSON.parse(regression));
    });
    check('backend', () => {
      security = bytes('backend', 'schema-transition-rehearsal.json');
      backendReceipt = read('backend', 'run-receipt.json');
      verifyRegressionReceipt(lock, 'backend', backendReceipt, runs.backend, security);
      verifyBackendReport(JSON.parse(security));
    });
    check('e2e', () => {
      pair = read('e2e', 'release-gate-pair.json');
      e2e = bytes('e2e', 'private-authenticated-e2e.json');
      verifyRunReceipt(lock, 'e2e', pair, runs.e2e);
      verifyRuntimeReport(lock, pair, JSON.parse(e2e));
      // Full E2E receipt verification needs the independently verified Backend receipt.
      if (backendReceipt && !failures.includes('backend')) verifyE2eReceipt(lock, pair, e2e, runs.e2e, backendReceipt);
    });
    if (failures.length) throw Error('RELEASE_EVIDENCE_BLOCKED:' + [...new Set(failures)].map(k=>k.toUpperCase()).join(':'));
    try {
      verifyE2eReceipt(lock, pair, e2e, runs.e2e, backendReceipt);
      verifyCandidateEvidence(lock, {pair, regression: JSON.parse(regression), security: JSON.parse(security), e2e: JSON.parse(e2e)});
    } catch (error) {
      report({kind:'pair',status:'BLOCKED',code:safeEvidenceError(error)});
      throw error;
    }
    report({kind:'pair',status:'PASS'});
    return Object.fromEntries(Object.entries(runs).map(([kind, run]) => [kind, {
      runId: String(run.id), attempt: String(run.run_attempt), workflowSha: run.head_sha,
      ...(kind === 'backend' && protectedBackupSafetySource(lock) ? {backupControlSha: backendReceipt.backupControlSha} : {})
    }]));
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
}

export function verifyBackup(run, jobs, proof, {id, parent}) {
  verifyRun(run, {repo: backend, path: backupWorkflow, id});
  requireCheck(run.actor?.login === 'hakaru4i-afk' && run.triggering_actor?.login === 'hakaru4i-afk' && validId(run.run_attempt) &&
    run.display_title === 'Production backup ' + parent, 'BACKUP_PARENT_RUN_MISMATCH');
  requireCheck(Array.isArray(jobs?.jobs) && jobs.total_count === jobs.jobs.length && jobs.jobs.some(job =>
    job.name === 'capture-and-readback' && job.run_attempt === run.run_attempt && job.status === 'completed' && job.conclusion === 'success' &&
    job.labels?.some(label => label === 'freight-mac-backup-vm' || label === 'ubuntu-latest' || label.startsWith('ubuntu-'))),
  'PROTECTED_CAPTURE_NOT_COMPLETED');
  const restore = proof?.proof;
  requireCheck(proof?.result === 'PASS_CAPTURE_PAYLOAD_RESTORE_AND_CIPHERTEXT_READBACK' && proof.encrypted === true &&
    proof.offsiteReadback === true && sha64.test(proof.ciphertextSha256) &&
    restore?.ciphertextSha256 === proof.ciphertextSha256 && restore.databaseRestored === true &&
    restore.storageBytesRestored === true && restore.isolationVerified === true &&
    restore.sourceCredentialsForwarded === false && restore.ciphertextDecryptionVerified === true &&
    restore.verificationRecipientDestroyed === true, 'BACKUP_OR_RESTORE_PROOF_INVALID');
}

// Never infer capture absence from a truncated GitHub inventory.
export function readCompleteBackupInventory(readPage) {
  const perPage = 100, maxPages = 5, seen = new Set(), runs = [];
  let expected;
  for (let page = 1; page <= maxPages; page++) {
    const result = readPage(page, perPage);
    const total = result?.total_count, entries = result?.workflow_runs;
    requireCheck(Number.isSafeInteger(total) && total >= 0 && total <= perPage * maxPages &&
      (expected === undefined || total === expected) && Array.isArray(entries), 'BACKUP_RUN_INVENTORY_INCOMPLETE');
    expected = total;
    requireCheck(entries.length === Math.min(perPage, expected - runs.length), 'BACKUP_RUN_INVENTORY_INCOMPLETE');
    for (const run of entries) {
      requireCheck(Number.isSafeInteger(run?.id) && run.id > 0 && !seen.has(run.id), 'BACKUP_RUN_INVENTORY_INCOMPLETE');
      seen.add(run.id);
      runs.push(run);
    }
    if (runs.length === expected) return runs;
  }
  throw Error('BACKUP_RUN_INVENTORY_INCOMPLETE');
}

export function currentBackupRun(runs, parent, workflowSha) {
  requireCheck(Array.isArray(runs), 'BACKUP_RUN_INVENTORY_MISSING');
  const matching = runs.filter(run => run.display_title === 'Production backup ' + parent && run.conclusion !== 'cancelled');
  requireCheck(matching.length <= 1, 'DUPLICATE_RELEASE_BOUND_BACKUP_RUNS');
  if (!matching.length) return null;
  const [run] = matching;
  requireCheck(run.head_sha === workflowSha && validId(run.id) && run.event === 'workflow_dispatch' && run.head_branch === 'main' &&
    run.actor?.login === 'hakaru4i-afk', 'UNTRUSTED_EXISTING_RELEASE_BACKUP');
  return run;
}

export function waitingForBackupGuest(result) {
  const jobs = result?.jobs;
  if (!Array.isArray(jobs) || result.total_count !== jobs.length) return false;
  return jobs.some(job => ['offline-safety', 'synthetic-restore-arm64', 'protected-readiness', 'capture-and-readback'].includes(job.name) &&
    job.status === 'queued' && !job.runner_name) &&
    !jobs.some(job => job.status === 'in_progress' || (job.name === 'capture-and-readback' && (job.runner_name || job.status === 'completed')));
}

function backupGithubJson(phase, path, token, opts = {}) {
  requireCheck(token, 'RELEASE_GITHUB_CREDENTIAL_UNAVAILABLE');
  const prefix = 'BACKUP_GITHUB_' + phase + '_';
  let output;
  try {
    output = gh(['api', path, ...opts.args ?? []], token, {...opts, captureStderr: true});
  } catch (error) {
    // Only the HTTP status is safe to report. The command and response can contain private data.
    const status = /^gh: [^\r\n]*\(HTTP ([45]\d{2})\)\r?$/m.exec(error.stderr ?? '')?.[1];
    throw Error(prefix + (status ? 'HTTP_' + status : 'COMMAND_FAILED'));
  }
  try {
    return JSON.parse(output);
  } catch {
    throw Error(prefix + 'INVALID_JSON');
  }
}

function verifyPublicationBackupSource(lock, token) {
  assertOrdinaryProductionCutover(lock);
  const file = backupGithubJson('CUTOVER_SOURCE',
    'repos/' + backend + '/contents/' + classificationHandler + '?ref=' + lock.backendSha, token);
  requireCheck(file?.type === 'file' && file.path === classificationHandler && file.encoding === 'base64' &&
    typeof file.content === 'string' && Number.isSafeInteger(file.size) && file.size > 0,
  'BACKUP_CUTOVER_SOURCE_INVALID');
  const encoded = file.content.replace(/\s/g, '');
  const source = Buffer.from(encoded, 'base64');
  requireCheck(source.length === file.size && source.toString('base64') === encoded, 'BACKUP_CUTOVER_SOURCE_INVALID');
  assertSupportedClassificationHandler(source.toString('utf8'));
}

// Job logs are a short-lived signed HTTPS redirect, not a JSON API response.
export async function downloadBackupJobLog(jobId, token, fetcher = fetch, pause = ms => new Promise(done => setTimeout(done, ms))) {
  requireCheck(validId(jobId), 'BACKUP_CAPTURE_JOB_MISSING');
  requireCheck(token, 'RELEASE_GITHUB_CREDENTIAL_UNAVAILABLE');
  let code = 'BACKUP_GITHUB_LOG_TRANSPORT_FAILED';
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const response = await fetcher('https://api.github.com/repos/' + backend + '/actions/jobs/' + jobId + '/logs', {
        headers: {Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28'},
        redirect: 'manual', signal: AbortSignal.timeout(30000)
      });
      if (response.status !== 302) {
        code = 'BACKUP_GITHUB_LOG_HTTP_' + response.status;
        if (![404, 429, 500, 502, 503, 504].includes(response.status)) break;
      } else {
        const location = response.headers.get('location');
        let url;
        try { url = new URL(location); } catch { throw Error('BACKUP_GITHUB_LOG_REDIRECT_INVALID'); }
        requireCheck(url.protocol === 'https:' && !url.username && !url.password, 'BACKUP_GITHUB_LOG_REDIRECT_INVALID');
        // Never forward the repository token to the signed download host.
        const download = await fetcher(url.href, {redirect: 'error', signal: AbortSignal.timeout(60000)});
        if (download.ok) return await download.text();
        code = 'BACKUP_GITHUB_LOG_DOWNLOAD_HTTP_' + download.status;
      }
    } catch (error) {
      if (error.message === 'BACKUP_GITHUB_LOG_REDIRECT_INVALID') throw error;
      code = 'BACKUP_GITHUB_LOG_TRANSPORT_FAILED';
    }
    if (attempt < 3) await pause(2000 * (attempt + 1));
  }
  throw Error(code);
}

export function parseBackupRestoreProof(log) {
  const markers = log.split('\n').filter(line => /^\d{4}-\d\d-\d\dT\S+ CAPTURE_RESTORE_PROOF \{/.test(line));
  requireCheck(markers.length === 1, 'BACKUP_RESTORE_PROOF_MISSING');
  try {
    return JSON.parse(markers[0].slice(markers[0].indexOf(' CAPTURE_RESTORE_PROOF ') + ' CAPTURE_RESTORE_PROOF '.length));
  } catch {
    throw Error('BACKUP_RESTORE_PROOF_INVALID_JSON');
  }
}

// Dispatch returns an ID before all run metadata is necessarily visible.
// Wait for the exact identity; never act on or accept an unverified run.
export async function waitForBackupRunIdentity(readRun, {id, parent, workflowSha}, pause = ms => new Promise(done => setTimeout(done, ms))) {
  requireCheck(validId(id) && validId(parent) && sha40.test(workflowSha), 'BACKUP_DISPATCH_IDENTITY_INPUT_INVALID');
  for (let attempt = 0; attempt < 7; attempt++) {
    let run;
    try {
      run = readRun(id);
    } catch (error) {
      if (!/^BACKUP_GITHUB_RUN_READBACK_HTTP_(404|429|500|502|503|504)$/.test(error.message)) throw error;
      if (attempt === 6) throw error;
    }
    if (run?.id === Number(id) && run.head_sha === workflowSha && run.display_title === 'Production backup ' + parent &&
      run.repository?.full_name === backend && run.path === '.github/workflows/' + backupWorkflow &&
      run.head_branch === 'main' && run.event === 'workflow_dispatch' && run.actor?.login === 'hakaru4i-afk') return run;
    if (attempt < 6) await pause(5000);
  }
  throw Error('BACKUP_DISPATCH_IDENTITY_CHANGED');
}

export function backupRunnerPolicy(value) {
  const mode = value || 'auto';
  requireCheck(['auto','mac','github'].includes(mode), 'INVALID_BACKUP_RUNNER_POLICY');
  return {initial: mode === 'mac' ? 'mac' : 'github', fallback: false};
}

async function dispatchBackup(env, lock) {
  const parent = env.GITHUB_RUN_ID;
  const token = env.BACKEND_RELEASE_TOKEN;
  requireCheck(validId(parent), 'INVALID_PARENT_RELEASE_RUN');
  const repository = 'repos/' + backend;
  const runPath = repository + '/actions/runs/';
  // Match the current main source, including the protected workflow with the automatic input.
  const trustedWorkflowSha = backupGithubJson('MAIN_REF', repository + '/git/ref/heads/main', token)?.object?.sha;
  requireCheck(sha40.test(trustedWorkflowSha), 'BACKUP_WORKFLOW_SHA_UNAVAILABLE');
  assertTestedBackupSource(lock, trustedWorkflowSha);
  if (protectedBackupSafetySource(lock)) {
    const evidence = JSON.parse(env.RELEASE_EVIDENCE ?? 'null');
    let tested = evidence?.backend?.backupControlSha;
    if (env.ORDINARY_UI_MODE === 'INTERFACE ONLY') {
      const {verifyOrdinaryEvidence} = await import('./ordinary-ui-evidence.mjs');
      verifyOrdinaryEvidence(evidence,lock,env.GITHUB_SHA);
      tested = evidence.backupSafety.backupControlSha;
    }
    requireCheck(tested === trustedWorkflowSha, 'BACKUP_SAFETY_SOURCE_NOT_ATTESTED');
  }
  const pause = () => new Promise(done => setTimeout(done, 15000));
  const deadline = Date.now() + 85 * 60 * 1000;
  const launch = runner => {
    const request = {ref: 'main', return_run_details: true, inputs: {operation: 'capture', release_run: parent, runner}};
    const result = backupGithubJson('DISPATCH', repository + '/actions/workflows/' + backupWorkflow + '/dispatches', token, {
      args: ['--method', 'POST', '--input', '-'], input: JSON.stringify(request)
    });
    requireCheck(validId(result?.workflow_run_id), 'BACKUP_DISPATCH_RUN_ID_MISSING');
    console.log('Backup run ' + result.workflow_run_id + ' queued for release ' + parent + ' using ' + runner);
    return result.workflow_run_id;
  };
  const getRun = id => waitForBackupRunIdentity(
    runId => backupGithubJson('RUN_READBACK', runPath + runId, token),
    {id, parent, workflowSha: trustedWorkflowSha}
  );
  const getJobs = run => backupGithubJson('JOB_INVENTORY', runPath + run.id + '/attempts/' + run.run_attempt + '/jobs?per_page=100', token);
  const inventory = readCompleteBackupInventory((page, perPage) => backupGithubJson('RUN_INVENTORY',
    repository + '/actions/workflows/' + backupWorkflow +
    '/runs?event=workflow_dispatch&branch=main&per_page=' + perPage + '&page=' + page, token));
  const previous = currentBackupRun(inventory, parent, trustedWorkflowSha);
  const policy = backupRunnerPolicy(env.RELEASE_BACKUP_RUNNER);
  const id = previous?.id ?? launch(policy.initial);
  let run = await getRun(id);
  while (run.status !== 'completed' && Date.now() < deadline) {
    await pause();
    run = await getRun(id);
  }
  requireCheck(run.status === 'completed' && run.conclusion === 'success', 'FRESH_AUTOMATIC_BACKUP_FAILED_OR_TIMED_OUT');
  const today = new Intl.DateTimeFormat('en-CA', {timeZone: 'Europe/Minsk'});
  requireFreshTime(run.run_started_at, Date.now() - maxEvidenceAge, Date.now());
  requireCheck(today.format(new Date(run.run_started_at)) === today.format(new Date()), 'PRODUCTION_BACKUP_NOT_FROM_RELEASE_DAY');
  const jobs = getJobs(run);
  const job = jobs.jobs?.find(entry => entry.name === 'capture-and-readback');
  requireCheck(validId(job?.id), 'BACKUP_CAPTURE_JOB_MISSING');
  const proof = parseBackupRestoreProof(await downloadBackupJobLog(job.id, token));
  verifyBackup(run, jobs, proof, {id, parent});
  return {runId: String(id), attempt: String(run.run_attempt), workflowSha: run.head_sha, ciphertextSha256: proof.ciphertextSha256};
}

export async function publicationEvidence(lock,env,options={}) {
  requireCheck(env.RELEASE_APPROVAL === approval(lock), 'OWNER_APPROVAL_FOR_EXACT_LOCK_REQUIRED');
  if (env.ORDINARY_UI_MODE === 'INTERFACE ONLY') {
    const {fetchOrdinaryEvidence} = await import('./ordinary-ui-evidence.mjs');
    return fetchOrdinaryEvidence(lock,env,options);
  }
  requireCheck(!env.ORDINARY_UI_MODE, 'INVALID_RELEASE_EVIDENCE_MODE');
  return fetchEvidence(lock,env,options);
}

export async function readinessEvidence(lock,env,options={}) {
  const {isReviewedSh92Pair}=await import('./locked-candidate-source-scope.mjs');
  if (isReviewedSh92Pair(lock)) {
    const {ordinaryReadiness}=await import('./ordinary-ui-evidence.mjs');
    return ordinaryReadiness(lock,env,options);
  }
  return fetchEvidence(lock,env,options);
}

async function main() {
  try {
    const env = process.env;
    const lock = readLock();
    switch (process.argv[2]) {
      case 'plan': {
        const current = await readCurrentSite();
        console.log(JSON.stringify(releasePlan(lock, current)));
        break;
      }
      case 'evidence':
        console.log(JSON.stringify(await publicationEvidence(lock, env, {report: item => console.error('RELEASE_EVIDENCE_STATUS ' + JSON.stringify(item))})));
        break;
      case 'readiness':
        console.log(JSON.stringify(await readinessEvidence(lock, env, {report: item => console.error('RELEASE_EVIDENCE_STATUS ' + JSON.stringify(item))})));
        break;
      case 'publication-backup':
      case 'backup': {
        if (process.argv[2] === 'publication-backup') verifyPublicationBackupSource(lock, env.BACKEND_RELEASE_TOKEN);
        const receipt = JSON.stringify(await dispatchBackup(env, lock));
        if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, 'receipt=' + receipt + '\n');
        console.log(receipt);
        break;
      }
      default:
        throw Error('INVALID_RELEASE_COMMAND');
    }
  } catch (error) {
    console.error(safeEvidenceError(error));
    process.exitCode = 1;
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) main();
