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
