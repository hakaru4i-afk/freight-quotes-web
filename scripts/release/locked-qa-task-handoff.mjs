import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {requireCheck} from './locked-release.mjs';

const repository = 'hakaru4i-afk/freight-quotes-web';
const project = 'ibclzdkxiozbzmniiygv';
const sha256 = /^[a-f0-9]{64}$/;
const sha = /^[a-f0-9]{40}$/;
const runId = /^[1-9][0-9]{0,15}$/;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const digest = value => createHash('sha256').update(value).digest('hex');

// Read the durable Owner and catalogue records in the same SQL snapshot.
// The GitHub inputs are digests because this repository is public.
const query = `
WITH candidates AS (
  SELECT t.*, encode(sha256(convert_to(t.dispatch_key::text, 'UTF8')), 'hex') AS dispatch_digest
  FROM freight.owner_register_execution t
  WHERE t.dispatch_key IS NOT NULL
)
SELECT t.dispatch_digest, t.register_name, t.record_id, t.source_key,
       t.feedback_id::text AS feedback_id, t.github_branch
FROM candidates t
JOIN freight.portal_feedback_requests f ON f.id = t.feedback_id
JOIN freight.engineering_register_entries e
  ON e.id = t.record_id AND e.register_name = t.register_name AND e.source_key = t.source_key
WHERE t.dispatch_digest IN ($1, $2)
  AND t.decision = 'in_progress' AND t.dispatch_status = 'pending'
  AND t.deadline IS NOT NULL AND t.github_base_sha IS NULL AND t.github_run_id IS NULL
  AND t.last_error = '' AND t.github_branch = 'owner-task/' || t.dispatch_key::text
  AND NOT EXISTS (
    SELECT 1 FROM freight.owner_register_execution alias
    WHERE alias.dispatch_key = t.dispatch_key AND alias.source_key <> t.source_key
  )
  AND f.sender_role = 'owner' AND f.status = 'in_progress' AND f.started_at IS NOT NULL
  AND e.payload->>'id' = t.record_id AND e.payload->>'register' = t.register_name
  AND e.payload->>'sourceTaskKey' = t.source_key
  AND COALESCE(e.payload->>'historyOnly', 'false') = 'false'
  AND COALESCE(e.payload->>'archived', 'false') = 'false'
  AND e.payload->>'status' NOT IN ('published', 'production_verified', 'accepted', 'rejected')
  AND EXISTS (
    SELECT 1 FROM freight.accounts a
    JOIN freight.settings o ON o.key = 'owner' AND o.value = a.user_id
    WHERE a.login = f.sender_login AND a.enabled = 1
  )
  AND EXISTS (
    SELECT 1 FROM freight.settings
    WHERE key = 'task-classification-storage-version' AND value = '1'
  )
  AND EXISTS (
    SELECT 1 FROM freight.settings classification
    WHERE classification.key = 'task-classification:' || t.source_key
      AND classification.value::jsonb->>'policyVersion' = '1.2'
      AND classification.value::jsonb->>'category' IN ('A','B','C','D','E','F','G')
      AND classification.value::jsonb->>'recommendedCategory' IN ('A','B','C','D','E','F','G')
      AND classification.value::jsonb->>'effectiveCategory' IN ('A','B','C','D','E','F','G')
      AND classification.value::jsonb->>'priority' IN ('P0','P1','P2','P3','P4')
      AND classification.value::jsonb->>'technicalMinimum' = 'full_protected_acceptance'
  )
  AND NOT EXISTS (
    SELECT 1 FROM freight.settings WHERE key = 'owner-dispatch-journal:v1:dispatch:' || t.dispatch_key::text
  )
ORDER BY t.dispatch_digest
LIMIT 3`;

export async function prepareStagingOwnerHandoff(env, fetcher = fetch) {
  requireCheck(env.GITHUB_EVENT_NAME === 'workflow_dispatch' &&
    env.GITHUB_REPOSITORY === repository && env.GITHUB_REF === 'refs/heads/main' &&
    env.GITHUB_REF_PROTECTED === 'true' && env.GITHUB_ACTOR === 'hakaru4i-afk' &&
    env.GITHUB_ACTOR_ID === '349383214' && env.GITHUB_TRIGGERING_ACTOR === env.GITHUB_ACTOR &&
    env.GITHUB_WORKFLOW_REF === `${repository}/.github/workflows/locked-qa-staging.yml@refs/heads/main` &&
    env.GITHUB_RUN_ATTEMPT === '1' && sha.test(env.GITHUB_SHA ?? '') && runId.test(env.GITHUB_RUN_ID ?? ''),
    'STAGING_TASK_HANDOFF_CONTEXT_DENIED');
  const pins = String(env.FQ_STAGING_TASK_DISPATCH_DIGESTS ?? '').split(',');
  requireCheck(pins.length === 2 && pins.every(pin => pin.length === 64 && sha256.test(pin)) && pins[0] !== pins[1],
    'TWO_DISTINCT_STAGING_TASK_DIGESTS_REQUIRED');
  pins.sort();
  requireCheck(env.SUPABASE_ACCESS_TOKEN, 'STAGING_TASK_HANDOFF_READ_CREDENTIAL_REQUIRED');
  const response = await fetcher(`https://api.supabase.com/v1/projects/${project}/database/query/read-only`, {
    method: 'POST', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(12_000),
    headers: {authorization: `Bearer ${env.SUPABASE_ACCESS_TOKEN}`, 'content-type': 'application/json'},
    body: JSON.stringify({query, parameters: pins})
  });
  requireCheck(response.ok, 'STAGING_TASK_HANDOFF_READBACK_DENIED');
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
    console.error(/^(?:STAGING_TASK_HANDOFF_[A-Z_]+|TWO_DISTINCT_STAGING_TASK_DIGESTS_REQUIRED)$/.test(message)
      ? message : 'STAGING_TASK_HANDOFF_READBACK_FAILED');
    process.exitCode = 1;
  }
}
