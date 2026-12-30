import {createHash} from 'node:crypto';
import {readFileSync, writeFileSync, appendFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {requireCheck} from './locked-release.mjs';
import {readQaStagingLock} from './locked-qa-owner-staging-lock.mjs';

const repo = 'hakaru4i-afk/freight-quotes-web';
const owner = 'hakaru4i-afk';
const ownerId = 349383214;
const project = 'ibclzdkxiozbzmniiygv';
const target = 'freight-api-qa-rc20261110';
const api = `https://${project}.supabase.co/functions/v1/${target}`;
const github = `https://api.github.com/repos/${repo}`;
const workflow = `${repo}/.github/workflows/isolated-qa-oidc-browser.yml@refs/heads/main`;
const sha = /^[a-f0-9]{40}$/;
const digestPattern = /^[a-f0-9]{64}$/;
const uuidPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const branchPattern = /^owner-task\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const digest = data => createHash('sha256').update(data).digest('hex');
const newTaskConfirmation = 'ONE NEW OWNER TASK';
const singleIntakeCapability = 'single-new-native-owner-v1';
const historicalIssues = new Set([467, 552]);
export const singleTaskIntake = env => env.OWNER_TASK_CONFIRMATION === newTaskConfirmation;
const check = (test, code) => requireCheck(test, 'ISOLATED_OWNER_TASK_' + code);

export function requireIntakeJob(env) {
  check(env.GITHUB_ACTIONS === 'true' && env.GITHUB_EVENT_NAME === 'workflow_dispatch' &&
    env.GITHUB_REPOSITORY === repo && env.GITHUB_WORKFLOW_REF === workflow &&
    env.GITHUB_REF === 'refs/heads/main' && env.GITHUB_REF_PROTECTED === 'true' &&
    env.GITHUB_ACTOR === owner && env.GITHUB_ACTOR_ID === String(ownerId) &&
    env.GITHUB_TRIGGERING_ACTOR === owner && env.GITHUB_RUN_ATTEMPT === '1' &&
    /^[1-9][0-9]{0,15}$/.test(env.GITHUB_RUN_ID ?? '') && sha.test(env.GITHUB_SHA ?? ''),
  'PROTECTED_CONTEXT_REQUIRED');
  check(!env.OWNER_TASK_CONFIRMATION || singleTaskIntake(env), 'INTAKE_CONFIRMATION_INVALID');
}

export function parseTaskSpecs(input, single = false) {
  const parts = typeof input === 'string' ? input.split(',') : [];
  const tasks = parts.map(part => /^([1-9][0-9]{0,5}):([A-G]):(P[0-4])$/.exec(part));
  if (single) {
    check(tasks.length === 1 && tasks[0] && !historicalIssues.has(Number(tasks[0][1])), 'ONE_NEW_ISSUE_REQUIRED');
  } else {
    check(tasks.length === 2 && tasks.every(Boolean) && tasks[0][1] !== tasks[1][1], 'TWO_DISTINCT_ISSUES_REQUIRED');
  }
  return tasks.map(([, issue, category, priority]) => ({issue: Number(issue), category, priority}));
}

function deadlineDate(value) {
  check(/^\d{4}-\d{2}-\d{2}$/.test(value ?? '') && Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value && value >= new Date().toISOString().slice(0, 10),
  'DEADLINE_REQUIRED');
  return value;
}

async function readIssue(issue, token, fetcher) {
  const r = await fetcher(`${github}/issues/${issue}`, {redirect: 'error', cache: 'no-store',
    signal: AbortSignal.timeout(15_000), headers: {authorization: 'Bearer ' + token, accept: 'application/vnd.github+json'}});
  check(r.ok, 'SOURCE_ISSUE_READ_FAILED');
  const row = await r.json();
  check(row.number === issue && Number.isSafeInteger(row.id) && row.id > 0 &&
    row.state === 'open' && !row.pull_request && row.repository_url === github &&
    row.user?.id === ownerId && row.user?.login === owner &&
    row.html_url === `https://github.com/${repo}/issues/${issue}` &&
    typeof row.title === 'string' && row.title.length >= 3 && row.title.length <= 180 &&
    typeof row.body === 'string' && row.body.length >= 5 && row.body.length <= 5500 &&
    typeof row.created_at === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(row.created_at),
  'SOURCE_ISSUE_NOT_ELIGIBLE');
  return row;
}

function toRegisterRecord(issue, task) {
  return {
    id: `GH-FE-${issue.number}`, register: 'developments', sourceTaskKey: `github:freight-quotes-web:issue:${issue.id}`,
    title: issue.title, description: issue.body, area: 'Изолированный Staging', roles: ['owner'],
    status: 'new', priority: task.priority, detectedAt: issue.created_at, received_at: issue.created_at,
    expected: `Критерии приёмки указаны в ${issue.html_url}`, impact: issue.title,
    reason: 'Задача из открытого реестра Владельца', version: 'isolated-qa',
    responsible: 'Owner', verification: issue.html_url
  };
}

async function requestQa(route, fetcher, token, body) {
  const url = new URL(api + route);
  url.searchParams.set('forceFunctionRegion', 'eu-central-1');
  const headers = {origin: 'https://hakaru4i-afk.github.io', accept: 'application/json'};
  if (token) headers.authorization = 'Bearer ' + token;
  if (body) headers['content-type'] = 'application/json';
  return fetcher(url, {method: body ? 'POST' : 'GET', body: body ? JSON.stringify(body) : undefined,
    headers, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(30_000)});
}

async function verifyRuntime(proof, lock, fetcher) {
  check(proof?.frontendSha === lock.frontendSha && proof?.backendSha === lock.backendSha &&
    proof?.activeRuntimePair?.environment === 'staging' && proof.activeRuntimePair.productionAuthorized === false &&
    proof.deployment?.project === project && proof.deployment.function === target &&
    proof.deployment.id && Number.isSafeInteger(proof.deployment.version) &&
    proof.activeRuntimePair.apiDeploymentId === `${project}_${proof.deployment.id}_${proof.deployment.version}` &&
    digestPattern.test(proof.deployment.bundle ?? ''), 'STAGING_ATTESTATION_REQUIRED');
  const health = await requestQa('/health', fetcher);
  check(health.ok, 'STAGING_HEALTH_UNAVAILABLE');
  const meta = await health.json();
  check(meta.projectRef === project && meta.environment === 'staging' && meta.qaRun === 'rc20261110' &&
    meta.deploymentId === proof.activeRuntimePair.apiDeploymentId && meta.backendSha === lock.backendSha,
  'STAGING_RUNTIME_CHANGED');
}

export async function startIsolatedOwnerTasks({env, specs, deadline, lock, proof, ownerToken, githubToken, fetcher = fetch}) {
  requireIntakeJob(env);
  check(digestPattern.test(ownerToken ?? '') && githubToken, 'PROTECTED_CREDENTIALS_REQUIRED');
  const single = singleTaskIntake(env);
  const tasks = parseTaskSpecs(specs, single);
  deadlineDate(deadline);
  const issues = await Promise.all(tasks.map(({issue}) => readIssue(issue, githubToken, fetcher)));
  const records = tasks.map((task, i) => toRegisterRecord(issues[i], task));
  await verifyRuntime(proof, lock, fetcher);
  if (single) {
    const response = await requestQa('/api/owner-register-execution?intakeCapability=' + singleIntakeCapability, fetcher, ownerToken);
    check(response.ok, 'SINGLE_INTAKE_CAPABILITY_REQUIRED');
    const info = await response.json();
    check(info.ok === true && info.capability === singleIntakeCapability, 'SINGLE_INTAKE_CAPABILITY_REQUIRED');
  }
  const created = await Promise.allSettled(records.map(async record => {
    const r = await requestQa('/api/engineering-registers', fetcher, ownerToken, {action: 'create', record});
    check(r.ok, 'NATIVE_INTAKE_FAILED');
    const body = await r.json();
    check(body.ok === true && body.id === record.id && body.register === record.register &&
      (single ? r.status === 201 && body.created === true && body.existing !== true
        : body.created === true || body.existing === true), 'NATIVE_INTAKE_UNCONFIRMED');
  }));
  check(created.every(r => r.status === 'fulfilled'),
    single ? 'SINGLE_NATIVE_INTAKE_UNCONFIRMED' : 'NATIVE_INTAKE_INCOMPLETE_CHECK_BOTH_BEFORE_RETRY');
  const started = await Promise.allSettled(tasks.map(async ({issue, category, priority}, index) => {
    const {register, id, sourceTaskKey} = records[index];
    const r = await requestQa('/api/owner-register-execution', fetcher, ownerToken, {
      action: single ? 'start_new_native_owner_task' : 'start', register, recordId: id, deadline, taskClassification: {category, priority}
    });
    check(r.ok, 'NATIVE_START_FAILED');
    const body = await r.json();
    const row = body.item;
    check(body.ok === true && (!single || r.status === 202 && body.startedNew === true) &&
      row?.register === register && row.recordId === id &&
      row.sourceKey === sourceTaskKey && row.decision === 'in_progress' && row.dispatchStatus === 'pending' &&
      row.deadline === deadline && uuidPattern.test(row.feedbackId ?? '') && branchPattern.test(row.branch ?? ''),
    'NATIVE_START_UNCONFIRMED');
    return {issue, issueId: issues[index].id, row};
  }));
  check(started.every(r => r.status === 'fulfilled'),
    single ? 'SINGLE_NATIVE_START_UNCONFIRMED' : 'NATIVE_START_INCOMPLETE_CHECK_BOTH_BEFORE_RETRY');
  const readbackRoute = single
    ? '/api/owner-register-execution?singleIntakeRecord=' + encodeURIComponent(records[0].id)
    : '/api/owner-register-execution?register=developments';
  const actual = await requestQa(readbackRoute, fetcher, ownerToken);
  check(actual.ok, 'NATIVE_READBACK_FAILED');
  const readback = await actual.json();
  check(readback.ok === true && Array.isArray(readback.items), 'NATIVE_READBACK_INVALID');
  const handoff = started.map(({value: {issue, issueId, row}}, index) => {
    const match = readback.items.filter(item => item.recordId === row.recordId);
    check(match.length === 1 && ['recordId', 'sourceKey', 'feedbackId', 'branch', 'decision', 'dispatchStatus', 'deadline']
      .every(key => match[0][key] === row[key]), 'NATIVE_READBACK_MISMATCH');
    const policy = match[0].taskClassification;
    check(policy?.category === tasks[index].category && policy.priority === tasks[index].priority &&
      /^[A-G]$/.test(policy.effectiveCategory ?? '') && policy.effectiveCategory >= policy.category &&
      policy.technicalMinimum === 'full_protected_acceptance', 'NATIVE_CLASSIFICATION_UNCONFIRMED');
    return {issue, issueId, branch: row.branch,
      classification: {category: policy.category, effectiveCategory: policy.effectiveCategory, priority: policy.priority,
        technicalMinimum: policy.technicalMinimum},
      identityDigest: digest(JSON.stringify([row.recordId, row.sourceKey, row.feedbackId, row.branch]))};
  });
  check(new Set(handoff.map(task => task.branch)).size === tasks.length &&
    new Set(started.map(({value}) => value.row.feedbackId)).size === tasks.length,
    'NATIVE_IDENTITIES_NOT_INDEPENDENT');
  await verifyRuntime(proof, lock, fetcher);
  return {
    schemaVersion: 1, state: single ? 'ISOLATED_OWNER_SINGLE_TASK_STARTED' : 'ISOLATED_OWNER_TASKS_STARTED', productionAuthorized: false,
    project, apiFunction: target, apiDeploymentId: proof.activeRuntimePair.apiDeploymentId,
    frontendSha: lock.frontendSha, backendSha: lock.backendSha, workflowRunId: env.GITHUB_RUN_ID,
    workflowHead: env.GITHUB_SHA, deadline, tasks: handoff
  };
}

export async function createTaskBranch({env, receipt, approvedReceiptSha, lock, issue, githubToken, fetcher = fetch}) {
  requireIntakeJob(env);
  check(githubToken && digestPattern.test(approvedReceiptSha ?? '') && digest(receipt) === approvedReceiptSha,
    'INTAKE_ARTIFACT_DIGEST_MISMATCH');
  const proof = JSON.parse(receipt);
  const single = singleTaskIntake(env);
  const count = single ? 1 : 2;
  const state = single ? 'ISOLATED_OWNER_SINGLE_TASK_STARTED' : 'ISOLATED_OWNER_TASKS_STARTED';
  check(proof?.schemaVersion === 1 && proof.state === state &&
    proof.productionAuthorized === false && proof.project === project && proof.apiFunction === target &&
    proof.frontendSha === lock.frontendSha && proof.backendSha === lock.backendSha &&
    proof.workflowRunId === env.GITHUB_RUN_ID && proof.workflowHead === env.GITHUB_SHA &&
    Array.isArray(proof.tasks) && proof.tasks.length === count &&
    new Set(proof.tasks.map(t => t.issue)).size === count && new Set(proof.tasks.map(t => t.branch)).size === count,
  'INTAKE_ARTIFACT_OUT_OF_SCOPE');
  const task = proof.tasks.find(t => t.issue === issue);
  check(task && (!single || !historicalIssues.has(issue)) && branchPattern.test(task.branch ?? '') &&
    digestPattern.test(task.identityDigest ?? ''), 'HANDOFF_TASK_NOT_VERIFIED');
  check((await readIssue(issue, githubToken, fetcher)).id === task.issueId, 'HANDOFF_ISSUE_CHANGED');
  const ref = 'refs/heads/' + task.branch;
  const options = {redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(15_000),
    headers: {authorization: 'Bearer ' + githubToken, accept: 'application/vnd.github+json', 'content-type': 'application/json'}};
  const readRef = () => fetcher(`${github}/git/ref/heads/${task.branch}`, options);
  let verified = await readRef();
  if (verified.status === 404) {
    // GitHub creates a ref only when absent. Reconcile ambiguous and conflicting
    // acknowledgements by reading that same ref, with no second write.
    try {
      await fetcher(`${github}/git/refs`, {...options, method: 'POST', body: JSON.stringify({ref, sha: env.GITHUB_SHA})});
    } catch {}
    verified = await readRef();
  }
  check(verified.ok, 'WORK_REF_NOT_CONFIRMED');
  const result = await verified.json();
  check(result.ref === ref && result.object?.type === 'commit' && result.object.sha === env.GITHUB_SHA,
    'WORK_REF_READBACK_MISMATCH');
  return {
    schemaVersion: 1, state: single ? 'ISOLATED_OWNER_SINGLE_TASK_GITHUB_HANDOFF' : 'ISOLATED_OWNER_TASK_GITHUB_HANDOFF', productionAuthorized: false,
    workflowRunId: env.GITHUB_RUN_ID, issue, issueId: task.issueId,
    nativeIdentityDigest: task.identityDigest, branch: task.branch, baseSha: env.GITHUB_SHA
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const e = process.env;
  try {
    const [mode, file] = process.argv.slice(2);
    if (mode === 'start') {
      const receipt = await startIsolatedOwnerTasks({
        env: e, specs: e.OWNER_TASK_SPECS, deadline: e.OWNER_TASK_DEADLINE, lock: readQaStagingLock(),
        proof: JSON.parse(readFileSync(e.QA_BROWSER_BACKEND_PROOF_FILE, 'utf8')),
        ownerToken: JSON.parse(readFileSync(e.QA_SESSIONS_FILE, 'utf8')).owner, githubToken: e.GH_TOKEN
      });
      const bytes = JSON.stringify(receipt) + '\n';
      writeFileSync(file, bytes, {flag: 'wx', mode: 0o600});
      appendFileSync(e.GITHUB_OUTPUT, `receipt_sha256=${digest(bytes)}\nissues=${JSON.stringify(receipt.tasks.map(t => t.issue))}\n`);
    } else {
      check(mode === 'handoff', 'MODE_INVALID');
      const proof = await createTaskBranch({env: e, receipt: readFileSync(file), approvedReceiptSha: e.OWNER_TASK_RECEIPT_SHA, lock: readQaStagingLock(),
        issue: Number(e.OWNER_TASK_ISSUE), githubToken: e.GH_TOKEN});
      writeFileSync(e.OWNER_TASK_BRANCH_PROOF_FILE, JSON.stringify(proof) + '\n', {flag: 'wx', mode: 0o600});
    }
  } catch (error) {
    console.error(/^ISOLATED_OWNER_TASK_[A-Z_]+$/.test(error?.message ?? '') ? error.message : 'ISOLATED_OWNER_TASK_FAILED');
    process.exitCode = 1;
  }
}
