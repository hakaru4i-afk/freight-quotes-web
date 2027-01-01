import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough, Writable } from 'node:stream';
import { readFileSync } from 'node:fs';
import { assertHolderJob, assertLeaseBudget, awaitLegacyLease, context, hold, listJobs, PAGES_RESERVE_MS, readLease, sameLease, verifyPagesProof } from '../scripts/release/locked-qa-checkpoint-lease.mjs';

const env = {
  GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_REPOSITORY: 'hakaru4i-afk/freight-quotes-web',
  GITHUB_REF: 'refs/heads/main', GITHUB_ACTOR: 'hakaru4i-afk', GITHUB_TRIGGERING_ACTOR: 'hakaru4i-afk',
  GITHUB_ACTOR_ID: '349383214', GITHUB_RUN_ID: '1001', GITHUB_RUN_ATTEMPT: '2',
  GITHUB_SHA: '0123456789abcdef0123456789abcdef01234567', FQ_QA_CHECKPOINT_WINDOW: 'task25-shared-recovery', GH_TOKEN: 'synthetic', SUPABASE_ACCESS_TOKEN: 'synthetic-edge', FQ_TASK25_DB_READ_TOKEN: 'synthetic-read-only',
  PGHOST: 'aws-1-eu-central-1.pooler.supabase.com', PGPORT: '5432',
  PGUSER: 'fq_staging_qa_lock.ibclzdkxiozbzmniiygv', PGDATABASE: 'postgres',
  PGSSLMODE: 'verify-full', PGSSLROOTCERT: '/synthetic-ca', PGPASSWORD: 'synthetic-pg',
};
const response = body => ({ok:true, json:async()=>body});
const job = (name,status,conclusion,steps) => ({name,status,conclusion,steps,run_id:1001,run_attempt:2});
const jobResponse = (...jobs) => response({total_count:jobs.length,jobs});

test('rejects other actors, refs, windows, and invalid attempt before network or SQL', () => {
  for (const [k,v] of Object.entries({
    GITHUB_EVENT_NAME:'pull_request', GITHUB_REPOSITORY:'other/repo', GITHUB_REF:'refs/heads/other',
    GITHUB_TRIGGERING_ACTOR:'other', GITHUB_ACTOR_ID:'1', FQ_QA_CHECKPOINT_WINDOW:'',
    GITHUB_RUN_ID:'1.2', GITHUB_RUN_ATTEMPT:'2;DROP',
  })) assert.throws(()=>context({...env,[k]:v}), /CONTEXT_DENIED/);
});

test('checks exactly this GitHub run attempt and rejects unrelated/duplicate holders', async () => {
  await assertHolderJob(env, async (url, opts) => {
    assert.match(url,/runs\/1001\/attempts\/2\/jobs/);
    assert.equal(opts.redirect,'error');
    return jobResponse(job('Hold staging checkpoint lease','in_progress',null));
  });
  const a = job('Hold staging checkpoint lease','in_progress',null);
  await assert.rejects(listJobs(env, async()=>jobResponse({...a,run_attempt:1})),/ATTEMPT_MISMATCH/);
  await assert.rejects(assertHolderJob(env, async()=>jobResponse(a,a)),/NOT_UNIQUE/);
  await assert.rejects(assertHolderJob(env, async()=>jobResponse({...a,status:'completed'})),/NOT_RUNNING/);
});

const testTime=1797308100000;
const pinned={pid:74,started:'2026-12-15 04:00:00+00',deadline:testTime+65*60_000,
  tag:'fq-checkpoint:1001:2:'+(testTime+65*60_000)};

test('uses only read-only staging catalog, exact single-key lock, role and application name', async () => {
  const identity={pid:pinned.pid,started:pinned.started,tag:pinned.tag};
  const lease=await readLease(env,async(url,opts)=>{
    assert.match(url,/ibclzdkxiozbzmniiygv\/database\/query\/read-only$/);
    const body=JSON.parse(opts.body);
    assert.equal(opts.headers.authorization,'Bearer synthetic-read-only');
    assert.match(body.query,/pg_catalog\.pg_locks l JOIN pg_catalog\.pg_stat_activity a/);
    assert.deepEqual(body.parameters,['fq-checkpoint:1001:2']);
    assert.match(body.query,/l\.objsubid = 1/);
    assert.match(body.query,/freight:backup:maintenance:v1:freight_qa_rc20261110/);
    assert.match(body.query,/a\.usename = 'fq_staging_qa_lock'/);
    return response([identity]);
  });
  assert.equal(sameLease(lease,pinned),true);
  assert.equal(sameLease(lease,{...pinned,started:'2026-12-15 04:01:00+00'}),false);
  assert.equal(sameLease(lease,null),false);
  await assert.rejects(readLease(env,async()=>response([identity,identity])),/AMBIGUOUS/);
  await assert.rejects(readLease({...env,FQ_TASK25_DB_READ_TOKEN:''},
    async()=>assert.fail('wrong credential must not issue a request')),/STAGING_READ_UNAVAILABLE/);
});

function fakePg(outputFor) {
  const writes=[];
  const child=new EventEmitter();
  Object.assign(child,{stdout:new PassThrough(),exitCode:null});
  const end=code=>{child.exitCode=code;child.stdout.end();child.emit('close',code);};
  child.stdin=new Writable({write(chunk,_encoding,done){
    const sql=chunk.toString();
    writes.push(sql);
    if(sql.trim()==='\\q') setImmediate(()=>end(0));
    else child.stdout.write(outputFor(sql)+'\n');
    done();
  }});
  child.kill=()=>end(143);
  const start=(path,args,options)=>{
    assert.equal(path,'psql');
    assert.deepEqual(args,['-X','-w','-qAt','-v','ON_ERROR_STOP=1']);
    assert.equal(options.env.GH_TOKEN,undefined);
    assert.equal(options.env.SUPABASE_ACCESS_TOKEN,undefined);
    assert.equal(options.env.FQ_TASK25_DB_READ_TOKEN,undefined);
    return child;
  };
  return {writes,start};
}

test('retains the lock across COMMIT and releases only after exact readback step', async ()=>{
  const p=fakePg(sql=>sql.includes('pg_try_advisory_lock')?'acquired':sql.includes('pg_advisory_unlock')?'released':'retained');
  let polls=0;
  await hold(env,{start:p.start,wait:async()=>{},request:async()=>{
    assert.ok(!p.writes.some(x=>x.includes('pg_advisory_unlock')));
    if (++polls===1) return jobResponse(job('verify','in_progress',null));
    return jobResponse(job('verify','completed','success',[{name:'Independently attest fixed checkpoint and all 637 served QA assets',status:'completed',conclusion:'success'}]));
  }});
  assert.equal(p.writes.filter(x=>x.includes('pg_try_advisory_lock')).length,1);
  assert.match(p.writes[0],/BEGIN READ ONLY;[\s\S]*pg_try_advisory_lock[\s\S]*COMMIT;/);
  assert.equal(p.writes.filter(x=>x.includes('pg_advisory_unlock')).length,1);
});

test('never reconnects or grants success after losing the pinned session', async ()=>{
  const p=fakePg(sql=>sql.includes('pg_try_advisory_lock')?'acquired':'lost');
  await assert.rejects(hold(env,{start:p.start,request:async()=>assert.fail('stale lease'),wait:async()=>{}}),/PG_SESSION_REJECTED/);
  assert.equal(p.writes.filter(x=>x.includes('pg_try_advisory_lock')).length,1);
  assert.ok(!p.writes.some(x=>x.includes('pg_advisory_unlock')));
});

test('failed or skipped checkpoint never emits success or explicitly unlocks early', async ()=>{
  for(const conclusion of ['failure','skipped','success']){
    const p=fakePg(sql=>sql.includes('pg_try_advisory_lock')?'acquired':'retained');
    let t=0;
    await assert.rejects(hold(env,{start:p.start,wait:async()=>{t+=10},now:()=>t,finishMs:35,
      request:async()=>jobResponse(job('verify','completed',conclusion,[])),
    }),/VERIFY_NOT_PASSED/);
    assert.ok(t>=35);
    assert.ok(!p.writes.some(x=>x.includes('pg_advisory_unlock')));
  }
});

test('workflow keeps one release mutex, adds no dispatch mode or secret to Pages, and tests the lease code', ()=>{
  const src=readFileSync(new URL('../.github/workflows/locked-qa-staging.yml',import.meta.url),'utf8');
  assert.match(src,/\|\| 'owner-portal-production-release' \}\}/);
  const holder=src.match(/\n  checkpoint-lease:\n([\s\S]+?)\n  prepare:/)[1];
  assert.match(holder,/inputs.confirmation == 'RECONCILE QA CHECKPOINT'/);
  assert.match(holder,/PGSSLMODE: verify-full/);
  assert.match(holder,/^    needs: mac-prehost-admission$/m);
  assert.match(holder,/^    if: needs\.mac-prehost-admission\.result == 'success' && needs\.mac-prehost-admission\.outputs\.admission-digest != '' && /m);
  assert.doesNotMatch(holder,/pages: write|id-token: write|SUPABASE_ACCESS_TOKEN/);
  const deploy=src.match(/\n  deploy:\n([\s\S]+?)\n  verify:/)[1];
  assert.doesNotMatch(deploy,/FQ_STAGING_QA_LOCK_PASSWORD|SUPABASE_ACCESS_TOKEN/);
  assert.match(src,/node --test[^\n]*tests\/locked-qa-checkpoint-lease.test.mjs/);
});

test('legacy=false waits; ready readback must preserve the first lease before preflight runs', async ()=>{
  let time=testTime, calls=0;
  const trace=[];
  const lease=await awaitLegacyLease(env, {
    now:()=>time, read:async()=>pinned, holder:async()=>{},
    legacyReady:async()=>{ trace.push(calls===0?'legacy=false':'legacy=true'); return ++calls>1; },
    wait:async()=>{trace.push('wait'); time+=5000;},
  });
  assert.equal(sameLease(lease,pinned),true);
  trace.push('schema-preflight');
  assert.deepEqual(trace,['legacy=false','wait','legacy=true','schema-preflight']);
  const source=readFileSync(new URL('../.github/workflows/locked-qa-staging.yml',import.meta.url),'utf8');
  assert.ok(source.indexOf('await-legacy _') < source.indexOf('preflight candidate-backend'));
  assert.ok(source.indexOf('preflight candidate-backend') < source.indexOf('prepare candidate-web "$LOCKED_STAGE_DIR/pages"'));
});

test('missing or replaced PID/backend start cannot be repinned after legacy is ready', async ()=>{
  for(const candidate of [null,{...pinned,pid:75},{...pinned,started:'2026-12-15 04:02:00+00'}]){
    let reads=0;
    await assert.rejects(awaitLegacyLease(env,{
      now:()=>testTime, read:async()=>++reads===1?pinned:candidate, holder:async()=>{},
      legacyReady:async()=>true, wait:async()=>{},
    }),/WORKING_LEASE_CHANGED/);
  }
});

test('Pages accepts only a fresh immutable receipt for this SHA, run, attempt, build and PID', ()=>{
  const digest='a'.repeat(64), fresh={kind:'staging-checkpoint-before-pages',sha:env.GITHUB_SHA,
    runId:env.GITHUB_RUN_ID,attempt:env.GITHUB_RUN_ATTEMPT,buildDigest:digest,lease:pinned,checkedAt:testTime};
  assert.doesNotThrow(()=>verifyPagesProof(fresh,pinned,digest,env,testTime+1000));
  for (const bad of [{...fresh,lease:{...pinned,pid:2}},{...fresh,lease:{...pinned,started:'2026-12-15 04:04:00+00'}},
    {...fresh,attempt:'1'},{...fresh,runId:'1000'},{...fresh,sha:'a'.repeat(40)},{...fresh,buildDigest:'b'.repeat(64)},
    {...fresh,checkedAt:testTime-181_000},{...fresh,checkedAt:testTime+3_000}]) {
    assert.throws(()=>verifyPagesProof(bad,pinned,digest,env,testTime+1000),/PROOF_STALE_OR_MISMATCH/);
  }
  assert.throws(()=>assertLeaseBudget(pinned,env,PAGES_RESERVE_MS,pinned.deadline-PAGES_RESERVE_MS+1),/BUDGET_EXHAUSTED/);
  assert.throws(()=>verifyPagesProof({...fresh,checkedAt:pinned.deadline-30*60_000},pinned,digest,env,pinned.deadline-30*60_000),/BUDGET_EXHAUSTED/);
});

test('the Pages job needs a protected readback artifact and checks it before deploy; verify rechecks afterwards', ()=>{
  const source=readFileSync(new URL('../.github/workflows/locked-qa-staging.yml',import.meta.url),'utf8');
  const gate=source.match(/\n  checkpoint-before-pages:\n([\s\S]+?)\n  deploy:/)[1];
  assert.match(gate,/environment: isolated-qa/);
  const pages=source.match(/\n  deploy:\n([\s\S]+?)\n  verify:/)[1];
  assert.match(pages,/needs\.checkpoint-before-pages\.result == 'success'/);
  assert.match(pages,/inputs\.confirmation == 'STAGING ONLY' && needs\.checkpoint-before-pages\.result == 'skipped'/);
  assert.match(pages,/artifact-ids: \$\{\{ needs\.checkpoint-before-pages\.outputs\.lease_artifact \}\}/);
  assert.ok(pages.indexOf('verify-root _ _ verified-stage/build-proof.json verified-lease')<pages.indexOf('actions/deploy-pages'));
  assert.doesNotMatch(pages,/FQ_STAGING_QA_LOCK_PASSWORD|SUPABASE_ACCESS_TOKEN|FQ_TASK25_DB_READ_TOKEN/);
  assert.match(gate,/FQ_TASK25_DB_READ_TOKEN: \$\{\{ secrets\.FQ_TASK25_DB_READ_TOKEN \}\}/);
  assert.doesNotMatch(gate,/SUPABASE_ACCESS_TOKEN/);
  const verify=source.match(/\n  verify:\n([\s\S]+?)\n  rollback-api:/)[1];
  assert.ok(verify.indexOf('postdeploy _ _')<verify.indexOf('verify candidate-web _'));
});
