import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {verifyReuseGit} from '../scripts/release/qa-reuse-policy.mjs';
import {selectRealQaJob,selectRetry,verifySelectedOutcomes} from '../scripts/release/qa-select-retry.mjs';
import {qaGroupDependencies,planGroupRetry} from '../scripts/release/qa-impact-plan.mjs';

const source='5c696890cee309684dc463a9566b9735cb866ac4',target='f'.repeat(40);
const lock={frontendSha:'f4a52bcc9e7f77f60701f7446be67f300b7b91b9',backendSha:'c08863d3931ace470beb32c54726eb43e51c0aae'};
const repo={full_name:'hakaru4i-afk/freight-quotes-web'},owner={login:'hakaru4i-afk'};
const t=Date.parse('2026-12-27T07:00:00Z'),at=ms=>new Date(t+ms).toISOString();
const run={id:52065995292,run_attempt:1,head_sha:source,repository:repo,head_repository:repo,head_branch:'main',event:'workflow_dispatch',path:'.github/workflows/isolated-qa-oidc-browser.yml',actor:owner,triggering_actor:owner,status:'completed',conclusion:'failure',run_started_at:at(-3600000),updated_at:at(-300000)};
const job=(name,conclusion)=>({name,conclusion,status:'completed',run_id:run.id,run_attempt:1,head_sha:source});
const real={...job('real-qa','failure'),steps:['Verify the live staging assets and deployed isolated API before opening sessions','Verify real QA sessions and role identities','Record exact full-run retry source','Close issued synthetic QA credentials and revoke their sessions','Verify revocation and remove private runner files'].map(name=>({name,conclusion:'success'}))};
const jobs=[real,...['task25-probe','broker-probe','task25-readback-diagnostic','maintenance-rehearsal'].map(n=>job(n,'skipped'))];
const inventory=jobs=>({total_count:jobs.length,jobs});
const gitBlob=path=>{const b=readFileSync(path);return createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');};
const paths={
 '.github/workflows/locked-backend-regression.yml':['6ff7c80053da1cdf687dea651dbd0ad0eb24e8fc','6c2a0bff19069063b4314ed6b20c7a3c7f393aa1'],
 '.github/workflows/pr-quick-checks.yml':['dafaa43eb42c8a115948b6f523744abd09171ac7',gitBlob('.github/workflows/pr-quick-checks.yml')],
 'scripts/release/qa-select-retry.mjs':['5b34c5e6d18c1b1126782c3e2889cd9546f4b39e',gitBlob('scripts/release/qa-select-retry.mjs')],
 'scripts/release/qa-reuse-policy.mjs':['af120cd5531dd4eb92c7b77c2ca087258b8f6d06',gitBlob('scripts/release/qa-reuse-policy.mjs')],
 'tests/qa-stage12-budget-continuation.test.mjs':[null,gitBlob('tests/qa-stage12-budget-continuation.test.mjs')]
};
const row=(p,add=false)=>':'+(add?'000000 100644 0000000 2222222 A':'100644 100644 1111111 2222222 M')+'\0'+p+'\0';
const raw=Object.entries(paths).map(([p,[before]])=>row(p,!before)).join('');
const git=(...args)=>{
 if(args[0]==='merge-base')return '';
 if(args[0]==='show')return JSON.stringify(lock);
 if(args[0]==='diff')return args.includes(source)?raw:'';
 if(args[0]==='rev-parse'){
  const [ref,path]=args[1].split(':');if(path==='test')return 'e'.repeat(40);
  return paths[path]?.[ref===source?0:1]||'d'.repeat(40);
 }throw Error('unexpected git');
};
const input={sourceWorkflowSha:source,targetWorkflowSha:target,sourceLock:lock,targetLock:lock};
const outcomes=Object.fromEntries(Object.keys(qaGroupDependencies).map(n=>[n,n==='BUSINESS_API'?'failure':['MODE_MATRIX','TENDER_PDF','SITE_AUDIT'].includes(n)?'skipped':'success']));

test('stage12 exact budget failure: preserve only eight independent groups, rerun the mandatory same-run fixture closure',()=>{
 assert.equal(selectRealQaJob(inventory(jobs),{run,workflowSha:target}),real);
 const proof=verifyReuseGit(input,git);
 assert.deepEqual(proof.invalidated,[]);
 const plan=planGroupRetry(outcomes,{sameRuntime:true,samePair:true,sameHarness:true,invalidatedGroups:proof.invalidated});
 assert.deepEqual(plan.retry,['CARRIER_PREFLIGHT','REQUEST_CREATE','BID_CSV','BID_XLSX','SELECTION','CARRIER_ACCEPT','CARRIER_TRACK','VED_WORK','LOGISTIC_DOCUMENT','VED_VERIFY','LOGISTIC_SECURITY','MAP50','BUSINESS_API','MODE_MATRIX','TENDER_PDF','SITE_AUDIT']);
 assert.deepEqual(plan.carry,['CABINET_READ','NOV14','API_PERFORMANCE','SECURITY','OWNER_ALIGNMENT','PRIVATE_DENIALS','CABINET_MATRIX','PREVIOUS_UI_COMPATIBILITY']);
 assert.equal(plan.releaseAuthorized,false);
 const actual=Object.fromEntries(Object.keys(outcomes).map(n=>[n,plan.retry.includes(n)?'success':'skipped']));
 verifySelectedOutcomes(plan,actual);
 assert.throws(()=>verifySelectedOutcomes(plan,{...actual,SITE_AUDIT:'skipped'}));
 assert.throws(()=>verifySelectedOutcomes(plan,{...actual,NOV14:'success'}));
});

test('stage12 inventory rejects wrong run or attempt, unknown job, successful diagnostic, foreign SHA and unrevoked sessions',()=>{
 for(const altered of [{...run,id:1},{...run,run_attempt:2},{...run,head_sha:'a'.repeat(40)},{...run,conclusion:'cancelled'},{...run,actor:{login:'other'}}])
  assert.throws(()=>selectRealQaJob(inventory(jobs),{run:altered,workflowSha:target}));
 for(const altered of [jobs.slice(0,-1),[...jobs,jobs[1]],[...jobs,job('unknown','skipped')],jobs.map((j,i)=>i===1?{...j,conclusion:'success'}:j),jobs.map((j,i)=>i===1?{...j,head_sha:target}:j)])
  assert.throws(()=>selectRealQaJob(inventory(altered),{run,workflowSha:target}));
 assert.throws(()=>selectRetry({run,job:{...real,steps:real.steps.slice(0,-1)},receipt:{},lock,runtime:{},workflowSha:target,now:t,git}),/RETRY_SOURCE_STEP_NOT_PASSED/);
});

test('stage12 reuse rejects every wrong blob or unrelated runtime/harness change and wrong pair',()=>{
 for(const [p,[old]] of Object.entries(paths)){
  if(old)assert.throws(()=>verifyReuseGit(input,(...args)=>args[0]==='rev-parse'&&args[1]===source+':'+p?'0'.repeat(40):git(...args)),/REUSE_UNREVIEWED_CHANGE/);
  assert.throws(()=>verifyReuseGit(input,(...args)=>args[0]==='rev-parse'&&args[1]===target+':'+p?'0'.repeat(40):git(...args)),/REUSE_UNREVIEWED_CHANGE/);
 }
 for(const p of ['release-lock.json','test/app.js','.github/workflows/isolated-qa-oidc-browser.yml','scripts/release/locked-dynamic-cumulative.mjs'])
  assert.throws(()=>verifyReuseGit(input,(...args)=>args[0]==='diff'&&args.includes(source)?raw+row(p):git(...args)),/REUSE_UNREVIEWED_CHANGE/);
 let reads=0;assert.throws(()=>verifyReuseGit(input,(...args)=>args[0]==='rev-parse'&&args[1]===lock.frontendSha+':test'&&++reads===2?'0'.repeat(40):git(...args)),/REUSE_STAGING_TREE_CHANGED/);
 assert.throws(()=>verifyReuseGit({...input,targetLock:{...lock,backendSha:'a'.repeat(40)}},git));
});

test('stage12 actual selector contract: exact clean full receipt required, no stale or mutated runtime',()=>{
 const hash='e'.repeat(64),runtime={...lock,sourceCommit:lock.backendSha,version:90,bundle:hash,qaEntrySha256:hash,qaInputSha256:hash,deployment:{bundle:hash},activeRuntimePair:{...lock,environment:'staging',productionAuthorized:false,assets:{'app.js':hash}},observedAt:at(-3500000)};
 const receipt={kind:'full-retry-source-v1',runId:String(run.id),attempt:'1',workflowSha:source,lock,before:runtime,after:{...runtime,observedAt:at(-320000)},outcomes};
 const selection={run,job:real,receipt,lock,runtime:{...runtime,observedAt:at(0)},workflowSha:target,now:t,git};
 const plan=selectRetry(selection);
 assert.equal(plan.retry.length,16);assert.equal(plan.carry.length,8);assert.equal(plan.releaseAuthorized,false);
 for(const override of [
  {receipt:{...receipt,kind:'pending-retry-source-v1'}},
  {receipt:{...receipt,after:{...receipt.after,bundle:'f'.repeat(64)}}},
  {runtime:{...selection.runtime,version:91}},
  {now:t+24*60*60*1000},
  {receipt:{...receipt,attempt:'2'}},
  {job:{...real,steps:real.steps.slice(0,-1)}}
 ])assert.throws(()=>selectRetry({...selection,...override}));
});
