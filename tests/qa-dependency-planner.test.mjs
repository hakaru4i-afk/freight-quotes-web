import test from 'node:test';
import assert from 'node:assert/strict';
import {planChecks,reportChecks} from '../scripts/release/qa-dependency-planner.mjs';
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
