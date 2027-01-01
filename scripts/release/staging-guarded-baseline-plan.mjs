import {execFileSync} from 'node:child_process';
import {appendFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync} from 'node:fs';
import {dirname, join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {backend, digest, qaFunction, qaProject, qaRun, requireCheck, sha40, sha64, web} from './locked-release.mjs';
import {readOwner467AuthenticatedJson} from './owner-467-external-authorizer.mjs';
import {attestQaApi, attestRuntime, createStagingPair, stagingIdentityAssets, stagingPairBytes,
  stagingPairFile, verifyDownloadedHashes} from './locked-qa-runtime.mjs';
import {buildQaApi} from './locked-qa-package.mjs';
import {readReviewedOwner467CustodyLock, reviewedOwner467CustodyPins,
  owner467CustodyPinsDigest} from './locked-qa-owner467-build.mjs';
import {assertCandidateRuntimeScope, assertCandidateSourceScope} from './locked-candidate-source-scope.mjs';
import {captureRoot, live, stagingFiles} from './locked-pages-assets.mjs';
import {verifyRootFiles} from './locked-qa-pages-rollback.mjs';
import {manualAssetDigests} from './locked-qa-manual-staging.mjs';
import {githubPagesRequest, readGuardedPagesArtifact, verifyGuardedPagesWindow, verifyGuardedQaPatWindow, verifyPagesWindowBinding} from './staging-pages-window.mjs';
import {verifyQaPatBinding} from './staging-qa-pat-window.mjs';

const main = 'refs/heads/main';
const workflow = '.github/workflows/locked-qa-staging.yml';
const workflowId = 430050506;
const repositoryId = 1437417858;
const owner = 'hakaru4i-afk';
const ownerId = 349383214;
const runTitle = 'Guarded Staging baseline plan / ';
const applyTitle = 'Guarded Staging baseline install / ';
const apiWriteUrl = 'https://api.supabase.com/v1/projects/' + qaProject + '/functions/deploy?slug=' + qaFunction;
const manifestPath = 'production-release-manifest.json';
const stateFile = 'guarded-baseline-install-state.json';
const minLeaseMs = 5 * 60_000;
const pagesHandoffMaxAge = 3 * 60_000;
const reviewPath = 'release/guarded-baseline-bootstrap-review.v1.json';
const verifierPath = 'scripts/release/staging-write-window-evidence.mjs';
const selectorKey = 'guarded_baseline_receipt';
const deploymentPattern = new RegExp('^' + qaProject + '_[a-f0-9-]{36}_[1-9][0-9]{0,14}$');
const targetKeys = ['frontendSha', 'frontendTree', 'backendSha', 'backendTree', 'entrySha256', 'configSha256'];
const baselineKeys = ['schemaVersion', 'scope', 'project', 'apiFunction', 'qaRun', 'frontendSha',
  'backendSha', 'apiDeploymentId', 'apiBundleSha256', 'entrySha256', 'configSha256'];
const exact = (record, keys) => record && typeof record === 'object' && !Array.isArray(record) &&
  Object.keys(record).length === keys.length && keys.every(key => Object.hasOwn(record, key));
const identical = (actual, expected, keys) => exact(actual, keys) && keys.every(key => actual[key] === expected[key]);
const positive = value => Number.isSafeInteger(value) && value > 0;
const validDigest = (value, pattern) => typeof value === 'string' && pattern.test(value) && /[1-9a-f]/.test(value);
const check = (ok, code) => requireCheck(ok, 'GUARDED_BASELINE_PLAN_' + code);
const sourceGit = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], {
  encoding: 'utf8', maxBuffer: 64 * 1024, stdio: ['ignore', 'pipe', 'ignore'],
}).trim();

export function baselinePlanInvocation(env, event) {
  const {inputs} = event ?? {};
  const selector = inputs?.[selectorKey];
  const match = typeof selector === 'string' &&
    /^([1-9][0-9]{0,15}):([1-9][0-9]{0,15}):([a-f0-9]{64})$/.exec(selector);
  const runId = Number(env.GITHUB_RUN_ID);
  const apply = inputs?.guarded_baseline_apply === true || inputs?.guarded_baseline_apply === 'true';
  check(env.GITHUB_ACTIONS === 'true' && env.GITHUB_REPOSITORY === web &&
    env.GITHUB_REPOSITORY_ID === String(repositoryId) && env.GITHUB_EVENT_NAME === 'workflow_dispatch' &&
    env.GITHUB_REF === main && env.GITHUB_REF_PROTECTED === 'true' && env.GITHUB_ACTOR === owner &&
    env.GITHUB_ACTOR_ID === String(ownerId) && env.GITHUB_TRIGGERING_ACTOR === owner &&
    env.GITHUB_WORKFLOW_REF === web + '/' + workflow + '@' + main &&
    env.GITHUB_WORKFLOW_SHA === env.GITHUB_SHA && validDigest(env.GITHUB_SHA, sha40) &&
    (apply ? ['apply-guarded-baseline','publish-guarded-baseline-pages','verify-guarded-baseline'].includes(env.GITHUB_JOB) :
      env.GITHUB_JOB === 'plan-guarded-baseline') && env.GITHUB_RUN_ATTEMPT === '1' &&
    env.RUNNER_ENVIRONMENT === 'self-hosted' && env.RUNNER_OS === 'macOS' && env.RUNNER_ARCH === 'ARM64' &&
    env.QA_BROKER_WINDOW === '' && positive(runId) && /^[1-9][0-9]{0,15}$/.test(env.GITHUB_RUN_ID) &&
    ['main', main].includes(event?.ref) && inputs?.confirmation === 'STAGING ONLY' &&
    match && positive(Number(match[1])) && positive(Number(match[2])) && validDigest(match[3], sha64) &&
    Object.entries(inputs).every(([key, value]) => ['confirmation', selectorKey].includes(key) || key === 'guarded_baseline_apply' && apply ||
      ['', false, 'false', null].includes(value)), 'CONTEXT');
  return {selector, runId, issuerRunId: Number(match[1]), artifactId: Number(match[2]),
    archiveSha256: match[3], workflowSha: env.GITHUB_SHA, ...(apply ? {apply:true} : {})};
}

export function validateBaselinePlanReview(review) {
  const {issuer, baseline, target} = review ?? {};
  check(exact(review, ['schemaVersion', 'issuerCommit', 'issuer', 'baseline', 'target']) &&
    review.schemaVersion === 1 && validDigest(review.issuerCommit, sha40) &&
    issuer && Array.isArray(issuer.sourceFiles) && issuer.sourceFiles.filter(
      item => item?.path === verifierPath && validDigest(item.blob, sha40)).length === 1 &&
    exact(baseline, baselineKeys) && baseline.schemaVersion === 1 &&
    baseline.scope === 'isolated-storage-legacy-predecessor' &&
    baseline.project === qaProject && baseline.apiFunction === qaFunction && baseline.qaRun === qaRun &&
    deploymentPattern.test(baseline.apiDeploymentId ?? '') &&
    ['frontendSha', 'backendSha'].every(key => validDigest(baseline[key], sha40)) &&
    ['apiBundleSha256', 'entrySha256', 'configSha256'].every(key => validDigest(baseline[key], sha64)) &&
    (exact(target, targetKeys) && targetKeys.slice(4).every(key => validDigest(target[key], sha64)) &&
      target.entrySha256 !== baseline.entrySha256 || exact(target, targetKeys.slice(0, 4))) &&
    targetKeys.slice(0, 4).every(key => validDigest(target[key], sha40)) &&
    target.backendSha !== baseline.backendSha, 'REVIEW');
  return review;
}

function requireFreshCutoff(evidence, invocation, now) {
  const cutoff = evidence?.cutoff;
  const observed = Date.parse(cutoff?.observedAt);
  const expires = Date.parse(cutoff?.expiresAt);
  check(cutoff?.purpose === 'baseline-bootstrap' && cutoff.stageWorkflowSha === invocation.workflowSha &&
    cutoff.consumerRunId === null &&
    [cutoff.id, cutoff.windowId].every(value => typeof value === 'string' && /^[a-zA-Z0-9_.:-]{1,120}$/.test(value)) &&
    positive(cutoff.epoch) && observed <= now && now < expires &&
    observed >= Date.parse(evidence.run?.run_started_at) && Date.parse(evidence.run?.updated_at) <= now, 'CUTOFF');
  return cutoff;
}

function verifyNativeRun(run, invocation) {
  const sameRepository = repo => repo?.id === repositoryId && repo.full_name === web;
  const sameOwner = user => user?.id === ownerId && user.login === owner;
  check(run?.id === invocation.runId && run.workflow_id === workflowId && run.path === workflow &&
    run.head_sha === invocation.workflowSha && run.head_branch === 'main' && run.event === 'workflow_dispatch' &&
    run.run_attempt === 1 && run.status === 'in_progress' && run.conclusion === null &&
    run.display_title === (invocation.apply ? applyTitle : runTitle) + invocation.selector &&
    [run.repository, run.head_repository].every(sameRepository) &&
    [run.actor, run.triggering_actor].every(sameOwner), 'NATIVE_RUN');
}

async function verifyNativeConsumer(invocation, issuedRun, read) {
  const query = new URLSearchParams({branch: 'main', event: 'workflow_dispatch', per_page: '50',
    created: '>=' + issuedRun.run_started_at});
  const [run, inventory] = await Promise.all([
    read('/actions/runs/' + invocation.runId),
    read('/actions/workflows/' + workflowId + '/runs?' + query),
  ]);
  verifyNativeRun(run, invocation);
  check(Date.parse(run.created_at) >= Date.parse(issuedRun.updated_at) &&
    Array.isArray(inventory?.workflow_runs) && inventory.total_count === inventory.workflow_runs.length &&
    inventory.total_count <= 50, 'NATIVE_INVENTORY');
  const matching = inventory.workflow_runs.filter(candidate => candidate.display_title === run.display_title);
  check(matching.length === 1 && matching[0].id === invocation.runId, 'RECEIPT_ALREADY_USED');
}

export async function buildGuardedBaselinePlan({review, invocation, loadEvidence, verifyLive, readConsumer, now = Date.now}) {
  validateBaselinePlanReview(review);
  const evidence = await loadEvidence(review.issuer, invocation);
  check(evidence?.run?.id === invocation.issuerRunId && evidence.run.head_sha === review.issuerCommit &&
    evidence.run.run_attempt === 1 && evidence.run.conclusion === 'success' &&
    identical(evidence.baseline, review.baseline, baselineKeys) &&
    exact(evidence.target, targetKeys) &&
    Object.entries(review.target).every(([key,value]) => evidence.target[key] === value) &&
    targetKeys.slice(4).every(key => validDigest(evidence.target[key], sha64)) &&
    evidence.target.entrySha256 !== review.baseline.entrySha256, 'EXACT_PACKAGE');
  const cutoff = requireFreshCutoff(evidence, invocation, now());
  const writeWindow = evidence.writeWindow;
  check(writeWindow?.epoch === cutoff.epoch && writeWindow.cutoffId === cutoff.id &&
    writeWindow.windowId === cutoff.windowId && writeWindow.markerValue === 'closed:' + cutoff.epoch &&
    validDigest(writeWindow.cutoffEvidenceSha256, sha64) &&
    validDigest(writeWindow.rollbackPackageSha256, sha64) &&
    validDigest(writeWindow.rollbackRestoreEvidenceSha256, sha64), 'WRITE_WINDOW');
  const plan = {
    schemaVersion: 1,
    state: 'AUTHENTICATED_BASELINE_INSTALL_PLAN',
    surface: 'staging',
    runId: invocation.runId,
    workflowSha: invocation.workflowSha,
    issuerRunId: invocation.issuerRunId,
    issuerCommit: review.issuerCommit,
    issuerArtifactId: invocation.artifactId,
    issuerArchiveSha256: invocation.archiveSha256,
    cutoff: {id: cutoff.id, epoch: cutoff.epoch, windowId: cutoff.windowId, expiresAt: cutoff.expiresAt},
    baseline: review.baseline,
    target: evidence.target,
    cutoffEvidenceSha256: writeWindow.cutoffEvidenceSha256,
    rollbackPackageSha256: writeWindow.rollbackPackageSha256,
    rollbackRestoreEvidenceSha256: writeWindow.rollbackRestoreEvidenceSha256,
    packageBytesVerified: false,
    applyAuthorized: false,
    productionAuthorized: false,
  };
  const allowance = evidence.quota?.meters?.find(meter => meter.name === 'github-artifact-bytes');
  // Budget for the serialized plan plus the overhead of a single small ZIP member.
  check(evidence.quota?.spendCapMicros === 0 && allowance?.plannedUpperBound >=
    Buffer.byteLength(JSON.stringify(plan) + '\n') + 512 &&
    allowance.plannedUpperBound <= allowance.includedRemaining, 'ARTIFACT_BUDGET');
  await verifyNativeConsumer(invocation, evidence.run, readConsumer);
  check(await verifyLive(evidence) === evidence, 'LIVE_BOUNDARY');
  requireFreshCutoff(evidence, invocation, now());
  return plan;
}

export function verifyGuardedBaselinePackage(target, entry, config) {
  check(Buffer.isBuffer(entry) && Buffer.isBuffer(config) &&
    digest(entry) === target.entrySha256 && digest(config) === target.configSha256, 'PACKAGE_BYTES');
  return {entrySha256: target.entrySha256, configSha256: target.configSha256};
}

function previousVersion(baseline) {
  return Number(baseline.apiDeploymentId.split('_')[2]);
}

function requireApplyLease(evidence, now, minimum) {
  const {applyLease: lease, cutoff, baseline} = evidence;
  check(lease?.mode === 'exclusive-staging-api-and-pages-writer' &&
    lease.releaseMode === 'explicit-after-terminal-readback' &&
    lease.expectedDeploymentId === baseline.apiDeploymentId && lease.cutoffId === cutoff.id &&
    lease.epoch === cutoff.epoch && lease.stageWorkflowSha === cutoff.stageWorkflowSha &&
    validDigest(lease.targetBundleSha256, sha64) && validDigest(lease.evidenceSha256, sha64) &&
    Date.parse(lease.exclusiveUntil) >= Date.parse(cutoff.expiresAt) &&
    Date.parse(cutoff.expiresAt) - now >= minimum, 'PROVIDER_EXCLUSIVE_LEASE_REQUIRED');
  verifyPagesWindowBinding(lease.pagesWindow,cutoff);
  verifyQaPatBinding(lease.qaPatWindow,cutoff);
  return lease;
}

function requireInstalledDeployment(evidence, lease, deployment) {
  const previousId = evidence.baseline.apiDeploymentId.split('_')[1];
  check(deployment?.project === qaProject && deployment.function === qaFunction &&
    deployment.id === previousId && deployment.version === previousVersion(evidence.baseline) + 1 &&
    deployment.bundle === lease.targetBundleSha256, 'INSTALL_OUTCOME_UNVERIFIED');
}

// Only an independently authenticated window can reach this executor. A failed
// or interrupted POST never permits a second POST or restoring the legacy API.
export async function installGuardedBaseline({
  evidence, invocation, entry, config, preflight, recordAttempt, submit, readInstalled, now = Date.now,
}) {
  check(invocation.apply === true && evidence.cutoff.stageWorkflowSha === invocation.workflowSha, 'INSTALL_CONTEXT');
  const lease = requireApplyLease(evidence, now(), minLeaseMs);
  verifyGuardedBaselinePackage(evidence.target, entry, config);
  await preflight();
  requireApplyLease(evidence, now(), minLeaseMs);
  await recordAttempt();
  try { await submit(entry, config); }
  catch { /* The provider may have committed before returning an error. Only read-back can settle it. */ }
  let deployment;
  try {
    deployment = await readInstalled();
    requireInstalledDeployment(evidence, lease, deployment);
    requireApplyLease(evidence, now(), 1);
  } catch {
    throw Error('GUARDED_BASELINE_PLAN_INSTALL_OUTCOME_UNVERIFIED');
  }
  return deployment;
}

function assertTargetSources(frontend, backendDir, target) {
  const pair = {frontendSha:target.frontendSha, backendSha:target.backendSha};
  for (const [dir, sha, tree, role] of [
    [frontend, target.frontendSha, target.frontendTree, 'frontend'],
    [backendDir, target.backendSha, target.backendTree, 'backend'],
  ]) {
    check(sourceGit(dir,'rev-parse','HEAD') === sha &&
      !sourceGit(dir,'status','--porcelain','--untracked-files=all'), 'INSTALL_SOURCE_DIRTY');
    sourceGit(dir,'merge-base','--is-ancestor',sha,'refs/remotes/origin/main');
    check(assertCandidateSourceScope(dir, sha, role) === tree, 'INSTALL_SOURCE_TREE');
  }
  return pair;
}

async function verifyManualUnchanged(frontend) {
  for (const [name, sha] of Object.entries(manualAssetDigests(frontend))) {
    const path = name.endsWith('/index.html') ? name.slice(0,-'index.html'.length) : name;
    check(digest(await live(path)) === sha, 'MANUAL_STAGING_CHANGED');
  }
}

function providerSubmit(token, entry, config) {
  const form = new FormData();
  form.set('metadata',JSON.stringify({name:qaFunction,entrypoint_path:'index.ts',import_map_path:'deno.json',verify_jwt:false}));
  form.append('file',new Blob([entry],{type:'application/octet-stream'}),'index.ts');
  form.append('file',new Blob([config],{type:'application/octet-stream'}),'deno.json');
  return fetch(apiWriteUrl, {
    method:'POST', headers:{Authorization:'Bearer ' + token}, redirect:'error',
    signal:AbortSignal.timeout(90_000), body:form,
  });
}

function installedEvidence(evidence, deployment) {
  return {...evidence, baseline:{...evidence.baseline,
    apiDeploymentId:[qaProject,deployment.id,deployment.version].join('_'),apiBundleSha256:deployment.bundle,
    entrySha256:evidence.target.entrySha256, configSha256:evidence.target.configSha256,
  }};
}

function budgetForInstall(evidence, files, entryBytes) {
  const quota = new Map(evidence.quota.meters.map(row => [row.name,row.plannedUpperBound]));
  const cost = [...files.values()].reduce((total, bytes) => total + bytes.length + 1024, 0);
  check(quota.get('github-artifact-bytes') >= cost && quota.get('supabase-edge-invocations') >= 4 &&
    quota.get('supabase-egress') >= 4 * entryBytes, 'INSTALL_BUDGET');
}

function snapshots(files) {
  const entries = [...files].sort(([a],[b]) => a.localeCompare(b));
  return {manifest:digest(files.get(manifestPath)), files:Object.fromEntries(entries.map(([name,bytes]) => [name,digest(bytes)]))};
}

function capturePages(out, root, stage) {
  mkdirSync(out);
  for (const [name,bytes] of [...root,...stage,['.nojekyll',Buffer.alloc(0)]]) {
    const path = join(out,name);
    mkdirSync(dirname(path),{recursive:true});
    writeFileSync(path,bytes,{flag:'wx'});
  }
}

function buildWithoutReadCredentials(backendDir,apiDir,pair) {
  const names = ['BACKEND_QA_READ_TOKEN','FQ_TASK25_DB_READ_TOKEN'];
  const prior = names.map(name=>process.env[name]);
  for (const name of names) delete process.env[name];
  try { return buildQaApi(backendDir,apiDir,pair); }
  finally {
    for (const [index,name] of names.entries()) if (prior[index] !== undefined) process.env[name] = prior[index];
  }
}

function verifyPreparedFiles(directory, hashes, prefix = '', seen = new Set()) {
  for (const entry of readdirSync(directory,{withFileTypes:true})) {
    const relative = prefix + entry.name;
    if (entry.isDirectory()) {
      verifyPreparedFiles(join(directory,entry.name),hashes,relative+'/',seen);
    } else {
      check(entry.isFile() && Object.hasOwn(hashes,relative) &&
        digest(readFileSync(join(directory,entry.name))) === hashes[relative], 'PAGES_PACKAGE_CHANGED');
      seen.add(relative);
    }
  }
  if (prefix === '') check(seen.size === Object.keys(hashes).length,'PAGES_PACKAGE_CHANGED');
}

async function verifyPublishedPages(state) {
  const assets = Object.entries(state.pagesHashes).filter(([name])=>name.startsWith('test/'));
  check(assets.some(([name])=>name === 'test/'+stagingPairFile),'PAGES_PACKAGE_INCOMPLETE');
  let next = 0;
  await Promise.all(Array.from({length:6},async ()=>{
    while (next < assets.length) {
      const [name,sha] = assets[next++];
      check(digest(await live(name)) === sha, 'SERVED_STAGING_ASSET_CHANGED');
    }
  }));
}

function requireBuildForInstall(proof, pair, custodyPins, target) {
  check(proof.sourceCommit === pair.backendSha && proof.fqR01SchemaRequired === false &&
    proof.rfqSchemaRequired === false && proof.owner467CustodyPinsSha256 === owner467CustodyPinsDigest(custodyPins) &&
    proof.entrySha256 === target.entrySha256 && proof.configSha256 === target.configSha256, 'INSTALL_BUILD_PROOF');
}

function readReview(control, workflowSha) {
  check(sourceGit(control, 'rev-parse', 'HEAD') === workflowSha, 'FRONTEND_CONTROL');
  const entry = sourceGit(control, 'ls-tree', workflowSha, '--', reviewPath);
  check(/^100644 blob [a-f0-9]{40}\trelease\/guarded-baseline-bootstrap-review\.v1\.json$/.test(entry), 'REVIEW_REQUIRED');
  return validateBaselinePlanReview(JSON.parse(sourceGit(control, 'show', workflowSha + ':' + reviewPath)));
}

function requireProtectedBranch(branch, sha) {
  check(branch?.name === 'main' && branch.protected === true && branch.commit?.sha === sha, 'PROTECTED_BRANCH_CHANGED');
}

async function requirePublishedPredecessor(baseline) {
  const pair = JSON.parse(await live('test/' + stagingPairFile));
  check(pair.environment === 'staging' && pair.productionAuthorized === false &&
    pair.frontendSha === baseline.frontendSha && pair.backendSha === baseline.backendSha &&
    pair.apiProject === qaProject && pair.apiFunction === qaFunction &&
    pair.apiDeploymentId === baseline.apiDeploymentId && pair.apiBundleSha256 === baseline.apiBundleSha256,
  'PREDECESSOR_PAGES_CHANGED');
}

export function verifyFreshPagesHandoff(handoff, now) {
  const verified = Date.parse(handoff.checkedAt);
  check(Number.isFinite(verified) && verified <= now && now-verified <= pagesHandoffMaxAge &&
    Date.parse(handoff.expiresAt)-now >= 2*60_000,'PAGES_HANDOFF_EXPIRED_OR_CHANGED');
}

export async function verifyInstalledPublicApi(handoff, fetcher = fetch) {
  const response = await fetcher('https://'+qaProject+'.supabase.co/functions/v1/'+qaFunction+'/health',{
    redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15_000),
  });
  const health = response.ok && await response.json();
  check(health?.ok === true && health.projectRef === qaProject && health.qaRun === qaRun &&
    health.environment === 'staging' && health.backendSha === handoff.backendSha &&
    health.deploymentId === handoff.deploymentId,'PUBLISH_API_IDENTITY_DRIFT');
}

async function mainPlan([command, control, privateControl, output, frontend, backendDir], env) {
  if (command === 'verify-package') {
    const {target} = readReview(control, sourceGit(control, 'rev-parse', 'HEAD'));
    const verified = verifyGuardedBaselinePackage(target, readFileSync(join(privateControl, 'index.ts')),
      readFileSync(join(privateControl, 'deno.json')));
    console.log('GUARDED_BASELINE_LOCAL_PACKAGE_MATCH ' + JSON.stringify(verified));
    return;
  }
  const invocation = baselinePlanInvocation(env, JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8')));
  const review = readReview(control, invocation.workflowSha);
  const selected = {id:invocation.runId,title:applyTitle+invocation.selector};
  const verifyPages = (binding, phase) => verifyGuardedPagesWindow({
    github:githubPagesRequest(env.GITHUB_TOKEN), binding, expectedRun:selected, phase,
  });
  const verifyQa = binding => verifyGuardedQaPatWindow({
    github:githubPagesRequest(env.GITHUB_TOKEN), binding, expectedRun:selected,
  });
  if (command === 'pages-handoff') {
    check(invocation.apply && env.GITHUB_JOB === 'publish-guarded-baseline-pages', 'PAGES_CONTEXT');
    const handoff = JSON.parse(readFileSync(join(output,'guarded-baseline-pages-handoff.json')));
    check(handoff.runId === invocation.runId && handoff.workflowSha === invocation.workflowSha &&
      handoff.issuerArchiveSha256 === invocation.archiveSha256 && handoff.productionAuthorized === false &&
      handoff.pagesWindow?.stageWorkflowSha === invocation.workflowSha &&
      handoff.pagesWindow?.cutoffId === handoff.cutoffId && handoff.pagesWindow?.epoch === handoff.epoch &&
      validDigest(handoff.cutoffEvidenceSha256,sha64) && handoff.backendSha === review.target.backendSha &&
      deploymentPattern.test(handoff.deploymentId ?? ''), 'PAGES_HANDOFF_EXPIRED_OR_CHANGED');
    verifyFreshPagesHandoff(handoff,Date.now());
    verifyQaPatBinding(handoff.qaPatWindow,{stageWorkflowSha:invocation.workflowSha,id:handoff.cutoffId,epoch:handoff.epoch});
    const nativeArtifact = await readGuardedPagesArtifact(githubPagesRequest(env.GITHUB_TOKEN),invocation.runId,handoff.pagesArtifact.id);
    check(nativeArtifact.digest === handoff.pagesArtifact.digest && nativeArtifact.size === handoff.pagesArtifact.size,
      'PAGES_ARTIFACT_CHANGED');
    await Promise.all([
      verifyRootFiles(await captureRoot(),handoff.root),
      verifyPages(handoff.pagesWindow,'publishing-pages'),
      verifyQa(handoff.qaPatWindow),
    ]);
    await verifyInstalledPublicApi(handoff);
    verifyFreshPagesHandoff(handoff,Date.now());
    return;
  }
  if (command === 'resolve') {
    check(env.GITHUB_JOB !== 'publish-guarded-baseline-pages', 'PAGES_CONTEXT');
    appendFileSync(env.GITHUB_OUTPUT, 'issuer=' + review.issuerCommit + '\n' +
      'frontend=' + review.target.frontendSha + '\nbackend=' + review.target.backendSha + '\n');
    return;
  }
  const followingApply = ['before-pages', 'finalize'].includes(command);
  const permitted = invocation.apply ?
    env.GITHUB_JOB === 'verify-guarded-baseline' && command === 'finalize' ||
      env.GITHUB_JOB === 'apply-guarded-baseline' && ['apply','before-pages'].includes(command) :
    command === 'plan';
  check(permitted &&
    privateControl && output && env.GITHUB_TOKEN && env.BACKEND_QA_READ_TOKEN &&
    env.SUPABASE_ACCESS_TOKEN && env.FQ_TASK25_DB_READ_TOKEN, 'CREDENTIAL_SCOPE');
  const privateRead = path => readOwner467AuthenticatedJson('https://api.github.com/repos/' + backend + path, env.BACKEND_QA_READ_TOKEN, fetch);
  const readConsumer = path => readOwner467AuthenticatedJson('https://api.github.com/repos/' + web + path, env.GITHUB_TOKEN, fetch);
  async function requireHeads() {
    const [frontendMain, backendMain] = await Promise.all([readConsumer('/branches/main'), privateRead('/branches/main')]);
    requireProtectedBranch(frontendMain, invocation.workflowSha);
    requireProtectedBranch(backendMain, review.issuerCommit);
  }
  await requireHeads();
  const {blob} = review.issuer.sourceFiles.find(record => record.path === verifierPath);
  check(sourceGit(privateControl, 'rev-parse', 'HEAD') === review.issuerCommit &&
    sourceGit(privateControl, 'rev-parse', review.issuerCommit + ':' + verifierPath) === blob &&
    !sourceGit(privateControl, 'status', '--porcelain', '--untracked-files=all', '--', 'scripts/release', 'src/transport-application'), 'ISSUER_CONTROL');
  const {readVerifiedWriteWindow, verifyLiveWriteWindow} = await import(pathToFileURL(resolve(privateControl, verifierPath)));
  let authenticated;
  const readWindow = (evidence) => verifyLiveWriteWindow({
    evidence, managementToken: env.SUPABASE_ACCESS_TOKEN, catalogToken: env.FQ_TASK25_DB_READ_TOKEN,
    verifySource: verifyDownloadedHashes,
  });
  const state = followingApply ? JSON.parse(readFileSync(join(output,stateFile))) : null;
  const plan = await buildGuardedBaselinePlan({
    review, invocation, readConsumer,
    loadEvidence: async (policy, binding) => {
      authenticated = await readVerifiedWriteWindow({
        policy, runId: binding.issuerRunId, token: env.BACKEND_QA_READ_TOKEN,
        binding: {artifactId: binding.artifactId, archiveSha256: binding.archiveSha256},
      });
      return authenticated;
    },
    verifyLive: async evidence => {
      if (state) {
        const lease = requireApplyLease(evidence,Date.now(),1);
        check(state.runId === invocation.runId && state.issuerArchiveSha256 === invocation.archiveSha256 &&
          state.cutoffEvidenceSha256 === evidence.writeWindow.cutoffEvidenceSha256 &&
          state.pagesControlSha256 === lease.pagesWindow.controlSha256 &&
          state.qaPatControlSha256 === lease.qaPatWindow.controlSha256, 'INSTALL_STATE_DRIFT');
        requireInstalledDeployment(evidence,lease,state.deployment);
        await readWindow(installedEvidence(evidence,state.deployment));
      } else await readWindow(evidence);
      return evidence;
    },
  });
  await requireHeads();
  const bytes = JSON.stringify(plan) + '\n';
  if (command === 'plan') {
    writeFileSync(join(output, 'guarded-baseline-install-plan.json'), bytes, {flag: 'wx', mode: 0o600});
    console.log('GUARDED_BASELINE_PLAN_VERIFIED ' + digest(bytes));
    return;
  }
  const target = authenticated.target;
  const lease = requireApplyLease(authenticated,Date.now(),followingApply ? 1 : minLeaseMs);
  const pair = assertTargetSources(frontend,backendDir,target);
  const registered = readReviewedOwner467CustodyLock(control);
  check(registered.frontendSha === pair.frontendSha && registered.backendSha === pair.backendSha, 'INSTALL_GUARDED_PAIR_REQUIRED');
  const custodyPins = reviewedOwner467CustodyPins(pair,control);
  check(custodyPins?.workflowSha === invocation.workflowSha, 'INSTALL_GUARDED_BUILD_REQUIRED');
  if (followingApply) {
    requireBuildForInstall(state.proof,pair,custodyPins,target);
    requireInstalledDeployment(authenticated,lease,state.deployment);
    if (command === 'before-pages') {
      check(Date.parse(authenticated.cutoff.expiresAt) - Date.now() >= 2 * 60_000, 'PAGES_WINDOW_TOO_SHORT');
      await verifyRootFiles(await captureRoot(),state.root);
      verifyPreparedFiles(join(output,'pages'),state.pagesHashes);
      const pagesArtifact = await readGuardedPagesArtifact(githubPagesRequest(env.GITHUB_TOKEN),invocation.runId,
        Number(env.GUARDED_PAGES_ARTIFACT_ID));
      await requireHeads();
      await Promise.all([verifyPages(lease.pagesWindow,'before-pages'),verifyQa(lease.qaPatWindow)]);
      await readWindow(installedEvidence(authenticated,state.deployment));
      requireApplyLease(authenticated,Date.now(),2 * 60_000);
      writeFileSync(join(output,'guarded-baseline-pages-handoff.json'),JSON.stringify({
        runId:invocation.runId, workflowSha:invocation.workflowSha, issuerArchiveSha256:invocation.archiveSha256,
        cutoffEvidenceSha256:plan.cutoffEvidenceSha256, cutoffId:authenticated.cutoff.id, epoch:authenticated.cutoff.epoch,
        pagesWindow:lease.pagesWindow, qaPatWindow:lease.qaPatWindow, pagesArtifact,
        backendSha: pair.backendSha,
        deploymentId: [qaProject,state.deployment.id,state.deployment.version].join('_'),
        root:state.root, checkedAt:new Date().toISOString(), expiresAt:authenticated.cutoff.expiresAt,
        productionAuthorized:false,
      })+'\n',{flag:'wx',mode:0o600});
      return;
    }
    const attested = await attestRuntime(pair,frontend,state.proof,env.SUPABASE_ACCESS_TOKEN,state.deployment);
    await verifyPublishedPages(state);
    await verifyManualUnchanged(frontend);
    await verifyRootFiles(await captureRoot(),state.root);
    await readWindow(installedEvidence(authenticated,state.deployment));
    await requireHeads();
    const [{terminalDeployment:pagesDeployment}] = await Promise.all([
      verifyPages(lease.pagesWindow,'after-pages'),verifyQa(lease.qaPatWindow),
    ]);
    const handoff = JSON.parse(readFileSync(join(output,'guarded-baseline-pages-handoff.json')));
    const artifact = await readGuardedPagesArtifact(githubPagesRequest(env.GITHUB_TOKEN),invocation.runId,handoff.pagesArtifact.id);
    check(pagesDeployment?.state === 'SUCCESS' && artifact.digest === handoff.pagesArtifact.digest &&
      handoff.pagesWindow.controlSha256 === lease.pagesWindow.controlSha256 &&
      handoff.qaPatWindow.controlSha256 === lease.qaPatWindow.controlSha256,'PAGES_TERMINAL_EVIDENCE');
    requireApplyLease(authenticated,Date.now(),1);
    writeFileSync(join(output,'guarded-baseline-installed.json'),JSON.stringify({
      scope:'guarded-staging-baseline-install', runId:invocation.runId, workflowSha:invocation.workflowSha,
      cutoffId:authenticated.cutoff.id, closedEpoch:authenticated.cutoff.epoch, cutoffEvidenceSha256:plan.cutoffEvidenceSha256,
      package:state.proof, deployment:state.deployment, activeRuntimePair:attested.activeRuntimePair,
      pagesControlSha256:lease.pagesWindow.controlSha256, qaPatControlSha256:lease.qaPatWindow.controlSha256,
      pagesDeployment, pagesArtifact:artifact,
      pagesBytesSha256:digest(JSON.stringify(state.pagesHashes)), writeReopenAuthorized:false,
      review:{
        schemaVersion:1, scope:'isolated-storage-all-application-write-rollback', project:qaProject, apiFunction:qaFunction, qaRun,
        ...pair, apiDeploymentId:[qaProject,state.deployment.id,state.deployment.version].join('_'),
        apiBundleSha256:state.deployment.bundle, entrySha256:target.entrySha256, configSha256:target.configSha256,
      }, productionAuthorized:false,
    })+'\n',{flag:'wx',mode:0o600});
    return;
  }
  const apiDir = join(output,'guarded-api');
  const proof = buildWithoutReadCredentials(backendDir,apiDir,pair);
  requireBuildForInstall(proof,pair,custodyPins,target);
  const entry = readFileSync(join(apiDir,'index.ts')), config = readFileSync(join(apiDir,'deno.json'));
  assertCandidateRuntimeScope(entry);
  const root = await captureRoot(), stage = stagingFiles(frontend);
  budgetForInstall(authenticated,new Map([...root,...stage]),entry.length);
  await verifyManualUnchanged(frontend);
  const expected = {project:qaProject, function:qaFunction, id:authenticated.baseline.apiDeploymentId.split('_')[1],
    version:previousVersion(authenticated.baseline)+1, bundle:lease.targetBundleSha256};
  stage.set('test/'+stagingPairFile,stagingPairBytes(createStagingPair(pair,expected,stagingIdentityAssets(frontend))));
  capturePages(join(output,'pages'),root,stage);
  const pagesHashes = Object.fromEntries([...root,...stage,['.nojekyll',Buffer.alloc(0)]].map(([name,content])=>[name,digest(content)]));
  verifyPreparedFiles(join(output,'pages'),pagesHashes);
  const deployment = await installGuardedBaseline({
    evidence:authenticated, invocation, entry, config,
    preflight: async () => {
      await requireHeads();
      await requirePublishedPredecessor(authenticated.baseline);
      await Promise.all([verifyPages(lease.pagesWindow,'before-pages'),verifyQa(lease.qaPatWindow)]);
      check(digest(await live(manifestPath)) === digest(root.get(manifestPath)), 'PRODUCTION_ROOT_CHANGED');
      await readWindow(authenticated);
    },
    recordAttempt: () => {
      writeFileSync(join(output,'provider-submit-once.json'),JSON.stringify({
        runId:invocation.runId, cutoffId:authenticated.cutoff.id, expectedDeployment:authenticated.baseline.apiDeploymentId,
        target:authenticated.target, leaseEvidenceSha256:lease.evidenceSha256,
      })+'\n',{flag:'wx',mode:0o600});
    },
    submit:(entryBytes, configBytes) => providerSubmit(env.SUPABASE_ACCESS_TOKEN,entryBytes,configBytes),
    readInstalled: async () => {
      const result = await attestQaApi(pair,proof,env.SUPABASE_ACCESS_TOKEN,expected);
      requireInstalledDeployment(authenticated,lease,result);
      await Promise.all([readWindow(installedEvidence(authenticated,result)),verifyQa(lease.qaPatWindow)]);
      const denial = await fetch('https://'+qaProject+'.supabase.co/functions/v1/'+qaFunction+'/api/owner-register-execution?register=remarks',
        {redirect:'error', signal:AbortSignal.timeout(15000), cache:'no-store'});
      check([401,403].includes(denial.status), 'PRIVATE_ROUTE_NOT_DENIED');
      return result;
    },
  });
  writeFileSync(join(output,stateFile),JSON.stringify({
    runId:invocation.runId, issuerArchiveSha256:invocation.archiveSha256, cutoffEvidenceSha256:plan.cutoffEvidenceSha256,
    proof, deployment, root:snapshots(root), pagesHashes, pagesControlSha256:lease.pagesWindow.controlSha256,
    qaPatControlSha256:lease.qaPatWindow.controlSha256,
  })+'\n',{flag:'wx',mode:0o600});
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  mainPlan(process.argv.slice(2), process.env).catch(error => {
    console.error(/^(?:GUARDED_BASELINE_PLAN|STAGING_WRITE_WINDOW|STAGING_PAGES_WINDOW|STAGING_PAGES_INVENTORY|STAGING_QA_PAT)_[A-Z0-9_]+$/.test(error.message) ?
      error.message : 'GUARDED_BASELINE_PLAN_EVIDENCE_UNAVAILABLE');
    process.exitCode = 1;
  });
}
