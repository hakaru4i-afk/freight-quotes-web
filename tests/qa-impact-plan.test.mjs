import test from 'node:test';
import assert from 'node:assert/strict';
import {planImpact,parseRaw,checkImpactReceipts,ROLES,qaGroupDependencies,qaReceiptDependencies,planGroupRetry} from '../scripts/release/qa-impact-plan.mjs';
const a='a'.repeat(40),b='b'.repeat(40),c='c'.repeat(40),d='d'.repeat(40);
const edit=path=>({path,status:'M',oldMode:'100644',newMode:'100644'});
const make=(frontend=[],backend=[],opts={})=>planImpact({base:{frontend:a,backend:c},head:{frontend:frontend.length?b:a,backend:backend.length?d:c},frontend,backend,...opts});
test('VED chat selects transitive dependencies, not all business scenarios',()=>{
 const p=make([edit('lw-ved-shared-chat-20261109.js')]);
 assert.equal(p.mode,'TARGETED');
 for(const name of ['ved-chat','chat-access','notifications','audit','shipment-read','tenant-isolation'])assert.ok(p.components.includes(name));
 for(const role of ['owner','logistic','carrier'])assert.ok(p.roles.includes(role));
 assert.ok(p.required.includes('smoke:all-roles'));
 assert.ok(!p.required.includes('full:37'));
 assert.ok(!p.components.includes('geo'));
});
test('both exact repositories contribute to dependency closure',()=>{
 const p=make([edit('carrier-csv-wps-hotfix.js')],[edit('src/transport-application/geocoding.mjs')]);
 assert.equal(p.mode,'TARGETED');
 for(const name of ['geo','tracking','carrier-import','offer-validation','selection','tenant-isolation'])assert.ok(p.components.includes(name));
});
test('direct Owner, shared app/API, unknown paths, executable and weekly all fail safe to FULL',()=>{
 for(const path of ['owner-team-users-20261117.js','app.js','new.js','.github/workflows/test.yml','style.css'])assert.equal(make([edit(path)]).mode,'FULL');
 assert.equal(make([],[edit('src/transport-application/index.ts')]).mode,'FULL');
 assert.equal(make([{...edit('lw-ved-shared-chat-20261109.js'),newMode:'120000'}]).mode,'FULL');
 assert.equal(make([] ,[],{weekly:true}).mode,'FULL');
 assert.deepEqual(make([],[],{weekly:true}).roles,[...ROLES].sort());
 assert.equal(make([edit('docs/readme.md')]).mode,'QUICK');
});
test('invalid raw data and absent exact diff fail closed',()=>{
 assert.throws(()=>parseRaw(':100644 100644 a b M\0'));
 assert.equal(parseRaw(':100644 100644 a b M\0x.js\0')[0].path,'x.js');
 assert.throws(()=>planImpact({base:{frontend:a,backend:c},head:{frontend:b,backend:c},frontend:[],backend:[]}),/DIFF_PAIR_MISMATCH/);
});
test('receipts reject stale SHA, missing, skipped, wrong runtime, duplicate and modified plan',()=>{
 const p=make([edit('lw-ved-shared-chat-20261109.js')]);
 const receipts=p.required.map(scenario=>({scenario,planId:p.id,runtime:'runtime-a',frontendSha:p.head.frontend,backendSha:p.head.backend,result:'PASS'}));
 assert.equal(checkImpactReceipts(p,receipts,'runtime-a'),'PLAN_RECEIPTS_PASS_NOT_RELEASE_APPROVAL');
 for(const bad of [receipts.slice(1),[...receipts,receipts[0]],[{...receipts[0],result:'SKIPPED'},...receipts.slice(1)],[{...receipts[0],backendSha:d},...receipts.slice(1)]])assert.equal(checkImpactReceipts(p,bad,'runtime-a'),'BLOCKED');
 assert.equal(checkImpactReceipts(p,receipts,'runtime-b'),'BLOCKED');
 assert.equal(checkImpactReceipts({...p,required:[]},receipts,'runtime-a'),'BLOCKED');
});

const names=Object.keys(qaGroupDependencies);
const all=()=>Object.fromEntries(names.map(n=>[n,'success']));
const verified={sameRuntime:true,samePair:true,sameHarness:true};
test('real group planner keeps 24 unique groups and never authorizes release',()=>{
 assert.equal(names.length,24);
 assert.equal(new Set(names).size,24);
 for(const deps of Object.values(qaGroupDependencies))for(const d of deps)assert.ok(names.includes(d));
 const p=planGroupRetry(all(),verified);
 assert.equal(p.mode,'NONE');assert.deepEqual(p.retry,[]);assert.equal(p.carry.length,24);assert.equal(p.releaseAuthorized,false);
});
test('an isolated cabinet matrix failure does not rerun business chains',()=>{
 const p=planGroupRetry({...all(),CABINET_MATRIX:'failure'},verified);
 assert.deepEqual(p.retry,['CABINET_MATRIX']);assert.equal(p.carry.length,23);assert.equal(p.releaseAuthorized,false);
});
test('fresh fixtures recreate the required producers and invalidate dependent evidence',()=>{
 const p=planGroupRetry({...all(),BID_CSV:'failure'},verified);
 for(const n of ['CARRIER_PREFLIGHT','REQUEST_CREATE','BID_CSV','BID_XLSX','SELECTION','CARRIER_ACCEPT','CARRIER_TRACK','VED_WORK','LOGISTIC_DOCUMENT','VED_VERIFY','LOGISTIC_SECURITY','SITE_AUDIT'])assert.ok(p.retry.includes(n),n);
 assert.ok(p.carry.includes('CABINET_MATRIX'));assert.ok(p.carry.includes('PREVIOUS_UI_COMPATIBILITY'));
 for(const result of ['blocked','invalidated','missing','cancelled','skipped'])assert.deepEqual(planGroupRetry({...all(),BID_CSV:result},verified).retry,p.retry);
 assert.equal(p.releaseAuthorized,false);
});
test('unverified identity, changed harness or absent outcome always requires full QA',()=>{
 for(const opts of [{...verified,samePair:false},{...verified,sameRuntime:false},{...verified,sameHarness:false},{}])assert.equal(planGroupRetry(all(),opts).mode,'FULL');
 const missing=all();delete missing.SITE_AUDIT;
 assert.equal(planGroupRetry(missing,verified).mode,'FULL');
 assert.equal(planGroupRetry({...all(),SITE_AUDIT:'PASS'},verified).mode,'FULL');
});


import {selectRetry,verifySelectedOutcomes,pendingRetryCheckpoint,selectRealQaJob} from '../scripts/release/qa-select-retry.mjs';
import {readFileSync} from 'node:fs';
const owner='hakaru4i-afk',repo=owner+'/freight-quotes-web';
const time=Date.parse('2026-12-02T03:10:00Z'),iso=x=>new Date(time+x).toISOString();
const runtime={frontendSha:a,backendSha:b,version:50,bundle:'e'.repeat(64),observedAt:iso(-2000)};
const lock={frontendSha:a,backendSha:b};
const run={id:12345,run_attempt:1,repository:{full_name:repo},head_repository:{full_name:repo},head_sha:c,head_branch:'main',event:'workflow_dispatch',path:'.github/workflows/isolated-qa-oidc-browser.yml',actor:{login:owner},triggering_actor:{login:owner},status:'completed',conclusion:'failure',run_started_at:iso(-60000),updated_at:iso(-1000)};
const job={name:'real-qa',run_id:run.id,run_attempt:1,head_sha:c,status:'completed',conclusion:'failure',steps:['Verify the live staging assets and deployed isolated API before opening sessions','Verify real QA sessions and role identities','Record exact full-run retry source','Close issued synthetic QA credentials and revoke their sessions','Verify revocation and remove private runner files'].map(name=>({name,conclusion:'success'}))};
const receipt={kind:'full-retry-source-v1',runId:String(run.id),attempt:'1',workflowSha:c,lock,before:{...runtime,observedAt:iso(-50000)},after:runtime,outcomes:{...all(),CABINET_MATRIX:'failure'}};
const selection={run,job,receipt,lock,runtime:{...runtime,observedAt:iso(0)},workflowSha:c,now:time};
test('protected selector binds immutable source identity and only selects failed isolated group',()=>{
 const p=selectRetry(selection);
 assert.deepEqual(p.retry,['CABINET_MATRIX']);assert.equal(p.carry.length,23);
 assert.equal(p.releaseAuthorized,false);assert.equal(p.sourceRunId,'12345');
 for(const override of [
  {run:{...run,head_sha:d}},
  {run:{...run,run_started_at:iso(-90000000)}},
  {run:{...run,actor:{login:'other'}}},
  {job:{...job,run_attempt:2}},
  {job:{...job,steps:job.steps.slice(0,-1)}},
  {receipt:{...receipt,attempt:'2'}},
  {receipt:{...receipt,lock:{...lock,backendSha:d}}},
  {receipt:{...receipt,after:{...runtime,version:51}}},
  {receipt:{...receipt,outcomes:{CABINET_MATRIX:'failure'}}},
  {runtime:{...runtime,bundle:'f'.repeat(64)}}
 ])assert.throws(()=>selectRetry({...selection,...override}));
 const results=Object.fromEntries(names.map(n=>[n,p.retry.includes(n)?'success':'skipped']));
 assert.doesNotThrow(()=>verifySelectedOutcomes(p,results));
 assert.throws(()=>verifySelectedOutcomes(p,{...results,CABINET_MATRIX:'skipped'}),/RETRY_REQUIRED_GROUP_NOT_PASSED/);
 assert.throws(()=>verifySelectedOutcomes(p,{...results,NOV14:'success'}),/RETRY_UNEXPECTED_EXECUTION/);
});
test('every actual workflow group is selected by the verified planner and selected retries cannot emit release evidence',()=>{
 const workflow=readFileSync('.github/workflows/isolated-qa-oidc-browser.yml','utf8');
 const blocks=workflow.split(/^      - /m);
 for(const n of names){
  const block=blocks.find(b=>b.includes('        id: '+n.toLowerCase()+'\n'));
  assert.ok(block,n);assert.ok(block.includes("contains(fromJSON(steps.select_retry.outputs.groups || '[]'), '"+n+"')"),n);
 }
 for(const block of blocks.filter(b=>b.includes('steps.qa_acceptance.outputs.complete')||b.startsWith('name: Require every independent acceptance result'))){
  assert.ok(block.includes("env.RETRY_SOURCE_RUN_ID == ''"));
 }
 assert.match(workflow,/qa-select-retry\.mjs select/);
 assert.match(workflow,/qa-select-retry\.mjs finish/);
 assert.match(workflow,/qa-retry-source-attempt-/);
});


import {qaGroups,evidenceGroup,reconcileGroups,verifyGroupProvenance} from '../scripts/release/qa-group-evidence.mjs';
test('dynamic merge selects exact original group for every possible single failed group',()=>{
 for(const failure of qaGroups){
  const base={...all(),[failure]:'failure'},plan=planGroupRetry(base,verified);
  const retry=Object.fromEntries(qaGroups.map(n=>[n,plan.retry.includes(n)?'success':'skipped']));
  const merged=reconcileGroups(base,retry,plan);
  const sources=['base','retry'].map(scope=>({scope,groups:qaGroups.filter(n=>merged[n]===scope)}));
  assert.equal(Object.keys(merged).length,24);assert.equal(merged[failure],'retry');
  assert.equal(verifyGroupProvenance(sources,merged),true);
  assert.throws(()=>reconcileGroups(base,{...retry,[failure]:'failure'},plan),/QA_RETRY_NOT_PASSED/);
  assert.throws(()=>reconcileGroups(base,retry,{...plan,carry:[]}),/QA_CARRY_PLAN_CHANGED/);
  assert.throws(()=>verifyGroupProvenance([{...sources[0],groups:[...sources[0].groups,sources[1].groups[0]]},sources[1]],merged),/QA_SOURCE_GROUP_MISMATCH/);
 }
});
test('dynamic merge blocks missing groups, incorrect retries and split fixture dependencies',()=>{
 const base={...all(),BID_CSV:'failure'},plan=planGroupRetry(base,verified);
 const retry=Object.fromEntries(qaGroups.map(n=>[n,plan.retry.includes(n)?'success':'skipped']));
 const merged=reconcileGroups(base,retry,plan);
 assert.throws(()=>reconcileGroups({...base,FAKE:'success'},retry,plan),/QA_GROUP_COVERAGE_MISMATCH/);
 assert.throws(()=>reconcileGroups(base,{...retry,CABINET_MATRIX:'success'},plan),/QA_UNEXPECTED_RETRY/);
 const wrong={...merged,REQUEST_CREATE:'base'};
 const sources=['base','retry'].map(scope=>({scope,groups:qaGroups.filter(n=>wrong[n]===scope)}));
 assert.throws(()=>verifyGroupProvenance(sources,wrong),/QA_DEPENDENCY_SOURCE_MISMATCH/);
 assert.throws(()=>evidenceGroup('isolated-rc/browser-results-owner-fake.json'),/UNKNOWN_GROUP_RECEIPT/);
});
test('receipt routing recognizes all compiler phases and resolves the shared cabinet-read filename safely',()=>{
 for(const [file,group] of [
 ['nov14-published/browser-results-owner-nov14-finish.json','NOV14'],
 ['nov14-ordinary/browser-results-owner-nov14-finish.json','NOV14'],
 ['isolated-rc/browser-results-all-cabinet-read.json','CABINET_MATRIX'],
 ['isolated-rc/browser-results-all-cabinet-smoke.json','CABINET_READ'],
 ['isolated-rc/browser-results-ved-matrix-retry.json','CABINET_MATRIX'],
 ['isolated-rc/browser-results-owner-cabinet-read.json','TENDER_PDF'],
 ['isolated-rc/browser-results-owner-create.json','REQUEST_CREATE'],
 ['isolated-rc/browser-results-carrierA-bid-csv.json','BID_CSV'],
 ['isolated-rc/browser-results-carrierB-bid-xlsx.json','BID_XLSX'],
 ['isolated-rc/browser-results-owner-select.json','SELECTION'],
 ['isolated-rc/browser-results-carrierA-accept.json','CARRIER_ACCEPT'],
 ['isolated-rc/browser-results-carrierB-mode-matrix.json','MODE_MATRIX'],
 ['isolated-rc/browser-results-ved-ved-work.json','VED_WORK'],
 ['isolated-rc/browser-results-logistic-logistic-document.json','LOGISTIC_DOCUMENT'],
 ['isolated-rc/browser-results-ved-ved-verify.json','VED_VERIFY'],
 ['isolated-rc/browser-results-logistic-logistic-security.json','LOGISTIC_SECURITY'],
 ['isolated-rc/site-audit-real.json','SITE_AUDIT'],
 ['isolated-rc/issue99-real-performance.json','API_PERFORMANCE']
 ])assert.equal(evidenceGroup(file),group);
});


test('explicit acceptance probe rechecks just one real independent group without artificial failure',()=>{
 const passing={...receipt,outcomes:all()};
 const p=selectRetry({...selection,run:{...run,conclusion:'success'},job:{...job,conclusion:'success'},receipt:passing});
 assert.equal(p.reason,'explicit-read-only-validation-probe');assert.deepEqual(p.retry,['PREVIOUS_UI_COMPATIBILITY']);
 const results=Object.fromEntries(qaGroups.map(n=>[n,p.retry.includes(n)?'success':'skipped']));
 const groups=reconcileGroups(passing.outcomes,results,p);
 assert.equal(groups.PREVIOUS_UI_COMPATIBILITY,'retry');
 assert.equal(Object.values(groups).filter(x=>x==='base').length,23);
 assert.equal(planGroupRetry(all(),verified).mode,'NONE');
});


import {verifyReuseGit,verifyReuseRuntime,verifyReuseRelease,verifyReviewedBackendSource} from '../scripts/release/qa-reuse-policy.mjs';
test('cross-revision reuse independently proves unchanged runtime and invalidates exactly the changed test group',()=>{
 const sourceLock={frontendSha:a,backendSha:b},targetLock={frontendSha:d,backendSha:b};
 const row=p=>':100644 100644 1111111 2222222 M\0'+p+'\0';
 const changed='tests/production-previous-ui-compatibility.e2e.mjs';
 const mockGit=(...args)=>{
  if(args[0]==='merge-base')return '';
  if(args[0]==='show')return JSON.stringify(args[1]===c+':release-lock.json'?sourceLock:targetLock);
  if(args[0]==='rev-parse')return 'e'.repeat(40);
  if(args[0]==='diff')return row(changed)+row('release-lock.json');
  throw Error('unexpected git');
 };
 const input={sourceWorkflowSha:c,targetWorkflowSha:d,sourceLock,targetLock};
 const proof=verifyReuseGit(input,mockGit);
 assert.deepEqual(proof.invalidated,['PREVIOUS_UI_COMPATIBILITY']);
 const observed=label=>({frontendSha:label,backendSha:b,sourceCommit:b,bundle:'a'.repeat(64),qaEntrySha256:'b'.repeat(64),qaInputSha256:'c'.repeat(64),deployment:{bundle:'a'.repeat(64),version:7},activeRuntimePair:{frontendSha:label,backendSha:b,environment:'staging',productionAuthorized:false,assets:{'app.js':'e'.repeat(64)}},observedAt:iso(-2000)});
 assert.equal(verifyReuseRuntime(observed(a),observed(d),proof),true);
 const sourceReceipt={...receipt,lock:sourceLock,before:{...observed(a),observedAt:iso(-50000)},after:observed(a),outcomes:all()};
 const sourceRun={...run,conclusion:'success'},sourceJob={...job,conclusion:'success'};
 const plan=selectRetry({run:sourceRun,job:sourceJob,receipt:sourceReceipt,lock:targetLock,runtime:observed(d),workflowSha:d,now:time,git:mockGit});
 assert.deepEqual(plan.retry,['PREVIOUS_UI_COMPATIBILITY']);assert.equal(plan.carry.length,23);assert.deepEqual(plan.reuse,proof);
 const results=Object.fromEntries(names.map(n=>[n,plan.retry.includes(n)?'success':'skipped']));
 const merged=reconcileGroups(all(),results,plan);
 assert.equal(verifyReuseRelease({proof,sourceWorkflowSha:c,targetWorkflowSha:d,lock:targetLock,groupSources:merged},mockGit),true);
 assert.throws(()=>verifyReuseRelease({proof:{...proof,invalidated:[]},sourceWorkflowSha:c,targetWorkflowSha:d,lock:targetLock,groupSources:merged},mockGit),/REUSE_RELEASE_PROOF_CHANGED/);
 assert.throws(()=>verifyReuseRelease({proof,sourceWorkflowSha:c,targetWorkflowSha:d,lock:targetLock,groupSources:{...merged,PREVIOUS_UI_COMPATIBILITY:'base'}},mockGit),/REUSE_CHANGED_GROUP_CARRIED/);
 assert.throws(()=>verifyReuseGit({...input,targetLock:{...targetLock,backendSha:a}},mockGit),/REUSE_BACKEND_CHANGED/);
 for(const path of ['test/app.js','app.js','.github/workflows/isolated-qa-oidc-browser.yml','tests/helpers/protected-qa-event.mjs','scripts/release/locked-release.mjs']){
  const unsafe=(...args)=>args[0]==='diff'?row(path):mockGit(...args);
  assert.throws(()=>verifyReuseGit(input,unsafe),/REUSE_UNREVIEWED_CHANGE/);
 }
 assert.throws(()=>verifyReuseGit(input,(...args)=>args[0]==='rev-parse'&&args[1]===d+':test'?'f'.repeat(40):mockGit(...args)),/REUSE_STAGING_TREE_CHANGED/);
 assert.throws(()=>verifyReuseRuntime(observed(a),{...observed(d),deployment:{bundle:'a'.repeat(64),version:8}},proof),/REUSE_RUNTIME_CHANGED/);
 assert.throws(()=>verifyReuseRuntime(observed(a),{...observed(d),activeRuntimePair:{...observed(d).activeRuntimePair,productionAuthorized:true}},proof));
 assert.throws(()=>verifyReuseRuntime(observed(a),{...observed(d),activeRuntimePair:{...observed(d).activeRuntimePair,assets:{'app.js':'f'.repeat(64)}}},proof),/REUSE_RUNTIME_CHANGED/);
});
test('changed group invalidation follows fixture dependencies even with all previous tests green',()=>{
 const p=planGroupRetry(all(),{...verified,invalidatedGroups:['PRIVATE_DENIALS']});
 assert.deepEqual(p.retry,['OWNER_ALIGNMENT','PRIVATE_DENIALS']);
 assert.equal(p.carry.length,22);
 assert.equal(planGroupRetry(all(),{...verified,invalidatedGroups:['UNKNOWN']}).mode,'FULL');
});

test('reviewed Backend change preserves only independent groups and requires immutable function diff',()=>{
 const sourceLock={frontendSha:a,backendSha:b},targetLock={frontendSha:d,backendSha:c};
 const workflowOld='1'.repeat(40),workflowNew='2'.repeat(40),reviewedHarnessSha='3'.repeat(40);
 const review={sourceWorkflowSha:workflowOld,sourceLock,targetLock,reviewedHarnessSha,beforeBlob:'4'.repeat(40),afterBlob:'5'.repeat(40),sourcePath:'src/transport-application/index.ts',functions:['offerRenderPdf','managementReportPdf'],invalidated:['SECURITY','SELECTION','TENDER_PDF','API_PERFORMANCE','PREVIOUS_UI_COMPATIBILITY'],review:'PDF only, two reviewed functions'};
 const row=(path,status='M',oldMode='100644')=>':'+oldMode+' 100644 1111111 2222222 '+status+'\0'+path+'\0';
 const mockGit=(...args)=>{
  if(args[0]==='merge-base')return '';
  if(args[0]==='show'){
   if(args[1]===workflowNew+':release/qa-reviewed-backend-transitions.json')return JSON.stringify({schemaVersion:1,transitions:[review]});
   return JSON.stringify(args[1]===workflowOld+':release-lock.json'?sourceLock:targetLock);
  }
  if(args[0]==='rev-parse')return 'e'.repeat(40);
  if(args[0]==='diff')return args[1]==='--raw'&&args.includes(reviewedHarnessSha)?row('release/qa-reviewed-backend-transitions.json','A','000000'):row('release-lock.json');
  throw Error('unexpected git');
 };
 const proof=verifyReuseGit({sourceWorkflowSha:workflowOld,targetWorkflowSha:workflowNew,sourceLock,targetLock},mockGit);
 assert.deepEqual(proof.backendReview,review);
 const backend=(...args)=>{
  if(args[0]==='merge-base')return '';
  if(args[0]==='diff')return row(review.sourcePath)+row('tests/management-report-pdf-performance.test.mjs','A','000000');
  if(args[0]==='rev-parse')return args[1].startsWith(b)?review.beforeBlob:review.afterBlob;
  if(args[0]==='show'){const body=args[1].startsWith(b)?'old':'new';return 'prefix\n  function offerRenderPdf(blocks, fonts, meta) {\n'+body+'\n  }\n  const FREIGHT_ACCESS_CATALOG = [];\n  function managementReportPdf(d, font) {\n'+body+'\n  }\n  const freightReports = {};\nsuffix';}
  throw Error('unexpected backend git');
 };
 assert.equal(verifyReviewedBackendSource(review,backend),true);
 assert.throws(()=>verifyReviewedBackendSource(review,(...args)=>args[0]==='show'&&args[1].startsWith(c)?backend(...args)+' changed':backend(...args)),/REUSE_BACKEND_OUTSIDE_REVIEWED_FUNCTIONS_CHANGED/);
 assert.throws(()=>verifyReviewedBackendSource(review,(...args)=>args[0]==='diff'?backend(...args)+row('auth.ts'):backend(...args)),/REUSE_BACKEND_UNREVIEWED_FILES/);
 assert.throws(()=>verifyReviewedBackendSource({...review,afterBlob:'f'.repeat(40)},backend),/REUSE_BACKEND_TARGET_BLOB_MISMATCH/);
 const assets=Object.fromEntries(['app.js','build-info.json','index.html','release-status.json','site-status.json','staging-manifest.json','staging-transport-20261111.js','style.css'].map(n=>[n,'a'.repeat(64)]));
 const observed=(pair,version,h)=>{
  const project='ibclzdkxiozbzmniiygv',func='freight-api-qa-rc20261110',id='0d4cedaf-3bcd-487b-b820-7b6a0b8d5a82';
  return {...pair,sourceCommit:pair.backendSha,function:func,version,bundle:h.repeat(64),qaEntrySha256:h.repeat(64),qaInputSha256:h.repeat(64),
   deployment:{project,function:func,id,version,bundle:h.repeat(64)},
   activeRuntimePair:{...pair,schemaVersion:1,environment:'staging',productionAuthorized:false,apiProject:project,apiFunction:func,apiVersion:version,apiDeploymentId:[project,id,version].join('_'),apiBundleSha256:h.repeat(64),assets},
   stagingUrl:'https://hakaru4i-afk.github.io/freight-quotes-web/test/',servedHashes:Object.fromEntries(['index.html','app.js','style.css'].map(n=>[n,assets[n]])),observedAt:iso(-2000)};
 };
 const before=observed(sourceLock,66,'b'),after=observed(targetLock,67,'c');
 assert.equal(verifyReuseRuntime(before,after,proof),true);
 assert.throws(()=>verifyReuseRuntime(before,{...after,servedHashes:{...after.servedHashes,'app.js':'e'.repeat(64)}},proof));
 assert.throws(()=>verifyReuseRuntime(before,{...after,activeRuntimePair:{...after.activeRuntimePair,productionAuthorized:true}},proof));
 const srcRun={...run,head_sha:workflowOld},srcJob={...job,head_sha:workflowOld};
 const srcReceipt={...receipt,workflowSha:workflowOld,lock:sourceLock,before:{...before,observedAt:iso(-50000)},after:before,outcomes:{...all(),SECURITY:'failure'}};
 const selection={run:srcRun,job:srcJob,receipt:srcReceipt,lock:targetLock,runtime:after,workflowSha:workflowNew,now:time,git:mockGit,backendGit:backend};
 const plan=selectRetry(selection);assert.ok(plan.retry.includes('SECURITY')&&plan.retry.includes('TENDER_PDF'));assert.ok(plan.carry.includes('CABINET_MATRIX'));assert.ok(plan.carry.length>0&&plan.retry.length<24);
 const results=Object.fromEntries(names.map(n=>[n,plan.retry.includes(n)?'success':'skipped']));
 const merged=reconcileGroups(srcReceipt.outcomes,results,plan);
 assert.equal(verifyReuseRelease({proof,sourceWorkflowSha:workflowOld,targetWorkflowSha:workflowNew,lock:targetLock,groupSources:merged},mockGit),true);
 assert.throws(()=>selectRetry({...selection,job:{...srcJob,steps:srcJob.steps.map(s=>s.name==='Record exact full-run retry source'?{...s,conclusion:'failure'}:s)}}),/RETRY_SOURCE_STEP_NOT_PASSED/);
 assert.throws(()=>verifyReuseRelease({proof:{...proof,invalidated:[]},sourceWorkflowSha:workflowOld,targetWorkflowSha:workflowNew,lock:targetLock,groupSources:merged},mockGit));
});
test('pending checkpoint preserves observed results but is never a full retry receipt',()=>{
 const initial={...runtime,sourceCommit:lock.backendSha,activeRuntimePair:{environment:'staging',productionAuthorized:false}};
 const p=pendingRetryCheckpoint({runId:'12345',attempt:'1',workflowSha:c,lock,before:initial,outcomes:all()});
 assert.equal(p.kind,'pending-retry-source-v1');assert.equal(p.releaseAuthorized,false);assert.equal(p.finalAttestation,'PENDING');
 assert.equal(Object.keys(p.outcomes).length,24);assert.equal(p.after,undefined);
 assert.throws(()=>selectRetry({...selection,receipt:p}),/full-retry-source-v1/);
 const w=readFileSync('.github/workflows/isolated-qa-oidc-browser.yml','utf8');
 assert.ok(w.indexOf('qa-select-retry.mjs checkpoint')<w.indexOf('qa-select-retry.mjs record'));
 const checkpoint=w.split(/\n      - /).find(step=>step.includes('name: qa-pending-checkpoint-attempt-'));
 assert.ok(checkpoint);
 assert.match(checkpoint,/if: \(always\(\) && steps\.record_retry_source\.outputs\.checkpoint == 'true'\) && \(inputs\.ordinary_ui_mode != 'INTERFACE ONLY' \|\| steps\.ordinary_upload_bound_3\.outcome == 'success'\)\n/);
});

test('security-only retry recreates readiness without invalidating unrelated business evidence',()=>{
 const base={...all(),SECURITY:'failure'},plan=planGroupRetry(base,verified);
 assert.deepEqual(plan.retry,['CARRIER_PREFLIGHT','SECURITY']);
 assert.equal(plan.carry.length,22);
 assert.ok(plan.carry.includes('SITE_AUDIT')&&plan.carry.includes('REQUEST_CREATE')&&plan.carry.includes('NOV14'));
 const retry=Object.fromEntries(names.map(n=>[n,plan.retry.includes(n)?'success':'skipped']));
 const merged=reconcileGroups(base,retry,plan);
 const sources=['base','retry'].map(scope=>({scope,groups:names.filter(n=>merged[n]===scope)}));
 assert.equal(verifyGroupProvenance(sources,merged),true);
 assert.throws(()=>reconcileGroups(base,{...retry,CARRIER_PREFLIGHT:'failure'},plan),/QA_RETRY_NOT_PASSED/);
 assert.throws(()=>reconcileGroups(base,{...retry,SECURITY:'skipped'},plan),/QA_RETRY_NOT_PASSED/);
 assert.ok(qaGroupDependencies.SECURITY.includes('CARRIER_PREFLIGHT'));
 assert.ok(!qaReceiptDependencies.SECURITY.includes('CARRIER_PREFLIGHT'));
});
test('failed or explicitly invalidated shared readiness still invalidates actual consumers',()=>{
 for(const [base,opts] of [[{...all(),CARRIER_PREFLIGHT:'failure'},verified],[all(),{...verified,invalidatedGroups:['CARRIER_PREFLIGHT']}]]) {
  const p=planGroupRetry(base,opts);
  for(const name of ['CARRIER_PREFLIGHT','SECURITY','REQUEST_CREATE','BID_CSV','BID_XLSX','SELECTION','CARRIER_TRACK','BUSINESS_API','MODE_MATRIX','TENDER_PDF','SITE_AUDIT','MAP50'])assert.ok(p.retry.includes(name),name);
 }
});
test('scope separation never splits the real browser/business and audit joins',()=>{
 const p=planGroupRetry(all(),{...verified,invalidatedGroups:['TENDER_PDF']});
 for(const name of ['BUSINESS_API','TENDER_PDF','MODE_MATRIX','SITE_AUDIT','VED_WORK','LOGISTIC_DOCUMENT','REQUEST_CREATE'])assert.ok(p.retry.includes(name),name);
 assert.ok(p.carry.includes('SECURITY'));
 const s=planGroupRetry(all(),{...verified,invalidatedGroups:['SECURITY','OWNER_ALIGNMENT','PRIVATE_DENIALS','CABINET_MATRIX','PREVIOUS_UI_COMPATIBILITY']});
 assert.deepEqual(s.retry,['CARRIER_PREFLIGHT','SECURITY','OWNER_ALIGNMENT','PRIVATE_DENIALS','CABINET_MATRIX','PREVIOUS_UI_COMPATIBILITY']);
 assert.equal(s.carry.length,18);
});

import {verifyReviewedProbes} from '../scripts/release/locked-dynamic-cumulative.mjs';
test('independent recovery probes bind original order and round and current runtime',()=>{
 const plan={sourceRunId:'12345',sourceAttempt:'1',reuse:{backendReview:{scope:'pdf-priority-independent-v1'}}};
 const retry={runId:'12346',attempt:'1',runtime:{...runtime,function:'isolated-test'},startedAt:time-10000,endedAt:time};
 const common={runId:retry.runId,runAttempt:retry.attempt,startedAt:iso(-9000),completedAt:iso(-1000)};
 const order='QA-NOV14-12345-1',round='0d4cedaf-3bcd-487b-b820-7b6a0b8d5a82';
 const original={runId:'12345',runAttempt:'1',roles:[{actor:'owner',status:'PASS',createdOrder:order,selection:{round}}]};
 const security={...common,runtime:retry.runtime,result:'PASS',reviewedOfferPdf:{result:'PASS',sourceRunId:'12345',sourceAttempt:'1',order,round,bytes:1024,sha256:'f'.repeat(64),verifiedText:true,foreignDenied:true,readOnly:true}};
 const alignment={...common,frontendSha:runtime.frontendSha,backendSourceCommit:runtime.backendSha,backendFunction:retry.runtime.function,backendVersion:runtime.version,backendBundle:runtime.bundle,roles:[{actor:'owner',status:'PASS',priorityValidation:{result:'PASS',P4:'accepted-before-parent-validation',P5:'rejected',foreignDenied:true,noWrite:true}}]};
 const input={security,alignment,original,plan,retry};
 assert.equal(verifyReviewedProbes(input),true);
 assert.throws(()=>verifyReviewedProbes({...input,security:{...security,reviewedOfferPdf:undefined}}));
 assert.throws(()=>verifyReviewedProbes({...input,security:{...security,reviewedOfferPdf:{...security.reviewedOfferPdf,round:'f'.repeat(36)}}}));
 assert.throws(()=>verifyReviewedProbes({...input,alignment:{...alignment,roles:[{...alignment.roles[0],priorityValidation:undefined}]}}));
 assert.throws(()=>verifyReviewedProbes({...input,security:{...security,runtime:{...retry.runtime,version:49}}}));
});

test('protected QA inventory accepts unique real job and only the skipped maintenance job',()=>{
 const real={name:'real-qa',status:'completed',conclusion:'failure'};
 const maintenance={name:'maintenance-rehearsal',status:'completed',conclusion:'skipped'};
 for(const jobs of [[real],[maintenance,real]])assert.equal(selectRealQaJob({total_count:jobs.length,jobs}),real);
 const retired=['fast-release-prepare','fast-release-frontend','fast-release-backend','fast-release-infrastructure-result'].map(name=>({...maintenance,name}));
 for(const jobs of [[real,real],[maintenance],[real,{...maintenance,conclusion:'success'}],[real,{...maintenance,name:'unknown'}],[real,maintenance,maintenance],[real,{...maintenance,status:'in_progress'}],...retired.map(job=>[real,job]),[real,...retired]])assert.throws(()=>selectRealQaJob({total_count:jobs.length,jobs}));
 assert.throws(()=>selectRealQaJob({total_count:3,jobs:[real,maintenance]}),/INVENTORY_INCOMPLETE/);
});
test('reviewed inventory correction preserves only identical application and exact selector blobs',()=>{
 const lock={frontendSha:a,backendSha:b};
 const paths=['scripts/release/qa-select-retry.mjs','scripts/release/qa-reuse-policy.mjs','tests/qa-impact-plan.test.mjs','tests/security-gate-real.e2e.mjs'];
 const row=p=>':100644 100644 1111111 2222222 M\0'+p+'\0';
 const input={sourceWorkflowSha:c,targetWorkflowSha:d,sourceLock:lock,targetLock:lock};
 const git=(...args)=>{
  if(args[0]==='merge-base')return '';
  if(args[0]==='show')return JSON.stringify(lock);
  if(args[0]==='diff')return args.includes(c)?paths.map(row).join(''):'';
  if(args[0]==='rev-parse'){
   if(args[1]===c+':'+paths[0])return '17b77c8f5fd40bbcd725d4099edd15bc286ba397';
   if(args[1]===d+':'+paths[0])return '8e3c213d4cd254d3d13ba12e4a0923e43fe86a72';
   if(args[1]===c+':'+paths[1])return '9b065687d658c9398b45ab6e5af39c77f10b8c64';
   return 'e'.repeat(40);
  }
  throw Error('unexpected git');
 };
 const proof=verifyReuseGit(input,git);
 assert.deepEqual(proof.invalidated,['SECURITY']);
 for(const path of [c+':'+paths[0],d+':'+paths[0],c+':'+paths[1]])assert.throws(()=>verifyReuseGit(input,(...args)=>args[0]==='rev-parse'&&args[1]===path?'f'.repeat(40):git(...args)),/REUSE_UNREVIEWED_CHANGE/);
 for(const path of ['.github/workflows/isolated-qa-oidc-browser.yml','scripts/release/locked-release.mjs','test/app.js'])assert.throws(()=>verifyReuseGit(input,(...args)=>args[0]==='diff'&&args.includes(c)?git(...args)+row(path):git(...args)),/REUSE_UNREVIEWED_CHANGE/);
 assert.throws(()=>verifyReuseGit(input,(...args)=>args[0]==='diff'&&!args.includes(c)?row('test/app.js'):git(...args)),/REUSE_UNREVIEWED_CHANGE/);
});

import {planProtectedScope} from '../scripts/release/qa-impact-plan.mjs';
test('protected scope uses both exact candidate diffs and retains the full release gate',()=>{
 const manifest={environment:'production',publicationState:'PUBLISHED',frontendSourceCommit:a,backendSourceCommit:c};
 const lock={frontendSha:b,backendSha:d},calls=[];
 const p=planProtectedScope({manifest,lock,frontendDir:'web',backendDir:'api',read:(dir,base,head)=>{
  calls.push([dir,base,head]);
  return [edit(dir==='web'?'lw-ved-shared-chat-20261109.js':'src/transport-application/geocoding.mjs')];
 }});
 assert.deepEqual(calls,[['web',a,b],['api',c,d]]);
 assert.equal(p.mode,'TARGETED');assert.equal(p.effectiveMode,'FULL');assert.equal(p.releaseAuthorized,false);
 assert.ok(p.components.includes('ved-chat')&&p.components.includes('geo'));
});
test('unknown production baseline, unavailable history and weekly QA never reduce the required scope',()=>{
 const manifest={environment:'production',publicationState:'PUBLISHED',frontendSourceCommit:a,backendSourceCommit:c};
 const lock={frontendSha:b,backendSha:d};
 for(const options of [
  {manifest:null},
  {manifest:{...manifest,publicationState:'CANDIDATE'}},
  {manifest,read:()=>{throw Error('missing history')}},
  {manifest,read:()=>[]}
 ]){
  const p=planProtectedScope({lock,...options});
  assert.equal(p.mode,'FULL');assert.equal(p.effectiveMode,'FULL');assert.ok(p.required.includes('full:37'));
 }
 const p=planProtectedScope({manifest,lock,weekly:true,read:()=>[edit('app.js')]});
 assert.equal(p.mode,'FULL');assert.ok(p.reasons.includes('weekly-full'));
 assert.throws(()=>planProtectedScope({manifest,lock:{frontendSha:'invalid'}}),/INVALID_EXACT_PAIR/);
});

import {chooseAutomaticQa,eligibleAutoRun} from '../scripts/release/qa-select-retry.mjs';
test('automatic button selects only a verified exact failed run, and then the original successful retry',async()=>{
 const identity={workflowSha:c,currentRunId:'99999',now:time};
 const old={...run,id:12345};
 const later={...run,id:12346,conclusion:'success',run_started_at:iso(-500),updated_at:iso(-100)};
 const plan={...planGroupRetry({...all(),CABINET_MATRIX:'failure'},verified),sourceRunId:'12345',sourceAttempt:'1',workflowSha:c,artifactId:'123',artifactDigest:'sha256:abc'};
 const source={name:'qa-retry-source-attempt-1'};
 const selected={name:'qa-selected-retry-attempt-1'};
 const inventory=artifacts=>({total_count:artifacts.length,artifacts});
 const loadPlan=async id=>{assert.equal(id,'12345');return plan;};
 const completed={kind:'selected-retry-result-v1',runId:'12346',attempt:'1',workflowSha:c,plan,outcomes:Object.fromEntries(names.map(n=>[n,plan.retry.includes(n)?'success':'skipped']))};
 const discover=(runs,inspect,loadCompletedRetry=async()=>completed)=>chooseAutomaticQa({runs,identity,inspect,loadPlan,loadCompletedRetry});
 assert.equal(eligibleAutoRun(old,identity),true);
 assert.equal((await discover([old],async()=>inventory([source]))).action,'RETRY');
 const merge=await discover([old,later],async r=>inventory(r.id===later.id?[selected]:[source]));
 assert.deepEqual(merge,{action:'CUMULATIVE',baseId:'12345',retryId:'12346',releaseAuthorized:false});
 const bad=await discover([old,later],async r=>inventory(r.id===later.id?[selected]:[source]),async()=>({...completed,attempt:'2'}));
 assert.equal(bad.action,'FULL');
 for(const change of [{head_sha:d},{head_branch:'feature'},{actor:{login:'foreign'}},{run_started_at:iso(-90000000)},{id:99999}]){
  assert.equal(eligibleAutoRun({...old,...change},identity),false);
  assert.equal((await discover([{...old,...change}],async()=>{throw Error('must not inspect');})).action,'FULL');
 }
 assert.equal((await discover([old],async()=>inventory([source,source]))).action,'FULL');
 assert.equal((await discover([old],async()=>inventory([source]),async()=>{throw Error('untrusted');})).releaseAuthorized,false);
 const fallback=await chooseAutomaticQa({runs:[old],identity,inspect:async()=>inventory([source]),loadPlan:async()=>{throw Error('runtime changed');}});
 assert.equal(fallback.action,'FULL');
 const accepted={...later};
 assert.equal((await discover([old,accepted],async r=>inventory(r.id===accepted.id?[{name:'locked-release-evidence-attempt-1'}]:[source]))).action,'FULL');
});
test('default protected workflow chooses scope without numeric inputs before issuing credentials',()=>{
 const workflow=readFileSync('.github/workflows/isolated-qa-oidc-browser.yml','utf8');
 assert.match(workflow,/qa-select-retry\.mjs auto "\$LOCKED_QA_DIR"/);
 assert.ok(workflow.indexOf('qa-select-retry.mjs auto')<workflow.indexOf('node tests/task12-ci-oidc-bindings.mjs'));
 assert.match(workflow,/QA_BROWSER_PRIVATE_DENIALS: 'true'/);
});

import {parseOwnerQaRequest,requireOwnerContinuation} from '../scripts/release/qa-select-retry.mjs';
test('Owner continuation is bound to the exact prior run and attempt and cannot fall back to full QA',()=>{
 const id='a1b2c3d4-1111-4444-9999-aabbccddeeff';
 const request=parseOwnerQaRequest(id+':'+c+':RETRY:12345:2',c);
 assert.deepEqual(request,{requestId:id,workflowSha:c,continuation:{action:'RETRY',runId:'12345',attempt:'2'}});
 const prior={id:12345,run_attempt:2};
 const action={action:'RETRY',baseId:'12345',plan:{sourceAttempt:'2'}};
 assert.equal(requireOwnerContinuation(request,prior,action),action);
 for(const wrong of [{action:'FULL'},{...action,baseId:'12346'},{...action,plan:{sourceAttempt:'1'}}])
  assert.throws(()=>requireOwnerContinuation(request,prior,wrong),/QA_CONTINUATION/);
 assert.throws(()=>requireOwnerContinuation(request,{...prior,run_attempt:3},action),/ATTEMPT_CHANGED/);
 assert.throws(()=>parseOwnerQaRequest(id+':'+d+':RETRY:12345:2',c),/WORKFLOW_CHANGED/);
 assert.throws(()=>parseOwnerQaRequest(id+':'+c+':FULL:12345:2',c),/INVALID/);
 const second=parseOwnerQaRequest(id+':'+c+':CUMULATIVE:12345:2',c);
 assert.equal(requireOwnerContinuation(second,prior,{action:'CUMULATIVE',retryId:'12345'}).action,'CUMULATIVE');
 assert.deepEqual(parseOwnerQaRequest(id+':'+c,c),{requestId:id,workflowSha:c});
});

import {createHash} from 'node:crypto';

test('quote calendar repair carries only unaffected real groups for exact immutable transition',()=>{
 const source='32c2031da3ccdb913d59edb20aaf8e195090db3a',target='f'.repeat(40);
 const lock={frontendSha:'57fd98d54f3962551cfa94e00d4089b8187a9ce5',backendSha:'27bad52b90d6da2c1ccda94db2416bbb84588501'};
 const paths={
  '.github/workflows/pr-quick-checks.yml':['d556af5b0c2afd15ec4a7745974b45f2c2416671','70189ffc427f7f5f08831bd0fe102094039ca072'],
  'tests/task12-isolated-browser.e2e.mjs':['09d09deeef22c0c3405184e33a4d3bc11f1c8408','f23e7c01fc89b82ecc71b39c480ed79125917915'],
  'tests/task12-published-qa20.e2e.mjs':['3d7aa63c8860bb4bf7656faa88c72c58524c493e','409dc0ec40b78621868cd71a1cabd338d9e138ad'],
  'tests/helpers/qa-quote-validity.mjs':[null,'c43495cd770fbb3953619da313ddf6593f0e9d78'],
  'tests/qa-quote-validity.test.mjs':[null,'420a3649fbff4f3f207210d334777043f6b07f73'],
  'scripts/release/qa-reuse-policy.mjs':['3481a049992b573215cbee0f763a02ed21d6c498',null],
  'tests/qa-impact-plan.test.mjs':['e8ebb79014e727aa1754a3a526d40bd660a77183',null]
 };
 const row=(p,add=false)=>':'+(add?'000000 100644 0000000 2222222 A':'100644 100644 1111111 2222222 M')+'\0'+p+'\0';
 const input={sourceWorkflowSha:source,targetWorkflowSha:target,sourceLock:lock,targetLock:lock};
 const raw=Object.entries(paths).map(([p,v])=>row(p,v[0]===null)).join('');
 const git=(...args)=>{
  if(args[0]==='merge-base')return '';
  if(args[0]==='show')return JSON.stringify(lock);
  if(args[0]==='diff')return args.includes(source)?raw:'';
  if(args[0]==='rev-parse'){
   const [ref,path]=args[1].split(':');
   if(path==='test')return 'e'.repeat(40);
   // The historical calendar transition is pinned to its historical test blob, not this later regression file.
   if(path==='tests/qa-impact-plan.test.mjs'&&ref===target)return 'ad1de4bc14e9bfe473af5a0c15a07d913ce1e813';
   return paths[path]?.[ref===source?0:1]||'d'.repeat(40);
  }
  throw Error('unexpected git');
 };
 const proof=verifyReuseGit(input,git);
 assert.deepEqual(proof.invalidated,['BID_CSV','BID_XLSX','MAP50','NOV14']);
 const plan=planGroupRetry(all(),{...verified,invalidatedGroups:proof.invalidated});
 for(const n of ['NOV14','API_PERFORMANCE','REQUEST_CREATE','BID_CSV','BID_XLSX','SELECTION','CARRIER_ACCEPT','CARRIER_TRACK','VED_WORK','LOGISTIC_DOCUMENT','VED_VERIFY','LOGISTIC_SECURITY','MAP50','BUSINESS_API','MODE_MATRIX','TENDER_PDF','SITE_AUDIT'])assert.ok(plan.retry.includes(n),n);
 for(const n of ['CABINET_READ','SECURITY','OWNER_ALIGNMENT','PRIVATE_DENIALS','CABINET_MATRIX','PREVIOUS_UI_COMPATIBILITY'])assert.ok(plan.carry.includes(n),n);
 assert.equal(plan.releaseAuthorized,false);
 for(const [path,blobs] of Object.entries(paths)){
  if(blobs[0])assert.throws(()=>verifyReuseGit(input,(...args)=>args[0]==='rev-parse'&&args[1]===source+':'+path?'0'.repeat(40):git(...args)),/REUSE_UNREVIEWED_CHANGE/);
  if(blobs[1]||path==='tests/qa-impact-plan.test.mjs')assert.throws(()=>verifyReuseGit(input,(...args)=>args[0]==='rev-parse'&&args[1]===target+':'+path?'0'.repeat(40):git(...args)),/REUSE_UNREVIEWED_CHANGE/);
 }
 for(const p of ['test/app.js','.github/workflows/isolated-qa-oidc-browser.yml','scripts/release/locked-dynamic-cumulative.mjs'])assert.throws(()=>verifyReuseGit(input,(...args)=>args[0]==='diff'&&args.includes(source)?raw+row(p):git(...args)),/REUSE_UNREVIEWED_CHANGE/);
 assert.throws(()=>verifyReuseGit({...input,sourceWorkflowSha:'1'.repeat(40)},(...args)=>args[0]==='diff'&&args.includes('1'.repeat(40))?raw:git(...args)),/REUSE_UNREVIEWED_CHANGE/);
 assert.throws(()=>verifyReuseGit(input,(...args)=>args[0]==='diff'&&!args.includes(source)?row('test/app.js'):git(...args)),/REUSE_UNREVIEWED_CHANGE/);
 assert.throws(()=>verifyReuseGit(input,(...args)=>args[0]==='diff'&&args.includes(source)?raw.replace(row('tests/helpers/qa-quote-validity.mjs',true),''):git(...args)),/REUSE_UNREVIEWED_CHANGE/);
});

test('exact addressed logistic transport repair invalidates the dependent chain and rejects unrelated edits',async()=>{
 const source='1bc2ef07893cad8be7d1b9413f9d3a062c466f30',target='f'.repeat(40);
 const lock={frontendSha:'57fd98d54f3962551cfa94e00d4089b8187a9ce5',backendSha:'c013b4110fcb73cf3b351763e53ced872722018f'};
 const gitBlob=path=>{const bytes=readFileSync(path);return createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');};
 const paths={
  'tests/task12-isolated-browser.e2e.mjs':['81fa1adb470b0d850d5ba8a369196d9c739197e3','8ac648538f15ad58c42b56120dc9fa06fc16f782'],
  'tests/helpers/qa-logistic-completion-transport.mjs':[null,'f90b199662d59c6cc3b6434f929b1c38a4a25218'],
  'tests/fetch-with-retry.test.mjs':['14b73f705488691260d3a40b80408123c2c38056','b53ecf8e248c9b24bf3ccd58d6636f2772055606'],
  'scripts/release/qa-select-retry.mjs':['9724ff4e98929a33d232627a401acaf1baf0651f','5b34c5e6d18c1b1126782c3e2889cd9546f4b39e'],
  'scripts/release/qa-reuse-policy.mjs':['c652fe9c8bd426f96caa5bb77c0a5efb18caf5a4',gitBlob('scripts/release/qa-reuse-policy.mjs')],
  // The #159 transition pins the historical test blob, not the current suite.
  'tests/qa-impact-plan.test.mjs':['ad1de4bc14e9bfe473af5a0c15a07d913ce1e813','2a795481e500e1377b2b885f4f947174f6d4905b']
 };
 const row=(p,add=false)=>':'+(add?'000000 100644 0000000 2222222 A':'100644 100644 1111111 2222222 M')+'\0'+p+'\0';
 const input={sourceWorkflowSha:source,targetWorkflowSha:target,sourceLock:lock,targetLock:lock};
 const raw=Object.entries(paths).map(([p,v])=>row(p,v[0]===null)).join('');
 const git=(...args)=>{
  if(args[0]==='merge-base')return '';
  if(args[0]==='show')return JSON.stringify(lock);
  if(args[0]==='diff')return args.includes(source)?raw:'';
  if(args[0]==='rev-parse'){
   const [ref,path]=args[1].split(':');if(path==='test')return 'e'.repeat(40);
   return paths[path]?.[ref===source?0:1]||'d'.repeat(40);
  }throw Error('unexpected git');
 };
 const proof=verifyReuseGit(input,git);
 assert.deepEqual(proof.invalidated,['LOGISTIC_DOCUMENT']);
 const currentTest=gitBlob('tests/qa-impact-plan.test.mjs');
 if(currentTest!==paths['tests/qa-impact-plan.test.mjs'][1]){
  assert.throws(()=>verifyReuseGit(input,(...args)=>args[0]==='rev-parse'&&args[1]===target+':tests/qa-impact-plan.test.mjs'?currentTest:git(...args)),/REUSE_UNREVIEWED_CHANGE/);
 }
 const outcomes={...all(),MAP50:'failure',BUSINESS_API:'failure',MODE_MATRIX:'skipped',TENDER_PDF:'skipped',SITE_AUDIT:'skipped'};
 const plan=planGroupRetry(outcomes,{...verified,invalidatedGroups:proof.invalidated});
 assert.deepEqual(plan.retry,['CARRIER_PREFLIGHT','REQUEST_CREATE','BID_CSV','BID_XLSX','SELECTION','CARRIER_ACCEPT','CARRIER_TRACK','VED_WORK','LOGISTIC_DOCUMENT','VED_VERIFY','LOGISTIC_SECURITY','MAP50','BUSINESS_API','MODE_MATRIX','TENDER_PDF','SITE_AUDIT']);
 assert.deepEqual(plan.carry,['CABINET_READ','NOV14','API_PERFORMANCE','SECURITY','OWNER_ALIGNMENT','PRIVATE_DENIALS','CABINET_MATRIX','PREVIOUS_UI_COMPATIBILITY']);
 assert.equal(plan.releaseAuthorized,false);
 for(const [path,blobs] of Object.entries(paths)){
  if(blobs[0])assert.throws(()=>verifyReuseGit(input,(...args)=>args[0]==='rev-parse'&&args[1]===source+':'+path?'0'.repeat(40):git(...args)),/REUSE_UNREVIEWED_CHANGE/);
  assert.throws(()=>verifyReuseGit(input,(...args)=>args[0]==='rev-parse'&&args[1]===target+':'+path?'0'.repeat(40):git(...args)),/REUSE_UNREVIEWED_CHANGE/);
 }
 for(const p of ['test/app.js','.github/workflows/isolated-qa-oidc-browser.yml','scripts/release/locked-dynamic-cumulative.mjs','tests/other.mjs'])assert.throws(()=>verifyReuseGit(input,(...args)=>args[0]==='diff'&&args.includes(source)?raw+row(p):git(...args)),/REUSE_UNREVIEWED_CHANGE/);
 assert.throws(()=>verifyReuseGit(input,(...args)=>args[0]==='diff'&&!args.includes(source)?row('test/app.js'):git(...args)),/REUSE_UNREVIEWED_CHANGE/);
 assert.throws(()=>verifyReuseGit(input,(...args)=>args[0]==='diff'&&args.includes(source)?raw.replace(row('tests/helpers/qa-logistic-completion-transport.mjs',true),''):git(...args)),/REUSE_UNREVIEWED_CHANGE/);
 assert.throws(()=>verifyReuseGit(input,(...args)=>args[0]==='diff'&&args.includes(source)?raw.replace(row('tests/helpers/qa-logistic-completion-transport.mjs',true),row('tests/helpers/qa-logistic-completion-transport.mjs')):git(...args)),/REUSE_UNREVIEWED_CHANGE/);
 assert.throws(()=>verifyReuseGit({...input,sourceWorkflowSha:'1'.repeat(40)},(...args)=>args[0]==='diff'&&args.includes('1'.repeat(40))?raw:git(...args)),/REUSE_UNREVIEWED_CHANGE/);
 // An unreviewed edit to the executing policy must fail even if Git reports
 // the digest of that edited policy as the target blob.
 const {mkdtempSync,writeFileSync,copyFileSync,rmSync}=await import('node:fs');
 const {tmpdir}=await import('node:os');const {join}=await import('node:path');
 const {pathToFileURL}=await import('node:url');
 const tmp=mkdtempSync(join(tmpdir(),'qa-logistic-policy-'));
 try{
  const path=join(tmp,'qa-reuse-policy.mjs');
  writeFileSync(path,readFileSync('scripts/release/qa-reuse-policy.mjs','utf8')+'\n// unreviewed change\n');
  copyFileSync('scripts/release/qa-impact-plan.mjs',join(tmp,'qa-impact-plan.mjs'));
  copyFileSync('scripts/release/qa-dependency-planner.mjs',join(tmp,'qa-dependency-planner.mjs'));
  const mutated=await import(pathToFileURL(path).href);
  assert.throws(()=>mutated.verifyReuseGit(input,(...args)=>args[0]==='rev-parse'&&args[1]===target+':scripts/release/qa-reuse-policy.mjs'?gitBlob(path):git(...args)),/REUSE_UNREVIEWED_CHANGE/);
 }finally{rmSync(tmp,{recursive:true,force:true});}
});

test('reviewed #159 cross-revision source requires every exact skipped diagnostic job and original attempt',()=>{
 const source='1bc2ef07893cad8be7d1b9413f9d3a062c466f30',target='f'.repeat(40);
 const repo={full_name:'hakaru4i-afk/freight-quotes-web'},owner={login:'hakaru4i-afk'};
 const run={id:51390245842,run_attempt:1,head_sha:source,repository:repo,head_repository:repo,head_branch:'main',event:'workflow_dispatch',path:'.github/workflows/isolated-qa-oidc-browser.yml',actor:owner,triggering_actor:owner,status:'completed',conclusion:'failure'};
 const job=(name,conclusion)=>({name,conclusion,status:'completed',run_id:run.id,run_attempt:1,head_sha:source});
 const real=job('real-qa','failure'),jobs=[real,...['task25-probe','broker-probe','task25-readback-diagnostic','maintenance-rehearsal'].map(n=>job(n,'skipped'))];
 const inventory=jobs=>({total_count:jobs.length,jobs});
 assert.equal(selectRealQaJob(inventory(jobs),{run,workflowSha:target}),real);
 for(const altered of [
  {...run,id:1},{...run,run_attempt:2},{...run,head_sha:'a'.repeat(40)},{...run,head_branch:'other'},
  {...run,actor:{login:'other'}},{...run,triggering_actor:{login:'other'}},{...run,conclusion:'cancelled'}
 ])assert.throws(()=>selectRealQaJob(inventory(jobs),{run:altered,workflowSha:target}));
 for(const altered of [
  jobs.slice(0,-1),[...jobs,jobs[1]],[...jobs,job('unknown','skipped')],[...jobs,job('fast-release-prepare','skipped')],
  jobs.map((j,i)=>i===1?{...j,conclusion:'success'}:j),jobs.map((j,i)=>i===1?{...j,status:'in_progress'}:j),
  jobs.map((j,i)=>i===1?{...j,head_sha:target}:j),jobs.map((j,i)=>i===1?{...j,run_attempt:2}:j),jobs.map((j,i)=>i===1?{...j,run_id:1}:j)
 ])assert.throws(()=>selectRealQaJob(inventory(altered),{run,workflowSha:target}));
 // A same-revision source also uses its own SHA, not any other job head.
 assert.equal(selectRealQaJob(inventory(jobs),{run,workflowSha:source}),real);
});
