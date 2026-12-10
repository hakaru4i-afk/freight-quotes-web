import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
const repo = 'hakaru4i-afk/freight-quotes-web';
const owner = 'hakaru4i-afk', ownerId = '349383214';
const project = 'ibclzdkxiozbzmniiygv';
const slug = 'freight-qa-credential-broker';
const base = 'https://' + project + '.supabase.co/functions/v1/';
const origin = 'https://hakaru4i-afk.github.io';
const actor = 'carrierA';
const hex = x => typeof x === 'string' && /^[a-f0-9]{64}$/.test(x);
function requireFact(value, code) { if (!value) throw Error(code); }
export function context(env, event) {
  requireFact(env.GITHUB_ACTIONS === 'true' && env.GITHUB_EVENT_NAME === 'workflow_dispatch'
    && env.GITHUB_REPOSITORY === repo && env.GITHUB_REF === 'refs/heads/main'
    && env.GITHUB_WORKFLOW_REF === repo + '/.github/workflows/isolated-qa-oidc-browser.yml@refs/heads/main'
    && env.GITHUB_ACTOR === owner && env.GITHUB_TRIGGERING_ACTOR === owner && env.GITHUB_ACTOR_ID === ownerId
    && /^[1-9]\d*$/.test(env.GITHUB_RUN_ID ?? '') && env.GITHUB_RUN_ATTEMPT === '1', 'BROKER_CONTEXT_REJECTED');
  const inputs = event?.inputs || {};
  const match = /^([1-9]\d{0,5}):([a-f0-9]{64}):(normal|blocked)$/.exec(inputs.broker_proof || '');
  requireFact(inputs.diagnostic_mode === 'broker_probe' && match && Number(match[1]) > 9
    && Object.entries(inputs).every(([k,v]) => ['diagnostic_mode','broker_proof'].includes(k) || v === ''),
  'BROKER_INPUT_REJECTED');
  return { version: Number(match[1]), digest: match[2], phase: match[3] };
}
export async function probe(env, event, transport = fetch) {
  const { version, digest, phase } = context(env, event);
  const oidcUrl = new URL(env.ACTIONS_ID_TOKEN_REQUEST_URL);
  requireFact(oidcUrl.protocol === 'https:' && !oidcUrl.port && !oidcUrl.username && !oidcUrl.password
    && oidcUrl.hostname.endsWith('.actions.githubusercontent.com'), 'BROKER_OIDC_HOST_REJECTED');
  requireFact(env.SUPABASE_ACCESS_TOKEN && env.ACTIONS_ID_TOKEN_REQUEST_TOKEN, 'BROKER_REQUIRED_ACCESS_MISSING');
  oidcUrl.searchParams.set('audience','freight-isolated-qa-credentials');
  async function request(url, options={}) {
    const r = await transport(url, {...options,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(12000)});
    return { status:r.status, data:await r.json() };
  }
  async function attest() {
    const { status, data } = await request('https://api.supabase.com/v1/projects/'+project+'/functions/'+slug,
      { headers:{Authorization:'Bearer '+env.SUPABASE_ACCESS_TOKEN} });
    requireFact(status === 200 && data.slug === slug && data.version === version && data.ezbr_sha256 === digest
      && data.status === 'ACTIVE' && data.verify_jwt === false, 'BROKER_REVISION_MISMATCH');
  }
  async function broker(action) {
    const identity = await request(oidcUrl,{headers:{Authorization:'Bearer '+env.ACTIONS_ID_TOKEN_REQUEST_TOKEN}});
    requireFact(identity.status === 200 && typeof identity.data.value === 'string' && identity.data.value,
      'BROKER_OIDC_UNAVAILABLE');
    return request(base+slug,{ method:'POST', headers:{Authorization:'Bearer '+identity.data.value,
      'Content-Type':'application/json'},body:JSON.stringify({action,actor}) });
  }
  async function api(path, body, session) {
    return request(base+'freight-api-qa-rc20261110'+path,{ method:body?'POST':'GET',
      headers:{Origin:origin,'Content-Type':'application/json',...(session?{Authorization:'Bearer '+session}:{})},
      body:body?JSON.stringify(body):undefined });
  }
  async function maintenance() {
    const x = await api('/api/backup-maintenance?forceFunctionRegion=eu-central-1');
    requireFact(x.status === 200 && x.data.protocol === 'freight-backup-admission-v1'
      && typeof x.data.maintenance === 'boolean','BROKER_MAINTENANCE_STATE_UNKNOWN');
    return x.data.maintenance;
  }
  await attest();
  if (phase === 'blocked') {
    requireFact(await maintenance(),'BROKER_BARRIER_NOT_HELD');
    let blocked;
    try { blocked = await broker('issue'); }
    catch { throw Error('BROKER_BLOCKED_OUTCOME_UNKNOWN_KEEP_QA_CLOSED'); }
    requireFact(blocked.status === 503 && blocked.data.code === 'BACKUP_MAINTENANCE',
      'BROKER_BARRIER_FAILED_KEEP_QA_CLOSED');
    requireFact(await maintenance(),'BROKER_BARRIER_RELEASED_EARLY');
    await attest();
    return 'BROKER_503_OBSERVED_REQUIRES_DB_READBACK';
  }
  requireFact(!(await maintenance()),'BROKER_NORMAL_PHASE_BLOCKED');
  let session;
  try {
    const issue = await broker('issue');
    requireFact(issue.status === 200 && issue.data.ok === true && hex(issue.data.password)
      && issue.data.prefix === 'CARRIER_A' && issue.data.login === 'rc20261110-carriera','BROKER_ISSUE_REJECTED');
    const login = await api('/api/auth',{action:'login',login:issue.data.login,password:issue.data.password});
    requireFact(login.status === 200 && hex(login.data.sessionToken),'BROKER_LOGIN_REJECTED');
    session = login.data.sessionToken;
    const profile = await api('/api/session',undefined,session);
    requireFact(profile.status === 200 && profile.data.role === 'carrier','BROKER_ROLE_MISMATCH');
  } finally {
    let closed = false;
    for (let attempt = 0; attempt < 3 && !closed; attempt++){
      try {
        const finish = await broker('finish');
        closed = finish.status === 200 && finish.data.ok === true && finish.data.closed === true;
      } catch {}
    }
    requireFact(closed,'BROKER_CLEANUP_UNVERIFIED_KEEP_QA_CLOSED');
    if (session){
      const revoked = await api('/api/session',undefined,session);
      requireFact(revoked.status === 200 && revoked.data.authenticated === false && revoked.data.role === null,
        'BROKER_SESSION_REVOCATION_UNVERIFIED_KEEP_QA_CLOSED');
    }
  }
  await attest();
  return 'BROKER_OIDC_LIFECYCLE_PASS';
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { console.log(await probe(process.env,JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH,'utf8')))); }
  catch (e) {
    const message = e instanceof Error && /^BROKER_[A-Z_]+$/.test(e.message)
      ? e.message : 'BROKER_PROBE_UNVERIFIED_KEEP_QA_CLOSED';
    console.error(message); process.exitCode=1;
  }
}
