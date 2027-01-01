import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import {qaGroupDependencies} from '../scripts/release/qa-impact-plan.mjs';
import {fixtureSql,selectGroups,mixedEvidence,recoveredTenderReport,verifiedSourceZip} from '../scripts/release/task25-continue.mjs';
import {task25} from '../scripts/release/locked-qa-task25.mjs';
import {continuation,priorOwnerCreate,originalRun,originalSha,carryFiles} from './helpers/task25-continuation.mjs';
import {reviewedGroupOperation} from './helpers/qa-reviewed-browser-scope.mjs';
import {continuedOwnerCreate,ownerCreateFixture} from './helpers/qa-owner-create-fixture.mjs';
import {withCabinetViewRestored} from './alignment-cabinet-matrix.mjs';

const uid='01234567-89ab-cdef-0123-456789abcdef';
const deployment=task25.project+'_'+uid+'_1';
const lock={frontendSha:task25.frontendSha,backendSha:task25.backendSha};
const runtime={...lock,function:task25.api,stagingUrl:task25.browserSite,frontendTransport:'RUNNER_FROZEN_GIT',
 qaDataSchema:task25.schema,qaStorageBucket:task25.bucket,
 activeRuntimePair:{...lock,apiProject:task25.project,apiFunction:task25.api,apiDeploymentId:deployment,environment:'staging',productionAuthorized:false}};
const sourceReport={runId:originalRun,runAttempt:'1',scenario:'create'};
const path='nov14-published/browser-results-owner-create.json';

function context(t){
 const home=mkdtempSync(join(tmpdir(),'freight-continuation-'));
 t.after(()=>rmSync(home,{force:true,recursive:true}));
 const root=join(home,'task25-continuation');
 mkdirSync(join(root,'source','nov14-published'),{recursive:true});
 const source=join(root,'source',path);
 const original=JSON.stringify(sourceReport);
 writeFileSync(source,original);
 const proof=join(home,'before.json');
 writeFileSync(proof,JSON.stringify(runtime));
 const env={TASK25_RETRY_FROM:originalRun,GITHUB_JOB:'real-qa',QA_TASK25_ROUTE:'true',GITHUB_RUN_ATTEMPT:'1',
  GITHUB_RUN_ID:'49111111111',GITHUB_SHA:'a'.repeat(40),LOCKED_QA_DIR:home,QA_BROWSER_BACKEND_PROOF_FILE:proof};
 const manifest={original:{runId:originalRun,attempt:'1',workflowSha:originalSha,startedAt:1,endedAt:2},
  current:{runId:env.GITHUB_RUN_ID,attempt:'1',workflowSha:env.GITHUB_SHA,deployment},
  files:{[path]:createHash('sha256').update(original).digest('hex')}};
 writeFileSync(join(root,'manifest.json'),JSON.stringify(manifest));
 return {env,source,proof};
}
test('exact failed FULL carries ten PASS and selects the fourteen remaining groups',()=>{
 const outcomes=Object.fromEntries(Object.keys(qaGroupDependencies).map(group=>[group,Object.hasOwn(carryFiles,group)?'success':'skipped']));
 for(const name of ['NOV14','SELECTION','OWNER_ALIGNMENT','MAP50','TENDER_PDF'])outcomes[name]='failure';
 const {carry,selected}=selectGroups(outcomes);
 assert.equal(carry.length,10);
 assert.deepEqual(selected,['NOV14','API_PERFORMANCE','SELECTION','CARRIER_ACCEPT','CARRIER_TRACK','VED_WORK','LOGISTIC_DOCUMENT','VED_VERIFY','LOGISTIC_SECURITY','OWNER_ALIGNMENT','PRIVATE_DENIALS','MAP50','TENDER_PDF','SITE_AUDIT']);
 assert.throws(()=>selectGroups({...outcomes,MODE_MATRIX:'failure'}),/CARRIED_SCOPE_CHANGED/);
 assert.throws(()=>selectGroups({...outcomes,BAD:'success'}));
});
test('a pinned original receipt stays original and is only loaded for bound phases',t=>{
 const {env}=context(t);
 assert.deepEqual(priorOwnerCreate('reports/nov14-published',env).report,sourceReport);
 assert.equal(priorOwnerCreate('reports/nov14-ordinary',env),null);
 assert.equal(priorOwnerCreate('reports/nov14-published',{}),null);
 assert.throws(()=>continuation('nov14-published/browser-results-owner-select.json',env),/UNBOUND/);
});
test('report tampering, wrong run, attempt and deployment are rejected',t=>{
 const {env,source,proof}=context(t);
 assert.throws(()=>continuation(path,{...env,GITHUB_RUN_ID:'49222222222'}),/CURRENT/);
 assert.throws(()=>continuation(path,{...env,GITHUB_RUN_ATTEMPT:'2'}));
 writeFileSync(proof,JSON.stringify({...runtime,activeRuntimePair:{...runtime.activeRuntimePair,apiDeploymentId:deployment.replace(/_1$/,'_2')}}));
 assert.throws(()=>continuation(path,env),/CURRENT/);
 writeFileSync(proof,JSON.stringify(runtime));
 writeFileSync(source,JSON.stringify({...sourceReport,runId:env.GITHUB_RUN_ID}));
 assert.throws(()=>continuation(path,env),/REPORT_CHANGED/);
});
test('fixture readback is closed to the dedicated schema and forbids partial selection',()=>{
 const seeds=['QA-UI-111','QA-UI-222','QA-NOV14-49020144603-1'].map(order=>({order,round:uid}));
 const tender={order:'QA-CI-49020144603-TENDER-064AD382',id:uid,protocol:'ТН-2026-000003'};
 const query=fixtureSql(seeds,tender);
 assert.match(query,/offer_preselected/);
 assert.match(query,/offer_selections/);
 assert.match(query,/freight_qa_task25dec10/);
 assert.ok(!query.includes('UPDATE')&&!query.includes('DELETE'));
 assert.throws(()=>fixtureSql([{...seeds[0],order:"QA-UI-111' OR true"},...seeds.slice(1)],tender));
});
test('tender browser aborts automatic geocode while preserving the dedicated fixture guard',()=>{
 const req={method:'POST',path:'/api/task2',body:{action:'geocode_route',order:'QA-UI-111'},dedicated:true};
 assert.equal(reviewedGroupOperation('TENDER_PDF',req),'suppress');
 assert.equal(reviewedGroupOperation('TENDER_PDF',{...req,dedicated:false}),'suppress');
 assert.equal(reviewedGroupOperation('TENDER_PDF',{...req,dedicated:false,body:{...req.body,order:'T-2026-1'}}),'suppress');
 assert.equal(reviewedGroupOperation('TENDER_PDF',{...req,dedicated:false,body:{...req.body,extra:1}}),'deny');
 assert.equal(reviewedGroupOperation('TENDER_PDF',{...req,body:{...req.body,order:'T-2026-1'}}),'deny');
 assert.equal(reviewedGroupOperation('TENDER_PDF',{...req,body:{...req.body,action:'geocode_retry'}}),'deny');
 assert.equal(reviewedGroupOperation('TENDER_PDF',{...req,body:{...req.body,extra:1}}),'deny');
 assert.equal(reviewedGroupOperation('MODE_MATRIX',{...req,modeOrders:['QA-UI-111']}),'scoped-geocode');
 assert.equal(reviewedGroupOperation('TENDER_PDF',{method:'GET',path:'/api/tenders'}),'read');
});

import {compileE2e} from '../scripts/release/locked-e2e-evidence.mjs';
import {mixedCompilerFixture} from './helpers/task25-mixed-compiler-fixture.mjs';

test('dedicated mixed compiler binds all 37 scenarios to original or current evidence',t=>{
 const dir=mkdtempSync(join(tmpdir(),'freight-mixed-'));
 t.after(()=>rmSync(dir,{force:true,recursive:true}));
 const m=mixedCompilerFixture(dir,process.env.FQ_TEST_ORIGINAL_EVIDENCE_DIR);
 const plan=()=>mixedEvidence(m.manifest,m.source,m.currentDir,()=>{});
 const compile=binding=>compileE2e(m.lock,m.runtime,m.after,m.currentDir,m.run,m.startedAt,m.now,m.roleReports,binding);
 const result=compile(plan());
 const {scenarios,mixedReceiptRefs}=JSON.parse(result.report);
 assert.equal(new Set(mixedReceiptRefs.map(x=>x.file)).size,mixedReceiptRefs.length);
 assert.ok(mixedReceiptRefs.some(x=>x.file==='isolated-rc/issue99-real-performance.json'&&x.sha256.length===64));
 assert.deepEqual(scenarios.map(s=>s.id),[...Array.from({length:11},(_,i)=>'T1-'+String(i+1).padStart(2,'0')),...Array.from({length:26},(_,i)=>'T2-'+String(i+1).padStart(2,'0'))]);
 assert.ok(scenarios.flatMap(s=>s.evidence.sources).some(s=>s.sourceRunId===originalRun));
 assert.ok(scenarios.flatMap(s=>s.evidence.sources).some(s=>!s.sourceRunId));
 assert.equal(result.pair.productionAuthorized,false);
 const original=join(m.source.reports,'isolated-rc/browser-results-owner-create.json');
 const current=join(m.currentDir,'isolated-rc/issue99-real-performance.json');
 const originalData=readFileSync(original),currentData=readFileSync(current);
 const frozen=plan();
 const raises=(fn,pattern)=>assert.throws(fn,error=>pattern.test(error.cause?.message??error.message));
 writeFileSync(original,Buffer.concat([originalData,Buffer.from(' ')]));
 raises(()=>compile(frozen),/MIXED_RECEIPT_DIGEST_CHANGED/);
 writeFileSync(original,originalData);
 writeFileSync(current,Buffer.concat([currentData,Buffer.from(' ')]));
 raises(()=>compile(frozen),/MIXED_RECEIPT_DIGEST_CHANGED/);
 for(const [key,value,pattern] of [
  ['runId',originalRun,/WRONG_RECEIPT_RUN/],['runAttempt','2',/WRONG_RECEIPT_ATTEMPT/],
  ['backendBundle','0'.repeat(64),/Expected values to be strictly equal/],['completedAt','2025-01-01T00:00:00.000Z',/timestamp|time/i]
 ]){
  writeFileSync(current,JSON.stringify({...JSON.parse(currentData),[key]:value}));
  raises(()=>compile(plan()),pattern);
 }
 rmSync(current);
 raises(()=>compile(plan()),/TASK25_CURRENT_RECEIPT_MISSING_OR_UNREVIEWED/);
 writeFileSync(current,currentData);
 const create='isolated-rc/browser-results-owner-create.json';
 delete m.manifest.files[create];
 raises(()=>compile(plan()),/TASK25_CARRIED_RECEIPT_MISSING/);
});

test('archived retry source requires original digest, provider identity and actual expiry',async()=>{
 const id=16636809222,digest='bf843e18a1bf1d03610520e5731f7f4090e9ba6a005f7ff915c9d2f9df267660';
 const name='qa-retry-source-attempt-1',expires='2026-12-14T20:26:04Z',after=Date.parse(expires)+1;
 const entry={id,name,digest:'sha256:'+digest,expires_at:expires,expired:false};
 const unavailable=async()=>{throw Error('LIVE_DOWNLOAD_FAILED');};
 assert.equal(await verifiedSourceZip(name,[id,digest],[entry],async x=>{assert.equal(x,entry);return 'live';},after),'live');
 await assert.rejects(verifiedSourceZip(name,[id,digest],[entry],unavailable,after),/LIVE_DOWNLOAD_FAILED/);
 await assert.rejects(verifiedSourceZip(name,[id,digest],[],unavailable,after-2),/ARCHIVE_BEFORE_EXPIRY/);
 await assert.rejects(verifiedSourceZip(name,[id,digest],[{...entry,id:123}],unavailable,after),/ARTIFACT_IDENTITY/);
 await assert.rejects(verifiedSourceZip(name,[id,digest],[{...entry,expired:true,expires_at:'2000-01-01T00:00:00Z'}],unavailable,after),/EXPIRY_CHANGED/);
 const bytes=await verifiedSourceZip(name,[id,digest],[],unavailable,after);
 assert.equal(createHash('sha256').update(bytes).digest('hex'),digest);
});

test('SELECT validates the prior fixture against the original bundle across a reviewed upgrade',()=>{
 const original={runId:originalRun,attempt:'1'};
 const sourceRuntime={...runtime,bundle:'a'.repeat(64),version:1};
 const report={
  ...sourceReport,frontendSha:runtime.frontendSha,backendSourceCommit:runtime.backendSha,backendBundle:sourceRuntime.bundle,
  backendVersion:1,backendFunction:runtime.function,frontendTransport:runtime.frontendTransport,environment:'isolated-qa-rc20261110',
  roles:[{actor:'owner',status:'PASS',createdOrder:'QA-UI-111',publication:{round:uid}}]
 };
 const newRun={...report,runId:'49086096867',backendBundle:'b'.repeat(64),backendVersion:2};
 assert.deepEqual(continuedOwnerCreate({original,runtime:sourceRuntime,report}),{order:'QA-UI-111',round:uid});
 assert.throws(()=>continuedOwnerCreate({original,runtime:{...sourceRuntime,bundle:newRun.backendBundle},report}),/backendBundle/);
 assert.throws(()=>ownerCreateFixture(report,newRun),/runId/);
 assert.throws(()=>ownerCreateFixture({...report,runId:newRun.runId},newRun),/backendBundle/);
});

test('the classification check restores the desktop owner navigation and original language on exit',async()=>{
 for(const failure of [false,true]){
  const desktop={width:1366,height:768};
  let viewport=desktop, lang='ru';
  const page={
   viewportSize:()=>viewport,
   setViewportSize:async size=>{viewport=size;},
   getByRole:()=>({first:()=>({click:async()=>{lang='ru';}})}),
   waitForFunction:async(fn,language)=>assert.equal(language,lang),
   locator:()=>({getAttribute:async()=>lang,first:()=>({waitFor:async()=>{}})})
  };
  const operation=withCabinetViewRestored(page,async()=>{
   viewport={width:390,height:844};lang='zh';
   if(failure)throw Error('MATRIX_CHECK_FAILED');
   return 'PASS';
  });
  if(failure)await assert.rejects(operation,/MATRIX_CHECK_FAILED/);else assert.equal(await operation,'PASS');
  assert.deepEqual(viewport,desktop);
  assert.equal(lang,'ru');
 }
});

test('only the attested prior tender PASS is kept on the same deployment',()=>{
 const upgraded={...runtime,bundle:'b'.repeat(64),version:2,activeRuntimePair:{...runtime.activeRuntimePair,apiDeploymentId:deployment.replace(/_1$/,'_2')}};
 const original={runId:originalRun,attempt:'1',workflowSha:originalSha};
 const current={runId:'49086096867',attempt:'1',workflowSha:'0f5f23e81cbdeff1821356c7da443f2200ab446b',deployment:upgraded.activeRuntimePair.apiDeploymentId};
 const outcomes={original,current,cleanup:{sessions:0,leases:0},releaseAuthorized:false,productionAuthorized:false,outcomes:{TENDER_PDF:'success'}};
 const evidence={status:'PASS',http:200,serverValuesVerifiedInPdf:true};
 const report={runId:current.runId,runAttempt:'1',frontendSha:lock.frontendSha,backendSourceCommit:lock.backendSha,
  backendFunction:upgraded.function,backendBundle:upgraded.bundle,backendVersion:2,apiDeploymentId:current.deployment,reviewedGroup:'TENDER_PDF',
  startedAt:'2026-12-13T08:19:38Z',completedAt:'2026-12-13T08:19:49Z',roles:[{actor:'owner',status:'PASS',tenderPdf:evidence}]};
 const source={startedAt:Date.parse('2026-12-13T08:15:50Z'),endedAt:Date.parse('2026-12-13T08:20:09Z')};
 assert.equal(recoveredTenderReport({original,current},outcomes,report,upgraded,source),evidence);
 assert.throws(()=>recoveredTenderReport({original,current},outcomes,{...report,backendVersion:1},upgraded,source));
 assert.throws(()=>recoveredTenderReport({original,current},{...outcomes,outcomes:{TENDER_PDF:'failure'}},report,upgraded,source),/NOT_PASSED/);
 assert.throws(()=>recoveredTenderReport({original,current},{...outcomes,cleanup:{sessions:1,leases:0}},report,upgraded,source));
 assert.throws(()=>recoveredTenderReport({original,current},outcomes,report,upgraded,{...source,endedAt:source.startedAt}),/SOURCE_TIME/);
});

test('only dedicated task 2.5 completions skip automatic ordinary readiness',()=>{
 const qa=readFileSync('.github/workflows/isolated-qa-oidc-browser.yml','utf8');
 const gate=readFileSync('.github/workflows/locked-release-readiness.yml','utf8');
 for(const [input,title] of [['task25_full','full'],['task25_probe','probe'],['task25_readback','readback']]){
  assert.ok(qa.includes("inputs.diagnostic_mode == '"+input+"' && 'Isolated task 2.5 / "+title+"'"));
  assert.ok(gate.includes('"Isolated task 2.5 / '+title+'"'));
 }
 assert.ok(gate.includes("workflow_run.path != '.github/workflows/isolated-qa-oidc-browser.yml'"));
 assert.ok(gate.includes('github.event.workflow_run.display_title'));
 // A skipped QA event must not enter the ordinary readiness cancellation group.
 assert.doesNotMatch(gate,/^(?:concurrency:| {2}group:\s*locked-release-readiness)/m);
 assert.match(gate,/^  readiness:\n    needs: mac-prehost-admission\n    if: needs\.mac-prehost-admission\.result == 'success' && needs\.mac-prehost-admission\.outputs\.admission-digest != '' && [^\n]+\n    concurrency:\n      group: locked-release-readiness\n      cancel-in-progress: true$/m);
 assert.ok(gate.includes("github.event_name == 'workflow_dispatch' && github.actor == 'hakaru4i-afk'"));
 assert.ok(gate.includes('node scripts/release/locked-release.mjs readiness'));
 assert.ok(gate.includes('exit "$status"'));
});
