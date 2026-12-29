import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const repository = 'hakaru4i-afk/freight-quotes-web';
const main = 'refs/heads/main';
const audience = 'freight-owner-dispatch-receiver';
const receiver = 'https://ibclzdkxiozbzmniiygv.supabase.co/functions/v1/freight-owner-dispatch-receiver-qa/claim';
const fixtureReceiver = 'https://ibclzdkxiozbzmniiygv.supabase.co/functions/v1/freight-owner-dispatch-receiver-fixture-qa/claim';
const fixtureSource = 'qa:owner-dispatch-receiver:v1';
const fixtureRecord = 'OWNER-DISPATCH-QA-PROBE';
export const claimArtifactMember = 'owner-dispatch-receiver-qa-claim.json';
const callers = new Map([
  [repository + '/.github/workflows/owner-register-task-dispatch.yml@' + main, 'dispatch'],
  [repository + '/.github/workflows/owner-register-codex-exec.yml@' + main, 'codex']
]);
const fields = ['base_sha', 'deadline', 'dispatch_key', 'feedback_id', 'record_id',
  'register', 'source_key', 'task_description', 'task_title'];
const lowercaseUuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const uuid = new RegExp(lowercaseUuid.source, 'i');
const fail = code => { throw Error('OWNER_DISPATCH_RECEIVER_' + code); };

function fixtureScope(env, kind, inputs) {
  const reserved = inputs.source_key.trim().toLowerCase().startsWith('qa:owner-dispatch-receiver') ||
    inputs.record_id.trim().toUpperCase() === fixtureRecord;
  if (!reserved) return false;
  const deadline = new Date(inputs.deadline);
  if (kind !== 'dispatch' || inputs.source_key !== fixtureSource || inputs.record_id !== fixtureRecord ||
      inputs.register !== 'developments' || inputs.task_title !== 'Owner dispatch QA probe' ||
      inputs.task_description !== 'Verify the isolated dispatch receiver' ||
      inputs.base_sha !== env.GITHUB_SHA || !lowercaseUuid.test(inputs.dispatch_key) ||
      !lowercaseUuid.test(inputs.feedback_id) || inputs.dispatch_key === inputs.feedback_id ||
      !/^\d{4}-\d{2}-\d{2}$/.test(inputs.deadline) || inputs.deadline.startsWith('0000-') ||
      !Number.isFinite(deadline.valueOf()) ||
      deadline.toISOString().slice(0, 10) !== inputs.deadline)
    fail('FIXTURE_IDENTITY_INVALID');
  return true;
}

export function claimFromEvent(env, event) {
  const kind = callers.get(env.GITHUB_WORKFLOW_REF);
  const runId = Number(env.GITHUB_RUN_ID);
  if (!kind || env.GITHUB_EVENT_NAME !== 'workflow_dispatch' || env.GITHUB_REPOSITORY !== repository ||
      env.GITHUB_REPOSITORY_ID !== '1437417858' || env.GITHUB_REF !== main || env.GITHUB_REF_PROTECTED !== 'true' ||
      env.GITHUB_ACTOR !== 'hakaru4i-afk' || env.GITHUB_ACTOR_ID !== '349383214' ||
      env.GITHUB_TRIGGERING_ACTOR !== 'hakaru4i-afk' || env.RUNNER_ENVIRONMENT !== 'github-hosted' ||
      env.GITHUB_RUN_ATTEMPT !== '1' || !/^[1-9][0-9]{0,15}$/.test(env.GITHUB_RUN_ID) || !Number.isSafeInteger(runId))
    fail('CONTEXT_INVALID');

  const inputs = event?.inputs;
  if (![main, 'main'].includes(event?.ref) || !inputs || typeof inputs !== 'object' || Array.isArray(inputs) ||
      fields.some(key => !Object.hasOwn(inputs, key) || typeof inputs[key] !== 'string') ||
      !uuid.test(inputs.dispatch_key) || !/^[a-f0-9]{40}$/.test(inputs.base_sha))
    fail('EVENT_INVALID');
  const extras = Object.keys(inputs).filter(key => !fields.includes(key));
  if (extras.length && !(kind === 'codex' && extras.length === 1 && extras[0] === 'continue_after_merged' &&
      [false, 'false'].includes(inputs.continue_after_merged)))
    fail('EVENT_INVALID');

  // Match the BE journal's canonical JSON: sorted object keys, unchanged values.
  // return_run_details is added to the transport after the sender computes this digest.
  const payload = { inputs: Object.fromEntries(fields.map(key => [key, inputs[key]])), ref: 'main' };
  const requestDigest = createHash('sha256').update(JSON.stringify(payload)).digest('hex');
  const fixture = fixtureScope(env, kind, inputs);
  return { kind, runId, runAttempt: 1, dispatchKey: inputs.dispatch_key, requestDigest, ...(fixture ? { fixture } : {}) };
}

async function boundedJson(response, limit) {
  const chunks = [];
  let length = 0;
  for await (const chunk of response.body) {
    length += chunk.length;
    if (length > limit) throw Error('response too large');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

async function oidcIdentity(env, request) {
  let url;
  try { url = new URL(env.ACTIONS_ID_TOKEN_REQUEST_URL); } catch { fail('OIDC_URL_INVALID'); }
  if (url.protocol !== 'https:' || !url.hostname.endsWith('.actions.githubusercontent.com') ||
      url.username || url.password || url.port || url.hash || !env.ACTIONS_ID_TOKEN_REQUEST_TOKEN)
    fail('OIDC_URL_INVALID');
  url.searchParams.set('audience', audience);
  try {
    const response = await request(url, {
      headers: { Authorization: 'Bearer ' + env.ACTIONS_ID_TOKEN_REQUEST_TOKEN },
      redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(15000)
    });
    if (response.status !== 200) fail('OIDC_UNAVAILABLE');
    const body = await boundedJson(response, 32768);
    if (typeof body?.value !== 'string' || body.value.length > 16000 ||
        !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(body.value))
      fail('OIDC_UNAVAILABLE');
    return body.value;
  } catch { fail('OIDC_UNAVAILABLE'); }
}

async function requestClaim(env, claim, request) {
  const endpoint = claim.fixture ? fixtureReceiver : receiver;
  if (!claim.fixture && env.FREIGHT_OWNER_DISPATCH_RECEIVER_URL !== endpoint) fail('ENDPOINT_UNCONFIGURED');
  const token = await oidcIdentity(env, request);
  const { dispatchKey, requestDigest } = claim;
  let body;
  let status;
  try {
    const response = await request(endpoint, {
      method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ dispatchKey, requestDigest }),
      redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(15000)
    });
    status = response.status;
    body = await boundedJson(response, 2048);
  } catch { fail('ACK_UNCERTAIN'); }
  if (status === 409 && body?.error === 'DURABLE_DISPATCH_RECEIVER_GENERATION_DENIED') fail('GENERATION_DENIED');
  if (status !== 200 || !body) fail('ACK_UNCERTAIN');
  if (body.admitted === false && body.replayed === true) fail('CLAIM_ALREADY_USED');
  const receipt = body.receipt;
  if (body.admitted !== true || Object.keys(body).length !== 2 || !receipt || Object.keys(receipt).length !== 7 ||
      receipt.kind !== claim.kind || receipt.runId !== claim.runId || receipt.runAttempt !== claim.runAttempt ||
      receipt.dispatchKey !== dispatchKey.toLowerCase() || receipt.requestDigest !== requestDigest ||
      !['legacy', '1'].includes(receipt.phase) || typeof receipt.epoch !== 'string' || !/^[1-9][0-9]{0,15}$/.test(receipt.epoch))
    fail('ACK_UNCERTAIN');
  return Object.freeze(receipt);
}

export async function claimOwnerDispatch(env, event, request = fetch) {
  return requestClaim(env, claimFromEvent(env, event), request);
}

export async function collectOwnerDispatchQaClaim(env, event, request = fetch) {
  if (!/^[a-f0-9]{40}$/.test(env.GITHUB_SHA ?? '')) fail('CONTEXT_INVALID');
  const claim = claimFromEvent(env, event);
  const receipt = await requestClaim(env, claim, request);
  return { schemaVersion: 1, scope: claim.fixture ? 'isolated-qa-fixture' : 'isolated-qa', workflowHead: env.GITHUB_SHA, receipt };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const evidence = await collectOwnerDispatchQaClaim(process.env, JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8')));
    writeFileSync(join(process.env.RUNNER_TEMP, claimArtifactMember), JSON.stringify(evidence) + '\n', { flag: 'wx', mode: 0o600 });
    console.log('OWNER_DISPATCH_RECEIVER_CLAIM_ACKNOWLEDGED');
  } catch (error) {
    const safe = /^OWNER_DISPATCH_RECEIVER_[A-Z_]+$/;
    console.error(safe.test(error?.message ?? '') ? error.message : 'OWNER_DISPATCH_RECEIVER_CLAIM_FAILED');
    process.exitCode = 1;
  }
}
