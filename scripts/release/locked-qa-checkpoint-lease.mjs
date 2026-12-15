import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const repo = 'hakaru4i-afk/freight-quotes-web';
const project = 'ibclzdkxiozbzmniiygv';
const role = 'fq_staging_qa_lock';
const holderJob = 'Hold staging checkpoint lease';
const key = "hashtextextended('freight:backup:maintenance:v1:freight_qa_rc20261110', 0)";
const lockMatch = `l.locktype = 'advisory' AND l.granted AND l.mode = 'ExclusiveLock'
    AND l.objsubid = 1 AND l.database = (SELECT oid FROM pg_catalog.pg_database WHERE datname = 'postgres')
    AND l.classid::bigint = ((${key} >> 32) & 4294967295)
    AND l.objid::bigint = (${key} & 4294967295)`;
const check = (ok, code) => { if (!ok) throw new Error(code); };
const minute = 60_000;
// Holder job: 85 min; hard lease: 78 min including startup. At the Pages
// boundary reserve 15 min deployment + 20 min verification + 7 min queues.
export const LEASE_MS = 78 * minute;
export const PAGES_RESERVE_MS = 42 * minute;
export const PAGES_PROOF_MAX_AGE_MS = 3 * minute;
const guards = [
  'GITHUB_EVENT_NAME', 'GITHUB_REPOSITORY', 'GITHUB_REF', 'GITHUB_ACTOR',
  'GITHUB_TRIGGERING_ACTOR', 'GITHUB_ACTOR_ID', 'FQ_QA_CHECKPOINT_WINDOW',
  'GITHUB_RUN_ID', 'GITHUB_RUN_ATTEMPT'
];

export function context(env) {
  check(env.GITHUB_EVENT_NAME === 'workflow_dispatch' && env.GITHUB_REPOSITORY === repo &&
    env.GITHUB_REF === 'refs/heads/main' && env.GITHUB_ACTOR === 'hakaru4i-afk' &&
    env.GITHUB_TRIGGERING_ACTOR === env.GITHUB_ACTOR && env.GITHUB_ACTOR_ID === '349383214' &&
    env.FQ_QA_CHECKPOINT_WINDOW === 'task25-shared-recovery' &&
    /^[1-9][0-9]{0,15}$/.test(env.GITHUB_RUN_ID) && /^[1-9][0-9]{0,5}$/.test(env.GITHUB_RUN_ATTEMPT),
  'QA_CHECKPOINT_LEASE_CONTEXT_DENIED');
  return `fq-checkpoint:${env.GITHUB_RUN_ID}:${env.GITHUB_RUN_ATTEMPT}`;
}

export async function listJobs(env, request = fetch) {
  context(env);
  check(env.GH_TOKEN, 'QA_CHECKPOINT_ACTIONS_READ_UNAVAILABLE');
  const response = await request(`https://api.github.com/repos/${repo}/actions/runs/${env.GITHUB_RUN_ID}/attempts/${env.GITHUB_RUN_ATTEMPT}/jobs?per_page=100`, {
    redirect: 'error', signal: AbortSignal.timeout(8000), headers: {
      authorization: 'Bearer ' + env.GH_TOKEN, accept: 'application/vnd.github+json',
    },
  });
  check(response.ok, 'QA_CHECKPOINT_ACTIONS_READ_FAILED');
  const body = await response.json();
  check(Array.isArray(body.jobs) && body.total_count === body.jobs.length && body.jobs.length < 100 &&
    body.jobs.every(job => String(job.run_id) === env.GITHUB_RUN_ID && (job.run_attempt == null || String(job.run_attempt) === env.GITHUB_RUN_ATTEMPT)),
  'QA_CHECKPOINT_ACTIONS_ATTEMPT_MISMATCH');
  return body.jobs;
}

export function onlyJob(jobs, name) {
  const found = jobs.filter(j => j.name === name);
  check(found.length === 1, 'QA_CHECKPOINT_JOB_NOT_UNIQUE');
  return found[0];
}

export async function assertHolderJob(env, request = fetch) {
  const job = onlyJob(await listJobs(env, request), holderJob);
  check(job.status === 'in_progress' && job.conclusion == null, 'QA_CHECKPOINT_HOLDER_NOT_RUNNING');
}

export async function readLease(env, request = fetch) {
  const tag = context(env);
  check(env.FQ_TASK25_DB_READ_TOKEN, 'QA_CHECKPOINT_STAGING_READ_UNAVAILABLE');
  const response = await request(`https://api.supabase.com/v1/projects/${project}/database/query/read-only`, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000), headers: {
      authorization: 'Bearer ' + env.FQ_TASK25_DB_READ_TOKEN, 'content-type': 'application/json',
    },
    body: JSON.stringify({ parameters: [tag], query:
      `SELECT a.pid, a.backend_start::text AS started, a.application_name AS tag
        FROM pg_catalog.pg_locks l JOIN pg_catalog.pg_stat_activity a ON a.pid = l.pid
        WHERE ${lockMatch} AND a.datname = 'postgres' AND a.usename = '${role}'
          AND starts_with(a.application_name, $1 || ':')` }),
  });
  check(response.ok, 'QA_CHECKPOINT_STAGING_READ_FAILED');
  const rows = await response.json();
  check(Array.isArray(rows) && rows.length <= 1, 'QA_CHECKPOINT_STAGING_LEASE_AMBIGUOUS');
  if (rows.length === 0) return null;
  const { pid, started, tag: observed } = rows[0];
  const suffix = typeof observed === 'string' && observed.startsWith(tag + ':') ? observed.slice(tag.length + 1) : '';
  const deadline = /^[0-9]{13}$/.test(suffix) ? Number(suffix) : NaN;
  check(Number.isSafeInteger(pid) && pid > 0 && typeof started === 'string' && started.length > 10 && Number.isSafeInteger(deadline),
    'QA_CHECKPOINT_STAGING_LEASE_SHAPE');
  return { pid, started, deadline, tag: observed };
}

export function sameLease(left, right) {
  return left != null && right != null && left.pid === right.pid && left.started === right.started &&
    left.deadline === right.deadline && left.tag === right.tag;
}

export function assertLeaseBudget(lease, env, minMs, now = Date.now()) {
  const tag = context(env);
  check(lease && Number.isSafeInteger(lease.pid) && lease.pid > 0 &&
    typeof lease.started === 'string' && lease.started.length > 10 &&
    Number.isSafeInteger(lease.deadline) && lease.tag === `${tag}:${lease.deadline}`,
  'QA_CHECKPOINT_WORKING_LEASE_MISSING');
  check(lease.deadline - now >= minMs && lease.deadline - now <= LEASE_MS + 5_000,
    'QA_CHECKPOINT_LEASE_BUDGET_EXHAUSTED');
}

export async function awaitLegacyLease(env, {
  read = readLease, holder = assertHolderJob, legacyReady, now = Date.now, wait = sleep,
  maxWaitMs = 15 * minute,
} = {}) {
  const end = now() + maxWaitMs;
  let pinned;
  while (now() < end) {
    const current = await read(env);
    if (pinned) check(sameLease(pinned,current),'QA_CHECKPOINT_WORKING_LEASE_CHANGED');
    if (current) {
      pinned ??= current;
      assertLeaseBudget(pinned,env,PAGES_RESERVE_MS,now());
      await holder(env);
      if (await legacyReady()) {
        check(sameLease(pinned,await read(env)),'QA_CHECKPOINT_WORKING_LEASE_CHANGED');
        return pinned;
      }
    }
    await wait(5_000);
  }
  throw new Error('QA_CHECKPOINT_LEGACY_WAIT_TIMEOUT_KEEP_WRITE_FENCE');
}

export function verifyPagesProof(proof, pinned, buildDigest, env, now = Date.now()) {
  context(env);
  check(proof?.kind === 'staging-checkpoint-before-pages' && proof.sha === env.GITHUB_SHA &&
    proof.runId === env.GITHUB_RUN_ID && proof.attempt === env.GITHUB_RUN_ATTEMPT &&
    proof.buildDigest === buildDigest && sameLease(proof.lease,pinned) &&
    Number.isSafeInteger(proof.checkedAt) && proof.checkedAt <= now &&
    now - proof.checkedAt <= PAGES_PROOF_MAX_AGE_MS,
  'QA_CHECKPOINT_PAGES_LEASE_PROOF_STALE_OR_MISMATCH');
  assertLeaseBudget(pinned,env,PAGES_RESERVE_MS,now);
}

export async function hold(env, { start = spawn, request = fetch, wait = sleep, now = Date.now, finishMs = LEASE_MS } = {}) {
  const deadline = now() + finishMs;
  const tag = context(env) + ':' + deadline;
  check(env.PGHOST === 'aws-1-eu-central-1.pooler.supabase.com' && env.PGPORT === '5432' &&
    env.PGUSER === role + '.' + project && env.PGDATABASE === 'postgres' &&
    env.PGSSLMODE === 'verify-full' && env.PGSSLROOTCERT && env.PGPASSWORD, 'QA_CHECKPOINT_PG_TARGET_DENIED');
  // Do not hand GitHub or Supabase management credentials to the PostgreSQL client.
  const pgKeys = ['PATH', 'HOME', 'PGHOST', 'PGPORT', 'PGUSER', 'PGDATABASE', 'PGSSLMODE', 'PGSSLROOTCERT', 'PGPASSWORD'];
  const pgEnv = Object.fromEntries(pgKeys.filter(k => env[k] !== undefined).map(k => [k, env[k]]));
  const child = start('psql', ['-X', '-w', '-qAt', '-v', 'ON_ERROR_STOP=1'], {
    env: { ...pgEnv, PGAPPNAME: tag, PGCONNECT_TIMEOUT: '8' }, stdio: ['pipe', 'pipe', 'ignore'],
  });
  child.stdin.on('error', () => {});
  child.on('error', () => {});
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const stopped = new Promise((resolve) => {
    child.once('close', code => resolve(code));
    child.once('error', () => resolve(-1));
  });
  async function exchange(sql, expected) {
    check(child.exitCode === null && !child.stdin.destroyed, 'QA_CHECKPOINT_PG_SESSION_LOST');
    child.stdin.write(sql + '\n');
    const timer = new AbortController();
    try {
      const row = await Promise.race([
        lines.next(),
        stopped.then(() => ({ done: true })),
        sleep(10_000, { done: true }, { signal: timer.signal }),
      ]);
      check(!row.done && row.value === expected, 'QA_CHECKPOINT_PG_SESSION_REJECTED');
    } finally { timer.abort(); }
  }
  try {
    await exchange(`SET statement_timeout = '6s';
SET idle_session_timeout = '70s';
SET application_name = '${tag}';
BEGIN READ ONLY;
SELECT pg_backend_pid() AS lease_pid, backend_start AS lease_start
FROM pg_stat_activity WHERE pid = pg_backend_pid() \\gset
SELECT current_user = '${role}' AND current_database() = 'postgres'
 AND current_setting('default_transaction_read_only') = 'on'
 AND current_setting('application_name') = '${tag}' AS lease_target \\gset
\\if :lease_target
SELECT pg_try_advisory_lock(${key}) AS lease_acquired \\gset
\\else
SELECT 1/0;
\\endif
\\if :lease_acquired
COMMIT;
SELECT 'acquired';
\\else
SELECT 1/0;
\\endif`, 'acquired');
    const heartbeat = `SELECT CASE WHEN pg_backend_pid() = :lease_pid
 AND EXISTS (SELECT FROM pg_stat_activity WHERE pid = :lease_pid
              AND backend_start = :'lease_start'::timestamptz AND application_name = '${tag}')
 AND EXISTS (SELECT FROM pg_locks l WHERE l.pid = :lease_pid AND ${lockMatch})
 THEN 'retained' ELSE 'lost' END;`;
    await exchange(heartbeat, 'retained');
    console.log('QA_CHECKPOINT_WORKING_LEASE_RETAINED');
    while (now() < deadline) {
      await wait(10_000);
      await exchange(heartbeat, 'retained');
      let jobs;
      try { jobs = await listJobs(env, request); }
      catch { continue; } // No trusted result: heartbeat continues, never unlock early.
      const results = jobs.filter(j => j.name === 'verify');
      if (results.length !== 1 || results[0].status !== 'completed') continue;
      const result = results[0];
      const verified = result.conclusion === 'success' && result.steps?.some(step =>
        step.name === 'Independently attest fixed checkpoint and all 637 served QA assets' &&
        step.status === 'completed' && step.conclusion === 'success');
      if (!verified) {
        // Keep the lock for the documented recovery window, never report it as a pass.
        console.error('QA_CHECKPOINT_VERIFY_FAILED_KEEP_EXTERNAL_FENCE');
        while (now() < deadline) { await wait(10_000); await exchange(heartbeat, 'retained'); }
        throw new Error('QA_CHECKPOINT_VERIFY_NOT_PASSED');
      }
      check(now() < deadline, 'QA_CHECKPOINT_LEASE_DEADLINE');
      await exchange(heartbeat, 'retained');
      await exchange(`SELECT CASE WHEN pg_advisory_unlock(${key}) THEN 'released' ELSE 'lost' END;`, 'released');
      child.stdin.end('\\q\n');
      check(await stopped === 0, 'QA_CHECKPOINT_PG_EXIT_FAILED');
      console.log('QA_CHECKPOINT_WORKING_LEASE_RELEASED_AFTER_VERIFY');
      return;
    }
    throw new Error('QA_CHECKPOINT_LEASE_DEADLINE');
  } finally {
    if (child.exitCode === null) child.kill('SIGTERM');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    check(guards.every(k => process.env[k]), 'QA_CHECKPOINT_LEASE_CONTEXT_MISSING');
    check(process.argv[2] === 'hold', 'QA_CHECKPOINT_LEASE_MODE_DENIED');
    await hold(process.env);
  } catch (error) {
    console.error(/^QA_CHECKPOINT_[A-Z_]+$/.test(error.message) ? error.message : 'QA_CHECKPOINT_LEASE_FAILED');
    console.error('QA_CHECKPOINT_KEEP_EXTERNAL_WRITE_FENCE');
    process.exitCode = 1;
  }
}
