import {selectRealQaJob,selectRetry} from '../scripts/release/qa-select-retry.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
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

test('fresh exact ordinary QA requires Mac admission and every diagnostic job skipped',()=>{
 const workflow=readFileSync('.github/workflows/isolated-qa-oidc-browser.yml','utf8');
 const declared=[...workflow.slice(workflow.indexOf('\njobs:\n')).matchAll(/^  ([a-z][a-z0-9-]*):\s*$/gm)].map(m=>m[1]).sort();
 const expected=['broker-probe','isolated-owner-472-ack-courier','isolated-owner-472-native-send','isolated-owner-task-handoff',
  'isolated-owner-task-intake','mac-prehost-admission','maintenance-rehearsal','real-qa','task25-probe',
  'task25-readback-diagnostic','verify-isolated-candidate-phases'];
 assert.deepEqual(declared,expected);
 const c='c'.repeat(40),d='d'.repeat(40),repo='hakaru4i-afk/freight-quotes-web';
 const caller=workflow.slice(workflow.indexOf('  mac-prehost-admission:\n'),workflow.indexOf('  broker-probe:\n'));
 const reference=caller.match(/^    uses: (hakaru4i-afk\/freight-quotes-web\/\.github\/workflows\/mac-prehost-admission\.yml@([a-f0-9]{40}))$/m);
 assert.ok(reference);
 const repository={id:1437417858,full_name:repo},actor={id:349383214,login:'hakaru4i-afk'};
 const run={id:12345,workflow_id:418947981,run_attempt:1,head_sha:c,head_branch:'main',event:'workflow_dispatch',
  repository,head_repository:repository,path:'.github/workflows/isolated-qa-oidc-browser.yml',actor,triggering_actor:actor,
  referenced_workflows:[{path:reference[1],sha:reference[2]}],status:'completed',conclusion:'failure'};
 const admissionSource={
  ancestor:(a,b)=>(a===c&&b==='refs/remotes/origin/main')||(a===reference[2]&&b===c),
  read:(sha,path)=>{assert.ok([c,reference[2]].includes(sha));return readFileSync(path);}
 };
 const identity={run,workflowSha:run.head_sha,admissionSource};
 const job={run_id:run.id,run_attempt:run.run_attempt,head_sha:c,status:'completed'};
 const real={...job,name:'real-qa',conclusion:'failure'};
 const steps=['Confirm the existing private Mac lane','Resolve independently verified evidence for this invocation','Read the exact Frontend source as data','Read the exact Backend source as data','Verify the exact source, readiness and budget evidence']
  .map(name=>({name,status:'completed',conclusion:'success'}));
 const admission={...job,name:'mac-prehost-admission / Verify the exact candidate before hosted jobs',id:21_001,
  runner_id:21,runner_name:'freight-mac-web-qa',conclusion:'success',steps};
 const bootstrap={...job,name:'mac-prehost-admission / Verify the Mac evidence for marked-ready PR 624',conclusion:'skipped'};
 const diagnosticNames=expected.filter(name=>!['real-qa','mac-prehost-admission'].includes(name));
 const skipped=[bootstrap,
  {...bootstrap,name:'mac-prehost-admission / Verify the exact Owner 467 PR on Mac'},
  {...bootstrap,name:'mac-prehost-admission / Verify ordinary source on Mac'},
  ...diagnosticNames.map(name=>({...job,name,conclusion:'skipped'}))];
 const jobs=[real,admission,...skipped],inv=jobs=>({total_count:jobs.length,jobs});
 assert.equal(selectRealQaJob(inv(jobs),identity),real);
 const old='ca3ca1f2e3af50a3a386ad7209e41e636fb30cf0';
 const oldRef=repo+'/.github/workflows/mac-prehost-admission.yml@'+old;
 const oldWorkflow=Buffer.from('historical reviewed reusable fixture');
 const historical={...identity,run:{...run,referenced_workflows:[{path:oldRef,sha:old}]},
  admissionSource:{
   ancestor:(a,b)=>(a===c&&b==='refs/remotes/origin/main')||(a===old&&b===c),
   read:(sha,path)=>{
    if(sha===old&&path==='.github/workflows/mac-prehost-admission.yml')return oldWorkflow;
    if(sha===c&&path==='.github/workflows/isolated-qa-oidc-browser.yml')return Buffer.from(workflow.replace(reference[1],oldRef));
    if(sha===c&&path==='.github/actions-runtime-lock.json')return Buffer.from(JSON.stringify({[oldRef]:{path:'.github/workflows/mac-prehost-admission.yml',sha256:createHash('sha256').update(oldWorkflow).digest('hex')}}));
    throw Error('unexpected historical read');
   }
  }};
 const legacyJobs=[real,{...admission,steps:[steps[0],steps.at(-1)]},bootstrap,...skipped.slice(3)];
 assert.equal(selectRealQaJob(inv(legacyJobs),historical),real);
 assert.throws(()=>selectRealQaJob(inv(legacyJobs),{...identity,run:historical.run}),/RETRY_MAC_ADMISSION_WORKFLOW/);
 assert.throws(()=>selectRealQaJob(inv(jobs),historical),/RETRY_CURRENT_JOB_INVENTORY_MISMATCH/);
 assert.throws(()=>selectRealQaJob(inv(jobs),{...identity,admissionSource:{...admissionSource,ancestor:()=>false}}),/RETRY_MAC_ADMISSION_WORKFLOW/);
 assert.throws(()=>selectRealQaJob(inv(jobs),{...identity,admissionSource:{...admissionSource,read:(sha,path)=>path==='.github/actions-runtime-lock.json'?Buffer.from('{}'):admissionSource.read(sha,path)}}),/RETRY_MAC_ADMISSION_WORKFLOW/);
 assert.throws(()=>selectRealQaJob(inv(jobs)),/RETRY_UNEXPECTED_AUXILIARY_JOB/);
 assert.throws(()=>selectRealQaJob(inv(jobs),{run,workflowSha:d}),/RETRY_UNEXPECTED_AUXILIARY_JOB/);
 for(const row of skipped) for(const conclusion of ['success','failure','cancelled']){
  const wrong=jobs.map(job=>job===row?{...job,conclusion}:job);
  assert.throws(()=>selectRealQaJob(inv(wrong),identity),/RETRY_UNEXPECTED_AUXILIARY_JOB/);
 }
 for(const bad of [jobs.slice(0,-1),[...jobs,bootstrap],[...jobs,{...bootstrap,name:'fast-release'}],
  [real,...skipped],[real,admission,...skipped.slice(1)]])
  assert.throws(()=>selectRealQaJob(inv(bad),identity),/RETRY_CURRENT_JOB_INVENTORY_MISMATCH/);
 for(const edit of [{run_attempt:2},{head_sha:d},{run_id:999},{conclusion:'skipped'},{conclusion:'failure'}])
  assert.throws(()=>selectRealQaJob(inv([real,{...admission,...edit},...skipped]),identity));
 for(const edit of [{runner_id:22},{runner_name:'other'},{steps:[]},{steps:[...steps,steps[0]]},
  {steps:[steps[0],{...steps[1],status:'in_progress',conclusion:null}]}])
  assert.throws(()=>selectRealQaJob(inv([real,{...admission,...edit},...skipped]),identity),/RETRY_MAC_ADMISSION_PROOF/);
 for(const edit of [{workflow_id:1},{repository:{...repository,id:1}},{actor:{...actor,id:1}},
  {referenced_workflows:[]},{referenced_workflows:[{path:reference[1],sha:d}]}])
  assert.throws(()=>selectRealQaJob(inv(jobs),{...identity,run:{...run,...edit}}),/RETRY_MAC_ADMISSION_WORKFLOW/);
 assert.throws(()=>selectRealQaJob(inv(jobs),{...identity,run:{...run,conclusion:'cancelled'}}),/RETRY_SOURCE_NOT_COMPLETED/);
 assert.throws(()=>selectRealQaJob(inv(jobs),{...identity,run:{...run,actor:{login:'other'}}}));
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
