import {strict as assert} from 'node:assert';
import test from 'node:test';
import {PAGES_WRITER_WORKFLOWS, readPagesInventory} from '../scripts/release/staging-pages-window-inventory.mjs';

const owner = {login: 'hakaru4i-afk', id: 349383214};
const repository = `${owner.login}/freight-quotes-web`;
const root = `/repos/${repository}`;
const teamRepository = {id: 1437417858, full_name: repository};
const mainSha = '1'.repeat(40);
const instant = '2027-01-01T01:02:03Z';
const title = `Guarded Staging baseline install / 12:34:${'a'.repeat(64)}`;
const legacyWorkflow = {id: 399701404, path: 'dynamic/pages/pages-build-deployment'};
const workflows = [...PAGES_WRITER_WORKFLOWS, legacyWorkflow].map(workflow => ({...workflow, state: 'active'}));
const gateName = 'Reserve the guarded Staging Pages window';
const applyName = 'Install the first guarded Staging API';
const pagesName = 'Publish the guarded Staging Pages package';
const targetRun = {
  id: 150, workflow_id: workflows[0].id, path: workflows[0].path, repository: teamRepository,
  head_repository: teamRepository, head_branch: 'main', head_sha: mainSha, event: 'workflow_dispatch',
  run_attempt: 1, display_title: title, actor: owner, triggering_actor: owner, run_started_at: instant,
  status: 'in_progress', conclusion: null,
};
const job = (id, name, status, conclusion = null, steps = []) => ({
  id, name, status, conclusion, steps, run_id: targetRun.id, run_attempt: 1, head_sha: mainSha,
});
const completedGate = job(220, gateName, 'completed', 'success');
const legacyLog = `https://github.com/${repository}/actions/runs/130/job/210`;
const publishLog = `https://github.com/${repository}/actions/runs/150/job/221`;
const original = {
  databaseId: 1, state: 'ACTIVE', task: 'deploy', originalEnvironment: 'github-pages',
  latestEnvironment: 'github-pages', commitOid: mainSha, createdAt: instant,
  latestStatus: {id: 'status-1', state: 'SUCCESS'},
};
const candidate = {
  ...original, databaseId: 2, ref: {name: 'main', prefix: 'refs/heads/'},
  creator: {login: owner.login, databaseId: owner.id}, latestStatus: {id: 'status-2', state: 'SUCCESS', logUrl: publishLog},
};
const waitingLegacy = {
  ...original, databaseId: 3, state: 'WAITING', latestStatus: {id: 'status-3', state: 'WAITING', logUrl: legacyLog},
};
const inventoryOptions = phase => ({mainSha, ...(phase ? {expectedRun: {id: targetRun.id, title, phase}} : {})});

function nativeFixture({deployments = [original], competition, run, jobs = [], changedMain = false, reviewer = true,
  startedLegacy = false, deployedLegacy = false} = {}) {
  let branchReads = 0;
  return async (path, request) => {
    if (path === '/graphql') {
      assert.equal(request.method, 'POST');
      const offset = Number(request.body.variables.after ?? 0);
      const nodes = deployments.slice(offset, offset + 100);
      return {data: {repository: {databaseId: teamRepository.id, nameWithOwner: repository, deployments: {
        nodes, totalCount: deployments.length, pageInfo: {
          hasNextPage: offset + nodes.length < deployments.length, endCursor: String(offset + nodes.length),
        },
      }}}};
    }
    if (path === `${root}/branches/main`) {
      branchReads++;
      return {name: 'main', protected: true, commit: {sha: changedMain && branchReads > 1 ? '2'.repeat(40) : mainSha}};
    }
    if (path === `${root}/pages`) {
      return {build_type: 'workflow', status: 'built', html_url: 'https://hakaru4i-afk.github.io/freight-quotes-web/',
        source: {branch: 'main', path: '/'}};
    }
    if (path === `${root}/environments/github-pages`) {
      return {name: 'github-pages', id: 25601666917, updated_at: instant, can_admins_bypass: !reviewer,
        deployment_branch_policy: {custom_branch_policies: true, protected_branches: false},
        protection_rules: [{id: 10, type: 'branch_policy'}, ...(reviewer ? [{id: 11, type: 'required_reviewers',
          prevent_self_review: false, reviewers: [{type: 'User', reviewer: owner}]}] : [])]};
    }
    if (path === `${root}/environments/github-pages/deployment-branch-policies`) {
      return {total_count: 1, branch_policies: [{id: 12, name: 'main', type: 'branch'}]};
    }
    if (path === `${root}/actions/workflows?per_page=100&page=1`) return {total_count: workflows.length, workflows};
    const workflowRuns = /\/actions\/workflows\/(\d+)\/runs\?per_page=100&page=1$/.exec(path);
    if (workflowRuns) {
      const id = Number(workflowRuns[1]);
      const workflow_runs = [];
      if (id === workflows[0].id && run) workflow_runs.push(run);
      if (id === workflows[1].id && competition) workflow_runs.push({id: 999, workflow_id: id, ...competition});
      return {total_count: workflow_runs.length, workflow_runs};
    }
    if (path === `${root}/actions/runs/150/attempts/1/jobs?per_page=100&page=1`) return {total_count: jobs.length, jobs};
    if (path === `${root}/deployments/3/statuses?per_page=100&page=1`) {
      return [{state: 'waiting', node_id: 'status-3', log_url: legacyLog, created_at: instant},
        {state: 'error', log_url: legacyLog, created_at: instant},
        ...(deployedLegacy ? [{state: 'in_progress', log_url: legacyLog, created_at: instant}] : [])];
    }
    if (path === `${root}/actions/jobs/210`) {
      return {id: 210, run_id: 130, run_attempt: 1, name: 'deploy', head_sha: mainSha, status: 'waiting',
        conclusion: 'cancelled', completed_at: instant, steps: startedLegacy ? [{name: 'Set up job'}] : []};
    }
    if (path === `${root}/actions/runs/130/attempts/1`) {
      return {id: 130, run_attempt: 1, workflow_id: legacyWorkflow.id, path: legacyWorkflow.path, event: 'dynamic',
        repository: teamRepository, head_branch: 'main', head_sha: mainSha, status: 'completed', conclusion: 'cancelled'};
    }
    throw Error(`Unexpected fixture request ${path}`);
  };
}

test('Pages inventory paginates native history and checks the protected branch and Owner review', async () => {
  const old = Array.from({length: 100}, (_, offset) => ({...original, databaseId: 100 + offset,
    state: 'INACTIVE', latestStatus: {id: `inactive-${offset}`, state: 'INACTIVE'}}));
  const inventory = await readPagesInventory(nativeFixture({deployments: [...old, original]}), inventoryOptions());
  assert.equal(inventory.deploymentCount, 101);
  assert.equal(inventory.activeDeployment.id, original.databaseId);
  await assert.rejects(readPagesInventory(nativeFixture({deployments: [...old, old[0]]}), inventoryOptions()),
    /DEPLOYMENT_IDENTITY/);
  await assert.rejects(readPagesInventory(nativeFixture({changedMain: true}), inventoryOptions()), /MAIN_CHANGED/);
  await assert.rejects(readPagesInventory(nativeFixture({reviewer: false}), inventoryOptions()), /ENVIRONMENT_OWNER_REVIEW/);
  const observed = await readPagesInventory(nativeFixture({reviewer: false}), {mainSha, requireOwnerReview: false});
  assert.equal(observed.environment.requiredReviewerRuleId, null);
});

test('the window rejects competing pending runs and any unknown GitHub state', async () => {
  for (const status of ['queued', 'requested', 'pending', 'waiting', 'in_progress', 'unexpected']) {
    await assert.rejects(readPagesInventory(nativeFixture({competition: {status, conclusion: null}}), inventoryOptions()),
      /COMPETING_RUN_|RUN_STATUS/);
  }
  await readPagesInventory(nativeFixture({competition: {status: 'completed', conclusion: 'startup_failure'}}), inventoryOptions());
});

test('an old Pages WAITING record only clears with exact native evidence of an unstarted cancelled job', async () => {
  const fixture = {deployments: [original, waitingLegacy]};
  const inventory = await readPagesInventory(nativeFixture(fixture), inventoryOptions());
  assert.deepEqual(inventory.cancelledLegacyDeployments, [waitingLegacy.databaseId]);
  await assert.rejects(readPagesInventory(nativeFixture({...fixture, startedLegacy: true}), inventoryOptions()),
    /COMPETING_DEPLOYMENT_3/);
  await assert.rejects(readPagesInventory(nativeFixture({...fixture, deployedLegacy: true}), inventoryOptions()),
    /COMPETING_DEPLOYMENT_3/);
});

test('approval selects the exact waiting gate and reservation requires the same job to be running', async () => {
  const waitingRun = {...targetRun, status: 'waiting'};
  const gate = job(220, gateName, 'waiting');
  const pending = await readPagesInventory(nativeFixture({run: waitingRun, jobs: [gate]}), inventoryOptions('approval-gate'));
  assert.equal(pending.guardedJobId, 220);
  const held = await readPagesInventory(nativeFixture({run: targetRun, jobs: [job(220, gateName, 'in_progress')]}),
    inventoryOptions('reserve'));
  assert.equal(held.guardedJobId, 220);
  await assert.rejects(readPagesInventory(nativeFixture({run: targetRun, jobs: [gate]}), inventoryOptions('reserve')),
    /GUARDED_GATE_PHASE/);
});

test('Pages approval and terminal publication are tied to the selected run and job', async () => {
  const pending = {...candidate, state: 'WAITING', latestStatus: {...candidate.latestStatus, state: 'WAITING'}};
  const approval = await readPagesInventory(nativeFixture({run: targetRun, deployments: [original, pending],
    jobs: [completedGate, job(221, pagesName, 'queued')]}), inventoryOptions('approval-pages'));
  assert.equal(approval.guardedJobId, 221);
  const fixture = {run: {...targetRun, status: 'completed', conclusion: 'success'}, deployments: [candidate],
    jobs: [completedGate, job(221, pagesName, 'completed', 'success')]};
  const finished = await readPagesInventory(nativeFixture(fixture), inventoryOptions('after-pages'));
  assert.deepEqual(finished.terminalDeployment, {id: 2, statusId: 'status-2', state: 'SUCCESS'});
  await assert.rejects(readPagesInventory(nativeFixture({...fixture, jobs: [completedGate, job(222, pagesName, 'completed', 'success')]}),
    inventoryOptions('after-pages')), /GUARDED_DEPLOYMENT_PHASE/);
});

test('terminal no-apply requires native evidence that the exact install job skipped before reaching its steps', async () => {
  const fixture = {run: {...targetRun, status: 'completed', conclusion: 'cancelled'},
    jobs: [completedGate, job(222, applyName, 'completed', 'skipped')]};
  const completed = await readPagesInventory(nativeFixture(fixture), inventoryOptions('terminal-no-apply'));
  assert.equal(completed.terminalNoApply, true);
  await assert.rejects(readPagesInventory(nativeFixture({...fixture, jobs: [completedGate]}), inventoryOptions('terminal-no-apply')),
    /GUARDED_JOB_PHASE/);
  const ambiguous = job(222, applyName, 'completed', 'cancelled', [{name: 'Send deployment'}]);
  await assert.rejects(readPagesInventory(nativeFixture({...fixture, jobs: [completedGate, ambiguous]}),
    inventoryOptions('terminal-no-apply')), /GUARDED_JOB_PHASE/);
});

test('a guarded run cannot start an old API writer, rebind, checkpoint, or legacy Pages job', async () => {
  for (const name of ['prepare','rollback-api','Hold staging checkpoint lease','task25-route','deploy']) {
    const legacy = job(223,name,'in_progress');
    const fixture = {run:targetRun,jobs:[completedGate,legacy]};
    await assert.rejects(readPagesInventory(nativeFixture(fixture),inventoryOptions('before-pages')), /LEGACY_JOB/);
    const skipped = job(223,name,'completed','skipped');
    await readPagesInventory(nativeFixture({...fixture,jobs:[completedGate,skipped]}),inventoryOptions('before-pages'));
  }
});

test('ordinary source prehost allows only its exact live Mac admission and no competing publisher', async()=>{
  const admission={...job(399,'mac-prehost-admission / Verify the exact candidate before hosted jobs','in_progress'),
    labels:['self-hosted','macOS','ARM64','freight-mac-qa']};
  const ordinary={...targetRun,display_title:'Locked QA staging only'};
  const opts={mainSha,requireOwnerReview:false,ordinaryRun:{id:ordinary.id,workflow:ordinary.path}};
  const observed=await readPagesInventory(nativeFixture({reviewer:false,run:ordinary,jobs:[admission]}),opts);
  assert.equal(observed.ordinaryRunId,ordinary.id);
  await assert.rejects(readPagesInventory(nativeFixture({reviewer:false,run:ordinary,jobs:[{...admission,labels:['ubuntu-latest']}]}),opts),
    /ORDINARY_ADMISSION_JOB/);
  await assert.rejects(readPagesInventory(nativeFixture({reviewer:false,run:ordinary,jobs:[admission],changedMain:true}),opts),
    /MAIN_CHANGED/);
});
