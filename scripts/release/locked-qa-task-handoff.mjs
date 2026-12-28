import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {qaFunction, qaProject as project, qaRun, requireCheck, stagingUrl} from './locked-release.mjs';
import {readQaStagingLock} from './locked-qa-owner-staging-lock.mjs';

const repository = 'hakaru4i-afk/freight-quotes-web';
const isolatedSchema = `freight_qa_${qaRun}`;
const provider = `https://api.supabase.com/v1/projects/${project}`;
const github = `https://api.github.com/repos/${repository}`;
const sha256 = /^[a-f0-9]{64}$/;
const sha = /^[a-f0-9]{40}$/;
const runId = /^[1-9][0-9]{0,15}$/;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const digest = value => createHash('sha256').update(value).digest('hex');

// Read the durable Owner and catalogue records in the same SQL snapshot.
// Read the classification by its unique key before casting its text value to JSON.
// Other settings deliberately contain plain text. The public inputs are digests.
function validDispatchPins(pins) {
  return Array.isArray(pins) && pins.length === 2 &&
    pins.every(pin => typeof pin === 'string' && pin.length === 64 && sha256.test(pin)) &&
    pins[0] !== pins[1];
}

function snapshotQuery(schema, pins) {
  requireCheck(schema === isolatedSchema || schema === 'freight', 'STAGING_TASK_HANDOFF_SCHEMA_INVALID');
  // A previous protected read-only request succeeded with its SQL in query.
  // Avoid the parameter-array transport while preserving the database timeout.
  // Only exactly two distinct, canonical lowercase SHA-256 values may be
  // interpolated. No other user-provided data enters the SQL.
  requireCheck(validDispatchPins(pins), 'TWO_DISTINCT_STAGING_TASK_DIGESTS_REQUIRED');
  const pinLiterals = pins.map(pin => "'" + pin + "'").join(', ');
  return `
WITH candidates AS (
  SELECT t.*, encode(sha256(convert_to(t.dispatch_key::text, 'UTF8')), 'hex') AS dispatch_digest
  FROM ${schema}.owner_register_execution t
  WHERE t.dispatch_key IS NOT NULL
)
SELECT t.dispatch_digest, t.register_name, t.record_id, t.source_key,
       t.feedback_id::text AS feedback_id, t.github_branch
FROM candidates t
JOIN ${schema}.portal_feedback_requests f ON f.id = t.feedback_id
JOIN ${schema}.engineering_register_entries e
  ON e.id = t.record_id AND e.register_name = t.register_name AND e.source_key = t.source_key
WHERE t.dispatch_digest IN (${pinLiterals})
  AND t.decision = 'in_progress' AND t.dispatch_status = 'pending'
  AND t.deadline IS NOT NULL AND t.github_base_sha IS NULL AND t.github_run_id IS NULL
${schema === isolatedSchema ? '  AND t.review_sha IS NULL AND t.checks_passed IS FALSE\n' : ''}  AND t.last_error = '' AND t.github_branch = 'owner-task/' || t.dispatch_key::text
  AND NOT EXISTS (
    SELECT 1 FROM ${schema}.owner_register_execution alias
    WHERE alias.dispatch_key = t.dispatch_key AND alias.source_key <> t.source_key
  )
  AND f.sender_role = 'owner' AND f.status = 'in_progress' AND f.started_at IS NOT NULL
  AND e.payload->>'id' = t.record_id AND e.payload->>'register' = t.register_name
  AND e.payload->>'sourceTaskKey' = t.source_key
  AND COALESCE(e.payload->>'historyOnly', 'false') = 'false'
  AND COALESCE(e.payload->>'archived', 'false') = 'false'
  AND e.payload->>'status' NOT IN ('published', 'production_verified', 'accepted', 'rejected')
  AND EXISTS (
    SELECT 1 FROM ${schema}.accounts a
    JOIN ${schema}.settings o ON o.key = 'owner' AND o.value = a.user_id
    WHERE a.login = f.sender_login AND a.enabled = 1
  )
  AND EXISTS (
    SELECT 1 FROM ${schema}.settings
    WHERE key = 'task-classification-storage-version' AND value = '1'
  )
  AND EXISTS (
    SELECT 1 FROM (
      SELECT value FROM ${schema}.settings
      WHERE key = 'task-classification:' || t.source_key
      LIMIT 1
    ) classification
    WHERE classification.value::jsonb->>'policyVersion' = '1.2'
      AND classification.value::jsonb->>'category' IN ('A','B','C','D','E','F','G')
      AND classification.value::jsonb->>'recommendedCategory' IN ('A','B','C','D','E','F','G')
      AND classification.value::jsonb->>'effectiveCategory' IN ('A','B','C','D','E','F','G')
      AND classification.value::jsonb->>'priority' IN ('P0','P1','P2','P3','P4')
      AND classification.value::jsonb->>'technicalMinimum' = 'full_protected_acceptance'
  )
  AND NOT EXISTS (
    SELECT 1 FROM ${schema}.settings WHERE key = 'owner-dispatch-journal:v1:dispatch:' || t.dispatch_key::text
  )
ORDER BY t.dispatch_digest
LIMIT 3`;
}

// On a rejected request retain only a bounded, allowlisted PostgreSQL code.
// Never publish provider text, SQL, details, query parameters, or credentials.
const readbackSqlStates = new Set([
  '0A000', '22023', '22P02', '25P02', '26000', '42501', '42601', '42703',
  '42883', '42P01', '42P08', '42P18', '57014'
]);
async function readbackSqlState(response) {
  if (response.status !== 400 || !response.body?.getReader ||
      !/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type') ?? '')) return '';
  try {
    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8', {fatal: true});
    let size = 0, body = '';
    try {
      while (true) {
        const {done, value} = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 4096) {
          await reader.cancel();
          return '';
        }
        body += decoder.decode(value, {stream: true});
      }
    } finally {
      reader.releaseLock();
    }
    const error = JSON.parse(body + decoder.decode());
    if (!error || typeof error !== 'object' || Array.isArray(error)) return '';
    const codes = [error.code, error.sqlstate, error.sql_state,
      error.error?.code, error.error?.sqlstate, error.error?.sql_state];
    for (const message of [error.message, error.error?.message]) {
      if (typeof message !== 'string') continue;
      const match = message.match(/^(?:Failed to run sql query:\s*)?ERROR:\s*([A-Z0-9]{5}):(?:\s|$)/);
      if (match) codes.push(match[1]);
    }
    const found = new Set(codes.filter(code => readbackSqlStates.has(code)));
    return found.size === 1 ? [...found][0] : '';
  } catch {
    return '';
  }
}

async function readIsolatedRuntime(lock, token, fetcher) {
  const get = async (url, headers) => {
    const response = await fetcher(String(url), {method: 'GET', headers, redirect: 'error', cache: 'no-store',
      signal: AbortSignal.timeout(12_000)});
    requireCheck(response.ok, 'STAGING_TASK_HANDOFF_RUNTIME_READBACK_DENIED');
    return response.json();
  };
  const [pair, metadata] = await Promise.all([
    get(new URL('active-runtime-pair.json', stagingUrl), {accept: 'application/json'}),
    get(`${provider}/functions/${qaFunction}`, {authorization: `Bearer ${token}`, accept: 'application/json'})
  ]);
  requireCheck(metadata?.slug === qaFunction && metadata.status === 'ACTIVE' && metadata.verify_jwt === false &&
    uuid.test(metadata.id ?? '') && Number.isSafeInteger(metadata.version) && metadata.version > 0 &&
    sha256.test(metadata.ezbr_sha256 ?? ''), 'STAGING_TASK_HANDOFF_RUNTIME_PROVIDER_INVALID');
  const apiDeploymentId = `${project}_${metadata.id}_${metadata.version}`;
  requireCheck(pair?.schemaVersion === 1 && pair.environment === 'staging' && pair.productionAuthorized === false &&
    pair.frontendSha === lock.frontendSha && pair.backendSha === lock.backendSha &&
    pair.apiProject === project && pair.apiFunction === qaFunction && pair.apiVersion === metadata.version &&
    pair.apiDeploymentId === apiDeploymentId && pair.apiBundleSha256 === metadata.ezbr_sha256,
    'STAGING_TASK_HANDOFF_RUNTIME_PAIR_MISMATCH');
  return {...lock, apiFunction: qaFunction, apiVersion: metadata.version, apiDeploymentId,
    apiBundleSha256: metadata.ezbr_sha256, activePairDigest: digest(JSON.stringify(pair))};
}

async function readGithubTask(row, identityDigest, env, fetcher) {
  const issueNumber = Number(/^GH-FE-([1-9][0-9]{0,5})$/.exec(row.record_id)?.[1]);
  const issueId = Number(/^github:freight-quotes-web:issue:([1-9][0-9]{0,15})$/.exec(row.source_key)?.[1]);
  requireCheck(row.register_name === 'developments' && Number.isSafeInteger(issueNumber) && Number.isSafeInteger(issueId),
    'STAGING_TASK_HANDOFF_GITHUB_SOURCE_INVALID');
  const get = async path => {
    const response = await fetcher(`${github}/${path}`, {method: 'GET', redirect: 'error', cache: 'no-store',
      signal: AbortSignal.timeout(12_000), headers: {authorization: `Bearer ${env.GH_TOKEN}`, accept: 'application/vnd.github+json'}});
    requireCheck(response.ok, 'STAGING_TASK_HANDOFF_GITHUB_READBACK_DENIED');
    return response.json();
  };
  const filters = new URLSearchParams({state: 'all', head: `hakaru4i-afk:${row.github_branch}`, base: 'main', per_page: '100'});
  const [issue, pulls] = await Promise.all([get(`issues/${issueNumber}`), get(`pulls?${filters}`)]);
  requireCheck(issue?.id === issueId && issue.number === issueNumber && issue.repository_url === github &&
    issue.user?.id === 349383214 && issue.user.login === 'hakaru4i-afk' && !issue.pull_request &&
    (issue.state === 'open' || (issue.state === 'closed' && issue.state_reason === 'completed')),
    'STAGING_TASK_HANDOFF_GITHUB_ISSUE_MISMATCH');
  requireCheck(Array.isArray(pulls) && pulls.length === 1, 'STAGING_TASK_HANDOFF_GITHUB_PR_UNVERIFIED');
  const [pr] = pulls;
  requireCheck(Number.isSafeInteger(pr?.number) && pr.number > 0 && typeof pr.draft === 'boolean' &&
    pr.head?.ref === row.github_branch && pr.head.repo?.full_name === repository && sha.test(pr.head.sha ?? '') &&
    pr.base?.ref === 'main' && pr.base.repo?.full_name === repository,
    'STAGING_TASK_HANDOFF_GITHUB_PR_MISMATCH');
  let mergeSha = null;
  if (pr.state === 'closed') {
    requireCheck(typeof pr.merged_at === 'string' && Number.isFinite(Date.parse(pr.merged_at)) &&
      sha.test(pr.merge_commit_sha ?? '') && !pr.draft, 'STAGING_TASK_HANDOFF_GITHUB_MERGE_UNVERIFIED');
    mergeSha = pr.merge_commit_sha;
    if (mergeSha !== env.GITHUB_SHA) {
      const comparison = await get(`compare/${mergeSha}...${env.GITHUB_SHA}?per_page=1`);
      requireCheck(comparison?.status === 'ahead' && comparison.merge_base_commit?.sha === mergeSha,
        'STAGING_TASK_HANDOFF_GITHUB_MERGE_UNVERIFIED');
    }
  } else {
    requireCheck(pr.state === 'open' && issue.state === 'open', 'STAGING_TASK_HANDOFF_GITHUB_PR_UNVERIFIED');
    const ref = await get(`git/ref/heads/${row.github_branch}`);
    requireCheck(ref?.ref === `refs/heads/${row.github_branch}` && ref.object?.type === 'commit' &&
      ref.object.sha === pr.head.sha, 'STAGING_TASK_HANDOFF_GITHUB_HEAD_CHANGED');
  }
  const evidence = {identityDigest, issueNumber, issueState: issue.state, pullRequestNumber: pr.number,
    draft: pr.draft, headSha: pr.head.sha, mergeSha};
  return {...evidence, githubEvidenceDigest: digest(JSON.stringify(evidence))};
}

export async function prepareStagingOwnerHandoff(env, fetcher = fetch) {
  requireCheck(env.GITHUB_EVENT_NAME === 'workflow_dispatch' &&
    env.GITHUB_REPOSITORY === repository && env.GITHUB_REF === 'refs/heads/main' &&
    env.GITHUB_REF_PROTECTED === 'true' && env.GITHUB_ACTOR === 'hakaru4i-afk' &&
    env.GITHUB_ACTOR_ID === '349383214' && env.GITHUB_TRIGGERING_ACTOR === env.GITHUB_ACTOR &&
    env.GITHUB_WORKFLOW_REF === `${repository}/.github/workflows/locked-qa-staging.yml@refs/heads/main` &&
    env.GITHUB_RUN_ATTEMPT === '1' && sha.test(env.GITHUB_SHA ?? '') && runId.test(env.GITHUB_RUN_ID ?? ''),
    'STAGING_TASK_HANDOFF_CONTEXT_DENIED');
  const pins = String(env.FQ_STAGING_TASK_DISPATCH_DIGESTS ?? '').split(',');
  requireCheck(validDispatchPins(pins),
    'TWO_DISTINCT_STAGING_TASK_DIGESTS_REQUIRED');
  pins.sort();
  requireCheck(env.SUPABASE_ACCESS_TOKEN, 'STAGING_TASK_HANDOFF_READ_CREDENTIAL_REQUIRED');
  const isolated = env.FREIGHT_OWNER_TASK_STAGING_LOCK === 'true';
  const schema = isolated ? isolatedSchema : 'freight';
  const lock = isolated ? readQaStagingLock(env) : null;
  if (isolated) requireCheck(env.GH_TOKEN, 'STAGING_TASK_HANDOFF_GITHUB_READ_CREDENTIAL_REQUIRED');
  const databaseToken = isolated ? env.FQ_TASK25_DB_READ_TOKEN : env.SUPABASE_ACCESS_TOKEN;
  requireCheck(databaseToken, 'STAGING_TASK_HANDOFF_DATABASE_READ_CREDENTIAL_REQUIRED');
  const before = isolated ? await readIsolatedRuntime(lock, env.SUPABASE_ACCESS_TOKEN, fetcher) : null;
  const response = await fetcher(`${provider}/database/query/read-only`, {
    method: 'POST', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(12_000),
    headers: {authorization: `Bearer ${databaseToken}`, 'content-type': 'application/json'},
    body: JSON.stringify({query: snapshotQuery(schema, pins), disable_statement_timeout: false})
  });
  if (!response.ok) {
    const sqlstate = await readbackSqlState(response);
    requireCheck(false, 'STAGING_TASK_HANDOFF_READBACK_DENIED_HTTP_' + response.status +
      (sqlstate ? '_SQLSTATE_' + sqlstate : ''));
  }
  const rows = await response.json();
  requireCheck(Array.isArray(rows) && rows.length === 2, 'STAGING_TASK_HANDOFF_NATIVE_IDENTITIES_UNVERIFIED');
  const distinct = field => new Set(rows.map(row => row[field])).size === 2;
  requireCheck(rows.every((row, i) =>
    row?.dispatch_digest === pins[i] &&
    ['developments', 'remarks', 'updates'].includes(row.register_name) &&
    /^[A-Za-z0-9_.:-]{1,120}$/.test(row.record_id ?? '') &&
    typeof row.source_key === 'string' && row.source_key.length >= 3 && row.source_key.length <= 240 &&
    row.source_key.trim() === row.source_key && !/[\u0000-\u001f\u007f\[\]]/.test(row.source_key) &&
    !/^(?:undefined|null)$/i.test(row.source_key) && uuid.test(row.feedback_id ?? '') &&
    typeof row.github_branch === 'string' && row.github_branch.startsWith('owner-task/') &&
    uuid.test(row.github_branch.slice(11)) && digest(row.github_branch.slice(11)) === row.dispatch_digest) &&
    distinct('source_key') && distinct('feedback_id') && distinct('github_branch') &&
    new Set(rows.map(row => `${row.register_name}/${row.record_id}`)).size === 2,
    'STAGING_TASK_HANDOFF_NATIVE_IDENTITIES_MISMATCH');
  const identityDigests = rows.map(({dispatch_digest, register_name, record_id, source_key, feedback_id, github_branch}) =>
    digest(JSON.stringify([dispatch_digest, register_name, record_id, source_key, feedback_id, github_branch])));
  if (isolated) {
    const githubTasks = await Promise.all(rows.map((row, index) => readGithubTask(row, identityDigests[index], env, fetcher)));
    requireCheck(new Set(githubTasks.map(task => task.issueNumber)).size === 2 &&
      new Set(githubTasks.map(task => task.pullRequestNumber)).size === 2 &&
      new Set(githubTasks.map(task => task.headSha)).size === 2, 'STAGING_TASK_HANDOFF_GITHUB_TASKS_NOT_INDEPENDENT');
    const after = await readIsolatedRuntime(lock, env.SUPABASE_ACCESS_TOKEN, fetcher);
    requireCheck(JSON.stringify(before) === JSON.stringify(after), 'STAGING_TASK_HANDOFF_RUNTIME_CHANGED');
    return {
      schemaVersion: 1, state: 'ISOLATED_STAGING_OWNER_IDENTITIES_VERIFIED',
      project, scope: 'isolated-staging', schema, workflowRunId: env.GITHUB_RUN_ID,
      workflowHead: env.GITHUB_SHA, workflowRunAttempt: env.GITHUB_RUN_ATTEMPT,
      observedAt: new Date().toISOString(), ...after, verifiedTasks: 2,
      dispatchDigests: pins, identityDigests, githubTasks,
      intakeIdentityDigests: rows.map(({record_id, source_key, feedback_id, github_branch}) =>
        digest(JSON.stringify([record_id, source_key, feedback_id, github_branch]))),
      dispatchStatus: 'pending', dispatched: false, adoptionVerified: false, productionAuthorized: false
    };
  }
  return {
    schemaVersion: 1, state: 'STAGING_OWNER_IDENTITIES_VERIFIED',
    project, scope: 'shared-staging', workflowRunId: env.GITHUB_RUN_ID, workflowHead: env.GITHUB_SHA,
    verifiedTasks: 2, dispatchDigests: pins, identityDigests, dispatched: false, productionAuthorized: false
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    console.log(JSON.stringify(await prepareStagingOwnerHandoff(process.env)));
  } catch (error) {
    const message = error?.message ?? '';
    console.error(/^(?:STAGING_TASK_HANDOFF_[A-Z0-9_]+|TWO_DISTINCT_STAGING_TASK_DIGESTS_REQUIRED)$/.test(message)
      ? message : 'STAGING_TASK_HANDOFF_READBACK_FAILED');
    process.exitCode = 1;
  }
}
