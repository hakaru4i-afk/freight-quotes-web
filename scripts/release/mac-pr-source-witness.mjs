import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {lstatSync, readFileSync, realpathSync, writeFileSync} from 'node:fs';
import {setGlobalProxyFromEnv} from 'node:http';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {assertCandidateSourceScope} from './locked-candidate-source-scope.mjs';
import {verifyMacBootstrapRef} from './mac-bootstrap-ref.mjs';
import {readOwner467AuthenticatedJson} from './owner-467-external-authorizer.mjs';

const github = 'https://api.github.com';
const owner = 'hakaru4i-afk';
const ownerId = 349383214;
const web = owner + '/freight-quotes-web';
const backend = owner + '/freight-quotes';
const backendId = 1437232197;
const webId = 1437417858;
const api = '/repos/' + web;
const backendApi = '/repos/' + backend;
const ref = 'refs/heads/draft/owner-intake-existing-broker-v2';
const workflow = '.github/workflows/inspect-qa-evidence.yml';
const pullRequest = 624;
const kind = 'protected-quick-pr-source';
const frontendSha = 'aaf0eed352ab0bca87d48015a05daf9e5ac09547';
const frontendTree = '1870da59b7523a847edddaf034e2b9c6bd61956d';
const backendSha = '844a01df65c6cac37f1410e1a74e492b94cf12ca';
const backendTree = '398dfe0737411a71a521be33cf46376c32231b96';
const witnessLifetimeMs = 60 * 60 * 1000;
const sha = /^(?!0{40}$)[a-f0-9]{40}$/;
const digestShape = /^[a-f0-9]{64}$/;
const positive = value => Number.isSafeInteger(value) && value > 0;
const isOwner = user => user?.login === owner && user.id === ownerId && user.type === 'User';
const controlReadOptions = {
  encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 30_000, maxBuffer: 4 * 1024 * 1024,
};

function check(condition, label) {
  if (!condition) throw Error('MAC_PR_SOURCE_' + label);
}

export function macPrSourceInvocation({baseSha, headSha, executionSha, rulesetId}) {
  check([baseSha, headSha, executionSha].every(value => typeof value === 'string' && sha.test(value)) &&
    new Set([baseSha, headSha, executionSha]).size === 3 && positive(rulesetId), 'INVOCATION');
  return createHash('sha256').update(JSON.stringify([
    kind, pullRequest, baseSha, headSha, executionSha, frontendSha, backendSha, rulesetId,
  ])).digest('hex');
}

function verifiedPullRequest(pr, {baseSha, headSha, executionSha}) {
  check(pr?.number === pullRequest && pr.state === 'open' && isOwner(pr.user) &&
    pr.head?.repo?.id === webId && pr.head.repo.full_name === web && 'refs/heads/' + pr.head.ref === ref &&
    pr.head.sha === headSha && pr.base?.repo?.id === webId && pr.base.repo.full_name === web &&
    pr.base.ref === 'main' && pr.base.sha === baseSha && pr.merge_commit_sha === executionSha,
  'PULL_REQUEST_CHANGED');
}

function backendMainSha(main) {
  check(main?.name === 'main' && main.protected === true && sha.test(main.commit?.sha ?? ''), 'BACKEND_MAIN');
  return main.commit.sha;
}

async function attestBackend(read) {
  const repo = await read(backendApi);
  const permissions = repo?.permissions;
  check(repo?.id === backendId && repo.full_name === backend && repo.private === true &&
    permissions?.pull === true && Object.entries(permissions).every(([name, allowed]) =>
      name === 'pull' || allowed === false), 'BACKEND_READ_ONLY');
  const current = backendMainSha(await read(backendApi + '/branches/main'));
  const [commit, ancestry] = await Promise.all([
    read(backendApi + '/git/commits/' + backendSha),
    // The first compare page can include hundreds of unrelated patch bodies.
    read(backendApi + '/compare/' + backendSha + '...' + current + '?per_page=1&page=2'),
  ]);
  check(commit?.sha === backendSha && commit.tree?.sha === backendTree, 'BACKEND_TREE');
  check(['ahead', 'identical'].includes(ancestry?.status) && ancestry.behind_by === 0 &&
    ancestry.base_commit?.sha === backendSha && ancestry.merge_base_commit?.sha === backendSha, 'BACKEND_ANCESTRY');
  check(backendMainSha(await read(backendApi + '/branches/main')) === current, 'BACKEND_MAIN_CHANGED');
  return current;
}

function git(directory, ...args) {
  return execFileSync('git', ['-C', directory, ...args], controlReadOptions).trim();
}

function inspectSource(directory, {baseSha, headSha, executionSha}) {
  check(git(directory, 'remote', 'get-url', 'origin') === 'https://github.com/' + web &&
    git(directory, 'rev-parse', 'HEAD') === headSha &&
    !git(directory, 'status', '--porcelain', '--untracked-files=all'), 'CONTROL_CHECKOUT');
  git(directory, 'fetch', '--no-tags', 'origin', 'refs/pull/624/merge');
  check(git(directory, 'rev-parse', 'FETCH_HEAD') === executionSha &&
    git(directory, 'show', '-s', '--format=%P', executionSha) === baseSha + ' ' + headSha, 'MERGE_PARENTAGE');
  git(directory, 'merge-base', '--is-ancestor', frontendSha, headSha);
  check(assertCandidateSourceScope(directory, frontendSha, 'frontend') === frontendTree, 'FRONTEND_TREE');
  return assertCandidateSourceScope(directory, executionSha, 'frontend');
}

export async function issueMacPrSourceWitness(input, {read, readBackend, directory, inspect = inspectSource, now = Date.now}) {
  const {baseSha, headSha, executionSha, rulesetId, invocationSha256, issuerRunId} = input;
  check(positive(issuerRunId) && digestShape.test(invocationSha256 ?? '') &&
    macPrSourceInvocation(input) === invocationSha256, 'INVOCATION_DIGEST');
  const subject = {read, ref, headSha, baseSha, pullRequest, rulesetId};
  const effectiveRef = await verifyMacBootstrapRef(subject);
  verifiedPullRequest(await read(api + '/pulls/624'), input);
  const executionTree = inspect(directory, input);
  check(sha.test(executionTree ?? ''), 'EXECUTION_TREE');
  const backendProtectedMainSha = await attestBackend(readBackend);
  verifiedPullRequest(await read(api + '/pulls/624'), input);
  const unchanged = await verifyMacBootstrapRef(subject);
  check(unchanged.rulesSha256 === effectiveRef.rulesSha256, 'RULES_CHANGED');
  const observed = now();
  check(positive(observed), 'CLOCK');
  return {
    schemaVersion: 1, kind, surface: 'quick-pr', invocationSha256, issuerRunId,
    observedAt: new Date(observed).toISOString(), expiresAt: new Date(observed + witnessLifetimeMs).toISOString(),
    ref: effectiveRef,
    source: {frontendSha, frontendTree, backendSha, backendTree, executionSha, executionTree, backendProtectedMainSha},
    productionAuthorized: false,
  };
}

function trustedMacInvocation(env, event) {
  const input = event?.inputs;
  const issuerRunId = Number(env.GITHUB_RUN_ID);
  const rulesetId = Number(input?.bootstrap_ruleset_id);
  check(env.GITHUB_ACTIONS === 'true' && env.GITHUB_REPOSITORY === web && env.GITHUB_REPOSITORY_ID === String(webId) &&
    env.GITHUB_ACTOR === owner && env.GITHUB_ACTOR_ID === String(ownerId) && env.GITHUB_TRIGGERING_ACTOR === owner &&
    env.GITHUB_REF === ref && env.GITHUB_REF_PROTECTED === 'true' && env.GITHUB_RUN_ATTEMPT === '1' &&
    env.GITHUB_WORKFLOW_REF === web + '/' + workflow + '@' + ref && env.GITHUB_WORKFLOW_SHA === env.GITHUB_SHA &&
    env.GITHUB_JOB === 'bootstrap-pr-source' &&
    env.GITHUB_EVENT_NAME === 'workflow_dispatch' && env.RUNNER_ENVIRONMENT === 'self-hosted' &&
    env.RUNNER_OS === 'macOS' && env.RUNNER_ARCH === 'ARM64' && process.platform === 'darwin' && process.arch === 'arm64' &&
    env.HOME === '/Users/freight-qa' && env.GITHUB_WORKSPACE && env.RUNNER_TEMP &&
    env.GITHUB_TOKEN && positive(issuerRunId) && String(issuerRunId) === env.GITHUB_RUN_ID &&
    input?.mode === 'bootstrap-pr-624' && [ref, ref.slice(11)].includes(event.ref) &&
    !input.run_id && input.bootstrap_head_sha === env.GITHUB_SHA && positive(rulesetId) &&
    String(rulesetId) === input.bootstrap_ruleset_id, 'TRUSTED_MAC');
  return {
    baseSha: input.bootstrap_base_sha, headSha: input.bootstrap_head_sha, executionSha: input.bootstrap_merge_sha,
    invocationSha256: input.bootstrap_invocation_sha256, issuerRunId, rulesetId,
  };
}

function readMacGh(env, path, {profile, readOnly = false} = {}) {
  // Do not carry the GitHub Actions job token into either of the pre-existing
  // local GitHub profiles. Only authenticated GET operations are available.
  const local = {PATH: env.PATH, HOME: env.HOME, GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1'};
  if (profile) {
    const info = lstatSync(profile);
    check(profile.startsWith(env.HOME + '/') && realpathSync(profile) === profile &&
      info.isDirectory() && info.uid === process.getuid() && (info.mode & 0o077) === 0, 'BACKEND_READ_PROFILE');
    local.GH_CONFIG_DIR = profile;
  }
  const response = execFileSync('gh', ['api', '--hostname', 'github.com', '--method', 'GET', '--include', path], {
    ...controlReadOptions, env: local,
  });
  const header = /\r?\n\r?\n/.exec(response);
  check(header, 'LOCAL_GITHUB_RESPONSE');
  const headers = response.slice(0, header.index);
  const scopes = /^x-oauth-scopes:[ \t]*([^\r\n]*)/im.exec(headers);
  // Classic GitHub OAuth scopes do not provide a private contents-read-only credential.
  check(!readOnly || !scopes?.[1].trim(), 'BACKEND_CLASSIC_SCOPES');
  return JSON.parse(response.slice(header.index + header[0].length));
}

function createReads(env, rulesetId) {
  const ruleset = api + '/rulesets/' + rulesetId;
  const backendProfile=env.FREIGHT_MAC_BACKEND_READ_GH_CONFIG_DIR;
  check(typeof backendProfile==='string'&&backendProfile.length>0,'BACKEND_READ_PROFILE');
  const privateRead = async path => {
    check(path === backendApi || path === backendApi + '/branches/main' || path === backendApi + '/git/commits/' + backendSha ||
      new RegExp('^' + backendApi + '/compare/' + backendSha + '\\.\\.\\.[a-f0-9]{40}\\?per_page=1&page=2$').test(path),
    'BACKEND_READ_SCOPE');
    return readMacGh(env, path, {profile: backendProfile, readOnly: true});
  };
  const publicRead = async path => {
    check(path.startsWith(api + '/') && !/[\s#\\]/.test(path) && !path.includes('..'), 'FRONTEND_READ_SCOPE');
    let result;
    try {
      result = await readOwner467AuthenticatedJson(github + path, env.GITHUB_TOKEN, fetch);
    } catch (error) {
      if (path !== ruleset || !/^OWNER_467_AUTHORIZER_READ_HTTP_(?:403|404)$/.test(error?.message ?? '')) throw error;
    }
    if (path !== ruleset || (result && Object.hasOwn(result, 'bypass_actors'))) return result;

    // GitHub can omit the bypass list for the workflow token. Only the exact
    // protected Mac issuer may read this one ruleset via an existing Owner session.
    check(isOwner(readMacGh(env, '/user')), 'RULESET_OWNER_READER');
    return readMacGh(env, ruleset);
  };
  return {read: publicRead, readBackend: privateRead};
}

async function main(env) {
  const event = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8'));
  const input = trustedMacInvocation(env, event);
  setGlobalProxyFromEnv();
  const witness = await issueMacPrSourceWitness(input, {...createReads(env, input.rulesetId), directory: env.GITHUB_WORKSPACE});
  const bytes = JSON.stringify(witness) + '\n';
  check(Buffer.byteLength(bytes) <= 4096, 'WITNESS_SIZE');
  writeFileSync(join(env.RUNNER_TEMP, 'mac-prehost-evidence.json'), bytes, {mode: 0o600, flag: 'wx'});
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main(process.env).catch(error => {
    const code = /^MAC_(?:PR_SOURCE|BOOTSTRAP)_[A-Z_0-9]+$/.test(error?.message ?? '') ? error.message : 'MAC_PR_SOURCE_UNAVAILABLE';
    console.error(code);
    process.exitCode = 1;
  });
}
