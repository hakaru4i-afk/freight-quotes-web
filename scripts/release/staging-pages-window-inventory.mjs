const repositoryName = 'hakaru4i-afk/freight-quotes-web';
const repositoryId = 1437417858;
const owner = 'hakaru4i-afk';
const ownerId = 349383214;
const environmentName = 'github-pages';
const environmentId = 25601666917;
const pagesUrl = 'https://hakaru4i-afk.github.io/freight-quotes-web/';
const branch = 'main';
const pageSize = 100;
const pageLimit = 100;

export const PAGES_WRITER_WORKFLOWS = Object.freeze([
  {id: 430050506, path: '.github/workflows/locked-qa-staging.yml'},
  {id: 426860313, path: '.github/workflows/owner-portal-release.yml'},
  {id: 439900612, path: '.github/workflows/owner-sh88-rollback.yml'},
  {id: 425822830, path: '.github/workflows/sh59-staging-only-pages.yml'},
  {id: 431633091, path: '.github/workflows/sh73-restore-previous-pages.yml'},
].map(Object.freeze));

const guardedWorkflow = PAGES_WRITER_WORKFLOWS[0];
const releaseWorkflow = PAGES_WRITER_WORKFLOWS[1];
const legacyDynamicWorkflow = Object.freeze({id: 399701404, path: 'dynamic/pages/pages-build-deployment'});
const guardedGate = 'Reserve the guarded Staging Pages window';
const guardedApply = 'Install the first guarded Staging API';
const guardedJob = 'Publish the guarded Staging Pages package';
const legacyStagingJobs = new Set([
  'Verify the first guarded Staging baseline plan','prepare-selection','prepare-owner467-selection',
  'Hold staging checkpoint lease','prepare','checkpoint-before-pages','deploy','verify','rollback-api','rollback-pages',
  'qa-lock-session-probe','task25-route','qa-owner-init-lock-probe','qa-storage-physical-readback',
  'qa-verify-manual-staging','qa-prepare-owner-task-handoff',
]);
const liveRunStates = new Set(['queued', 'in_progress', 'waiting', 'requested', 'pending']);
const terminalRunConclusions = new Set([
  'action_required', 'cancelled', 'failure', 'neutral', 'skipped', 'stale', 'startup_failure', 'success', 'timed_out',
]);
const terminalDeploymentStates = new Set(['ABANDONED', 'ACTIVE', 'DESTROYED', 'ERROR', 'FAILURE', 'INACTIVE', 'SUCCESS']);
const terminalStatusStates = new Set(['ERROR', 'FAILURE', 'INACTIVE', 'SUCCESS']);
const liveDeploymentStates = new Set(['PENDING', 'QUEUED', 'IN_PROGRESS', 'WAITING']);

const deploymentQuery = `query StagingPagesDeployments($owner: String!, $name: String!, $after: String) {
  repository(owner: $owner, name: $name) {
    databaseId nameWithOwner
    deployments(environments: ["github-pages"], first: 100, after: $after,
      orderBy: {field: CREATED_AT, direction: DESC}) {
      totalCount
      pageInfo { hasNextPage endCursor }
      nodes {
        databaseId state task originalEnvironment latestEnvironment commitOid createdAt
        ref { name prefix }
        creator { login ... on User { databaseId } }
        latestStatus { id state logUrl }
      }
    }
  }
}`;

function requireInventory(condition, reason) {
  if (!condition) throw new Error(`STAGING_PAGES_INVENTORY_${reason}`);
}

const validId = id => Number.isSafeInteger(id) && id > 0;
const validCount = count => Number.isSafeInteger(count) && count >= 0 && count <= pageSize * pageLimit;
const validSha = sha => typeof sha === 'string' && /^[a-f0-9]{40}$/.test(sha);
const validDate = date => typeof date === 'string' && Number.isFinite(Date.parse(date));
const expectedActor = user => user?.id === ownerId && user.login === owner;

function addUnique(index, items, idOf, reason) {
  for (const item of items) {
    const id = idOf(item);
    requireInventory(validId(id) && !index.has(id), reason);
    index.set(id, item);
  }
}

async function readRestInventory(github, path, key, reason) {
  const result = new Map();
  let total;
  for (let page = 1; page <= pageLimit; page++) {
    const response = await github(`${path}${path.includes('?') ? '&' : '?'}per_page=${pageSize}&page=${page}`);
    const items = response?.[key];
    if (page === 1) total = response?.total_count;
    requireInventory(validCount(total) && response?.total_count === total && Array.isArray(items) &&
      items.length === Math.min(pageSize, total - result.size), `${reason}_PAGINATION`);
    addUnique(result, items, item => item?.id, `${reason}_IDENTITY`);
    if (result.size === total) return result;
  }
  throw new Error(`STAGING_PAGES_INVENTORY_${reason}_PAGINATION`);
}

async function readDeployments(github, name) {
  const result = new Map();
  const cursors = new Set();
  let after = null;
  let total;
  for (let page = 1; page <= pageLimit; page++) {
    const response = await github('/graphql', {method: 'POST', body: {query: deploymentQuery,
      variables: {owner, name, after}}});
    const repo = response?.data?.repository;
    const listing = repo?.deployments;
    if (page === 1) total = listing?.totalCount;
    requireInventory((!response?.errors || Array.isArray(response.errors) && !response.errors.length) &&
      repo?.databaseId === repositoryId && repo.nameWithOwner === repositoryName && validCount(total) &&
      listing?.totalCount === total && Array.isArray(listing.nodes) &&
      listing.nodes.length === Math.min(pageSize, total - result.size), 'DEPLOYMENTS_PAGINATION');
    addUnique(result, listing.nodes, item => item?.databaseId, 'DEPLOYMENT_IDENTITY');
    const {hasNextPage, endCursor} = listing.pageInfo ?? {};
    requireInventory(hasNextPage === (result.size < total) &&
      (!listing.nodes.length || typeof endCursor === 'string' && endCursor && !cursors.has(endCursor)),
    'DEPLOYMENTS_CURSOR');
    if (!hasNextPage) return result;
    cursors.add(endCursor);
    after = endCursor;
  }
  throw new Error('STAGING_PAGES_INVENTORY_DEPLOYMENTS_PAGINATION');
}

function readConfiguredEnvironment(environment, policies, requireOwnerReview) {
  requireInventory(environment?.name === environmentName && environment.id === environmentId &&
    validDate(environment.updated_at) && typeof environment.can_admins_bypass === 'boolean' &&
    environment.deployment_branch_policy?.custom_branch_policies === true &&
    environment.deployment_branch_policy.protected_branches === false, 'ENVIRONMENT');
  requireInventory(policies?.total_count === 1 && policies.branch_policies?.length === 1 &&
    policies.branch_policies[0]?.type === 'branch' && policies.branch_policies[0]?.name === branch &&
    validId(policies.branch_policies[0]?.id), 'ENVIRONMENT_BRANCH');
  const rules = environment.protection_rules;
  requireInventory(Array.isArray(rules) && rules.length < 3 &&
    rules.filter(rule => rule?.type === 'branch_policy').length === 1 &&
    rules.every(rule => validId(rule?.id) && ['branch_policy', 'required_reviewers'].includes(rule.type)),
  'ENVIRONMENT_PROTECTION');
  const reviewRule = rules.find(rule => rule.type === 'required_reviewers');
  if (requireOwnerReview || reviewRule) {
    const reviewers = reviewRule?.reviewers;
    requireInventory(environment.can_admins_bypass === false && reviewRule?.prevent_self_review === false &&
      Array.isArray(reviewers) && reviewers.length === 1 && reviewers[0]?.type === 'User' &&
      expectedActor(reviewers[0].reviewer), 'ENVIRONMENT_OWNER_REVIEW');
  }
  return {id: environment.id, updatedAt: environment.updated_at, branchRuleId: policies.branch_policies[0].id,
    canAdminsBypass: environment.can_admins_bypass, requiredReviewerRuleId: reviewRule?.id ?? null};
}

function runIsLive(run, reason) {
  if (run?.status === 'completed') {
    requireInventory(terminalRunConclusions.has(run.conclusion), `${reason}_CONCLUSION`);
    return false;
  }
  requireInventory(liveRunStates.has(run?.status) && run.conclusion == null, `${reason}_STATUS`);
  return true;
}

function findGuardedRun(run, expected, mainSha) {
  const live = runIsLive(run, 'GUARDED_RUN');
  const validPhase = expected.phase.startsWith('approval-') ? live :
    expected.phase === 'terminal-no-apply' ? !live :
      run.status === 'in_progress' || expected.phase === 'after-pages' && !live && run.conclusion === 'success';
  requireInventory(run?.id === expected.id && run.workflow_id === guardedWorkflow.id &&
    run.path === guardedWorkflow.path && run.repository?.id === repositoryId &&
    run.repository.full_name === repositoryName && run.head_repository?.id === repositoryId &&
    run.head_repository.full_name === repositoryName && run.head_branch === branch && run.head_sha === mainSha &&
    run.event === 'workflow_dispatch' && run.run_attempt === 1 && run.display_title === expected.title &&
    expectedActor(run.actor) && expectedActor(run.triggering_actor) &&
    validDate(run.run_started_at ?? run.created_at) && validPhase, 'GUARDED_RUN');
  return run;
}

async function readGuardedJobs(github, root, run, expected, mainSha) {
  const jobs = await readRestInventory(github, `${root}/actions/runs/${run.id}/attempts/1/jobs`, 'jobs', 'JOBS');
  const source = [...jobs.values()];
  const gates = source.filter(job => job.name === guardedGate);
  const applies = source.filter(job => job.name === guardedApply);
  const deployments = source.filter(job => job.name === guardedJob);
  requireInventory(gates.length === 1 && applies.length <= 1 && deployments.length <= 1, 'GUARDED_JOB_COUNT');
  for (const job of source) {
    requireInventory(job.run_id === run.id && job.run_attempt === 1 && job.head_sha === mainSha &&
      (!legacyStagingJobs.has(job.name) || !runIsLive(job, 'LEGACY_JOB') && job.conclusion === 'skipped' &&
        Array.isArray(job.steps) && job.steps.length === 0), 'LEGACY_JOB');
  }
  const gate = gates[0];
  const publish = deployments[0] ?? null;
  const gateLive = runIsLive(gate, 'GUARDED_GATE');
  const publishLive = publish && runIsLive(publish, 'GUARDED_JOB');
  const publishWaiting = publishLive && publish.status !== 'in_progress';
  const gatePhase = {
    'approval-gate': gateLive && gate.status !== 'in_progress',
    reserve: gateLive && gate.status === 'in_progress',
    'terminal-no-apply': !gateLive,
  };
  requireInventory(gatePhase[expected.phase] ?? (!gateLive && gate.conclusion === 'success'), 'GUARDED_GATE_PHASE');
  const skipped = job => job?.status === 'completed' && job.conclusion === 'skipped' &&
    Array.isArray(job.steps) && job.steps.length === 0;
  const publishPhase = {
    'approval-gate': !publish || publishWaiting,
    reserve: !publish || publishWaiting,
    'approval-pages': publishWaiting,
    'before-pages': !publish || publishWaiting,
    'publishing-pages': publishLive && publish.status === 'in_progress',
    'after-pages': publish && !publishLive && publish.conclusion === 'success',
    'terminal-no-apply': skipped(applies[0]) && (!publish || skipped(publish)),
  };
  requireInventory(publishPhase[expected.phase], 'GUARDED_JOB_PHASE');
  return {target: Object.hasOwn(gatePhase, expected.phase) ? gate : publish, publish};
}

async function cancelledLegacyDeployment(github, root, deployment) {
  if (deployment.state !== 'WAITING' || deployment.latestStatus.state !== 'WAITING') return false;
  const {logUrl, id: statusId} = deployment.latestStatus;
  const prefix = `https://github.com/${repositoryName}/actions/runs/`;
  const identity = typeof logUrl === 'string' && logUrl.startsWith(prefix) &&
    /^([1-9][0-9]{0,15})\/job\/([1-9][0-9]{0,15})$/.exec(logUrl.slice(prefix.length));
  if (!identity) return false;
  const runId = Number(identity[1]);
  const jobId = Number(identity[2]);
  if (!validId(runId) || !validId(jobId)) return false;
  const [history, job] = await Promise.all([
    github(`${root}/deployments/${deployment.databaseId}/statuses?per_page=100&page=1`),
    github(`${root}/actions/jobs/${jobId}`),
  ]);
  if (!Array.isArray(history) || history.length < 2 || history.length >= pageSize ||
    history[0]?.node_id !== statusId || history[0]?.state !== 'waiting' ||
    !history.some(entry => entry?.state === 'error') || history.some(entry =>
      !['waiting', 'error'].includes(entry?.state) || entry.log_url !== logUrl || !validDate(entry.created_at)) ||
    job?.id !== jobId || job.run_id !== runId || job.run_attempt !== 1 || job.name !== 'deploy' ||
    job.head_sha !== deployment.commitOid || !['waiting', 'completed'].includes(job.status) ||
    job.conclusion !== 'cancelled' || !validDate(job.completed_at) || !Array.isArray(job.steps) || job.steps.length) return false;
  const run = await github(`${root}/actions/runs/${runId}/attempts/1`);
  return run?.id === runId && run.run_attempt === 1 && run.workflow_id === legacyDynamicWorkflow.id &&
    run.path === legacyDynamicWorkflow.path && run.event === 'dynamic' && run.repository?.id === repositoryId &&
    run.repository.full_name === repositoryName && run.head_branch === branch && run.head_sha === deployment.commitOid &&
    run.status === 'completed' && run.conclusion === 'cancelled';
}

async function verifyDeployment(github, root, deployment, run, job, phase) {
  requireInventory(deployment.originalEnvironment === environmentName && deployment.latestEnvironment === environmentName &&
    deployment.task === 'deploy' && validSha(deployment.commitOid) && validDate(deployment.createdAt),
  'DEPLOYMENT_RECORD');
  const status = deployment.latestStatus;
  requireInventory(typeof status?.id === 'string' && status.id.length > 0, 'DEPLOYMENT_STATUS_MISSING');
  const live = liveDeploymentStates.has(deployment.state) && liveDeploymentStates.has(status.state);
  const terminal = terminalDeploymentStates.has(deployment.state) && terminalStatusStates.has(status.state);
  requireInventory(live || terminal, 'DEPLOYMENT_STATE');
  const jobUrl = job && `https://github.com/${repositoryName}/actions/runs/${run.id}/job/${job.id}`;
  const own = Boolean(jobUrl && status.logUrl === jobUrl);
  // GitHub's previous branch publisher has left native WAITING records behind after cancelling a job.
  // Its exact cancelled run plus an unstarted job and full status history establish that these cannot resume.
  const cancelledLegacy = live && !own && await cancelledLegacyDeployment(github, root, deployment);
  requireInventory(!live || own && phase !== 'after-pages' || cancelledLegacy,
    `COMPETING_DEPLOYMENT_${deployment.databaseId}`);
  if (own) {
    requireInventory(run.head_sha === deployment.commitOid && deployment.ref?.name === branch &&
      deployment.ref.prefix === 'refs/heads/' && deployment.creator?.databaseId === ownerId &&
      deployment.creator.login === owner && Date.parse(deployment.createdAt) >= Date.parse(run.run_started_at ?? run.created_at),
    'GUARDED_DEPLOYMENT');
    requireInventory(phase !== 'terminal-no-apply' && live === (phase !== 'after-pages'), 'GUARDED_DEPLOYMENT_PHASE');
  }
  return {id: deployment.databaseId, state: deployment.state, latestStatusId: status.id, status: status.state,
    commit: deployment.commitOid, own, cancelledLegacy};
}

/**
 * Observe GitHub's Pages control plane for a protected branch and, when present, the exact guarded run.
 * The callback performs native requests and returns parsed JSON. The GitHub GraphQL POST only reads.
 * This inventory detects competing jobs and deployments. It does not create or hold the write window.
 */
export async function readPagesInventory(github, {repository = repositoryName, mainSha,
  expectedRun, ordinaryRun, requireOwnerReview = true} = {}) {
  requireInventory(typeof github === 'function' && repository === repositoryName && validSha(mainSha) &&
    typeof requireOwnerReview === 'boolean', 'INPUT');
  requireInventory(!ordinaryRun||!expectedRun&&requireOwnerReview===false&&validId(ordinaryRun.id)&&
    [guardedWorkflow.path,releaseWorkflow.path].includes(ordinaryRun.workflow),'ORDINARY_EXPECTED_RUN');
  if (expectedRun) {
    const gatePhase = ['approval-gate', 'reserve'].includes(expectedRun.phase);
    requireInventory(validId(expectedRun.id) && typeof expectedRun.title === 'string' && expectedRun.title.length < 300 &&
      expectedRun.title.startsWith('Guarded Staging baseline install / ') &&
      (expectedRun.jobName === undefined || expectedRun.jobName === (gatePhase ? guardedGate : guardedJob)) &&
      ['approval-gate', 'reserve', 'approval-pages', 'before-pages', 'publishing-pages', 'after-pages',
        'terminal-no-apply'].includes(expectedRun.phase),
    'EXPECTED_RUN');
  }
  const root = `/repos/${repository}`;
  const readBranch = async () => {
    const ref = await github(`${root}/branches/${branch}`);
    requireInventory(ref?.name === branch && ref.protected === true && ref.commit?.sha === mainSha, 'MAIN_CHANGED');
  };
  const readSite = async () => {
    const site = await github(`${root}/pages`);
    requireInventory(site?.build_type === 'workflow' && site.status === 'built' && site.html_url === pagesUrl &&
      site.source?.branch === branch && site.source.path === '/', 'SITE');
  };
  const readEnvironment = async () => {
    const [environment, policies] = await Promise.all([
      github(`${root}/environments/${environmentName}`), github(`${root}/environments/${environmentName}/deployment-branch-policies`),
    ]);
    return readConfiguredEnvironment(environment, policies, requireOwnerReview);
  };
  const [configuredEnvironment, workflowIndex] = await Promise.all([
    readEnvironment(), readRestInventory(github, `${root}/actions/workflows`, 'workflows', 'WORKFLOWS'), readBranch(), readSite(),
  ]);
  const workflows = [...PAGES_WRITER_WORKFLOWS, legacyDynamicWorkflow].map(({id, path}) => {
    const registered = workflowIndex.get(id);
    requireInventory(registered?.path === path && [...workflowIndex.values()].filter(item => item.path === path).length === 1 &&
      (registered.state === 'active' || ![guardedWorkflow.id, releaseWorkflow.id].includes(id) &&
       registered.state === 'disabled_manually'), 'WORKFLOW_IDENTITY');
    return {id, path, state: registered.state};
  });
  const observations = await Promise.all(workflows.map(workflow => readRestInventory(github,
    `${root}/actions/workflows/${workflow.id}/runs`, 'workflow_runs', 'RUNS')));
  let run,ordinary;
  for (const [index, records] of observations.entries()) {
    const workflow = workflows[index];
    for (const item of records.values()) {
      requireInventory(item.workflow_id === workflow.id, 'RUN_WORKFLOW');
      if (item.id === expectedRun?.id) {
        requireInventory(!run, 'GUARDED_RUN_DUPLICATE');
        run = findGuardedRun(item, expectedRun, mainSha);
      } else if(item.id===ordinaryRun?.id) {
        requireInventory(!ordinary&&item.path===ordinaryRun.workflow&&
          item.repository?.id===repositoryId&&item.repository.full_name===repository&&
          item.head_repository?.id===repositoryId&&item.head_repository.full_name===repository&&
          item.head_branch===branch&&item.head_sha===mainSha&&item.event==='workflow_dispatch'&&
          item.run_attempt===1&&item.status==='in_progress'&&expectedActor(item.actor)&&expectedActor(item.triggering_actor),
          'ORDINARY_RUN_IDENTITY');
        ordinary=item;
      } else {
        requireInventory(!runIsLive(item, 'RUN'), `COMPETING_RUN_${item.id}`);
      }
    }
  }
  requireInventory(!expectedRun || run, 'GUARDED_RUN_MISSING');
  requireInventory(!ordinaryRun||ordinary,'ORDINARY_RUN_MISSING');
  if(ordinary){
    const current=await readRestInventory(github,root+'/actions/runs/'+ordinary.id+'/attempts/1/jobs','jobs','ORDINARY_JOBS');
    const executing=[...current.values()].filter(job=>job.status==='in_progress');
    requireInventory(executing.length===1&&executing[0].name.endsWith('Verify the exact candidate before hosted jobs')&&
      executing[0].run_id===ordinary.id&&executing[0].run_attempt===1&&executing[0].head_sha===mainSha&&
      executing[0].labels?.includes('self-hosted')&&executing[0].labels?.includes('macOS')&&
      executing[0].labels?.includes('ARM64'),'ORDINARY_ADMISSION_JOB');
  }
  const jobs = run ? await readGuardedJobs(github, root, run, expectedRun, mainSha) : null;
  const name = repository.split('/')[1];
  const deployments = await readDeployments(github, name);
  const checkedDeployments = await Promise.all([...deployments.values()].map(deployment =>
    verifyDeployment(github, root, deployment, run, jobs?.publish, expectedRun?.phase)));
  const ownDeployments = checkedDeployments.filter(deployment => deployment.own);
  requireInventory(ownDeployments.length <= 1 && (expectedRun?.phase !== 'after-pages' ||
    ownDeployments[0]?.state === 'ACTIVE' && ownDeployments[0]?.status === 'SUCCESS'), 'GUARDED_DEPLOYMENT_PHASE');
  const [updated] = await Promise.all([readEnvironment(), readBranch(), readSite()]);
  requireInventory(Object.keys(configuredEnvironment).every(key => configuredEnvironment[key] === updated[key]),
    'ENVIRONMENT_CHANGED');
  const active = checkedDeployments.filter(deployment => deployment.state === 'ACTIVE');
  requireInventory(active.length === 1 && active[0].status === 'SUCCESS', 'ACTIVE_DEPLOYMENT');
  const guarded = ownDeployments[0];
  return {repository, mainSha, environment: configuredEnvironment, workflows, deploymentCount: deployments.size,
    activeDeployment: active[0], cancelledLegacyDeployments: checkedDeployments.filter(deployment => deployment.cancelledLegacy)
      .map(deployment => deployment.id), guardedRunId: run?.id ?? null, guardedJobId: jobs?.target?.id ?? null,
    ...(ordinary?{ordinaryRunId:ordinary.id}:{}),guardedDeployment: guarded ?? null, terminalNoApply: expectedRun?.phase === 'terminal-no-apply',
    terminalDeployment: guarded?.status === 'SUCCESS' ?
      {id: guarded.id, statusId: guarded.latestStatusId, state: 'SUCCESS'} : null};
}
