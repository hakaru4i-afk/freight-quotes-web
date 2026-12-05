import test from 'node:test';
import assert from 'node:assert/strict';
import {matrixActors,matrixRetryActors} from '../scripts/release/retry-cabinet-matrix.mjs';
const report=()=>({roles:matrixActors.map(actor=>({actor,status:'PASS',cabinetMatrixFailures:[]})),calls:[]});
const timeout={lang:'en',screen:'process',error:'locator.waitFor: Timeout 30000ms exceeded.'};
test('retry only the failed Owner cabinet after a transient locator timeout',()=>{
 const r=report();Object.assign(r.roles[0],{status:'FAIL',cabinetMatrixFailures:[timeout]});
 assert.deepEqual(matrixRetryActors(r),['owner']);
});
test('never retry away accessibility, browser runtime, or API transport failure',()=>{
 for(const extra of [{cabinetMatrixFailures:[{violations:[{id:'contrast'}]}]},{pageErrors:['render failed']},{runtimeErrors:['Error: render']},{consoleErrors:['Error: render']}]){
  const r=report();Object.assign(r.roles[0],{status:'FAIL',cabinetMatrixFailures:[timeout]},extra);assert.deepEqual(matrixRetryActors(r),[]);
 }
 const r=report();Object.assign(r.roles[0],{status:'FAIL',cabinetMatrixFailures:[timeout]});r.calls.push({actor:'owner',error:'network'});assert.deepEqual(matrixRetryActors(r),[]);
});
test('reject absent or duplicate actors',()=>{const r=report();r.roles.pop();assert.throws(()=>matrixRetryActors(r),/MATRIX_ACTOR_SET_MISMATCH/);});

test('bounded concurrent cabinet execution covers every actor even after one failure',async()=>{
 const {runActors}=await import('./helpers/qa-parallel-actors.mjs');
 const seen=[];let active=0,peak=0;
 const run=async actor=>{seen.push(actor);active++;peak=Math.max(peak,active);try{await new Promise(r=>setTimeout(r,5));if(actor==='carrierA')throw Error('real actor failure');return actor;}finally{active--;}};
 await assert.rejects(runActors(matrixActors,run,{concurrency:2}),/QA_ACTOR_EXECUTION_FAILED/);
 assert.equal(peak,2);assert.equal(active,0);assert.deepEqual(seen,matrixActors);
 assert.deepEqual(await runActors(matrixActors,async a=>a,{concurrency:2}),matrixActors);
 await assert.rejects(runActors(['owner','owner'],run,{concurrency:2}),/INVALID_ACTOR_SET/);
 await assert.rejects(runActors(matrixActors,run,{concurrency:4}),/INVALID_ACTOR_CONCURRENCY/);
});

test('only complete published cabinet matrix may run concurrently',async()=>{
 const {cabinetParallelism}=await import('./helpers/qa-parallel-actors.mjs');
 const env={QA_BROWSER_MATRIX:'true',QA_BROWSER_PUBLISHED:'true'};
 assert.equal(cabinetParallelism(env,'cabinet-read',matrixActors),2);
 for(const extra of [{QA_BROWSER_CREATE:'true'},{QA_BROWSER_ALIGNMENT:'true'},{QA_BROWSER_MATRIX_RETRY:'true'},{QA_BROWSER_ACTORS:'owner'},{QA_NOV14_PHASE:'create'},{QA_MAP_ORDER:'fixture'},{QA_OWNER_REGISTERS:'true'},{QA_EXPECT_TASK_EXPANSION:'true'},{QA_BROWSER_PUBLISHED:'false'},{QA_BROWSER_UNKNOWN:'true'}])assert.equal(cabinetParallelism({...env,...extra},'cabinet-read',matrixActors),1);
 assert.equal(cabinetParallelism(env,'tracking',matrixActors),1);
 assert.equal(cabinetParallelism(env,'cabinet-read',['owner']),1);
});

test('live parallel proof rejects serial execution, missing contexts and incomplete matrix',async()=>{
 const {verifyParallelMatrix}=await import('../scripts/release/retry-cabinet-matrix.mjs');
 const make=()=>({runId:'12',runAttempt:'1',scenario:'cabinet-read',actorConcurrency:2,mocks:false,transport:'TLS_VERIFIED_REAL_HTTP',immutableSource:true,sourceTreeDirty:false,roles:matrixActors.map((actor,i)=>({actor,status:'PASS',contextOpenedMs:i*10,contextClosedMs:i*10+15,cabinetMatrixFailures:[],runtimeErrors:[],cabinetMatrix:(actor==='owner'?['help','updates','remarks','developments','cooperation','process']:['help']).flatMap(screen=>['ru','en','zh'].flatMap(lang=>[390,1366].map(width=>({screen,lang,width,scroll:width,axe:{violations:[]},screenshotSha256:'a'.repeat(64)}))))}))});
 const read=()=>{throw Error('unexpected retry');};
 assert.equal(verifyParallelMatrix(make(),read,'12','1').peakConcurrentContexts,2);
 for(const change of [r=>r.roles.forEach((v,i)=>{v.contextOpenedMs=i*20;v.contextClosedMs=i*20+15}),r=>delete r.roles[0].contextClosedMs,r=>r.roles[0].cabinetMatrix.pop(),r=>{r.roles[0].cabinetMatrix[1]={...r.roles[0].cabinetMatrix[0]}},r=>{r.roles[1].cabinetMatrix.push(r.roles[0].cabinetMatrix.pop())},r=>r.roles[0].cabinetMatrix[0].axe.violations.push({id:'contrast'}),r=>r.runAttempt='2']){
  const r=make();change(r);assert.throws(()=>verifyParallelMatrix(r,read,'12','1'));
 }
});

test('complete published cabinet smoke is parallel and mixed or partial modes cannot use it',async()=>{
 const {cabinetParallelism}=await import('./helpers/qa-parallel-actors.mjs');
 const env={QA_BROWSER_SMOKE:'true',QA_BROWSER_PUBLISHED:'true'};
 assert.equal(cabinetParallelism(env,'cabinet-smoke',matrixActors),2);
 assert.equal(cabinetParallelism(env,'cabinet-read',matrixActors),1);
 for(const extra of [{QA_BROWSER_MATRIX:'true'},{QA_BROWSER_CREATE:'true'},{QA_BROWSER_ACTORS:'owner'},{QA_FQ_R01_BROWSER:'true'},{QA_NOV14_PHASE:'create'},{QA_BROWSER_TENDER:'true'},{QA_BROWSER_PUBLISHED:'false'}])
   assert.equal(cabinetParallelism({...env,...extra},'cabinet-smoke',matrixActors),1);
 assert.equal(cabinetParallelism(env,'cabinet-smoke',matrixActors.slice(1)),1);
});

test('private denial actors use independent contexts only after the Owner fixture; no mixed or Owner mutation mode',async()=>{
 const {cabinetParallelism}=await import('./helpers/qa-parallel-actors.mjs');
 const actors=matrixActors.slice(1);
 const env={QA_BROWSER_PRIVATE_DENIALS:'true',QA_BROWSER_ALIGNMENT:'true',QA_BROWSER_PUBLISHED:'true',QA_BROWSER_ACTORS:actors.join(',')};
 assert.equal(cabinetParallelism(env,'alignment',actors),2);
 assert.equal(cabinetParallelism({...env,QA_BROWSER_ACTORS:matrixActors.join(',')},'alignment',matrixActors),1);
 for(const extra of [{QA_BROWSER_MATRIX:'true'},{QA_BROWSER_CREATE:'true'},{QA_NOV14_PHASE:'create'},{QA_BROWSER_PRIVATE_DENIALS:'false'},{QA_BROWSER_ALIGNMENT:'false'}])assert.equal(cabinetParallelism({...env,...extra},'alignment',actors),1);
 assert.equal(cabinetParallelism(env,'alignment',actors.slice(1)),1);
});

test('private denial receipt requires the exact ten roles, actual 403s and measured parallelism',async()=>{
 const {verifyPrivateDenials}=await import('./helpers/qa-parallel-actors.mjs');
 const runtime={frontendSha:'a'.repeat(40),sourceCommit:'b'.repeat(40),function:'isolated',version:42,bundle:'c'.repeat(64)};
 const identity={runId:'12',attempt:'1',runtime};
 const make=()=>({
  runId:'12',runAttempt:'1',frontendSha:runtime.frontendSha,backendSourceCommit:runtime.sourceCommit,backendFunction:runtime.function,backendVersion:runtime.version,backendBundle:runtime.bundle,
  scenario:'alignment',actorConcurrency:2,mocks:false,transport:'TLS_VERIFIED_REAL_HTTP',sourceTreeDirty:false,immutableSource:true,
  roles:matrixActors.slice(1).map((actor,i)=>({actor,status:'PASS',contextOpenedMs:i*10,contextClosedMs:i*10+15,alignment:{privateArchivesDenied:true,cooperationDenied:true,attachmentDenied:true,editorDenied:true}})),
  calls:matrixActors.slice(1).flatMap(actor=>[['GET','/api/engineering-registers?name=updates'],['GET','/api/partner-inquiries'],['GET','/api/process-models'],['POST','/api/process-models'],['GET','/api/partner-inquiries/attachments/synthetic']].map(([method,path])=>({actor,method,path,status:403})))
 });
 assert.deepEqual(verifyPrivateDenials(make(),identity),{actors:10,peakConcurrentContexts:2,releaseAuthorized:false});
 for(const change of [r=>r.roles.pop(),r=>r.roles[0].actor='owner',r=>r.calls.pop(),r=>r.calls[3].status=200,r=>r.calls[0].transportError='TimeoutError',r=>r.roles.forEach((v,i)=>{v.contextOpenedMs=i*20;v.contextClosedMs=i*20+15}),r=>r.backendSourceCommit='d'.repeat(40),r=>r.runAttempt='2']){
  const r=make();change(r);assert.throws(()=>verifyPrivateDenials(r,identity));
 }
});
