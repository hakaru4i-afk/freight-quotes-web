import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
export const matrixActors = ['owner','carrierA','carrierB','ved','logistic','supplier','supplierB','designer','content','purchasing','certification'];
// Only transient locator timeouts in the UI matrix are eligible for one retry.
// Accessibility, security, API and application failures are never retried away.
export function matrixRetryActors(report){
  assert.deepEqual(report.roles.map(role=>role.actor).sort(), [...matrixActors].sort(), 'MATRIX_ACTOR_SET_MISMATCH');
  return report.roles.filter(role=>role.status==='FAIL' &&
    Array.isArray(role.cabinetMatrixFailures) && role.cabinetMatrixFailures.length>0 &&
    role.cabinetMatrixFailures.every(f=>!f.violations && /^locator\.waitFor: Timeout \d+ms exceeded\./.test(f.error||'')) &&
    !role.pageErrors?.length && !role.runtimeErrors?.length &&
    !(role.consoleErrors||[]).some(value=>/^(?:[A-Za-z]+Error:|Error:)|Minified React error|The above error occurred/.test(value)) &&
    !(report.calls||[]).some(call=>call.actor===role.actor&&call.error)
  ).map(role=>role.actor);
}
// Verify measured overlap of live browser contexts, not
// merely the configured concurrency. Every failed actor must have a valid
// transient-only recovery from the same run and attempt.
export function verifyParallelMatrix(report,readRetry,runId,attempt,expectedConcurrency=2){
 assert.ok([1,2,4].includes(expectedConcurrency),'INVALID_MATRIX_EXPECTED_CONCURRENCY');
 assert.equal(report.runId,runId);assert.equal(report.runAttempt,attempt);
 assert.equal(report.scenario,'cabinet-read');assert.equal(report.actorConcurrency,expectedConcurrency);
 assert.equal(report.mocks,false);assert.equal(report.transport,'TLS_VERIFIED_REAL_HTTP');
 assert.equal(report.immutableSource,true);assert.equal(report.sourceTreeDirty,false);
 const retries=matrixRetryActors(report);
 const failed=report.roles.filter(r=>r.status!=='PASS').map(r=>r.actor);
 assert.deepEqual(retries,failed,'PARALLEL_MATRIX_NON_RETRYABLE_FAILURE');
 const events=[];
 for(const role of report.roles){
  const start=role.contextOpenedMs,end=role.contextClosedMs;
  assert.ok(Number.isFinite(start)&&Number.isFinite(end)&&start>=0&&end>start,'MISSING_REAL_CONTEXT_TIMING');
  events.push([start,1],[end,-1]);
 }
 events.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
 let active=0,peak=0;for(const [,delta] of events){active+=delta;assert.ok(active>=0);peak=Math.max(peak,active);}
 assert.equal(active,0);assert.equal(peak,expectedConcurrency,'PARALLEL_CONTEXT_OVERLAP_NOT_PROVEN');
 let cells=0;
 for(const role of report.roles){
  let final=role;
  if(role.status!=='PASS'){
   const retry=readRetry(role.actor);assert.equal(retry.runId,runId);assert.equal(retry.runAttempt,attempt);
   assert.equal(retry.scenario,'matrix-retry');assert.equal(retry.actorConcurrency,1);
   for(const key of ['frontendSha','backendSourceCommit','backendBundle','backendVersion','backendFunction','sourceSite','transport','immutableSource','sourceTreeDirty','mocks'])assert.deepEqual(retry[key],report[key]);
   assert.deepEqual(retry.roles.map(r=>r.actor),[role.actor]);
   assert.ok(Date.parse(retry.startedAt)>=Date.parse(report.completedAt));
   final=retry.roles[0];
  }
  assert.equal(final.status,'PASS');assert.deepEqual(final.cabinetMatrixFailures,[]);assert.deepEqual(final.runtimeErrors,[]);
  const screens=role.actor==='owner'?['help','updates','remarks','developments','cooperation','process']:['help'];
  const expected=screens.flatMap(screen=>['ru','en','zh'].flatMap(lang=>[390,1366].map(width=>screen+':'+lang+':'+width))).sort();
  const actual=final.cabinetMatrix.map(cell=>cell.screen+':'+cell.lang+':'+cell.width).sort();
  assert.deepEqual(actual,expected,'PARALLEL_MATRIX_CELL_COVERAGE:'+role.actor);
  for(const cell of final.cabinetMatrix){
   assert.ok([390,1366].includes(cell.width)&&cell.scroll<=cell.width+4);
   assert.deepEqual(cell.axe.violations,[]);assert.match(cell.screenshotSha256,/^[a-f0-9]{64}$/);cells++;
  }
 }
 assert.equal(cells,96);
 return {scope:'CABINET_ONLY',releaseApproval:false,runId,attempt,actors:report.roles.length,cells,peakConcurrentContexts:peak,retriedActors:retries};
}
function run(){
  assert.equal(process.env.QA_BROWSER_MATRIX,'true');
  assert.equal(process.env.QA_BROWSER_PUBLISHED,'true');
  assert.ok(!process.env.QA_BROWSER_ACTORS && !process.env.QA_BROWSER_MATRIX_RETRY);
  const launch=env=>spawnSync(process.execPath,['tests/task12-isolated-browser.e2e.mjs'],{env,stdio:'inherit'});
  const initial=launch(process.env);
  assert.ok([0,1].includes(initial.status),'MATRIX_INITIAL_PROCESS_DID_NOT_COMPLETE');
  const root='reports/isolated-rc/browser-results-';
  const read=path=>JSON.parse(readFileSync(path,'utf8'));
  const original=read(root+'all-cabinet-read.json');
  assert.equal(original.runId,process.env.GITHUB_RUN_ID);
  assert.equal(original.runAttempt,process.env.GITHUB_RUN_ATTEMPT);
  assert.equal(original.scenario,'cabinet-read');
  const failed=original.roles.filter(r=>r.status!=='PASS').map(r=>r.actor);
  const retries=matrixRetryActors(original);
  assert.equal(initial.status,failed.length?1:0,'MATRIX_EXIT_RECEIPT_MISMATCH');
  assert.deepEqual(retries,failed,'MATRIX_NON_RETRYABLE_FAILURE');
  for(const actor of retries){
    console.log('QA_MATRIX_RETRY_ONE_ACTOR',actor);
    const result=launch({...process.env,QA_BROWSER_ACTORS:actor,QA_BROWSER_MATRIX_RETRY:'true'});
    assert.equal(result.status,0,'MATRIX_RETRY_FAILED:'+actor);
  }
  // Protected full, selected retry and cabinet-only runs must all establish
  // measured overlap and exact matrix coverage before reporting group success.
  const proof=verifyParallelMatrix(original,actor=>read(root+actor+'-matrix-retry.json'),process.env.GITHUB_RUN_ID,process.env.GITHUB_RUN_ATTEMPT);
  console.log('QA_PARALLEL_CABINET_LIVE_PASS',JSON.stringify(proof));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 if(process.argv.includes('--verify-parallel')){
  const read=path=>JSON.parse(readFileSync(path,'utf8'));
  const root='reports/isolated-rc/browser-results-';
  console.log('QA_PARALLEL_CABINET_LIVE_PASS',JSON.stringify(verifyParallelMatrix(read(root+'all-cabinet-read.json'),actor=>read(root+actor+'-matrix-retry.json'),process.env.GITHUB_RUN_ID,process.env.GITHUB_RUN_ATTEMPT)));
 }else run();
}
