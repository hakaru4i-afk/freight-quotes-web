import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
export const matrixActors = ['owner','carrierA','carrierB','ved','logistic','supplier','supplierB','designer','content','purchasing','certification'];
// Only the cabinet locale/accessibility matrix may share the runner concurrently.
// Each actor has its own browser context; mutating scenarios stay sequential.
export function cabinetParallelism(env){
  if(env.QA_BROWSER_MATRIX!=='true'||env.QA_BROWSER_PUBLISHED!=='true'||env.QA_BROWSER_MATRIX_RETRY==='true')return 1;
  const safe=new Set(['QA_BROWSER_MATRIX','QA_BROWSER_PUBLISHED','QA_BROWSER_BACKEND_PROOF_FILE','QA_BROWSER_EVIDENCE_DIR','QA_BROWSER_ACTORS']);
  if(env.QA_BROWSER_ACTORS||Object.entries(env).some(([key,value])=>value&&((key.startsWith('QA_BROWSER_')&&!safe.has(key))||key.startsWith('QA_NOV14_')||key.startsWith('QA_MAP')||key==='QA_OWNER_REGISTERS'||key==='QA_EXPECT_TASK_FEED')))return 1;
  return 2;
}
export async function runCabinetActors(actors,limit,run){
  assert.ok(Number.isInteger(limit)&&limit>=1&&limit<=2);
  assert.equal(new Set(actors).size,actors.length,'DUPLICATE_ACTOR');
  if(limit===1){for(const actor of actors)await run(actor);return;}
  let next=0,stopped=false;
  async function worker(){
    while(!stopped&&next<actors.length){
      const actor=actors[next++];
      try{await run(actor);}catch(error){stopped=true;throw error;}
    }
  }
  const results=await Promise.allSettled(Array.from({length:Math.min(limit,actors.length)},worker));
  const failures=results.filter(r=>r.status==='rejected');
  if(failures.length)throw new AggregateError(failures.map(r=>r.reason),'CABINET_ACTOR_EXECUTION_FAILED');
}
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
function run(){
  assert.equal(process.env.QA_BROWSER_MATRIX,'true');
  assert.equal(process.env.QA_BROWSER_PUBLISHED,'true');
  assert.ok(!process.env.QA_BROWSER_ACTORS && !process.env.QA_BROWSER_MATRIX_RETRY);
  const launch=env=>spawnSync(process.execPath,['tests/task12-isolated-browser.e2e.mjs'],{env,stdio:'inherit'});
  const initial=launch(process.env);
  if(initial.status===0)return;
  assert.equal(initial.status,1,'MATRIX_INITIAL_PROCESS_DID_NOT_COMPLETE');
  const original=JSON.parse(readFileSync('reports/isolated-rc/browser-results-all-cabinet-read.json','utf8'));
  assert.equal(original.runId,process.env.GITHUB_RUN_ID);
  assert.equal(original.runAttempt,process.env.GITHUB_RUN_ATTEMPT);
  assert.equal(original.scenario,'cabinet-read');
  const failed=original.roles.filter(r=>r.status!=='PASS').map(r=>r.actor);
  const retries=matrixRetryActors(original);
  assert.ok(failed.length>0);
  assert.deepEqual(retries,failed,'MATRIX_NON_RETRYABLE_FAILURE');
  for(const actor of retries){
    console.log('QA_MATRIX_RETRY_ONE_ACTOR',actor);
    const result=launch({...process.env,QA_BROWSER_ACTORS:actor,QA_BROWSER_MATRIX_RETRY:'true'});
    assert.equal(result.status,0,'MATRIX_RETRY_FAILED:'+actor);
  }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)run();
