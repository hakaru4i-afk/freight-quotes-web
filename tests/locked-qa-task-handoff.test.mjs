import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {prepareStagingOwnerHandoff} from '../scripts/release/locked-qa-task-handoff.mjs';

const repository = 'hakaru4i-afk/freight-quotes-web';
const tasks = ['1', '2'].map(n => {
  const dispatch = `${n.repeat(8)}-aaaa-4aaa-8aaa-${n.repeat(12)}`;
  return {
    dispatch_digest: createHash('sha256').update(dispatch).digest('hex'),
    register_name: 'developments', record_id: `DEV-${n}`, source_key: `native:${n}`,
    feedback_id: `${n.repeat(8)}-aaaa-4bbb-8bbb-${n.repeat(12)}`,
    github_branch: `owner-task/${dispatch}`
  };
}).sort((left, right) => left.dispatch_digest.localeCompare(right.dispatch_digest));
const pins = tasks.map(task => task.dispatch_digest);
const validEnv = {
  GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_REPOSITORY: repository,
  GITHUB_REF: 'refs/heads/main', GITHUB_REF_PROTECTED: 'true',
  GITHUB_ACTOR: 'hakaru4i-afk', GITHUB_TRIGGERING_ACTOR: 'hakaru4i-afk', GITHUB_ACTOR_ID: '349383214',
  GITHUB_WORKFLOW_REF: `${repository}/.github/workflows/locked-qa-staging.yml@refs/heads/main`,
  GITHUB_RUN_ATTEMPT: '1', GITHUB_SHA: 'a'.repeat(40), GITHUB_RUN_ID: '42',
  FQ_STAGING_TASK_DISPATCH_DIGESTS: [...pins].reverse().join(','),
  SUPABASE_ACCESS_TOKEN: 'synthetic-staging-read-credential'
};

test('protected Owner uses one bounded Staging SQL read and emits only digest evidence', async () => {
  const receipt = await prepareStagingOwnerHandoff(validEnv, async (url, options) => {
    assert.equal(url, 'https://api.supabase.com/v1/projects/ibclzdkxiozbzmniiygv/database/query/read-only');
    assert.equal(options.redirect, 'error');
    assert.equal(options.method, 'POST');
    const {query, parameters} = JSON.parse(options.body);
    assert.deepEqual(parameters, pins);
    assert.match(query, /WHERE t\.dispatch_digest IN \(\$1, \$2\)/);
    assert.match(query, /freight\.engineering_register_entries/);
    assert.match(query, /e\.payload->>'sourceTaskKey' = t\.source_key/);
    assert.match(query, /f\.sender_role = 'owner'/);
    assert.match(query, /o\.key = 'owner' AND o\.value = a\.user_id/);
    assert.match(query, /t\.dispatch_status = 'pending'/);
    assert.match(query, /key = 'task-classification-storage-version' AND value = '1'/);
    assert.match(query, /classification\.value::jsonb->>'technicalMinimum' = 'full_protected_acceptance'/);
    assert.match(query, /NOT EXISTS \(\s+SELECT 1 FROM freight\.settings WHERE key = 'owner-dispatch-journal/);
    assert.match(query, /LIMIT 3\s*$/);
    return Response.json(tasks);
  });
  assert.equal(receipt.verifiedTasks, 2);
  assert.equal(receipt.dispatched, false);
  assert.equal(receipt.productionAuthorized, false);
  assert.deepEqual(receipt.dispatchDigests, pins);
  assert.equal(new Set(receipt.identityDigests).size, 2);
  const serialized = JSON.stringify(receipt);
  for (const {source_key, record_id, feedback_id, github_branch} of tasks) {
    for (const privateField of [source_key, record_id, feedback_id, github_branch]) {
      assert.ok(!serialized.includes(privateField));
    }
  }
});

test('wrong ref, actor, attempt, workflow or pins fail before using credentials', async () => {
  const noNetwork = () => assert.fail('unexpected provider request');
  for (const overrides of [
    {GITHUB_REF: 'refs/heads/candidate'}, {GITHUB_REF_PROTECTED: 'false'}, {GITHUB_ACTOR_ID: '1'},
    {GITHUB_RUN_ATTEMPT: '2'}, {GITHUB_WORKFLOW_REF: 'wrong-workflow'},
  ]) {
    await assert.rejects(prepareStagingOwnerHandoff({...validEnv, ...overrides}, noNetwork), /CONTEXT_DENIED/);
  }
  for (const value of [pins[0], [pins[0], pins[0]].join(','), [pins[0], '1; select 1'].join(',')]) {
    await assert.rejects(prepareStagingOwnerHandoff({...validEnv, FQ_STAGING_TASK_DISPATCH_DIGESTS: value}, noNetwork),
      /TWO_DISTINCT_STAGING_TASK_DIGESTS_REQUIRED/);
  }
});

test('absent, mismatched and aliased native rows cannot produce a receipt', async () => {
  for (const rows of [[], [tasks[0]], [...tasks, tasks[1]]]) {
    await assert.rejects(prepareStagingOwnerHandoff(validEnv, async () => Response.json(rows)), /NATIVE_IDENTITIES_UNVERIFIED/);
  }
  for (const field of ['dispatch_digest', 'source_key', 'feedback_id', 'record_id', 'github_branch']) {
    const rows = [tasks[0], {...tasks[1], [field]: tasks[0][field]}];
    await assert.rejects(prepareStagingOwnerHandoff(validEnv, async () => Response.json(rows)), /NATIVE_IDENTITIES_MISMATCH/);
  }
  await assert.rejects(prepareStagingOwnerHandoff(validEnv, async () => new Response('private provider error', {status: 403})),
    /STAGING_TASK_HANDOFF_READBACK_DENIED/);
});

test('preflight workflow job uses the isolated environment and has no write grant', () => {
  const yaml = readFileSync('.github/workflows/locked-qa-staging.yml', 'utf8');
  assert.match(yaml, /inputs\.confirmation == 'PREPARE STAGING TASK HANDOFF' && format\('staging-owner-task-handoff-\{0\}', github\.run_id\)/);
  const job = yaml.split('\n  qa-prepare-owner-task-handoff:\n')[1];
  assert.match(job, /github\.ref_protected/);
  assert.match(job, /inputs\.confirmation == 'PREPARE STAGING TASK HANDOFF'/);
  assert.match(job, /environment: isolated-qa/);
  assert.match(job, /permissions:\s+contents: read/);
  assert.doesNotMatch(job, /:\s*write\b/);
  assert.match(job, /path: \$\{\{ runner\.temp \}\}\/staging-owner-task-identities\.json/);
});
