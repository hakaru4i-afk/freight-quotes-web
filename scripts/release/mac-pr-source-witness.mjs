import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync, writeFileSync} from 'node:fs';
import {setGlobalProxyFromEnv} from 'node:http';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {assertCandidateSourceScope} from './locked-candidate-source-scope.mjs';
import {macBootstrapRulesRevision,verifyMacBootstrapRef} from './mac-bootstrap-ref.mjs';
import {macQuickPrBackendSource,macSelectionBinding,readMacBackendSelectionReceipt} from './mac-be-selection-receipt.mjs';
import {readOwner467AuthenticatedJson} from './owner-467-external-authorizer.mjs';

const github = 'https://api.github.com';
const owner = 'hakaru4i-afk';
const ownerId = 349383214;
const web = owner + '/freight-quotes-web';
const webId = 1437417858;
const api = '/repos/' + web;
const ref = 'refs/heads/draft/owner-intake-existing-broker-v2';
const workflow = '.github/workflows/inspect-qa-evidence.yml';
const approvalPath = 'release/reviewed-mac-prehost-admission.v1.json';
const pullRequest = 624;
const kind = 'protected-quick-pr-source';
export const macQuickPrRuntimePair = Object.freeze({
  frontendSha:'8ed499994bbe65f418e6adeafb7d1e67db17efb4',
  frontendTree:'9ac124b7afd20a92d051da3035583783f1a0250e',
  ...macQuickPrBackendSource,
});
const {frontendSha,frontendTree,backendSha,backendTree}=macQuickPrRuntimePair;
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

export function macPrSourceInvocation({baseSha, headSha, executionSha, rulesetId, rulesRevision,
  selectionBinding, selectionRunId, selectionArtifactId}) {
  const {passportCommit,passportDigest,backendMainSha}=macSelectionBinding(selectionBinding);
  check([baseSha, headSha, executionSha].every(value => typeof value === 'string' && sha.test(value)) &&
    new Set([baseSha, headSha, executionSha]).size === 3 && positive(rulesetId) &&
    macBootstrapRulesRevision({updated_at:rulesRevision})===rulesRevision &&
    positive(selectionRunId)&&positive(selectionArtifactId),'INVOCATION');
  return createHash('sha256').update(JSON.stringify([
    kind, pullRequest, baseSha, headSha, executionSha, frontendSha,frontendTree,backendSha,backendTree,
    rulesetId,rulesRevision,passportCommit,passportDigest,backendMainSha,selectionRunId,selectionArtifactId,
  ])).digest('hex');
}

function verifiedPullRequest(pr, {baseSha, headSha, executionSha}) {
  check(pr?.number === pullRequest && pr.state === 'open' && isOwner(pr.user) &&
    pr.head?.repo?.id === webId && pr.head.repo.full_name === web && 'refs/heads/' + pr.head.ref === ref &&
    pr.head.sha === headSha && pr.base?.repo?.id === webId && pr.base.repo.full_name === web &&
    pr.base.ref === 'main' && pr.base.sha === baseSha && pr.merge_commit_sha === executionSha,
  'PULL_REQUEST_CHANGED');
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

export async function issueMacPrSourceWitness(input, {read, token, backendSelection, directory, inspect = inspectSource,
  readSelection = readMacBackendSelectionReceipt, now = Date.now}) {
  const {baseSha, headSha, executionSha, rulesetId, invocationSha256, issuerRunId} = input;
  check(backendSelection?.backendSha===backendSha&&backendSelection.backendTree===backendTree&&
    Object.keys(backendSelection).length===2,'PASSPORT_POLICY');
  const binding=macSelectionBinding(input.selectionBinding);
  check(positive(rulesetId)&&positive(issuerRunId)&&issuerRunId!==input.selectionRunId&&
    digestShape.test(invocationSha256??''),'INVOCATION');
  const rulesRevision=macBootstrapRulesRevision(await read(api+'/rulesets/'+rulesetId));
  check(macPrSourceInvocation({...input,rulesRevision})===invocationSha256,'INVOCATION_DIGEST');
  const subject = {read, ref, headSha, baseSha, pullRequest, rulesetId, ownerConfirmedRevision:rulesRevision};
  const effectiveRef = await verifyMacBootstrapRef(subject);
  verifiedPullRequest(await read(api + '/pulls/624'), input);
  const executionTree = inspect(directory, input);
  check(sha.test(executionTree ?? ''), 'EXECUTION_TREE');
  const receipt=await readSelection({runId:input.selectionRunId,artifactId:input.selectionArtifactId,
    ...binding,read,token,now});
  check(receipt.backendProtectedMainSha===binding.backendMainSha&&receipt.selectionRunId===input.selectionRunId&&
    receipt.selectionArtifactId===input.selectionArtifactId&&digestShape.test(receipt.selectionArchiveSha256??''),'BACKEND_RECEIPT');
  verifiedPullRequest(await read(api + '/pulls/624'), input);
  const unchanged = await verifyMacBootstrapRef(subject);
  check(unchanged.rulesSha256 === effectiveRef.rulesSha256, 'RULES_CHANGED');
  const observed = now();
  const receiptCompleted=Date.parse(receipt.selectionCompletedAt);
  const receiptExpires=Date.parse(receipt.selectionExpiresAt);
  check(positive(observed)&&positive(receiptCompleted)&&receiptCompleted<=observed&&receiptExpires>observed&&
    receiptExpires-receiptCompleted<=witnessLifetimeMs,'RECEIPT_FRESHNESS');
  return {
    schemaVersion: 1, kind, surface: 'quick-pr', invocationSha256, issuerRunId,
    observedAt:new Date(observed).toISOString(),expiresAt:receipt.selectionExpiresAt,
    ref:{...effectiveRef,rulesRevision},
    source:{frontendSha,frontendTree,backendSha,backendTree,executionSha,executionTree,
      backendProtectedMainSha:receipt.backendProtectedMainSha},
    backendSelection:{...binding,runId:receipt.selectionRunId,
      artifactId:receipt.selectionArtifactId,archiveSha256:receipt.selectionArchiveSha256,
      completedAt:receipt.selectionCompletedAt,expiresAt:receipt.selectionExpiresAt},
    productionAuthorized: false,
  };
}

function trustedMacInvocation(env, event) {
  const input = event?.inputs;
  const issuerRunId = Number(env.GITHUB_RUN_ID);
  const rulesetId = Number(input?.bootstrap_ruleset_id);
  const selectionRunId=Number(input?.bootstrap_selection_run_id);
  const selectionArtifactId=Number(input?.bootstrap_selection_artifact_id);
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
    String(rulesetId) === input.bootstrap_ruleset_id &&
    positive(selectionRunId)&&String(selectionRunId)===input.bootstrap_selection_run_id&&selectionRunId!==issuerRunId&&
    positive(selectionArtifactId)&&String(selectionArtifactId)===input.bootstrap_selection_artifact_id,'TRUSTED_MAC');
  return {
    baseSha: input.bootstrap_base_sha, headSha: input.bootstrap_head_sha, executionSha: input.bootstrap_merge_sha,
    invocationSha256:input.bootstrap_invocation_sha256,issuerRunId,rulesetId,selectionRunId,selectionArtifactId,
    selectionBinding:input.bootstrap_selection_binding,
  };
}

async function main(env) {
  const event = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8'));
  const input = trustedMacInvocation(env, event);
  setGlobalProxyFromEnv();
  const policy=JSON.parse(readFileSync(join(env.GITHUB_WORKSPACE,approvalPath),'utf8'));
  check(policy?.schemaVersion===1,'POLICY');
  const read=path=>{
    check(path.startsWith(api+'/')&&!/[\s#\\]/.test(path)&&!path.includes('..'),'FRONTEND_READ_SCOPE');
    return readOwner467AuthenticatedJson(github+path,env.GITHUB_TOKEN,fetch);
  };
  const witness=await issueMacPrSourceWitness(input,{read,token:env.GITHUB_TOKEN,
    backendSelection:policy.surfaces?.['quick-pr-source']?.backendSelection,directory:env.GITHUB_WORKSPACE});
  const bytes = JSON.stringify(witness) + '\n';
  check(Buffer.byteLength(bytes) <= 4096, 'WITNESS_SIZE');
  writeFileSync(join(env.RUNNER_TEMP, 'mac-prehost-evidence.json'), bytes, {mode: 0o600, flag: 'wx'});
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main(process.env).catch(error => {
    const code = /^MAC_(?:PR_SOURCE|BOOTSTRAP|BE_SELECTION)_[A-Z_0-9]+$/.test(error?.message ?? '') ? error.message : 'MAC_PR_SOURCE_UNAVAILABLE';
    console.error(code);
    process.exitCode = 1;
  });
}
