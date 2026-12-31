import {execFileSync} from 'node:child_process';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {decodeOwner467Archive, downloadOwner467VerifiedArchive} from './owner-467-external-authorizer.mjs';

const repository = 'hakaru4i-afk/freight-quotes-web';
const repositoryId = 1437417858;
const owner = 'hakaru4i-afk';
const ownerId = 349383214;
const api = '/repos/' + repository;
const github = 'https://api.github.com';
const workflowPath = '.github/workflows/locked-qa-staging.yml';
const workflowId = 430050506;
const frontendMain = '2bcceae020f6d3fdf61dfeb4ee2559dc0b2c3dc0';
const frontendBaseline = 'fca0c22ea9fa4f630dc72c3e4997a1cba9304e9a';
const frontendTree = '92c0c8b1c39762292488cfe532e35167a0940c37';
const backendBaseline = '6cddebe066eebe6d1c07876d7349eae9acf023d2';
export const macQuickPrBackendSource = Object.freeze({
  backendSha: '412dd188e31dd515b4c4cfe6ec5ff4296bc4f837',
  backendTree: '2ea61efd75ff7f98de97c8b4dd0b2be607b8c846',
});
const successfulJob = 'prepare-selection';
const otherJobs = [
  'source-tests', 'Hold staging checkpoint lease', 'prepare', 'checkpoint-before-pages', 'deploy', 'verify',
  'rollback-api', 'rollback-pages', 'qa-lock-session-probe', 'task25-route', 'qa-owner-init-lock-probe',
  'qa-storage-physical-readback', 'qa-verify-manual-staging', 'qa-prepare-owner-task-handoff',
];
const requiredSteps = ['Validate exact approved selection inputs', 'Prepare or verify isolated source pair without publishing',
  'Run actions/upload-artifact@b7c566a772e6b6bfb58ed0dc250532a479d7789f'];
const sha = /^(?!0{40}$)[a-f0-9]{40}$/;
const positive = value => Number.isSafeInteger(value) && value > 0;
const isOwner = user => user?.id === ownerId && user.login === owner && user.type === 'User';
const isRepository = repo => repo?.id === repositoryId && repo.full_name === repository;
const freshnessMs = 60 * 60 * 1000;
const logLimit = 256 * 1024;

function check(condition, code) {
  if (!condition) throw Error('MAC_BE_SELECTION_' + code);
}

export function macSelectionBinding(value) {
  const parts = typeof value === 'string' && /^([a-f0-9]{40}):([a-f0-9]{64}):([a-f0-9]{40})$/.exec(value);
  check(parts && sha.test(parts[1]) && /[1-9a-f]/.test(parts[2]) && sha.test(parts[3]), 'BINDING');
  const [, passportCommit, passportDigest, backendMainSha] = parts;
  check(passportCommit !== backendMainSha && backendMainSha !== macQuickPrBackendSource.backendSha &&
    backendMainSha !== backendBaseline, 'BINDING');
  return {passportCommit, passportDigest, backendMainSha};
}

function exactKeys(value, keys) {
  return value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

function verifyMain(branch) {
  check(branch?.name === 'main' && branch.protected === true && branch.commit?.sha === frontendMain, 'PROTECTED_MAIN');
}

function verifiedJob(inventory, runId, started, updated) {
  const jobs = inventory?.jobs;
  check(Array.isArray(jobs) && jobs.length === inventory.total_count && jobs.length === otherJobs.length + 1 &&
    new Set(jobs.map(job => job.name)).size === jobs.length && new Set(jobs.map(job => job.id)).size === jobs.length &&
    jobs.every(job => positive(job.id) && job.run_id === runId && job.run_attempt === 1 && job.head_sha === frontendMain &&
      job.status === 'completed'), 'JOB_INVENTORY');
  const source = jobs.find(job => job.name === successfulJob);
  check(source && source.conclusion === 'success' && Date.parse(source.started_at) >= started &&
    Date.parse(source.started_at) <= Date.parse(source.completed_at) && Date.parse(source.completed_at) <= updated &&
    jobs.every(job => job === source || (otherJobs.includes(job.name) && job.conclusion === 'skipped' &&
      Array.isArray(job.steps) && job.steps.every(step => step.conclusion === 'skipped'))), 'JOB_SCOPE');
  const steps = requiredSteps.map(name => source.steps?.filter(step => step.name === name));
  check(steps.every(matches => matches?.length === 1 && matches[0].status === 'completed' &&
    matches[0].conclusion === 'success' && positive(matches[0].number)) &&
    steps[0][0].number < steps[1][0].number && steps[1][0].number < steps[2][0].number, 'JOB_STEPS');
  return source;
}

function verifiedArtifact(inventory, {artifactId, runId, started, updated, current}) {
  check(Array.isArray(inventory?.artifacts) && inventory.total_count === 1 && inventory.artifacts.length === 1,
  'ARTIFACT_INVENTORY');
  const [artifact] = inventory.artifacts;
  const origin = artifact.workflow_run;
  check(artifact.id === artifactId && artifact.name === 'exact-source-selection-attempt-1' && artifact.expired === false &&
    /^sha256:[a-f0-9]{64}$/.test(artifact.digest ?? '') && positive(artifact.size_in_bytes) && artifact.size_in_bytes <= 16 * 1024 &&
    Date.parse(artifact.created_at) >= started && Date.parse(artifact.created_at) <= updated && Date.parse(artifact.expires_at) > current &&
    origin?.id === runId && origin.repository_id === repositoryId && origin.head_repository_id === repositoryId &&
    origin.head_branch === 'main' && origin.head_sha === frontendMain, 'ARTIFACT_PROVENANCE');
  return artifact;
}

async function nativeJobLog(runId, job, token, fetcher) {
  const response = await fetcher(github + api + '/actions/runs/' + runId + '/attempts/1/logs', {
    method: 'GET', headers: {Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28', 'Cache-Control': 'no-cache'},
    redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(10_000),
  });
  check(response.status === 302, 'LOG_REDIRECT');
  let redirect;
  try { redirect = new URL(response.headers.get('location')); } catch { check(false, 'LOG_REDIRECT'); }
  check(redirect.protocol === 'https:' && !redirect.username && !redirect.password && !redirect.port && !redirect.hash &&
    (redirect.hostname.endsWith('.blob.core.windows.net') || redirect.hostname.endsWith('.actions.githubusercontent.com')),
  'LOG_REDIRECT');
  const download = await fetcher(redirect.href, {method: 'GET', redirect: 'error', cache: 'no-store',
    signal: AbortSignal.timeout(15_000)});
  check(download.status === 200 && download.body, 'LOG_HTTP');
  let size = 0;
  const chunks = [];
  for await (const chunk of download.body) {
    size += chunk.byteLength;
    check(size <= logLimit, 'LOG_SIZE');
    chunks.push(chunk);
  }
  check(size > 0, 'LOG_SIZE');
  const folder = mkdtempSync(join(tmpdir(), 'fq-selection-log-'));
  try {
    const archive = join(folder, 'run.zip');
    writeFileSync(archive, Buffer.concat(chunks, size), {flag: 'wx', mode: 0o600});
    const names = execFileSync('unzip', ['-Z1', archive], {timeout: 5000, maxBuffer: 4096, encoding: 'utf8'})
      .trimEnd().split('\n');
    const aggregate = names.filter(name => /^(?:0|[1-9][0-9]*)_prepare-selection\.txt$/.test(name));
    const jobSteps = new Set(job.steps.filter(step => step.conclusion !== 'skipped').map(step => step.number));
    const loggedSteps = new Set();
    check(aggregate.length === 1 && new Set(names).size === names.length && names.every(name => {
      if (name === aggregate[0] || name === 'prepare-selection/system.txt') return true;
      // GitHub includes optional step logs alongside the sole job's aggregate.
      const step = /^prepare-selection\/([1-9][0-9]*)_[^/\\\x00-\x1f\x7f]+\.txt$/.exec(name);
      if (!step) return false;
      const number = Number(step[1]);
      if (!jobSteps.has(number) || loggedSteps.has(number)) return false;
      loggedSteps.add(number);
      return true;
    }), 'LOG_ARCHIVE_MEMBER');
    const raw = execFileSync('unzip', ['-p', archive, aggregate[0]], {timeout: 5000, maxBuffer: logLimit});
    return new TextDecoder('utf-8', {fatal: true}).decode(raw);
  } finally {
    rmSync(folder, {recursive: true, force: true});
  }
}

function verifyNativeInputs(log, passportCommit, passportDigest, artifact) {
  const timestamp = /^\uFEFF?\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z /;
  const lines = log.split(/\r?\n/).filter(line => timestamp.test(line)).map(line => line
    .replace(timestamp, '').replace(/\x1b\[[0-9;]*m/g, ''));
  const groups = [];
  for (let index = 0; index < lines.length; index++) {
    if (lines[index] !== '##[group]Run set -euo pipefail') continue;
    const end = lines.indexOf('##[endgroup]', index + 1);
    check(end > index, 'LOG_GROUP');
    groups.push({start: index, end, lines: lines.slice(index + 1, end)});
    index = end;
  }
  const validations = groups.filter(group => group.lines.includes('[[ "$SELECTION_COMMIT" =~ ^[a-f0-9]{40}$ ]]') &&
    group.lines.includes('[[ "$APPROVED_SELECTION_SHA256" =~ ^[a-f0-9]{64}$ ]]'));
  const preparations = groups.filter(group => group.lines.includes('node scripts/release/prepare-locked-pair.mjs "$RUNNER_TEMP/reviewed-selection.json" . candidate-source/backend > "$RUNNER_TEMP/selection-receipt.json"') &&
    group.lines.includes('git -C candidate-source/selection show "$SELECTION_COMMIT:release/reviewed-selection.json" > "$RUNNER_TEMP/reviewed-selection.json"'));
  check(validations.length === 1 && preparations.length === 1 && validations[0].end < preparations[0].start, 'LOG_STEPS');
  const expected = new Map([['SELECTION_COMMIT', passportCommit], ['APPROVED_SELECTION_SHA256', passportDigest]]);
  for (const group of [validations[0], preparations[0]]) {
    const settings = group.lines.slice(group.lines.indexOf('env:') + 1);
    check(group.lines.filter(line => line === 'env:').length === 1, 'LOG_ENV');
    if (group === preparations[0]) expected.set('ADOPTED_RELEASE_PAIR', '');
    for (const [name, value] of expected) {
      const prefix = '  ' + name + ':';
      const matches = settings.filter(line => line.startsWith(prefix));
      check(matches.length === 1 && matches[0].slice(prefix.length).trim() === value, 'LOG_INPUT_BINDING');
    }
  }
  const success = 'EXACT_SOURCE_SELECTION_VERIFIED; NO_DEPLOYMENT';
  const loggedDigest = 'SHA256 digest of uploaded artifact zip is ' + artifact.digest.slice(7);
  const loggedUpload = `Artifact ${artifact.name} has been successfully uploaded! Final size is ${artifact.size_in_bytes} bytes. Artifact ID is ${artifact.id}`;
  check([success, loggedDigest, loggedUpload].every(expected => lines.filter(line => line === expected).length === 1) &&
    lines.indexOf(success) > preparations[0].end && lines.indexOf(loggedDigest) > lines.indexOf(success) &&
    lines.indexOf(loggedUpload) > lines.indexOf(loggedDigest), 'LOG_COMPLETION');
}

function verifyReceipt(receipt, backendMainSha) {
  check(exactKeys(receipt, ['state', 'releaseLock', 'frontend', 'backend', 'productionAuthorized']) &&
    receipt.state === 'PREPARED_NOT_ACCEPTED' && receipt.productionAuthorized === false, 'RECEIPT_SCOPE');
  const fields = ['baselineSha', 'mainSha', 'candidateSha', 'candidateTree', 'integrationSha', 'productionAuthorized'];
  const {frontend, backend, releaseLock} = receipt;
  check(exactKeys(frontend, fields) && frontend.baselineSha === frontendBaseline && frontend.candidateSha === frontendBaseline &&
    frontend.mainSha === frontendMain && frontend.candidateTree === frontendTree && frontend.integrationSha === null &&
    frontend.productionAuthorized === false, 'UNCHANGED_FRONTEND');
  // The receipt includes commit-tree's local synthetic IDs. Verify internal
  // consistency, but do not use either ID as the approved Backend source.
  check(exactKeys(backend, fields) && backend.baselineSha === backendBaseline && backend.mainSha === backendMainSha &&
    backend.candidateTree === macQuickPrBackendSource.backendTree &&
    [backend.candidateSha, backend.integrationSha].every(value => sha.test(value ?? '')) &&
    new Set([backend.baselineSha, backend.mainSha, backend.candidateSha, backend.integrationSha]).size === 4 &&
    backend.productionAuthorized === false && exactKeys(releaseLock, ['frontendSha', 'backendSha']) &&
    releaseLock.frontendSha === frontendBaseline && releaseLock.backendSha === backend.candidateSha, 'BACKEND_TREE');
}

export async function readMacBackendSelectionReceipt({runId, artifactId, passportCommit, passportDigest, backendMainSha, read, token,
  fetcher = fetch, now = Date.now}) {
  macSelectionBinding([passportCommit, passportDigest, backendMainSha].join(':'));
  check(positive(runId) && positive(artifactId) &&
    typeof read === 'function' && typeof token === 'string' && token.length > 0, 'INPUT');
  const runPath = api + '/actions/runs/' + runId;
  const [branch, run] = await Promise.all([read(api + '/branches/main'), read(runPath)]);
  verifyMain(branch);
  const current = now();
  const started = Date.parse(run?.run_started_at);
  const updated = Date.parse(run?.updated_at);
  check(run?.id === runId && run.workflow_id === workflowId && run.path === workflowPath && run.head_sha === frontendMain &&
    run.head_branch === 'main' && run.status === 'completed' && run.conclusion === 'success' &&
    run.event === 'workflow_dispatch' && run.run_attempt === 1 && [run.actor, run.triggering_actor].every(isOwner) &&
    [run.repository, run.head_repository].every(isRepository) && positive(current) && started <= updated && updated <= current &&
    current - started <= freshnessMs, 'PROTECTED_FRESH_RUN');
  const [jobs, artifacts] = await Promise.all([read(runPath + '/attempts/1/jobs?per_page=100'), read(runPath + '/artifacts?per_page=100')]);
  const job = verifiedJob(jobs, runId, started, updated);
  const artifact = verifiedArtifact(artifacts, {artifactId, runId, started, updated, current});
  const [log, bytes] = await Promise.all([nativeJobLog(runId, job, token, fetcher), downloadOwner467VerifiedArchive(artifact, token, fetcher)]);
  verifyNativeInputs(log, passportCommit, passportDigest, artifact);
  verifyReceipt(decodeOwner467Archive(bytes, 'selection-receipt.json'), backendMainSha);
  verifyMain(await read(api + '/branches/main'));
  const finished = now();
  check(positive(finished) && finished >= current && finished - started <= freshnessMs, 'RECEIPT_EXPIRED');
  return {backendProtectedMainSha: backendMainSha, selectionRunId: runId, selectionArtifactId: artifactId,
    selectionArchiveSha256: artifact.digest.slice(7), selectionCompletedAt: new Date(job.completed_at).toISOString(),
    selectionExpiresAt: new Date(started + freshnessMs).toISOString()};
}
