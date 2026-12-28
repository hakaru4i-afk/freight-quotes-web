import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {prepareStagingOwnerHandoff} from '../scripts/release/locked-qa-task-handoff.mjs';
import {qaFunction, qaProject, readLock, stagingUrl} from '../scripts/release/locked-release.mjs';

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

function assertNativeRequestBody(body) {
  const request = JSON.parse(body);
  assert.deepEqual(Object.keys(request), ['query', 'disable_statement_timeout']);
  assert.equal(request.disable_statement_timeout, false);
  const {query} = request;
  assert.ok(query.includes("WHERE t.dispatch_digest IN (" + pins.map(pin => "'" + pin + "'").join(', ') + ")"));
  for (const pin of pins) assert.equal(query.split("'" + pin + "'").length - 1, 1);
  assert.doesNotMatch(query, /\$[12]\b/);
  assert.match(query, /ORDER BY t\.dispatch_digest\s+LIMIT 3\s*$/);
  return query;
}

test('protected Owner uses one bounded Staging SQL read and emits only digest evidence', async () => {
  const receipt = await prepareStagingOwnerHandoff(validEnv, async (url, options) => {
    assert.equal(url, 'https://api.supabase.com/v1/projects/ibclzdkxiozbzmniiygv/database/query/read-only');
    assert.equal(options.redirect, 'error');
    assert.equal(options.method, 'POST');
    const query = assertNativeRequestBody(options.body);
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
  for (const value of [
    pins[0], [pins[0], pins[0]].join(','), [pins[0], '1; select 1'].join(','),
    [pins[0], pins[1].toUpperCase()].join(','), [pins[0], pins[1] + '\n'].join(','),
    [pins[0], ("'; SELECT 1; --" + 'a'.repeat(64)).slice(0, 64)].join(','),
    [pins[0], ('a'.repeat(63) + "'")].join(','),
    [pins[0], ('a'.repeat(63) + '\n')].join(','),
    [pins[0], 'a'.repeat(63)].join(','), [pins[0], 'a'.repeat(65)].join(','),
    [...pins, 'a'.repeat(64)].join(',')
  ]) {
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

const isolatedEnv = {...validEnv, GITHUB_ACTIONS: 'true', FREIGHT_OWNER_TASK_STAGING_LOCK: 'true',
  GH_TOKEN: 'synthetic-github-read-credential', FQ_TASK25_DB_READ_TOKEN: 'synthetic-database-read-credential'};
const githubRoot = `https://api.github.com/repos/${repository}`;
const isolatedTasks = tasks.map((row, index) => ({...row, record_id: `GH-FE-${467 + index}`,
  source_key: `github:freight-quotes-web:issue:${1001 + index}`}));
const mergeSha = 'd'.repeat(40);
function readFixtureGithub(url, options, {differentHead = false, otherIssue = false, unreachableMerge = false} = {}) {
  assert.equal(options.method, 'GET');
  assert.equal(options.headers.authorization, 'Bearer ' + isolatedEnv.GH_TOKEN);
  assert.equal(options.redirect, 'error');
  const address = new URL(url);
  const path = address.pathname.slice(`/repos/${repository}/`.length);
  if (path.startsWith('issues/')) {
    const number = Number(path.split('/')[1]);
    assert.ok([467, 468].includes(number));
    return Response.json({number, id: otherIssue ? 7 : 1001 + number - 467, repository_url: githubRoot,
      user: {id: 349383214, login: 'hakaru4i-afk'}, state: number === 467 ? 'open' : 'closed', state_reason: 'completed'});
  }
  if (path === 'pulls') {
    const branch = address.searchParams.get('head')?.slice('hakaru4i-afk:'.length);
    const index = isolatedTasks.findIndex(task => task.github_branch === branch);
    assert.ok(index >= 0);
    assert.equal(address.searchParams.get('base'), 'main');
    return Response.json([{number: 900 + index, state: index ? 'closed' : 'open', draft: !index,
      merged_at: index ? '2026-12-28T12:00:00Z' : null, merge_commit_sha: index ? mergeSha : 'f'.repeat(40),
      head: {ref: branch, sha: String(index + 1).repeat(40), repo: {full_name: repository}},
      base: {ref: 'main', repo: {full_name: repository}}}]);
  }
  if (path.startsWith('git/ref/heads/')) {
    assert.equal(path, 'git/ref/heads/' + isolatedTasks[0].github_branch);
    return Response.json({ref: 'refs/heads/' + isolatedTasks[0].github_branch,
      object: {type: 'commit', sha: (differentHead ? '9' : '1').repeat(40)}});
  }
  assert.equal(path, `compare/${mergeSha}...${isolatedEnv.GITHUB_SHA}`);
  return Response.json({status: unreachableMerge ? 'diverged' : 'ahead', merge_base_commit: {sha: mergeSha}});
}
const lock = readLock('owner-task-staging-lock.json');
const stageUrl = new URL('active-runtime-pair.json', stagingUrl).href;
const providerUrl = `https://api.supabase.com/v1/projects/${qaProject}/functions/${qaFunction}`;
const readOnlySql = `https://api.supabase.com/v1/projects/${qaProject}/database/query/read-only`;
const runtime = version => {
  const id = '12345678-abcd-4321-8765-123456789abc';
  const bundle = 'b'.repeat(64);
  return {
    pair: {schemaVersion: 1, environment: 'staging', productionAuthorized: false, ...lock, apiProject: qaProject,
      apiFunction: qaFunction, apiVersion: version, apiDeploymentId: `${qaProject}_${id}_${version}`, apiBundleSha256: bundle},
    metadata: {id, version, slug: qaFunction, status: 'ACTIVE', verify_jwt: false, ezbr_sha256: bundle}
  };
};

test('isolated handoff confirms the exact runtime around one read-only snapshot', async () => {
  const calls = [];
  const {pair, metadata} = runtime(97);
  const receipt = await prepareStagingOwnerHandoff(isolatedEnv, async (url, options) => {
    calls.push([url, options.method]);
    assert.equal(options.redirect, 'error');
    assert.equal(options.cache, 'no-store');
    if (url === stageUrl) {
      assert.equal(options.headers.authorization, undefined);
      return Response.json(pair);
    }
    if (url.startsWith(githubRoot + '/')) return readFixtureGithub(url, options);
    if (url === providerUrl) {
      assert.equal(options.headers.authorization, 'Bearer ' + isolatedEnv.SUPABASE_ACCESS_TOKEN);
      return Response.json(metadata);
    }
    assert.equal(url, readOnlySql);
    assert.equal(options.headers.authorization, 'Bearer ' + isolatedEnv.FQ_TASK25_DB_READ_TOKEN);
    const query = assertNativeRequestBody(options.body);
    assert.doesNotMatch(query, /\bfreight\./);
    for (const table of ['owner_register_execution', 'portal_feedback_requests', 'engineering_register_entries', 'accounts', 'settings']) {
      assert.ok(query.includes(`freight_qa_rc20261110.${table}`));
    }
    assert.match(query, /t\.review_sha IS NULL AND t\.checks_passed IS FALSE/);
    assert.match(query, /ORDER BY t\.dispatch_digest\s+LIMIT 3\s*$/);
    return Response.json(isolatedTasks);
  });
  assert.deepEqual(calls.filter(([url]) => !url.startsWith(githubRoot + '/')), [[stageUrl, 'GET'], [providerUrl, 'GET'], [readOnlySql, 'POST'], [stageUrl, 'GET'], [providerUrl, 'GET']]);
  assert.equal(calls.filter(([url]) => url.startsWith(githubRoot + '/')).length, 6);
  assert.equal(receipt.state, 'ISOLATED_STAGING_OWNER_IDENTITIES_VERIFIED');
  assert.equal(receipt.scope, 'isolated-staging');
  assert.equal(receipt.schema, 'freight_qa_rc20261110');
  assert.equal(receipt.frontendSha, lock.frontendSha);
  assert.equal(receipt.backendSha, lock.backendSha);
  assert.equal(receipt.apiDeploymentId, pair.apiDeploymentId);
  assert.equal(receipt.apiBundleSha256, pair.apiBundleSha256);
  assert.equal(receipt.apiVersion, 97);
  assert.equal(receipt.workflowRunAttempt, '1');
  assert.equal(receipt.verifiedTasks, 2);
  assert.equal(receipt.dispatchStatus, 'pending');
  assert.equal(receipt.adoptionVerified, false);
  assert.equal(receipt.dispatched, false);
  assert.equal(receipt.productionAuthorized, false);
  assert.deepEqual(receipt.githubTasks.map(({issueNumber, issueState, pullRequestNumber, draft, headSha, mergeSha}) =>
    [issueNumber, issueState, pullRequestNumber, draft, headSha, mergeSha]), [
    [467, 'open', 900, true, '1'.repeat(40), null],
    [468, 'closed', 901, false, '2'.repeat(40), mergeSha]
  ]);
  for (const [index, {githubEvidenceDigest, ...proof}] of receipt.githubTasks.entries()) {
    assert.equal(proof.identityDigest, receipt.identityDigests[index]);
    assert.equal(githubEvidenceDigest, createHash('sha256').update(JSON.stringify(proof)).digest('hex'));
  }
  assert.deepEqual(receipt.intakeIdentityDigests, isolatedTasks.map(({record_id, source_key, feedback_id, github_branch}) =>
    createHash('sha256').update(JSON.stringify([record_id, source_key, feedback_id, github_branch])).digest('hex')));
  for (const {source_key, record_id, feedback_id, github_branch} of isolatedTasks) {
    for (const privateField of [source_key, record_id, feedback_id, github_branch]) {
      assert.ok(!JSON.stringify(receipt).includes(privateField));
    }
  }
});

test('isolated handoff fails before SQL on untrusted context, provider or lock', async () => {
  await assert.rejects(prepareStagingOwnerHandoff({...isolatedEnv, FQ_TASK25_DB_READ_TOKEN: ''},
    () => assert.fail('unexpected network request')), /STAGING_TASK_HANDOFF_DATABASE_READ_CREDENTIAL_REQUIRED/);
  await assert.rejects(prepareStagingOwnerHandoff({...isolatedEnv, GITHUB_ACTIONS: 'false'},
    () => assert.fail('unexpected network request')), /OWNER_TASK_STAGING_LOCK_REQUIRES_PROTECTED_WORKFLOW/);
  for (const fields of [{backendSha: 'c'.repeat(40)}, {productionAuthorized: true}, {apiVersion: 96}]) {
    const {pair, metadata} = runtime(97);
    await assert.rejects(prepareStagingOwnerHandoff(isolatedEnv, async url => {
      if (url === stageUrl) return Response.json({...pair, ...fields});
      assert.equal(url, providerUrl);
      return Response.json(metadata);
    }), /STAGING_TASK_HANDOFF_RUNTIME_PAIR_MISMATCH/);
  }
  await assert.rejects(prepareStagingOwnerHandoff(isolatedEnv, async url => {
    if (url === stageUrl) return Response.json(runtime(97).pair);
    assert.equal(url, providerUrl);
    return Response.json({...runtime(97).metadata, status: 'INACTIVE'});
  }), /STAGING_TASK_HANDOFF_RUNTIME_PROVIDER_INVALID/);
});

test('isolated handoff refuses a runtime change after the SQL snapshot', async () => {
  let version = 97;
  await assert.rejects(prepareStagingOwnerHandoff(isolatedEnv, async (url, options) => {
    if (url.startsWith(githubRoot + '/')) return readFixtureGithub(url, options);
    if (url === stageUrl) return Response.json(runtime(version).pair);
    if (url === providerUrl) return Response.json(runtime(version).metadata);
    assert.equal(url, readOnlySql);
    version = 98;
    return Response.json(isolatedTasks);
  }), /STAGING_TASK_HANDOFF_RUNTIME_CHANGED/);
});

test('isolated handoff fails closed on missing GitHub access or drifted issue, head or merge', async () => {
  await assert.rejects(prepareStagingOwnerHandoff({...isolatedEnv, GH_TOKEN: undefined},
    () => assert.fail('unexpected network request')), /STAGING_TASK_HANDOFF_GITHUB_READ_CREDENTIAL_REQUIRED/);
  for (const [change, error] of [
    [{otherIssue: true}, /GITHUB_ISSUE_MISMATCH/],
    [{differentHead: true}, /GITHUB_HEAD_CHANGED/],
    [{unreachableMerge: true}, /GITHUB_MERGE_UNVERIFIED/]
  ]) {
    const {pair, metadata} = runtime(97);
    await assert.rejects(prepareStagingOwnerHandoff(isolatedEnv, async (url, options) => {
      if (url === stageUrl) return Response.json(pair);
      if (url === providerUrl) return Response.json(metadata);
      if (url === readOnlySql) return Response.json(isolatedTasks);
      return readFixtureGithub(url, options, change);
    }), error);
  }
});

test('HTTP400 retains only one allowlisted SQLSTATE from a bounded provider JSON response', async () => {
  const prefix = 'STAGING_TASK_HANDOFF_READBACK_DENIED_HTTP_400';
  const secret = 'never-publish-provider-content-or-query';
  for (const [body, suffix] of [
    [{code: '42501', detail: secret}, '_SQLSTATE_42501'],
    [{error: {sqlstate: '42P01', message: secret}}, '_SQLSTATE_42P01'],
    [{message: 'Failed to run sql query: ERROR:  42883: ' + secret}, '_SQLSTATE_42883'],
    [{code: '42P18', message: 'ERROR: 42P18: ' + secret}, '_SQLSTATE_42P18'],
    [{code: '42P01', error: {code: '42501'}}, ''],
    [{code: 'UNKNW', message: secret}, ''],
    [{message: secret + ' ERROR: 42601: ' + secret}, ''],
    [{code: '42501', detail: 'x'.repeat(4097)}, ''],
    [[{code: '42501'}], '']
  ]) {
    let calls = 0;
    await assert.rejects(prepareStagingOwnerHandoff(validEnv, async () => {
      calls++;
      return Response.json(body, {status: 400});
    }), error => {
      assert.equal(error.message, prefix + suffix);
      assert.ok(!error.message.includes(secret));
      return true;
    });
    assert.equal(calls, 1);
  }
  await assert.rejects(prepareStagingOwnerHandoff(validEnv, async () =>
    new Response('ERROR: 42501: ' + secret, {status: 400})), error => {
    assert.equal(error.message, prefix);
    return true;
  });
  await assert.rejects(prepareStagingOwnerHandoff(validEnv, async () =>
    new Response('{not json', {status: 400, headers: {'Content-Type': 'application/json'}})), error => {
    assert.equal(error.message, prefix);
    return true;
  });
  let read = false;
  await assert.rejects(prepareStagingOwnerHandoff(validEnv, async () => ({
    ok: false, status: 401,
    get body() { read = true; throw Error('non-400 response body must not be read'); }
  })), /READBACK_DENIED_HTTP_401$/);
  assert.equal(read, false);
});

test('preflight workflow job uses the isolated environment and has no write grant', () => {
  const yaml = readFileSync('.github/workflows/locked-qa-staging.yml', 'utf8');
  assert.match(yaml, /inputs\.confirmation == 'PREPARE STAGING TASK HANDOFF' && format\('staging-owner-task-handoff-\{0\}', github\.run_id\)/);
  const job = yaml.split('\n  qa-prepare-owner-task-handoff:\n')[1];
  assert.match(job, /github\.ref_protected/);
  assert.match(job, /inputs\.confirmation == 'PREPARE STAGING TASK HANDOFF'/);
  assert.match(job, /environment: isolated-qa/);
  assert.match(yaml, /inputs\.confirmation == 'PREPARE STAGING TASK HANDOFF' && inputs\.owner_task_staging && 'owner-portal-production-release'/);
  assert.match(job, /inputs\.owner_task_staging && format\('isolated-staging-owner-task-identities-\{0\}'/);
  assert.match(job, /permissions:\s+contents: read/);
  assert.doesNotMatch(job, /:\s*write\b/);
  assert.match(job, /path: \$\{\{ runner\.temp \}\}\/staging-owner-task-identities\.json/);
});
