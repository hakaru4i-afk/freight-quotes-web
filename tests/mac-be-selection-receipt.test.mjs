import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import test from 'node:test';
import {macSelectionBinding,readMacBackendSelectionReceipt} from '../scripts/release/mac-be-selection-receipt.mjs';

const repository = {id: 1437417858, full_name: 'hakaru4i-afk/freight-quotes-web'};
const owner = {id: 349383214, login: 'hakaru4i-afk', type: 'User'};
const frontendMain = '2bcceae020f6d3fdf61dfeb4ee2559dc0b2c3dc0';
const frontendSource = 'fca0c22ea9fa4f630dc72c3e4997a1cba9304e9a';
const backendMain = 'd'.repeat(40);
const passportCommit = 'b'.repeat(40);
const passportDigest = 'c'.repeat(64);
const root = '/repos/' + repository.full_name;
const started = '2026-12-31T09:30:00.000Z';
const completed = '2026-12-31T09:31:00.000Z';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

function zip(name, contents, extra = []) {
  const dir = mkdtempSync(join(tmpdir(), 'fq-selection-test-'));
  try {
    writeFileSync(join(dir, name), contents);
    for (const file of extra) {
      mkdirSync(dirname(join(dir, file)), {recursive: true});
      writeFileSync(join(dir, file), 'unrelated to the aggregate log');
    }
    execFileSync('zip', ['-q', 'original.zip', name, ...extra], {cwd: dir});
    return readFileSync(join(dir, 'original.zip'));
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
}

function nativeLog({commit = passportCommit, digest = passportDigest, adopted = ''} = {}) {
  const inputs = ['env:', '  SELECTION_COMMIT: ' + commit, '  APPROVED_SELECTION_SHA256: ' + digest];
  return [
    '##[group]Run set -euo pipefail',
    '\x1b[36;1m[[ "$SELECTION_COMMIT" =~ ^[a-f0-9]{40}$ ]]\x1b[0m',
    '[[ "$APPROVED_SELECTION_SHA256" =~ ^[a-f0-9]{64}$ ]]',
    ...inputs, '##[endgroup]', '##[group]Run set -euo pipefail',
    'git -C candidate-source/selection show "$SELECTION_COMMIT:release/reviewed-selection.json" > "$RUNNER_TEMP/reviewed-selection.json"',
    'node scripts/release/prepare-locked-pair.mjs "$RUNNER_TEMP/reviewed-selection.json" . candidate-source/backend > "$RUNNER_TEMP/selection-receipt.json"',
    ...inputs, '  ADOPTED_RELEASE_PAIR: ' + adopted, '##[endgroup]', 'EXACT_SOURCE_SELECTION_VERIFIED; NO_DEPLOYMENT',
  ].map((line, i) => (i === 0 ? '\uFEFF' : '') + '2026-12-31T09:30:09.6621089Z ' + line).join('\n');
}

function fixture({log = nativeLog(), logName = '4_prepare-selection.txt', extraLog = [],
  wrongBackendTree = false, preparedMain = backendMain} = {}) {
  const runId = 51;
  const artifactId = 52;
  const runPath = root + '/actions/runs/' + runId;
  const synthetic = 'a'.repeat(40);
  const archive = zip('selection-receipt.json', JSON.stringify({
    state: 'PREPARED_NOT_ACCEPTED', productionAuthorized: false,
    releaseLock: {frontendSha: frontendSource, backendSha: synthetic},
    frontend: {baselineSha: frontendSource, mainSha: frontendMain, candidateSha: frontendSource,
      candidateTree: '92c0c8b1c39762292488cfe532e35167a0940c37', integrationSha: null, productionAuthorized: false},
    backend: {baselineSha: '6cddebe066eebe6d1c07876d7349eae9acf023d2', mainSha: preparedMain, candidateSha: synthetic,
      candidateTree: wrongBackendTree ? '398dfe0737411a71a521be33cf46376c32231b96' : '3843abc54cc17b38696d4c7e295dfe1bb532b965',
      integrationSha: 'b'.repeat(40), productionAuthorized: false},
  }));
  const branch = {name: 'main', protected: true, commit: {sha: frontendMain}};
  const run = {id: runId, workflow_id: 430050506, path: '.github/workflows/locked-qa-staging.yml', event: 'workflow_dispatch',
    status: 'completed', conclusion: 'success', head_sha: frontendMain, head_branch: 'main', run_attempt: 1,
    run_started_at: started, updated_at: completed, actor: owner, triggering_actor: owner, repository, head_repository: repository};
  const jobNames = ['prepare-selection', 'source-tests', 'Hold staging checkpoint lease', 'prepare', 'checkpoint-before-pages',
    'deploy', 'verify', 'rollback-api', 'rollback-pages', 'qa-lock-session-probe', 'task25-route', 'qa-owner-init-lock-probe',
    'qa-storage-physical-readback', 'qa-verify-manual-staging', 'qa-prepare-owner-task-handoff'];
  const jobs = jobNames.map((name, i) => ({name, id: i + 1, run_id: runId, run_attempt: 1, head_sha: frontendMain,
    status: 'completed', conclusion: i ? 'skipped' : 'success', steps: []}));
  Object.assign(jobs[0], {started_at: started, completed_at: completed, steps: [
    'Validate exact approved selection inputs', 'Prepare or verify isolated source pair without publishing',
    'Run actions/upload-artifact@b7c566a772e6b6bfb58ed0dc250532a479d7789f',
  ].map((name, i) => ({name, number: i + 2, status: 'completed', conclusion: 'success'}))});
  const artifact = {id: artifactId, name: 'exact-source-selection-attempt-1', expired: false,
    created_at: completed, expires_at: '2027-01-03T00:00:00.000Z', size_in_bytes: archive.length, digest: 'sha256:' + hash(archive),
    workflow_run: {id: runId, head_branch: 'main', head_sha: frontendMain, repository_id: 1437417858, head_repository_id: 1437417858}};
  const upload = '\n2026-12-31T09:30:53.1134264Z SHA256 digest of uploaded artifact zip is ' + hash(archive) +
    `\n2026-12-31T09:30:53.5247023Z Artifact ${artifact.name} has been successfully uploaded! Final size is ${archive.length} bytes. Artifact ID is ${artifactId}`;
  const logZip = zip(logName, log + upload, extraLog);
  const resources = new Map([[root + '/branches/main', branch], [runPath, run],
    [runPath + '/attempts/1/jobs?per_page=100', {total_count: jobs.length, jobs}],
    [runPath + '/artifacts?per_page=100', {total_count: 1, artifacts: [artifact]}]]);
  const body = new Map([[runPath + '/attempts/1/logs', logZip], [root + '/actions/artifacts/' + artifactId + '/zip', archive]]);
  const fetched = [];
  const fetcher = async (url, params) => {
    const parsed = new URL(url);
    const auth = new Headers(params.headers).get('authorization');
    if (parsed.hostname === 'api.github.com') {
      assert.equal(auth, 'Bearer fixture');
      const index = [...body.keys()].indexOf(parsed.pathname);
      assert.ok(index >= 0);
      fetched.push(parsed.pathname);
      return new Response(null, {status: 302, headers: {location: 'https://results-receiver.actions.githubusercontent.com/' + index}});
    }
    assert.equal(auth, null);
    return new Response([...body.values()][Number(parsed.pathname.slice(1))]);
  };
  const options = {runId, artifactId, passportCommit, passportDigest, backendMainSha:backendMain, token: 'fixture', fetcher,
    now: () => Date.parse('2026-12-31T09:40:00.000Z'), read: async path => {
      assert.ok(resources.has(path), path);
      return resources.get(path);
    }};
  return {options, branch, run, jobs, artifact, archive, fetched, runPath};
}

test('verifies original ZIP bytes and the exact passport environment from the native protected run', async () => {
  const {options, archive, fetched, runPath} = fixture();
  assert.deepEqual(await readMacBackendSelectionReceipt(options), {
    backendProtectedMainSha: backendMain, selectionRunId: 51, selectionArtifactId: 52, selectionArchiveSha256: hash(archive),
    selectionCompletedAt: completed, selectionExpiresAt: '2026-12-31T10:30:00.000Z',
  });
  assert.ok(fetched.includes(runPath + '/attempts/1/logs'));
});

test('only accepts the protected Backend main recorded by the bound PREPARE artifact',async()=>{
  const preparedMain='e'.repeat(40);
  const {options}=fixture({preparedMain});
  await assert.rejects(readMacBackendSelectionReceipt(options),/BACKEND_TREE/);
  options.backendMainSha=preparedMain;
  assert.equal((await readMacBackendSelectionReceipt(options)).backendProtectedMainSha,preparedMain);
  const rule=[passportCommit,passportDigest,preparedMain].join(':');
  assert.deepEqual(macSelectionBinding(rule),{passportCommit,passportDigest,backendMainSha:preparedMain});
  assert.throws(()=>macSelectionBinding(rule+':'),/MAC_BE_SELECTION_BINDING/);
});

test('fails closed before downloading on stale, unprotected or unrelated runs and jobs', async () => {
  const stale = fixture();
  stale.options.now = () => Date.parse('2026-12-31T10:30:01.000Z');
  await assert.rejects(readMacBackendSelectionReceipt(stale.options), /FRESH_RUN/);
  const unprotected = fixture();
  unprotected.branch.protected = false;
  await assert.rejects(readMacBackendSelectionReceipt(unprotected.options), /PROTECTED_MAIN/);
  const wrongRun = fixture();
  wrongRun.run.workflow_id = 12;
  await assert.rejects(readMacBackendSelectionReceipt(wrongRun.options), /FRESH_RUN/);
  const wrongJob = fixture();
  wrongJob.jobs.find(job => job.name === 'deploy').conclusion = 'success';
  await assert.rejects(readMacBackendSelectionReceipt(wrongJob.options), /JOB_SCOPE/);
  assert.deepEqual([stale, unprotected, wrongRun, wrongJob].map(item => item.fetched), [[], [], [], []]);
});

test('reads the aggregate from a native ZIP with per-step members for the verified job', async () => {
  const {options} = fixture({extraLog: [
    'prepare-selection/system.txt', 'prepare-selection/2_Validate exact approved selection inputs.txt',
    'prepare-selection/3_Prepare or verify isolated source pair without publishing.txt',
    'prepare-selection/4_Run actions_upload-artifact.txt',
  ]});
  assert.equal((await readMacBackendSelectionReceipt(options)).selectionRunId, 51);

  for (const extraLog of [
    ['deploy/2_Validate exact approved selection inputs.txt'],
    ['prepare-selection/99_Unrelated step.txt'],
    ['prepare-selection/2_Validate exact approved selection inputs.txt', 'prepare-selection/2_Another log.txt'],
    ['5_prepare-selection.txt'],
  ]) {
    await assert.rejects(readMacBackendSelectionReceipt(fixture({extraLog}).options), /LOG_ARCHIVE_MEMBER/);
  }
});

test('rejects missing log scope, mismatched passport inputs and unsafe log redirects', async () => {
  const impostor = fixture({logName: '2_verify.txt'});
  await assert.rejects(readMacBackendSelectionReceipt(impostor.options), /LOG_ARCHIVE_MEMBER/);
  const extra = fixture({extraLog: ['unexpected.txt']});
  await assert.rejects(readMacBackendSelectionReceipt(extra.options), /LOG_ARCHIVE_MEMBER/);
  const wrongInput = fixture({log: nativeLog({commit: 'f'.repeat(40)})});
  await assert.rejects(readMacBackendSelectionReceipt(wrongInput.options), /LOG_INPUT_BINDING/);
  const adopted = fixture({log: nativeLog({adopted: '{}'})});
  await assert.rejects(readMacBackendSelectionReceipt(adopted.options), /LOG_INPUT_BINDING/);
  const wrongRedirect = fixture();
  const fetch = wrongRedirect.options.fetcher;
  wrongRedirect.options.fetcher = (url, params) => url.endsWith('/attempts/1/logs') ?
    new Response(null, {status: 302, headers: {location: 'https://unexpected.example/log.zip'}}) : fetch(url, params);
  await assert.rejects(readMacBackendSelectionReceipt(wrongRedirect.options), /LOG_REDIRECT/);
});

test('rejects a substituted artifact or a different Backend result tree', async () => {
  const wrongDigest = fixture();
  wrongDigest.artifact.digest = 'sha256:' + 'f'.repeat(64);
  await assert.rejects(readMacBackendSelectionReceipt(wrongDigest.options), /ARTIFACT_DIGEST_MISMATCH/);
  const wrongTree = fixture({wrongBackendTree: true});
  await assert.rejects(readMacBackendSelectionReceipt(wrongTree.options), /BACKEND_TREE/);
});
