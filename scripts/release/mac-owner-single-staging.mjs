import {backend, digest, qaFunction, qaProject, qaRun, sha40, sha64, web} from './locked-release.mjs';
import {decodeOwner467Archive, readOwner467AuthenticatedJson} from './owner-467-external-authorizer.mjs';

const stagingWorkflowId = 430050506;
const stagingWorkflowPath = '.github/workflows/locked-qa-staging.yml';
const frontendRepositoryId = 1437417858;
const backendRepositoryId = 1437232197;
const ownerId = 349383214;
const owner = 'hakaru4i-afk';
const receiptKind = 'owner-single-staging-write-window';
const privateApi = 'https://api.github.com/repos/' + backend;
const publicApi = 'https://api.github.com/repos/' + web;
const consumerTitle = 'Protected single Owner Staging / ';
const custodyPrefix = '467:';
const maxArchiveBytes = 64 * 1024;
const check = (value, code) => { if (!value) throw Error('MAC_PREHOST_STAGING_' + code); };
const positive = value => Number.isSafeInteger(value) && value > 0;
const nonzeroSha = (value, pattern) => typeof value === 'string' && pattern.test(value) && /[1-9a-f]/.test(value);
const identity = value => typeof value === 'string' && /^[A-Za-z0-9_.:-]{1,100}$/.test(value);
const ownerIdentity = user => user?.login === owner && user.id === ownerId;
const repository = (repo, id, name) => repo?.id === id && repo.full_name === name;
const exact = (record, keys) => record && typeof record === 'object' && !Array.isArray(record) &&
  Object.keys(record).length === keys.length && keys.every(key => Object.hasOwn(record, key));
const set = value => value === true || value === 'true';

export function ownerSingleStagingInputs(surface, kind, env, inputs) {
  const selected = surface === 'staging' && inputs.confirmation === 'STAGING ONLY' &&
    set(inputs.owner_single_task_staging);
  if (!selected) {
    check(!inputs.owner_single_stage_receipt, 'INPUT_SCOPE');
    return null;
  }
  const allowed = ['confirmation', 'owner_single_task_staging', 'owner_single_stage_receipt'];
  const selector = inputs.owner_single_stage_receipt;
  const custody = typeof selector === 'string' && selector.startsWith(custodyPrefix);
  const receiptSelector = custody ? selector.slice(custodyPrefix.length) : selector;
  const title = typeof receiptSelector === 'string' && /^([1-9][0-9]{0,15}):([1-9][0-9]{0,15}):([a-f0-9]{64})$/.exec(receiptSelector);
  check(kind === 'workflow_dispatch' && env.GITHUB_RUN_ATTEMPT === '1' &&
    env.GITHUB_WORKFLOW_REF === web + '/' + stagingWorkflowPath + '@refs/heads/main' &&
    env.QA_BROKER_WINDOW === '' && title && positive(Number(title[1])) && positive(Number(title[2])) &&
    nonzeroSha(title[3], sha64) && Object.entries(inputs).every(([key, value]) =>
      allowed.includes(key) || [undefined, null, false, 'false', ''].includes(value)), 'INPUT');
  return Object.freeze({selector, ...(custody ? {custody:true} : {}), runId: Number(title[1]), artifactId: Number(title[2]), archiveSha256: title[3]});
}

export function reviewedOwnerSingleStagingIssuer(policy) {
  const keys = ['workflowId', 'workflowPath', 'workflowSha', 'workflowBlob', 'jobName', 'proofStep', 'runner'];
  check(exact(policy, keys) && positive(policy.workflowId) &&
    /^\.github\/workflows\/[a-z0-9_-]+\.ya?ml$/.test(policy.workflowPath ?? '') &&
    nonzeroSha(policy.workflowSha, sha40) && nonzeroSha(policy.workflowBlob, sha40) &&
    [policy.jobName, policy.proofStep].every(value => typeof value === 'string' && value.length > 0 && value.length <= 120) &&
    exact(policy.runner, ['id', 'name']) && positive(policy.runner.id) && identity(policy.runner.name), 'ISSUER_NOT_REGISTERED');
  return policy;
}

async function readJson(response, code) {
  check(response.status === 200 && response.body, code);
  const parts = [];
  let size = 0;
  for await (const bytes of response.body) {
    size += bytes.byteLength;
    check(size <= maxArchiveBytes, code);
    parts.push(bytes);
  }
  try { return JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(Buffer.concat(parts, size))); }
  catch { throw Error('MAC_PREHOST_STAGING_' + code); }
}

async function privateGitHub(path, token, fetcher) {
  try { return await readOwner467AuthenticatedJson(privateApi + path, token, fetcher); }
  catch (error) {
    if (error?.message === 'OWNER_467_AUTHORIZER_READ_HTTP_403') throw Error('MAC_PREHOST_STAGING_PRIVATE_READ_DENIED');
    throw Error('MAC_PREHOST_STAGING_PRIVATE_EVIDENCE_UNAVAILABLE');
  }
}

async function readPrivateZip(artifact, token, fetcher) {
  const response = await fetcher(privateApi + '/actions/artifacts/' + artifact.id + '/zip', {
    headers: {Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json'},
    redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(10000),
  });
  check(response.status === 302, 'ARCHIVE_REDIRECT');
  let url;
  try { url = new URL(response.headers.get('location')); }
  catch { throw Error('MAC_PREHOST_STAGING_ARCHIVE_REDIRECT'); }
  check(url.protocol === 'https:' && !url.username && !url.password && !url.port && !url.hash &&
    (url.hostname.endsWith('.blob.core.windows.net') || url.hostname.endsWith('.actions.githubusercontent.com')), 'ARCHIVE_REDIRECT');
  // The short-lived storage URL receives no GitHub bearer.
  const download = await fetcher(url.href, {redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(15000)});
  check(download.status === 200 && download.body, 'ARCHIVE_DOWNLOAD');
  const parts = [];
  let size = 0;
  for await (const bytes of download.body) {
    size += bytes.byteLength;
    check(size <= artifact.size_in_bytes, 'ARCHIVE_SIZE');
    parts.push(bytes);
  }
  const archive = Buffer.concat(parts, size);
  check(size === artifact.size_in_bytes && 'sha256:' + digest(archive) === artifact.digest, 'ARCHIVE_DIGEST');
  return archive;
}

export async function readOwnerSingleStagingReceipt({policy, binding, token, fetcher = fetch, now = Date.now}) {
  reviewedOwnerSingleStagingIssuer(policy);
  check(typeof token === 'string' && token.length > 0, 'PRIVATE_READ_REQUIRED');
  const read = path => privateGitHub(path, token, fetcher);
  const path = '/actions/runs/' + binding.runId;
  const [branch, run, jobInventory, artifactInventory] = await Promise.all([
    read('/branches/main'), read(path), read(path + '/attempts/1/jobs?per_page=20'), read(path + '/artifacts?per_page=10'),
  ]);
  const started = Date.parse(run?.run_started_at), completed = Date.parse(run?.updated_at);
  const current = now();
  check(branch?.name === 'main' && branch.protected === true && branch.commit?.sha === policy.workflowSha &&
    run?.id === binding.runId && run.workflow_id === policy.workflowId && run.path === policy.workflowPath &&
    run.head_sha === policy.workflowSha && run.head_branch === 'main' && run.event === 'workflow_dispatch' &&
    run.run_attempt === 1 && run.status === 'completed' && run.conclusion === 'success' &&
    [run.actor, run.triggering_actor].every(ownerIdentity) && [run.repository, run.head_repository].every(repo =>
      repository(repo, backendRepositoryId, backend) && repo.private === true) &&
    started <= completed && completed <= current, 'ISSUER_RUN');
  const [job] = jobInventory?.jobs ?? [];
  check(jobInventory?.total_count === 1 && jobInventory.jobs?.length === 1 && positive(job?.id) &&
    job.run_id === run.id && job.run_attempt === 1 && job.head_sha === run.head_sha && job.status === 'completed' &&
    job.name === policy.jobName && job.conclusion === 'success' && job.runner_id === policy.runner.id &&
    job.runner_name === policy.runner.name &&
    ['self-hosted', 'macOS', 'ARM64', 'freight-mac-qa'].every(label => job.labels?.includes(label)) &&
    job.steps?.filter(step => step.name === policy.proofStep && step.status === 'completed' &&
      step.conclusion === 'success').length === 1, 'ISSUER_JOB');
  const [artifact] = artifactInventory?.artifacts ?? [];
  const origin = artifact?.workflow_run, created = Date.parse(artifact?.created_at);
  check(artifactInventory?.total_count === 1 && artifactInventory.artifacts?.length === 1 && artifact?.id === binding.artifactId &&
    artifact.name === receiptKind + '-attempt-1' && artifact.expired === false && Date.parse(artifact.expires_at) > current &&
    positive(artifact.size_in_bytes) && artifact.size_in_bytes <= maxArchiveBytes && artifact.digest === 'sha256:' + binding.archiveSha256 &&
    created >= started && created <= completed && origin?.id === run.id && origin.head_sha === run.head_sha &&
    origin.head_branch === 'main' && origin.repository_id === backendRepositoryId && origin.head_repository_id === backendRepositoryId, 'ISSUER_ARTIFACT');
  const archive = await readPrivateZip(artifact, token, fetcher);
  const receipt = decodeOwner467Archive(archive, receiptKind + '.json');
  const activeBranch = await read('/branches/main');
  check(activeBranch?.protected === true && activeBranch.commit?.sha === run.head_sha, 'ISSUER_MOVED');
  return {run, receipt};
}

export async function verifyUniqueOwnerSingleStageConsumer(invocation, binding, issuer, token, fetcher = fetch) {
  const read = path => readOwner467AuthenticatedJson(publicApi + path, token, fetcher);
  const params = new URLSearchParams({branch: 'main', event: 'workflow_dispatch', head_sha: invocation.executionSha,
    created: '>=' + issuer.run_started_at, per_page: '50'});
  const [branch, run, listing] = await Promise.all([read('/branches/main'), read('/actions/runs/' + invocation.runId),
    read('/actions/workflows/' + stagingWorkflowId + '/runs?' + params)]);
  const title = consumerTitle + binding.selector;
  const alternateTitle = consumerTitle + (binding.custody ? binding.selector.slice(custodyPrefix.length) :
    custodyPrefix + binding.selector);
  check(branch?.name === 'main' && branch.protected === true && branch.commit?.sha === invocation.executionSha &&
    run?.id === invocation.runId && run.workflow_id === stagingWorkflowId && run.path === stagingWorkflowPath &&
    run.head_sha === invocation.executionSha && run.head_branch === 'main' && run.event === 'workflow_dispatch' &&
    run.run_attempt === 1 && run.status === 'in_progress' && run.conclusion === null && run.display_title === title &&
    Date.parse(run.created_at) >= Date.parse(issuer.updated_at) &&
    [run.actor, run.triggering_actor].every(ownerIdentity) && [run.repository, run.head_repository].every(repo =>
      repository(repo, frontendRepositoryId, web)), 'CONSUMER_RUN');
  check(Array.isArray(listing?.workflow_runs) && listing.total_count === listing.workflow_runs.length && listing.total_count <= 50 &&
    listing.workflow_runs.filter(candidate => [title,alternateTitle].includes(candidate.display_title)).length === 1 &&
    listing.workflow_runs.some(candidate => candidate.id === run.id && candidate.display_title === title), 'RECEIPT_ALREADY_USED');
}

export async function verifyActiveGuardedStageBaseline(review, token, fetcher = fetch) {
  check(typeof token === 'string' && token.length > 0, 'PROVIDER_READ_REQUIRED');
  const response = await fetcher('https://api.supabase.com/v1/projects/' + qaProject + '/functions/' + qaFunction, {
    method: 'GET', headers: {Authorization: 'Bearer ' + token, Accept: 'application/json'},
    redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(10000),
  });
  const active = await readJson(response, 'PROVIDER_READ');
  check(active?.slug === qaFunction && active.status === 'ACTIVE' && active.verify_jwt === false &&
    [qaProject, active.id, active.version].join('_') === review.apiDeploymentId && active.ezbr_sha256 === review.apiBundleSha256,
  'GUARDED_BASELINE_DRIFT');
}

export async function verifyClosedOwnerSingleStageMarker(window, catalogToken, managementToken, fetcher = fetch) {
  check(positive(window?.epoch) && window.markerValue === 'closed:' + window.epoch, 'MARKER_SCOPE');
  check(typeof catalogToken === 'string' && catalogToken.length > 0 && catalogToken !== managementToken, 'CATALOG_READ_REQUIRED');
  const query = "SELECT value, current_setting('transaction_read_only') = 'on' AS read_only " +
    `FROM "freight_qa_${qaRun}".settings WHERE key = 'storage-upload-admission-v1' LIMIT 2`;
  const response = await fetcher('https://api.supabase.com/v1/projects/' + qaProject + '/database/query/read-only', {
    method: 'POST', headers: {Authorization: 'Bearer ' + catalogToken, 'Content-Type': 'application/json'},
    body: JSON.stringify({query, disable_statement_timeout: false}), redirect: 'error', cache: 'no-store',
    signal: AbortSignal.timeout(10000),
  });
  const rows = await readJson(response, 'CATALOG_READ');
  check(Array.isArray(rows) && rows.length === 1 && exact(rows[0], ['value', 'read_only']) && rows[0].read_only === true &&
    rows[0].value === window.markerValue, 'DURABLE_MARKER_DRIFT');
}

export function bindOwnerSingleStageEvidence({receipt, issuer, invocation, rollbackReview}) {
  const keys = ['schemaVersion', 'kind', 'surface', 'issuerRunId', 'issuerWorkflowSha', 'stageWorkflowSha',
    'observedAt', 'expiresAt', 'source', 'observations', 'quota', 'writeWindow', 'rollback', 'productionAuthorized'];
  check(exact(receipt, keys) && receipt.schemaVersion === 1 && receipt.kind === receiptKind && receipt.surface === 'staging' &&
    receipt.issuerRunId === issuer.id && receipt.issuerWorkflowSha === issuer.head_sha &&
    receipt.stageWorkflowSha === invocation.executionSha && receipt.productionAuthorized === false, 'RECEIPT_SCOPE');
  const {rollback, writeWindow} = receipt;
  check(exact(rollback, Object.keys(rollbackReview)) && Object.entries(rollbackReview).every(([key, value]) => rollback[key] === value),
    'ROLLBACK_REVIEW');
  check(writeWindow?.project === qaProject && writeWindow.apiFunction === qaFunction && writeWindow.qaRun === qaRun &&
    identity(writeWindow.windowId) && identity(writeWindow.cutoffId) && positive(writeWindow.epoch) &&
    writeWindow.markerValue === 'closed:' + writeWindow.epoch && writeWindow.automaticReopen === false &&
    ['cutoffEvidenceSha256', 'rollbackPackageSha256', 'rollbackRestoreEvidenceSha256'].every(name =>
      nonzeroSha(writeWindow[name], sha64)) && Array.isArray(writeWindow.writers), 'WRITE_WINDOW');
  const observationKeys = ['baseline', 'graph', 'entryPoints', 'archivalScope', 'localChecks', 'providerIdentity', 'compatibility', 'access'];
  check(exact(receipt.observations, observationKeys) && observationKeys.every(key => nonzeroSha(receipt.observations[key], sha64)),
    'SOURCE_OBSERVATIONS');
  const writers = writeWindow.writers.map(writer => {
    check(identity(writer?.channel) && writer.cutoffId === writeWindow.cutoffId && writer.epoch === writeWindow.epoch &&
      ['provider_fence', 'sole_journal_ingress', 'verified_absent'].includes(writer.mode) &&
      ['evidenceSha256', 'inventorySha256', 'terminalSha256', 'continuitySha256'].every(name => nonzeroSha(writer[name], sha64)),
    'WRITER_OBSERVATION');
    // A public admission report does not carry the private writer identities or payloads.
    const {channel, closed, drained, pending, unknown, evidenceSha256} = writer;
    return {channel, closed, drained, pending, unknown, evidenceSha256};
  });
  const meterFields = ['name', 'includedRemaining', 'plannedUpperBound', 'observedAt', 'periodEndsAt', 'observationSha256'];
  check(exact(receipt.quota, ['spendCapMicros', 'meters']) && Array.isArray(receipt.quota.meters) &&
    receipt.quota.meters.every(row => exact(row, meterFields) && nonzeroSha(row.observationSha256, sha64)), 'BUDGET_OBSERVATIONS');
  return {
    schemaVersion: 1, surface: 'staging', invocationSha256: invocation.invocationSha256,
    consumerRunId: invocation.runId, source: receipt.source, observedAt: receipt.observedAt, expiresAt: receipt.expiresAt,
    observations: receipt.observations, quota: receipt.quota,
    writeWindow: {
      project: writeWindow.project, qaRun: writeWindow.qaRun, cutoffId: writeWindow.cutoffId, epoch: writeWindow.epoch,
      markerValue: writeWindow.markerValue, cutoffEvidenceSha256: writeWindow.cutoffEvidenceSha256,
      rollbackPackageSha256: writeWindow.rollbackPackageSha256, rollbackRestoreEvidenceSha256: writeWindow.rollbackRestoreEvidenceSha256,
      writers,
    },
    productionAuthorized: false,
  };
}
