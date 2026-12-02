import test from 'node:test';
import assert from 'node:assert/strict';
import {matrixActors,matrixRetryActors,cabinetParallelism,runCabinetActors} from '../scripts/release/retry-cabinet-matrix.mjs';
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

test('parallelism only for complete published cabinet matrix, not mutations or retries',()=>{
 const env={QA_BROWSER_MATRIX:'true',QA_BROWSER_PUBLISHED:'true'};
 assert.equal(cabinetParallelism(env),2);
 for(const extra of [{QA_BROWSER_CREATE:'true'},{QA_BROWSER_ALIGNMENT:'true'},{QA_BROWSER_MATRIX_RETRY:'true'},{QA_BROWSER_ACTORS:'owner'},{QA_NOV14_PHASE:'create'},{QA_MAP_ORDER:'fixture'},{QA_OWNER_REGISTERS:'true'},{QA_BROWSER_PUBLISHED:'false'}])assert.equal(cabinetParallelism({...env,...extra}),1);
 assert.equal(cabinetParallelism({}),1);
});
test('bounded actors overlap, each runs once and all drain',async()=>{
 let active=0,peak=0;const seen=[];
 await runCabinetActors(matrixActors,2,async actor=>{
  active++;peak=Math.max(peak,active);seen.push(actor);
  await new Promise(resolve=>setImmediate(resolve));active--;
 });
 assert.equal(peak,2);assert.equal(active,0);assert.deepEqual(seen,matrixActors);
});
test('fatal worker failure stops scheduling and waits for active context',async()=>{
 let completed=false;const seen=[];
 await assert.rejects(runCabinetActors(['a','b','c'],2,async actor=>{
  seen.push(actor);
  if(actor==='a')throw Error('fatal');
  await new Promise(resolve=>setImmediate(resolve));completed=true;
 }),/CABINET_ACTOR_EXECUTION_FAILED/);
 assert.equal(completed,true);assert.deepEqual(seen,['a','b']);
});
test('dependent scenarios remain strictly sequential',async()=>{
 const seen=[];await runCabinetActors(['a','b'],1,async a=>{seen.push(a+'-start');await new Promise(resolve=>setImmediate(resolve));seen.push(a+'-end');});
 assert.deepEqual(seen,['a-start','a-end','b-start','b-end']);
 await assert.rejects(runCabinetActors(['a','a'],2,async()=>{}),/DUPLICATE_ACTOR/);
});
