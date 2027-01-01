import {createHash} from 'node:crypto';

const repository = 'hakaru4i-afk/freight-quotes-web';
const repositoryId = 1437417858;
const owner = 'hakaru4i-afk';
const ownerId = 349383214;
const root = `/repos/${repository}`;
const mode = 'staging-qa-pat-native-review-v1';
const workflowDirectory = '.github/workflows/';
const guardedWorkflowId = 430050506;
export const qaPatEnvironmentId = 26931716941;
export const qaPatEnvironmentPath = `${root}/environments/isolated-qa`;

// Include the workflow_call entry point and its callers. Environment credentials
// are resolved in the reusable job, even when a caller forwards no secrets.
const consumerWorkflows = new Map([
  [guardedWorkflowId, 'locked-qa-staging'],
  [424171090, 'carrier124-v6-full-oidc-acceptance'],
  [473433487, 'isolated-owner-receiver-fixture'],
  [418947981, 'isolated-qa-oidc-browser'],
  [476455250, 'mac-prehost-admission'],
  [439701823, 'maintenance-provider-bundle-only'],
  [473882175, 'owner-467-external-dispatch'],
  [473935842, 'owner-467-runner-adapter-install'],
  [473935834, 'owner-467-runner-epoch-initialize'],
  [426860313, 'owner-portal-release'],
  [432621338, 'actions-runtime-policy'],
  [411295686, 'carrier-acceptance-singleton'],
  [425176465, 'controlled-sh59-publish'],
  [406059843, 'issue47-i18n'],
  [405893085, 'issue47-staging-check'],
  [429580577, 'locked-backend-regression'],
  [445401950, 'locked-release-readiness'],
  [421441612, 'owner-acceptance-regression'],
  [426971983, 'owner-release-preflight'],
  [426294160, 'owner-three-registers-stage1'],
  [411302507, 'portal-contrast-accessibility'],
  [426034081, 'pr-quick-checks'],
  [409623923, 'qa-publication-security'],
  [412534993, 'release-stabilization'],
  [415027545, 'staging-alignment'],
].map(([id, name]) => [id, `${workflowDirectory}${name}.yml`]));

const consumerPaths = new Set(consumerWorkflows.values());
const liveStatuses = ['queued', 'in_progress', 'waiting', 'requested', 'pending'];
const terminalConclusions = new Set([
  'action_required', 'cancelled', 'failure', 'neutral', 'skipped', 'stale',
  'startup_failure', 'success', 'timed_out',
]);
const pageSize = 100;
const searchLimit = 1000;

const positive = value => Number.isSafeInteger(value) && value > 0;
const sha = value => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value);
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const cutoffKey = value => typeof value === 'string' && /^[A-Za-z0-9_.:-]{1,120}$/.test(value);
const isOwner = value => value?.id === ownerId && value.login === owner;
const isRepository = value => value?.id === repositoryId && value.full_name === repository;

function check(condition, reason) {
  if (!condition) throw new Error(`STAGING_QA_PAT_${reason}`);
}

export async function readQaPatControl(github) {
  const [environment, policies] = await Promise.all([
    github(qaPatEnvironmentPath), github(`${qaPatEnvironmentPath}/deployment-branch-policies?per_page=100`),
  ]);
  check(environment?.id === qaPatEnvironmentId && environment.name === 'isolated-qa' &&
    typeof environment.can_admins_bypass === 'boolean' &&
    environment.deployment_branch_policy?.protected_branches === false &&
    environment.deployment_branch_policy?.custom_branch_policies === true &&
    Array.isArray(environment.protection_rules) && environment.protection_rules.length <= 2 &&
    policies?.total_count === 1 && Array.isArray(policies.branch_policies) && policies.branch_policies.length === 1,
  'ENVIRONMENT');
  const [main] = policies.branch_policies;
  const branches = environment.protection_rules.filter(rule => rule?.type === 'branch_policy');
  const reviewers = environment.protection_rules.filter(rule => rule?.type !== 'branch_policy');
  check(branches.length === 1 && positive(branches[0].id) &&
    main?.name === 'main' && main.type === 'branch' && positive(main.id), 'MAIN_POLICY');
  const review = reviewers[0];
  if (reviewers.length) {
    check(review?.type === 'required_reviewers' && positive(review.id) && review.prevent_self_review === false &&
      Array.isArray(review.reviewers) && review.reviewers.length === 1 && review.reviewers[0]?.type === 'User' &&
      isOwner(review.reviewers[0].reviewer), 'OWNER_REVIEW');
  }
  return {repositoryId, environmentId:qaPatEnvironmentId, branchRuleId:branches[0].id,
    mainPolicyId:main.id, adminBypass:environment.can_admins_bypass, reviewRuleId:review?.id ?? null};
}

export function bindQaPatControl(control, {mainSha, cutoffId, epoch} = {}) {
  check(sha(mainSha) && cutoffKey(cutoffId) && positive(epoch) && control?.repositoryId === repositoryId &&
    control.environmentId === qaPatEnvironmentId && control.adminBypass === false &&
    positive(control.branchRuleId) && positive(control.mainPolicyId) && positive(control.reviewRuleId), 'NOT_ARMED');
  return {mode, repositoryId, environmentId:qaPatEnvironmentId, stageWorkflowSha:mainSha, cutoffId, epoch,
    controlSha256:digest([mode, repositoryId, qaPatEnvironmentId, mainSha, cutoffId, epoch,
      control.branchRuleId, control.mainPolicyId, control.reviewRuleId, ownerId])};
}

export function verifyQaPatBinding(binding, cutoff) {
  check(binding?.mode === mode && binding.repositoryId === repositoryId && binding.environmentId === qaPatEnvironmentId &&
    Object.keys(binding).length === 7 && sha(cutoff?.stageWorkflowSha) && cutoffKey(cutoff.id) && positive(cutoff.epoch) &&
    binding.stageWorkflowSha === cutoff.stageWorkflowSha && binding.cutoffId === cutoff.id && binding.epoch === cutoff.epoch &&
    typeof binding.controlSha256 === 'string' && /^[a-f0-9]{64}$/.test(binding.controlSha256) &&
    /[1-9a-f]/.test(binding.controlSha256), 'INVALID_CUTOFF_BINDING');
  return binding;
}

async function readRunsInStatus(github, status) {
  const runs = new Map();
  let total;
  for (let page = 1; page <= searchLimit / pageSize; page++) {
    const response = await github(`${root}/actions/runs?status=${status}&per_page=${pageSize}&page=${page}`);
    if (page === 1) total = response?.total_count;
    check(Number.isSafeInteger(total) && total >= 0 && total < searchLimit && response?.total_count === total &&
      Array.isArray(response.workflow_runs) && response.workflow_runs.length === Math.min(pageSize, total - runs.size),
    'RUN_PAGINATION');
    for (const run of response.workflow_runs) {
      check(positive(run?.id) && positive(run.workflow_id) && typeof run.path === 'string' &&
        !runs.has(run.id) && run.status === status && run.conclusion == null && isRepository(run.repository), 'RUN_LIST');
      runs.set(run.id, run);
    }
    if (runs.size === total) return runs;
  }
  throw new Error('STAGING_QA_PAT_RUN_PAGINATION');
}

function verifySelectedRun(run, id, mainSha) {
  check(run?.id === id && run.workflow_id === guardedWorkflowId && run.path === consumerWorkflows.get(guardedWorkflowId) &&
    isRepository(run.repository) && isRepository(run.head_repository) && run.head_branch === 'main' &&
    run.head_sha === mainSha && run.event === 'workflow_dispatch' && run.run_attempt === 1 &&
    isOwner(run.actor) && isOwner(run.triggering_actor) && (liveStatuses.includes(run.status) && run.conclusion == null ||
      run.status === 'completed' && terminalConclusions.has(run.conclusion)), 'SELECTED_RUN');
}

export async function readQaPatConsumers(github, {mainSha, expectedRunId} = {}) {
  check(typeof github === 'function' && sha(mainSha) && (expectedRunId === undefined || positive(expectedRunId)), 'INPUT');
  async function requireMain() {
    const main = await github(`${root}/branches/main`);
    check(main?.name === 'main' && main.protected === true && main.commit?.sha === mainSha, 'MAIN_CHANGED');
  }
  await requireMain();
  const inventories = await Promise.all(liveStatuses.map(status => readRunsInStatus(github, status)));
  const liveConsumerIds = new Set();
  for (const inventory of inventories) {
    for (const run of inventory.values()) {
      const path = consumerWorkflows.get(run.workflow_id);
      if (path || consumerPaths.has(run.path)) {
        check(path === run.path, 'WORKFLOW_IDENTITY');
        check(run.id === expectedRunId, `COMPETING_RUN_${run.id}`);
        verifySelectedRun(run, expectedRunId, mainSha);
        liveConsumerIds.add(run.id);
      }
    }
  }
  if (expectedRunId !== undefined) {
    const selected = await github(`${root}/actions/runs/${expectedRunId}`);
    verifySelectedRun(selected, expectedRunId, mainSha);
    if (liveStatuses.includes(selected.status)) liveConsumerIds.add(selected.id);
  }
  await requireMain();
  return {repositoryId, mainSha, expectedRunId:expectedRunId ?? null, liveConsumerIds:[...liveConsumerIds]};
}
