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
