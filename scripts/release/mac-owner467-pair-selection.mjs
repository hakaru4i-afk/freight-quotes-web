import {execFileSync} from 'node:child_process';
import {readFileSync, writeFileSync} from 'node:fs';
import {setGlobalProxyFromEnv} from 'node:http';
import {join} from 'node:path';
import {readSubject, sourceScope, subjectDigest} from './mac-owner467-source-admission.mjs';
import {readOwner467AuthenticatedJson} from './owner-467-external-authorizer.mjs';

const owner = 'hakaru4i-afk';
const frontendRepo = owner + '/freight-quotes-web';
const backendRepo = owner + '/freight-quotes';
const frontendApi = 'https://api.github.com/repos/' + frontendRepo;
const backendApi = 'https://api.github.com/repos/' + backendRepo;
const main = 'refs/heads/main';
const workflow = '.github/workflows/locked-qa-staging.yml';
const backendMainSha = '5ea7f1904880d9a92403bd22b23412d1862e28ed';
const backendMainTree = '1015b021e717ac0aafc8da9d11e0c33b0745323a';
const adapterSha = '4bff33c231c82370c56ff9c18ecc79ce7e814c11';
const adapterTree = '3c46817849cd60cbdaf38f48db68b2c19185ae27';
const sha = /^(?!0{40}$)[a-f0-9]{40}$/;
const sha256 = /^(?!0{64}$)[a-f0-9]{64}$/;
const sourceInputs = ['confirmation', 'selection_commit', 'selection_sha256', 'adopted_pair'];
const emptyInputs = ['recovery_run', 'recovery_attempt', 'storage_inventory_sha256', 'task_dispatch_digests',
  'owner_single_stage_receipt'];
const falseInputs = ['owner_task_staging', 'owner_single_task_staging', 'isolated_candidate'];
const subjectKeys = ['number', 'base', 'head', 'merge', 'tree', 'ruleset', 'revision'];

function check(condition, code) {
  if (!condition) throw Error('MAC_OWNER467_PAIR_' + code);
}

function git(directory, ...args) {
  return execFileSync('git', ['-C', directory, ...args], {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 15_000,
    env: {...process.env, GIT_NO_REPLACE_OBJECTS: '1', GIT_NO_LAZY_FETCH: '1'},
  }).trim();
}

function selectionContext(env, event) {
  const runId = Number(env.GITHUB_RUN_ID);
  check(env.GITHUB_ACTIONS === 'true' && env.GITHUB_REPOSITORY === frontendRepo && env.GITHUB_REPOSITORY_ID === '1437417858' &&
    env.GITHUB_ACTOR === owner && env.GITHUB_ACTOR_ID === '349383214' && env.GITHUB_TRIGGERING_ACTOR === owner &&
    env.GITHUB_EVENT_NAME === 'workflow_dispatch' && env.GITHUB_REF === main && env.GITHUB_REF_PROTECTED === 'true' &&
    env.GITHUB_WORKFLOW_REF === `${frontendRepo}/${workflow}@${main}` && env.GITHUB_WORKFLOW_SHA === env.GITHUB_SHA &&
    env.GITHUB_JOB === 'prepare-owner467-selection' && env.GITHUB_RUN_ATTEMPT === '1' &&
    Number.isSafeInteger(runId) && runId > 0 && String(runId) === env.GITHUB_RUN_ID && sha.test(env.GITHUB_SHA ?? '') &&
    env.RUNNER_ENVIRONMENT === 'self-hosted' && env.RUNNER_OS === 'macOS' && env.RUNNER_ARCH === 'ARM64' &&
    env.RUNNER_NAME === 'freight-mac-web-qa' &&
    process.platform === 'darwin' && process.arch === 'arm64' && env.HOME === '/Users/freight-qa' &&
    env.GITHUB_WORKSPACE && env.RUNNER_TEMP && env.GITHUB_TOKEN && ['main', main].includes(event?.ref), 'CONTEXT');

  const inputs = event.inputs;
  check(inputs?.confirmation === 'PREPARE SELECTION' && inputs.selection_commit === backendMainSha &&
    sha256.test(inputs.selection_sha256 ?? '') && typeof inputs.adopted_pair === 'string' && inputs.adopted_pair.length <= 256 &&
    Object.entries(inputs).every(([key, value]) => sourceInputs.includes(key) ||
      (emptyInputs.includes(key) && value === '') || (falseInputs.includes(key) && (value === false || value === 'false'))), 'INPUTS');
  let pair;
  try { pair = JSON.parse(inputs.adopted_pair); }
  catch { check(false, 'PAIR'); }
  check(pair && Object.keys(pair).length === 2 && Object.hasOwn(pair, 'frontendSha') && Object.hasOwn(pair, 'backendSha') &&
    typeof pair.frontendSha === 'string' && sha.test(pair.frontendSha) && pair.backendSha === adapterSha, 'PAIR');

  return {runId, head: env.GITHUB_SHA, selectionDigest: inputs.selection_sha256, frontendSha: pair.frontendSha};
}

async function selectedFrontend(directory, context, token, prior = null) {
  const verifyMain = async () => {
    const branch = await readOwner467AuthenticatedJson(frontendApi + '/branches/main', token, fetch);
    check(branch?.name === 'main' && branch.protected === true && branch.commit?.sha === context.head, 'FRONTEND_MAIN');
  };
  check(git(directory, 'remote', 'get-url', 'origin') === 'https://github.com/' + frontendRepo &&
    git(directory, 'rev-parse', 'HEAD') === context.head, 'FRONTEND_CHECKOUT');
  await verifyMain();
  const subject = await readSubject({directory, token, draft: true, prior});
  check(Object.keys(subject ?? {}).join(',') === subjectKeys.join(',') && subject.base === context.head &&
    subject.head === context.frontendSha && subjectDigest(subject) === context.selectionDigest, 'SELECTION_DIGEST');
  check(sourceScope(directory, subject, context.head) === 'installer', 'SOURCE_SCOPE');
  await verifyMain();
  return subject;
}

async function verifyBackend(token) {
  const read = path => readOwner467AuthenticatedJson(backendApi + path, token, fetch);
  const verifyMain = async () => {
    const branch = await read('/branches/main');
    check(branch?.name === 'main' && branch.protected === true && branch.commit?.sha === backendMainSha, 'BACKEND_MAIN');
  };
  await verifyMain();
  const [base, adapter, comparison] = await Promise.all([
    read('/git/commits/' + backendMainSha),
    read('/git/commits/' + adapterSha),
    // GitHub returns the diff only on the first comparison page.
    read(`/compare/${adapterSha}...${backendMainSha}?per_page=1&page=2`),
  ]);
  check(base?.sha === backendMainSha && base.tree?.sha === backendMainTree &&
    adapter?.sha === adapterSha && adapter.tree?.sha === adapterTree, 'BACKEND_TREES');
  check(comparison?.status === 'ahead' && comparison.ahead_by === 45 && comparison.behind_by === 0 &&
    comparison.base_commit?.sha === adapterSha && comparison.merge_base_commit?.sha === adapterSha &&
    comparison.files === undefined, 'BACKEND_LINEAGE');
  await verifyMain();
}

async function mainSelection(env) {
  const backendToken = env.OWNER467_BACKEND_READ_TOKEN;
  delete env.OWNER467_BACKEND_READ_TOKEN;
  const context = selectionContext(env, JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8')));
  check(typeof backendToken === 'string' && backendToken.length > 0, 'BACKEND_TOKEN');
  const directory = join(env.GITHUB_WORKSPACE, 'owner467-source', 'frontend');
  setGlobalProxyFromEnv();
  const subject = await selectedFrontend(directory, context, env.GITHUB_TOKEN);
  await verifyBackend(backendToken);
  const confirmed = await selectedFrontend(directory, context, env.GITHUB_TOKEN, subject);
  check(JSON.stringify(confirmed) === JSON.stringify(subject), 'FRONTEND_CHANGED');

  const receipt = {kind: 'owner467-git-source-selection', productionAuthorized: false, runId: context.runId, subject,
    backendMainSha, backendMainTree, adapterSha, adapterTree};
  writeFileSync(join(env.RUNNER_TEMP, 'selection-receipt.json'), JSON.stringify(receipt) + '\n', {mode: 0o600, flag: 'wx'});
}

mainSelection(process.env).catch(error => {
  const code = /^(?:MAC_OWNER467_PAIR|OWNER467_SOURCE)_[A-Z0-9_]+$/.test(error?.message ?? '') ? error.message : 'MAC_OWNER467_PAIR_UNAVAILABLE';
  console.error(code);
  process.exitCode = 1;
});
