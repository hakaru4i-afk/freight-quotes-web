import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { claimArtifactMember, claimFromEvent, claimOwnerDispatch, collectOwnerDispatchQaClaim } from '../scripts/release/owner-dispatch-receiver-claim.mjs';

const endpoint = 'https://ibclzdkxiozbzmniiygv.supabase.co/functions/v1/freight-owner-dispatch-receiver-qa/claim';
const env = {
  GITHUB_SHA: '0123456789abcdef0123456789abcdef01234567',
  GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_REPOSITORY: 'hakaru4i-afk/freight-quotes-web',
  GITHUB_REPOSITORY_ID: '1437417858', GITHUB_REF: 'refs/heads/main', GITHUB_REF_PROTECTED: 'true',
  GITHUB_WORKFLOW_REF: 'hakaru4i-afk/freight-quotes-web/.github/workflows/owner-register-task-dispatch.yml@refs/heads/main',
  GITHUB_ACTOR: 'hakaru4i-afk', GITHUB_ACTOR_ID: '349383214', GITHUB_TRIGGERING_ACTOR: 'hakaru4i-afk',
  GITHUB_RUN_ATTEMPT: '1', GITHUB_RUN_ID: '7001', RUNNER_ENVIRONMENT: 'github-hosted',
  ACTIONS_ID_TOKEN_REQUEST_URL: 'https://pipelines.actions.githubusercontent.com/token?fixture=yes',
  ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'synthetic-request-token', FREIGHT_OWNER_DISPATCH_RECEIVER_URL: endpoint
};
const inputs = {
  record_id: 'GH-FE-17', dispatch_key: '00000000-0000-4000-8000-0000000000AB',
  source_key: 'github:freight-quotes-web:issue:17', feedback_id: '00000000-0000-4000-8000-0000000000EF',
  register: 'developments', base_sha: '0123456789abcdef0123456789abcdef01234567',
  task_description: ' стр. 1\r\n"示例" 🚚 ', deadline: '2026-12-29', task_title: 'Исправить форму'
};
const event = { ref: 'refs/heads/main', inputs };
const fixtureEndpoint = 'https://ibclzdkxiozbzmniiygv.supabase.co/functions/v1/freight-owner-dispatch-receiver-fixture-qa/claim';
const fixtureInputs = { ...inputs, dispatch_key: inputs.dispatch_key.toLowerCase(), feedback_id: inputs.feedback_id.toLowerCase(),
  source_key: 'qa:owner-dispatch-receiver:v1', record_id: 'OWNER-DISPATCH-QA-PROBE',
  task_title: 'Owner dispatch QA probe', task_description: 'Verify the isolated dispatch receiver' };
const fixtureEvent = { ...event, inputs: fixtureInputs };
// Vectors generated using BE ownerDispatchRequestDigest at 90bc8f7ee4fc.
const dispatchDigest = '9abedf3e238d1728083a37c10900639cd4dbd6cfcfac5269e1ccaa7fea49b485';
const codexDigest = '223879a09db210febadfd2d53a450de392e22d57d9961d25019b71674616744d';
const receipt = { kind: 'dispatch', runId: 7001, runAttempt: 1, dispatchKey: inputs.dispatch_key.toLowerCase(),
  requestDigest: dispatchDigest, phase: 'legacy', epoch: '12' };
const identity = () => Response.json({ value: 'synthetic.receiver.oidc' });

test('receiver client preserves both sender digest vectors and ignores only the Codex false default', () => {
  assert.equal(claimFromEvent(env, event).requestDigest, dispatchDigest);
  const codexEnv = { ...env, GITHUB_WORKFLOW_REF: env.GITHUB_WORKFLOW_REF.replace('owner-register-task-dispatch', 'owner-register-codex-exec') };
  const codex = { ...inputs, record_id: 'EXAMPLE-2', source_key: 'sample:2',
    task_description: 'A distinct fixture \u2028\n', task_title: 'Follow up' };
  assert.equal(claimFromEvent(codexEnv, { ref: 'main', inputs: codex }).requestDigest, codexDigest);
  for (const value of [false, 'false']) {
    const result = claimFromEvent(codexEnv, { ...event, inputs: { ...codex, continue_after_merged: value } });
    assert.equal(result.kind, 'codex');
    assert.equal(result.requestDigest, codexDigest);
  }
  assert.throws(() => claimFromEvent(codexEnv, { ...event, inputs: { ...codex, continue_after_merged: true } }), /EVENT_INVALID/);
  assert.notEqual(claimFromEvent(env, { ...event, inputs: { ...inputs, task_description: inputs.task_description.trim() } }).requestDigest, dispatchDigest);
});

test('claim requests the exact audience, sends only the event digest and key, and requires a bound ACK', async () => {
  const requests = [];
  const recorded = await collectOwnerDispatchQaClaim(env, event, async (url, options) => {
    requests.push({ url: new URL(url), options });
    return requests.length === 1 ? identity() : Response.json({ admitted: true, receipt });
  });
  const [github, receiver] = requests;
  assert.equal(requests.length, 2);
  assert.equal(github.url.searchParams.get('audience'), 'freight-owner-dispatch-receiver');
  assert.equal(github.url.searchParams.get('fixture'), 'yes');
  assert.equal(github.options.headers.Authorization, 'Bearer synthetic-request-token');
  assert.equal(github.options.redirect, 'error');
  assert.equal(receiver.url.href, endpoint);
  assert.equal(receiver.options.method, 'POST');
  assert.equal(receiver.options.redirect, 'error');
  assert.equal(receiver.options.headers.Authorization, 'Bearer synthetic.receiver.oidc');
  assert.deepEqual(JSON.parse(receiver.options.body), { dispatchKey: inputs.dispatch_key, requestDigest: dispatchDigest });
  assert.deepEqual(recorded, { schemaVersion: 1, scope: 'isolated-qa', workflowHead: env.GITHUB_SHA, receipt });
});

test('untrusted caller, changed inputs or receiver URL stop before any credential request', async () => {
  const noRequest = async () => assert.fail('Unexpected HTTP request');
  for (const change of [{ GITHUB_RUN_ATTEMPT: '2' }, { GITHUB_REF_PROTECTED: 'false' }, { RUNNER_ENVIRONMENT: 'self-hosted' },
    { GITHUB_WORKFLOW_REF: env.GITHUB_WORKFLOW_REF.replace('@refs/heads/main', '@refs/heads/another') },
    { GITHUB_TRIGGERING_ACTOR: 'someone-else' }, { GITHUB_REPOSITORY_ID: '1437417859' }]) {
    await assert.rejects(claimOwnerDispatch({ ...env, ...change }, event, noRequest), /CONTEXT_INVALID/);
  }
  for (const change of [{ unexpected: 'x' }, { task_description: null }, { dispatch_key: 'invalid' }, { continue_after_merged: false }]) {
    await assert.rejects(claimOwnerDispatch(env, { ...event, inputs: { ...inputs, ...change } }, noRequest), /EVENT_INVALID/);
  }
  await assert.rejects(claimOwnerDispatch(env, { ...event, ref: 'refs/tags/main' }, noRequest), /EVENT_INVALID/);
  await assert.rejects(claimOwnerDispatch({ ...env, FREIGHT_OWNER_DISPATCH_RECEIVER_URL: endpoint + '?changed' }, event, noRequest), /ENDPOINT_UNCONFIGURED/);
  await assert.rejects(claimOwnerDispatch({ ...env, ACTIONS_ID_TOKEN_REQUEST_URL: 'https://actions.githubusercontent.com.evil.invalid/token' }, event, noRequest), /OIDC_URL_INVALID/);
  await assert.rejects(collectOwnerDispatchQaClaim({ ...env, GITHUB_SHA: 'refs/heads/main' }, event, noRequest), /CONTEXT_INVALID/);
});

test('deferred sender ACK, replay, incomplete receipt or transport loss fail with one receiver POST', async () => {
  const cases = [
    [() => Response.json({ admitted: false, error: 'DURABLE_DISPATCH_RECEIPT_UNCERTAIN' }, { status: 409 }), /ACK_UNCERTAIN/],
    [() => Response.json({ admitted: false, error: 'DURABLE_DISPATCH_RECEIVER_GENERATION_DENIED' }, { status: 409 }), /GENERATION_DENIED/],
    [() => Response.json({ admitted: false, replayed: true, receipt }), /CLAIM_ALREADY_USED/],
    [() => Response.json({ admitted: true, receipt: { ...receipt, requestDigest: 'a'.repeat(64) } }), /ACK_UNCERTAIN/],
    [() => Response.json({ admitted: true, receipt: { ...receipt, runId: 7002 } }), /ACK_UNCERTAIN/],
    [() => Response.json({ admitted: true, receipt: { ...receipt, phase: 'frozen-legacy' } }), /ACK_UNCERTAIN/],
    [() => Response.json({ admitted: true, receipt, unexpected: 'x'.repeat(4096) }), /ACK_UNCERTAIN/],
    [() => Response.json({ admitted: false }, { status: 503 }), /ACK_UNCERTAIN/],
    [() => { throw Error('connection lost after request'); }, /ACK_UNCERTAIN/]
  ];
  for (const [result, reason] of cases) {
    let calls = 0;
    await assert.rejects(claimOwnerDispatch(env, event, async () => ++calls === 1 ? identity() : result()), reason);
    assert.equal(calls, 2);
  }
});

test('malformed token response never reaches the receiver', async () => {
  let calls = 0;
  await assert.rejects(claimOwnerDispatch(env, event, async () => {
    calls++;
    return Response.json({ value: 'not-an-oidc-token' });
  }), /OIDC_UNAVAILABLE/);
  assert.equal(calls, 1);
});

test('only the exact probe sends one claim to the dedicated fixture receiver and labels the artifact separately', async () => {
  const requests = [];
  const fixtureClaim = claimFromEvent(env, fixtureEvent);
  const fixtureReceipt = { ...receipt, requestDigest: fixtureClaim.requestDigest };
  const recorded = await collectOwnerDispatchQaClaim({ ...env, FREIGHT_OWNER_DISPATCH_RECEIVER_URL: '' }, fixtureEvent, async (url, options) => {
    requests.push({ url: new URL(url).href, options });
    return requests.length === 1 ? identity() : Response.json({ admitted: true, receipt: fixtureReceipt });
  });
  assert.equal(requests.length, 2);
  assert.equal(requests[1].url, fixtureEndpoint);
  assert.deepEqual(JSON.parse(requests[1].options.body), {
    dispatchKey: fixtureInputs.dispatch_key, requestDigest: fixtureClaim.requestDigest
  });
  assert.deepEqual(recorded, { schemaVersion: 1, scope: 'isolated-qa-fixture', workflowHead: env.GITHUB_SHA, receipt: fixtureReceipt });
});

test('reserved receiver identities refuse malformed, Codex and cross-endpoint claims before requesting credentials', async () => {
  const noRequest = async () => assert.fail('Unexpected HTTP request');
  for (const change of [{ source_key: 'qa:owner-dispatch-receiver:v2' }, { record_id: inputs.record_id },
    { source_key: inputs.source_key }, { base_sha: 'a'.repeat(40) }, { feedback_id: fixtureInputs.dispatch_key },
    { dispatch_key: inputs.dispatch_key }, { deadline: '2026-02-29' }, { task_description: 'Run ordinary effects' }]) {
    await assert.rejects(claimOwnerDispatch(env, { ...fixtureEvent, inputs: { ...fixtureInputs, ...change } }, noRequest), /FIXTURE_IDENTITY_INVALID/);
  }
  const codexEnv = { ...env, GITHUB_WORKFLOW_REF: env.GITHUB_WORKFLOW_REF.replace('owner-register-task-dispatch', 'owner-register-codex-exec') };
  await assert.rejects(claimOwnerDispatch(codexEnv, fixtureEvent, noRequest), /FIXTURE_IDENTITY_INVALID/);
  await assert.rejects(claimOwnerDispatch({ ...env, FREIGHT_OWNER_DISPATCH_RECEIVER_URL: fixtureEndpoint }, event, noRequest), /ENDPOINT_UNCONFIGURED/);
});

test('the hosted reusable job pins the client bytes and exposes no direct or effect trigger', () => {
  const load = path => readFileSync(new URL('../' + path, import.meta.url));
  const script = 'scripts/release/owner-dispatch-receiver-claim.mjs';
  const workflow = load('.github/workflows/owner-dispatch-receiver-claim.yml').toString();
  const digest = createHash('sha256').update(load(script)).digest('hex');
  assert.ok(workflow.includes(digest + '  ' + script));
  assert.match(workflow, /^on:\n  workflow_call:\n\n/mi);
  assert.match(workflow, /runs-on: ubuntu-24\.04/);
  assert.match(workflow, /id-token: write/);
  assert.ok(workflow.includes('path: ${{ runner.temp }}/' + claimArtifactMember));
  assert.ok(workflow.includes('name: owner-dispatch-receiver-qa-claim-attempt-${{ github.run_attempt }}'));
  assert.doesNotMatch(workflow, /workflow_dispatch:|issues: write|contents: write|pull-requests: write/);
});
