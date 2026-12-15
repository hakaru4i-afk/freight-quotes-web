import test from 'node:test';
import assert from 'node:assert/strict';
import {planChecks,reportChecks,executeChecks} from '../scripts/release/qa-dependency-planner.mjs';
import {qaGroupDependencies,planLiveQaGroups} from '../scripts/release/qa-impact-plan.mjs';
const c=(id,needs=[],resources=[])=>({id,needs,resources});
const checks=[c('BACKEND'),c('FRONTEND'),c('CREATE'),c('CSV',['CREATE'],['fixture']),c('XLSX',['CREATE'],['fixture']),c('SELECT',['CSV','XLSX']),c('TRACK',['SELECT'])];
test('independent groups run together, dependency and resource conflicts do not',()=>{
  assert.deepEqual(planChecks(checks).waves,[['BACKEND','FRONTEND','CREATE'],['CSV'],['XLSX'],['SELECT'],['TRACK']]);
});
test('parallelism is bounded',()=>{
  assert.deepEqual(planChecks([c('A'),c('B'),c('C')],{maxParallel:2}).waves,[['A','B'],['C']]);
});
test('retry preserves independent validated successes but invalidates dependent evidence',()=>{
  assert.deepEqual(planChecks(checks,{reusableSuccesses:['BACKEND','FRONTEND','CREATE','XLSX','SELECT','TRACK']}),{reused:['BACKEND','FRONTEND','CREATE','XLSX'],waves:[['CSV'],['SELECT'],['TRACK']]});
});
test('unknown, duplicate, self and cyclic dependencies fail closed',()=>{
  for (const invalid of [[c('A',['B'])],[c('A'),c('A')],[c('A',['A'])],[c('A',['B']),c('B',['A'])],[]]) assert.throws(()=>planChecks(invalid),/QA_/);
  assert.throws(()=>planChecks([{id:'A',needs:[]}]),/QA_/);
  assert.throws(()=>planChecks([c('A')],{reusableSuccesses:['B']}),/QA_/);
  assert.throws(()=>planChecks([c('A')],{maxParallel:0}),/QA_/);
});
test('failed prerequisites block even incorrectly reported successful dependents',()=>{
  const report=reportChecks(checks,{BACKEND:'success',FRONTEND:'success',CREATE:'failure',CSV:'success',XLSX:'skipped'});
  assert.equal(report.complete,false);
  assert.deepEqual(report.counts,{success:2,failure:1,skipped:0,cancelled:0,blocked:4,missing:0,invalidated:0,running:0,pending:0});
  assert.equal(report.results.TRACK,'blocked');
});
test('missing, skipped, cancelled and unknown results cannot pass',()=>{
  const independent=[c('A'),c('B'),c('C'),c('D')];
  const report=reportChecks(independent,{A:'success',B:'skipped',C:'cancelled'});
  assert.deepEqual(report.counts,{success:1,failure:0,skipped:1,cancelled:1,blocked:0,missing:1,invalidated:0,running:0,pending:0});
  assert.equal(report.complete,false);
  assert.throws(()=>reportChecks(independent,{A:'pass'}),/QA_/);
  assert.throws(()=>reportChecks(independent,{UNKNOWN:'success'}),/QA_/);
  assert.equal(reportChecks(independent,{A:'success',B:'success',C:'success',D:'success'}).complete,true);
});

test('invalidated evidence and active prerequisites are not accepted',()=>{
  const graph=[c('A'),c('B',['A']),c('C')];
  let report=reportChecks(graph,{A:'invalidated',B:'success',C:'running'});
  assert.equal(report.complete,false);
  assert.equal(report.results.B,'blocked');
  assert.equal(report.counts.invalidated,1);
  assert.equal(report.counts.running,1);
  report=reportChecks(graph,{A:'running',B:'success',C:'pending'});
  assert.equal(report.results.B,'pending');
  assert.equal(report.counts.pending,2);
  assert.equal(report.complete,false);
});

test('live QA plan uses all 24 existing groups and holds shared state serially until isolation is proven',()=>{
 const p=planLiveQaGroups();
 assert.equal(p.total,24);
 assert.equal(p.schedule.waves.length,24);
 assert.deepEqual(p.schedule.waves.flat().sort(),Object.keys(qaGroupDependencies).sort());
 assert.equal(p.executionAuthorized,false);
 assert.equal(p.releaseAuthorized,false);
 const resources=Object.fromEntries(Object.keys(qaGroupDependencies).map(id=>[id,['proposed:'+id]]));
 const proposed=planLiveQaGroups({resourcesByGroup:resources,maxParallel:3});
 assert.ok(proposed.schedule.waves.some(w=>w.length>1));
 assert.ok(proposed.schedule.waves.every(w=>w.length<=3));
 const waveOf=Object.fromEntries(proposed.schedule.waves.flatMap((w,i)=>w.map(id=>[id,i])));
 for(const [id,deps] of Object.entries(qaGroupDependencies))for(const dep of deps)assert.ok(waveOf[id]>waveOf[dep]);
 assert.equal(proposed.executionAuthorized,false);
 assert.equal(proposed.releaseAuthorized,false);
 delete resources.CABINET_MATRIX;
 assert.throws(()=>planLiveQaGroups({resourcesByGroup:resources}),/QA_GROUP_RESOURCE_COVERAGE_MISMATCH/);
});

test('executor advances ready dependents before unrelated slow jobs finish',async()=>{
 const graph=[c('A'),c('B'),c('C',['A']),c('D',['B'])];
 const started=[];let finishB;
 const holdB=new Promise(resolve=>{finishB=resolve;});
 const result=await executeChecks(graph,async ({id})=>{
  started.push(id);
  if(id==='B')await holdB;
  if(id==='C')finishB();
  return 'success';
 },{maxParallel:2});
 assert.deepEqual(started,['A','B','C','D']);
 assert.equal(result.complete,true);
 assert.equal(result.releaseAuthorized,false);
});
test('executor isolates conflicting resources, permits unrelated work and blocks dependents after failure',async()=>{
 const graph=[c('A',[],['shared']),c('B',[],['shared']),c('C',[],['other']),c('D',['A']),c('E',['D'])];
 const active=new Set();let overlapped=false;
 const report=await executeChecks(graph,async ({id,resources})=>{
  for(const key of resources){assert.ok(!active.has(key),'resource collision');active.add(key);}
  if(active.size>1)overlapped=true;
  await new Promise(resolve=>setImmediate(resolve));
  for(const key of resources)active.delete(key);
  return id==='A'?'failure':'success';
 },{maxParallel:3});
 assert.equal(overlapped,true);
 assert.deepEqual(report.results,{A:'failure',B:'success',C:'success',D:'blocked',E:'blocked'});
 assert.equal(report.complete,false);
 assert.equal(report.timings.D,undefined);
 assert.equal(report.releaseAuthorized,false);
});
test('executor refuses malformed result and rejected execution, never treats them as success',async()=>{
 const result=await executeChecks([c('A'),c('B'),c('C',['A'])],async({id})=>{
  if(id==='B')throw Error('test failure');
  return undefined;
 });
 assert.deepEqual(result.results,{A:'failure',B:'failure',C:'blocked'});
 assert.equal(result.complete,false);
});

import {executeReadOnlyGroups,verifyReadOnlyReceipt,groups as readOnlyGroups} from '../scripts/release/qa-read-only-groups.mjs';
test('two actual read-only group entrypoints schedule independently and keep one failed group separate',async()=>{
 const started=[];let release;
 const first=new Promise(resolve=>{release=resolve;});
 const result=await executeReadOnlyGroups(async ({id})=>{
  started.push(id);
  if(id==='CABINET_READ'){await first;return 'failure';}
  await new Promise(resolve=>setTimeout(resolve,10));release();return 'success';
 });
 assert.deepEqual(started,Object.keys(readOnlyGroups));
 assert.deepEqual(result.results,{CABINET_READ:'failure',PREVIOUS_UI_COMPATIBILITY:'success'});
 assert.equal(result.complete,false);assert.equal(result.releaseAuthorized,false);
});
test('read-only grouped receipt must match exact candidate runtime and complete role list',()=>{
 const runtime={frontendSha:'a'.repeat(40),function:'qa-function',version:7,bundle:'b'.repeat(64),sourceCommit:'c'.repeat(40)};
 const identity={runId:'12',attempt:'1',runtime};
 const smoke={runId:'12',runAttempt:'1',frontendSha:runtime.frontendSha,actorConcurrency:1,scenario:'cabinet-smoke',mocks:false,transport:'TLS_VERIFIED_REAL_HTTP',sourceTreeDirty:false,reviewedGroup:'CABINET_READ',calls:[{method:'GET',status:200}],backendFunction:runtime.function,backendVersion:runtime.version,backendBundle:runtime.bundle,backendSourceCommit:runtime.sourceCommit,roles:readOnlyGroups.CABINET_READ.actors.map(actor=>({actor,status:'PASS',contextOpenedMs:1,contextClosedMs:2}))};
 assert.equal(verifyReadOnlyReceipt('CABINET_READ',smoke,identity),true);
 for(const bad of [{...smoke,runAttempt:'2'},{...smoke,backendBundle:'x'},{...smoke,roles:smoke.roles.slice(1)},{...smoke,actorConcurrency:2}])assert.throws(()=>verifyReadOnlyReceipt('CABINET_READ',bad,identity));
 const previous={runId:'12',runAttempt:'1',frontendSha:runtime.frontendSha,actorConcurrency:1,runtime,result:'PASS',productionApiAccessed:false,productionWrites:false,roles:readOnlyGroups.PREVIOUS_UI_COMPATIBILITY.actors.map(actor=>({actor,status:'PASS',readOnly:true})),calls:[{method:'GET'}]};
 assert.equal(verifyReadOnlyReceipt('PREVIOUS_UI_COMPATIBILITY',previous,identity),true);
 for(const bad of [{...previous,productionWrites:true},{...previous,calls:[{method:'POST'}]},{...previous,runtime:{...runtime,version:8}}])assert.throws(()=>verifyReadOnlyReceipt('PREVIOUS_UI_COMPATIBILITY',bad,identity));
});

import {reviewedGroupOperation,businessReadScope} from './helpers/qa-reviewed-browser-scope.mjs';
import {businessGroups,verifyBusinessReadReceipt} from '../scripts/release/qa-read-only-groups.mjs';
test('concurrent business readers have separate exact fixtures and no unreviewed mutations',async()=>{
 const runtime={frontendSha:'a'.repeat(40),sourceCommit:'b'.repeat(40),function:'qa-function',version:7,bundle:'c'.repeat(64)};
 const runId='12',runAttempt='1',identity={runId,runAttempt,runtime};
 const modeOrders=['AIR','MULTI','SEA'].map(tag=>'QA-CI-12-'+tag+'-ABCDEF12'),tenderOrder='QA-CI-12-TENDER-ABCDEF12';
 const scope={modeOrders,tenderOrder};
 const data={result:'PASS',...identity,environment:'isolated-qa',productionDataUsed:false,checks:[
  {id:'sea_air_multimodal_shipments_retain_actual_tracking_without_guessed_coordinates',status:'PASS',evidence:{shipments:modeOrders.map((order,i)=>({order,tag:['AIR','MULTI','SEA'][i]}))}},
  {id:'competitive_tender_step_final_protocol_and_role_guard',status:'PASS',evidence:{order:tenderOrder}}
 ]};
 assert.deepEqual(businessReadScope(data,identity),scope);
 assert.throws(()=>businessReadScope({...data,result:'FAIL'},identity));
 for(const group of ['CABINET_READ','MODE_MATRIX','TENDER_PDF']){
  assert.equal(reviewedGroupOperation(group,{method:'GET',path:'/api/task2'}),'read');
  assert.equal(reviewedGroupOperation(group,{method:'POST',path:'/api/site-events'}),'suppress');
  assert.equal(reviewedGroupOperation(group,{method:'POST',path:'/api/requests',body:{}}),'deny');
  assert.equal(reviewedGroupOperation(group,{method:'POST',path:'/api/task2',body:{action:'geocode_route',order:tenderOrder},modeOrders}),group==='TENDER_PDF'?'suppress':'deny');
 }
 assert.equal(reviewedGroupOperation('MODE_MATRIX',{method:'POST',path:'/api/task2',body:{action:'geocode_route',order:modeOrders[0]},modeOrders}),'scoped-geocode');
 assert.equal(reviewedGroupOperation('TENDER_PDF',{method:'POST',path:'/api/task2',body:{action:'geocode_route',order:modeOrders[0]},modeOrders}),'suppress');
 assert.equal(reviewedGroupOperation('MODE_MATRIX',{method:'POST',path:'/api/route-distance',body:{action:'geocode_points',addresses:['a']}}),'cache');
 assert.equal(reviewedGroupOperation('TENDER_PDF',{method:'POST',path:'/api/route-distance',body:{action:'geocode_points',addresses:['a']}}),'suppress');
 const report={runId,runAttempt,frontendSha:runtime.frontendSha,backendSourceCommit:runtime.sourceCommit,backendFunction:runtime.function,backendVersion:runtime.version,backendBundle:runtime.bundle,transport:'TLS_VERIFIED_REAL_HTTP',mocks:false,sourceTreeDirty:false,immutableSource:true,actorConcurrency:1,calls:[{method:'GET',status:200}]};
 const mode={...report,reviewedGroup:'MODE_MATRIX',reviewedFixtureOrders:modeOrders,scenario:'mode-matrix',roles:[{actor:'carrierA',status:'PASS',modeMatrix:modeOrders.map(order=>({order,reloadPreserved:true,noGuessedCoordinates:true,screenshots:[1,2,3,4]}))}]};
 const tender={...report,reviewedGroup:'TENDER_PDF',reviewedFixtureOrders:[tenderOrder],scenario:'cabinet-read',roles:[{actor:'owner',status:'PASS',tenderPdf:{status:'PASS',order:tenderOrder,serverValuesVerifiedInPdf:true}}]};
 for(const [id,receipt] of [['MODE_MATRIX',mode],['TENDER_PDF',tender]]){
  assert.equal(verifyBusinessReadReceipt(id,receipt,{runId,attempt:runAttempt,runtime,scope}),true);
  assert.throws(()=>verifyBusinessReadReceipt(id,{...receipt,calls:[...receipt.calls,{method:'POST',path:'/api/requests'}]},{runId,attempt:runAttempt,runtime,scope}));
 }
 const outcome=await executeReadOnlyGroups(async ({id})=>{await new Promise(r=>setTimeout(r,20));return id==='TENDER_PDF'?'failure':'success';},businessGroups);
 assert.deepEqual(outcome.results,{MODE_MATRIX:'success',TENDER_PDF:'failure'});
});
