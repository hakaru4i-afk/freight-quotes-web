import {digest, qaFunction, qaProject, sha40, sha64, web} from './locked-release.mjs';
import {qaInputSha256, verifyQaPackageProof} from './locked-qa-package.mjs';
import {stagingArtifact, verifyStagingProof, verifyStagingRun} from './locked-qa-provenance.mjs';
import {attestRuntime} from './locked-qa-runtime.mjs';
import {ownerSingleIntakeScope} from './locked-qa-owner-staging-lock.mjs';
import {decodeOwner467Archive, downloadOwner467VerifiedArchive, readOwner467AuthenticatedJson} from './owner-467-external-authorizer.mjs';

const api = 'https://api.github.com/repos/' + web;
const ownerId = 349383214;
const repositoryId = 1437417858;
const budgetMaxAgeMs = 15 * 60 * 1000;
const meters = ['github-hosted-minutes', 'github-artifact-bytes', 'supabase-edge-invocations',
  'supabase-egress', 'supabase-log-ingestion', 'supabase-storage'];
const safeInteger = value => Number.isSafeInteger(value) && value >= 0;
const exact = (value, keys) => value && typeof value === 'object' && !Array.isArray(value) &&
  Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
const check = (valid, reason) => { if (!valid) throw Error('MAC_PREHOST_OWNER_472_' + reason); };

async function readOwner472GitHub(path, token) {
  if (path !== '/issues/472') return readOwner467AuthenticatedJson(api + path, token, fetch);
  // This public issue can be read without expanding the reusable job's token.
  const response = await fetch(api + path, {method:'GET',redirect:'error',cache:'no-store',
    headers:{Accept:'application/vnd.github+json'},signal:AbortSignal.timeout(10000)});
  check(response.status === 200, 'ISSUE_READ');
  const bytes = await response.arrayBuffer();
  check(bytes.byteLength <= 128 * 1024, 'ISSUE_READ');
  try { return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)); }
  catch { check(false, 'ISSUE_READ'); }
}

export function owner472AdmissionInputs(inputs) {
  const {owner_task_specs: spec, owner_task_deadline: deadline, owner_472_budget_evidence: budgetEvidence} = inputs;
  check(inputs.diagnostic_mode === 'owner_task_intake' && inputs.owner_task_confirmation === 'ONE NEW OWNER TASK' &&
    /^472:[A-G]:P1$/.test(spec ?? '') && /^\d{4}-\d{2}-\d{2}$/.test(deadline ?? '') &&
    Number.isFinite(Date.parse(deadline)) && new Date(deadline).toISOString().slice(0, 10) === deadline &&
    ![true, 'true'].includes(inputs.initialize_standard_owner) &&
    ['qa_request', 'source_run_id', 'second_run_id', 'broker_proof', 'owner_472_ack_payload']
      .every(key => inputs[key] === undefined || inputs[key] === '') &&
    typeof budgetEvidence === 'string' && Buffer.byteLength(budgetEvidence) <= 8192 && budgetEvidence.length > 0,
  'INPUT');
  return {spec, deadline, budgetEvidence};
}

// This is the Owner's bounded declaration from the two billing dashboards.
// It deliberately cannot turn a hash or a stale snapshot into provider access.
export function parseOwner472Budget(raw, lock, request, now = Date.now()) {
  let report;
  try { report = JSON.parse(raw); } catch { check(false, 'BUDGET'); }
  check(exact(report, ['schemaVersion', 'frontendSha', 'backendSha', 'spec', 'deadline', 'stagingRunId', 'spendCapMicros', 'meters']) &&
    report.schemaVersion === 1 && report.frontendSha === lock.frontendSha && report.backendSha === lock.backendSha &&
    report.spec === request.spec && report.deadline === request.deadline && report.spendCapMicros === 0 &&
    Number.isSafeInteger(report.stagingRunId) && report.stagingRunId > 0 &&
    Array.isArray(report.meters) && report.meters.length === meters.length, 'BUDGET');
  const byName = new Map(report.meters.map(row => [row?.name, row]));
  const deadlines = [];
  for (const name of meters) {
    const row = byName.get(name);
    check(exact(row, ['name', 'includedRemaining', 'plannedUpperBound', 'observedAt', 'periodEndsAt', 'observationSha256']) &&
      safeInteger(row.includedRemaining) && safeInteger(row.plannedUpperBound) &&
      row.plannedUpperBound <= row.includedRemaining && sha64.test(row.observationSha256 ?? ''), 'BUDGET_METER');
    if (name === 'github-hosted-minutes') {
      // Public Ubuntu standard runner time is free. Budget the full reviewed
      // sender and receiver job timeouts (57 minutes) before admitting work.
      check(row.plannedUpperBound >= 57, 'HOSTED_BUDGET');
    }
    if (name === 'github-artifact-bytes' || name === 'supabase-edge-invocations') {
      check(row.plannedUpperBound > 0, 'BUDGET_METER');
    }
    const observed = Date.parse(row.observedAt), periodEnd = Date.parse(row.periodEndsAt);
    check(observed <= now && now - observed < budgetMaxAgeMs && periodEnd > now, 'BUDGET_STALE');
    deadlines.push(observed + budgetMaxAgeMs, periodEnd);
  }
  return Object.freeze({digest: digest(raw), stagingRunId: report.stagingRunId,
    expiresAt: new Date(Math.min(...deadlines)).toISOString()});
}

async function readLiveOwner472Staging({lock, invocation, budget, frontend, backend, env, read}) {
  const path = '/actions/runs/' + budget.stagingRunId;
  const name = stagingArtifact(1);
  const [run, jobs, inventory] = await Promise.all([
    read(path), read(path + '/attempts/1/jobs?per_page=100'), read(path + '/artifacts?name=' + name + '&per_page=100'),
  ]);
  const [artifact] = inventory?.artifacts ?? [];
  check(run?.id === budget.stagingRunId && run.id !== invocation.runId && run.workflow_id === 430050506 &&
    run.head_sha === invocation.executionSha && run.run_attempt === 1 && run.repository?.id === repositoryId &&
    run.head_repository?.id === repositoryId && run.actor?.id === ownerId && run.triggering_actor?.id === ownerId &&
    inventory?.total_count === 1 && inventory.artifacts?.length === 1 &&
    artifact?.workflow_run?.id === run.id && artifact.workflow_run.head_sha === run.head_sha &&
    artifact.workflow_run.repository_id === repositoryId && artifact.workflow_run.head_repository_id === repositoryId &&
    artifact.workflow_run.head_branch === 'main' && /^sha256:[a-f0-9]{64}$/.test(artifact.digest ?? '') &&
    safeInteger(artifact.size_in_bytes) && artifact.size_in_bytes > 0 && artifact.size_in_bytes <= 65536, 'STAGING_ORIGIN');
  verifyStagingRun(run, jobs, artifact);
  const archive = await downloadOwner467VerifiedArchive(artifact, env.GITHUB_TOKEN, fetch);
  const staging = verifyStagingProof(decodeOwner467Archive(archive,'locked-staging-attestation.json'), run);
  const input = qaInputSha256(backend, lock);
  check(staging.scope === ownerSingleIntakeScope && staging.productionAuthorized === false && staging.frontendSha === lock.frontendSha &&
    staging.backendSha === lock.backendSha, 'STAGING_PROOF');
  const proof = verifyQaPackageProof(staging.package, lock, input);
  check(proof.fqR01SchemaRequired === false, 'STAGING_SCOPE');
  const live = await attestRuntime(lock, frontend, proof, env.SUPABASE_ACCESS_TOKEN, staging.deployment);
  return {runId: staging.runId, attempt: staging.attempt, live};
}

export async function issueOwner472MacEvidence({invocation, source, lock, budget, frontend, backend, env}, {
  now = Date.now, read = path => readOwner472GitHub(path, env.GITHUB_TOKEN),
  attest = readLiveOwner472Staging,
} = {}) {
  check(invocation?.owner472 && invocation.surface === 'isolated-e2e' && invocation.kind === 'workflow_dispatch' && invocation.attempt === 1 &&
    invocation.live && Number.isSafeInteger(invocation.runId) && invocation.runId > 0 && sha40.test(invocation.executionSha) &&
    sha64.test(invocation.invocationSha256) && source?.frontendSha === lock.frontendSha && source.backendSha === lock.backendSha &&
    sha40.test(source.executionTree ?? '') && sha64.test(source.workflowSha256 ?? ''), 'SOURCE');
  check(budget?.digest === digest(invocation.owner472.budgetEvidence) && Date.parse(budget.expiresAt) > now(), 'BUDGET_STALE');
  const [repo, issue] = await Promise.all([read(''), read('/issues/472')]);
  check(repo?.id === repositoryId && repo.full_name === web && repo.default_branch === 'main' && repo.private === false, 'REPOSITORY');
  check(issue?.id === 6867685641 && issue.number === 472 && issue.state === 'open' && !issue.pull_request &&
    issue.repository_url === api && issue.user?.id === ownerId && issue.user.login === 'hakaru4i-afk', 'ISSUE');
  const staging = await attest({lock, invocation, budget, frontend, backend, env, read});
  const live = staging?.live, pair = live?.activeRuntimePair;
  check(staging?.runId === String(budget.stagingRunId) && staging.attempt === '1' &&
    live?.frontendSha === lock.frontendSha && live.backendSha === lock.backendSha && sha64.test(live.qaInputSha256 ?? '') &&
    pair?.productionAuthorized === false && pair.environment === 'staging' && pair.frontendSha === lock.frontendSha &&
    pair.backendSha === lock.backendSha && pair.apiProject === qaProject && pair.apiFunction === qaFunction &&
    typeof pair.apiDeploymentId === 'string' && pair.apiDeploymentId.length > 0, 'STAGING_PROOF');
  const timestamp = now();
  check(Date.parse(budget.expiresAt) > timestamp, 'BUDGET_STALE');
  return {schemaVersion: 1, kind: 'owner-472-native-mac-admission', issue: 472, consumerRunId: invocation.runId,
    headSha: invocation.executionSha, frontendSha: lock.frontendSha, backendSha: lock.backendSha,
    invocationSha256: invocation.invocationSha256, source,
    staging: {runId: staging.runId, attempt: staging.attempt, deploymentId: pair.apiDeploymentId, apiInputSha256: live.qaInputSha256},
    budgetDigest: budget.digest, observedAt: new Date(timestamp).toISOString(), expiresAt: budget.expiresAt,
    productionAuthorized: false};
}
