import {selectRealQaJob,selectRetry} from '../scripts/release/qa-select-retry.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {awaitClosedIntake} from './helpers/qa-await-intake.mjs';
const round='synthetic-round',base=Date.parse('2026-12-23T12:00:00Z');
const deadline='2026-12-23T15:03:00';
const setup=(states)=>{let time=base,reads=0,waits=[];return {stats:()=>({reads,waits}),read:async()=>({request:{round_id:round,lifecycle_state:'active',deadline,...states[reads]?.request},closed:states[reads++]?.closed??false}),round,limitMs:240000,now:()=>time,wait:async ms=>{waits.push(ms);time+=ms;}}};
test('3-minute real intake takes two reads, not 60 polls; no inferred closure',async()=>{
 const env=setup([{closed:false},{closed:true}]);await awaitClosedIntake(env);assert.deepEqual(env.stats(),{reads:2,waits:[180500]});
});
test('already closed consumes one read; a clock-skew recheck stays bounded',async()=>{
 const one=setup([{closed:true}]);await awaitClosedIntake(one);assert.deepEqual(one.stats(),{reads:1,waits:[]});
 const three=setup([{closed:false},{closed:false},{closed:true}]);await awaitClosedIntake(three);assert.deepEqual(three.stats(),{reads:3,waits:[180500,3000]});
});
test('no closure, changed round/deadline/state or out-of-window deadline fails closed',async()=>{
 for(const [states,reason] of [[[],/NOT_CLOSED/],[[{request:{round_id:'wrong'}}],/ROUND_CHANGED/],[[{request:{lifecycle_state:'archived'}}],/STATE_CHANGED/],[[{},{request:{deadline:'2026-12-23T15:02:00'},closed:true}],/DEADLINE_CHANGED/],[[{request:{deadline:'2026-12-23T15:06:00'}}],/OUTSIDE_WINDOW/]])await assert.rejects(awaitClosedIntake(setup(states)),reason);
});
const budget=(end,code)=>spawnSync('bash',['scripts/release/qa-budget.sh',process.execPath,'-e',code],{encoding:'utf8',env:{...process.env,QA_E2E_STOP_EPOCH:end}});
test('budget preserves successful and failed commands, rejects missing/expired budget without execution',()=>{
 const end=String(Math.floor(Date.now()/1000)+30);
 assert.equal(budget(end,'process.exit(0)').status,0);assert.equal(budget(end,'process.exit(7)').status,7);
 for(const [time,status] of [['',125],[String(Math.floor(Date.now()/1000)-1),124]]){const r=budget(time,'console.log("MUST_NOT_EXECUTE")');assert.equal(r.status,status);assert.doesNotMatch(r.stdout,/MUST_NOT_EXECUTE/);}
});
test('running child is stopped on budget exhaustion, not reported as success',()=>{
 const r=budget(String(Math.floor(Date.now()/1000)+2),'setTimeout(()=>console.log("MUST_NOT_COMPLETE"),10000)');assert.equal(r.status,124);assert.doesNotMatch(r.stdout,/MUST_NOT_COMPLETE/);
});
test('protected job reserves 10 minutes and never wraps evidence or session cleanup',()=>{
 const w=readFileSync('.github/workflows/isolated-qa-oidc-browser.yml','utf8');const job=w.slice(w.indexOf('  real-qa:'));
 assert.match(job,/timeout-minutes: 65/);assert.match(job,/QA_E2E_STOP_EPOCH=.*3300/);
 assert.ok(job.indexOf('id: previous_ui_compatibility')<job.indexOf('id: nov14'));
 const work=job.slice(0,job.indexOf('name: Record exact full-run retry source'));assert.match(work,/qa_budget node tests\/map50-published-chain/);assert.match(work,/qa_budget node tests\/site-audit-real/);
 const cleanup=job.slice(job.indexOf('name: Close issued synthetic QA credentials'));assert.ok(cleanup.includes('Verify revocation and remove private runner files'));assert.doesNotMatch(cleanup.split('  maintenance-rehearsal:')[0],/qa_budget node/);
});

test('fresh exact ordinary QA inventory matches every declared job, all diagnostic jobs skipped',()=>{
 const workflow=readFileSync('.github/workflows/isolated-qa-oidc-browser.yml','utf8');
 const declared=[...workflow.slice(workflow.indexOf('\njobs:\n')).matchAll(/^  ([a-z][a-z0-9-]*):\s*$/gm)].map(m=>m[1]).sort();
 const expected=['broker-probe','isolated-owner-472-ack-courier','isolated-owner-472-native-send','isolated-owner-task-handoff','isolated-owner-task-intake','maintenance-rehearsal','real-qa','task25-probe','task25-readback-diagnostic','verify-isolated-candidate-phases'];
 assert.deepEqual(declared,expected);
 const c='c'.repeat(40),d='d'.repeat(40),repo='hakaru4i-afk/freight-quotes-web';
 const run={id:12345,run_attempt:1,head_sha:c,head_branch:'main',event:'workflow_dispatch',repository:{full_name:repo},head_repository:{full_name:repo},path:'.github/workflows/isolated-qa-oidc-browser.yml',actor:{login:'hakaru4i-afk'},triggering_actor:{login:'hakaru4i-afk'},status:'completed',conclusion:'failure'};
 const identity={run,workflowSha:run.head_sha};
 const real={name:'real-qa',run_id:run.id,run_attempt:run.run_attempt,head_sha:c,status:'completed',conclusion:'failure'};
 const auxiliary=expected.filter(n=>n!=='real-qa').map(name=>({name,run_id:run.id,run_attempt:run.run_attempt,head_sha:run.head_sha,status:'completed',conclusion:'skipped'}));
 const jobs=[real,...auxiliary],inv=jobs=>({total_count:jobs.length,jobs});
 assert.equal(selectRealQaJob(inv(jobs),identity),real);
 assert.throws(()=>selectRealQaJob(inv(jobs)),/RETRY_UNEXPECTED_AUXILIARY_JOB/);
 assert.throws(()=>selectRealQaJob(inv(jobs),{run,workflowSha:d}),/RETRY_UNEXPECTED_AUXILIARY_JOB/);
 for(const job of auxiliary) for(const conclusion of ['success','failure','cancelled']){
  assert.throws(()=>selectRealQaJob(inv(jobs.map(j=>j.name===job.name?{...j,conclusion}:j)),identity),/RETRY_UNEXPECTED_AUXILIARY_JOB/);
 }
 for(const bad of [jobs.slice(0,-1),[...jobs,auxiliary[0]],[...jobs,{...auxiliary[0],name:'fast-release'}],...['success','failure','cancelled'].map(conclusion=>[real,{...auxiliary[0],conclusion},...auxiliary.slice(1)]),[real,{...auxiliary[0],run_attempt:2},...auxiliary.slice(1)],[real,{...auxiliary[0],head_sha:d},...auxiliary.slice(1)],[real,{...auxiliary[0],run_id:999},...auxiliary.slice(1)]])assert.throws(()=>selectRealQaJob(inv(bad),identity));
 assert.throws(()=>selectRealQaJob(inv(jobs),{run:{...run,conclusion:'cancelled'},workflowSha:c}),/RETRY_SOURCE_NOT_COMPLETED/);
 assert.throws(()=>selectRealQaJob(inv(jobs),{run:{...run,actor:{login:'other'}},workflowSha:c}));
 assert.throws(()=>selectRetry({run:{...run,conclusion:'cancelled'},job:{...real,conclusion:'cancelled'}}));
});

test('business group rejects insufficient time before fixture writes, preserves normal budget ceiling',()=>{
 const run=(end,min)=>spawnSync('bash',['-c','source scripts/release/qa-budget.sh; qa_budget_require "$1" && printf "FIXTURE_START\\n"','qa-gate',min],{encoding:'utf8',env:{...process.env,QA_E2E_STOP_EPOCH:end}});
 const now=Math.floor(Date.now()/1000);
 for(const [end,min,status,reason] of [[now+51,'480',124,/INSUFFICIENT_FOR_GROUP/],[now-1,'480',124,/EXHAUSTED/],[now+3400,'480',124,/EXHAUSTED/],[0,'480',125,/MISSING/],[now+600,'0',125,/INVALID_MINIMUM/],[now+600,'01',125,/INVALID_MINIMUM/],[now+600,'3301',125,/INVALID_MINIMUM/],[now+600,'1+1',125,/INVALID_MINIMUM/]]){
  const r=run(String(end),min);assert.equal(r.status,status);assert.match(r.stderr,reason);assert.doesNotMatch(r.stdout,/FIXTURE_START/);
 }
 const allowed=run(String(now+600),'480');assert.equal(allowed.status,0);assert.match(allowed.stdout,/FIXTURE_START/);
 const w=readFileSync('.github/workflows/isolated-qa-oidc-browser.yml','utf8');
 const block=w.slice(w.indexOf('id: business_api'),w.indexOf('id: mode_matrix_parallel')<0?w.indexOf('name: Run independent transport mode and tender PDF browser groups'):w.indexOf('id: mode_matrix_parallel'));
 assert.match(block,/QA_RESULT_BUSINESS_API=failure/);
 assert.match(block,/qa_budget_require 480\s+qa_budget node tests\/task12-business-api\.e2e\.mjs --refresh-fixtures\s+qa_budget_require 450\s+qa_budget node tests\/task12-business-api\.e2e\.mjs/);
});
