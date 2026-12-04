// Two reviewed E2E groups with independent browser contexts and evidence files.
// This executor runs within the existing protected job, after authentication.
// It never issues credentials, deploys a runtime or authorizes publication.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {readFileSync,rmSync,appendFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {executeChecks} from './qa-dependency-planner.mjs';
const allActors=['owner','carrierA','carrierB','ved','logistic','supplier','supplierB','designer','content','purchasing','certification'];
export const groups=Object.freeze({
 CABINET_READ:{script:'tests/task12-isolated-browser.e2e.mjs',file:'reports/isolated-rc/browser-results-all-cabinet-smoke.json',actors:allActors,env:{QA_BROWSER_SMOKE:'true'}},
 PREVIOUS_UI_COMPATIBILITY:{script:'tests/production-previous-ui-compatibility.e2e.mjs',file:'reports/isolated-rc/previous-production-ui-compatibility.json',actors:['owner','carrierA'],env:{}}
});
export function verifyReadOnlyReceipt(id,report,{runId,attempt,runtime}){
 assert.ok(Object.hasOwn(groups,id));
 assert.equal(report.runId,runId);assert.equal(report.runAttempt,attempt);
 assert.equal(report.frontendSha,runtime.frontendSha);
 assert.equal(report.actorConcurrency,1);
 assert.deepEqual(report.roles.map(r=>r.actor),groups[id].actors);
 assert.ok(report.roles.every(r=>r.status==='PASS'));
 if(id==='CABINET_READ'){
  assert.equal(report.scenario,'cabinet-smoke');assert.equal(report.mocks,false);
  assert.equal(report.transport,'TLS_VERIFIED_REAL_HTTP');assert.equal(report.sourceTreeDirty,false);
  assert.equal(report.backendFunction,runtime.function);assert.equal(report.backendVersion,runtime.version);
  assert.equal(report.backendBundle,runtime.bundle);assert.equal(report.backendSourceCommit,runtime.sourceCommit);
  assert.ok(report.roles.every(r=>Number.isFinite(r.contextOpenedMs)&&r.contextClosedMs>r.contextOpenedMs));
 }else{
  assert.deepEqual(report.runtime,runtime);assert.equal(report.result,'PASS');
  assert.equal(report.productionApiAccessed,false);assert.equal(report.productionWrites,false);
  assert.ok(report.roles.every(r=>r.readOnly===true));
  assert.deepEqual(report.transportErrors??[],[]);
  assert.ok(report.calls.every(c=>['GET','HEAD'].includes(c.method)&&!c.blockedMutation));
 }
 return true;
}
export async function executeReadOnlyGroups(run){
 const graph=Object.keys(groups).map(id=>({id,needs:[],resources:['browser-context:'+id,'receipt:'+groups[id].file]}));
 const result=await executeChecks(graph,run,{maxParallel:2});
 const [a,b]=Object.keys(groups).map(id=>result.timings[id]);
 assert.ok(a&&b&&Math.min(a.finishedMs,b.finishedMs)>=Math.max(a.startedMs,b.startedMs),'QA_READ_ONLY_GROUP_OVERLAP_REQUIRED');
 return {...result,scope:'READ_ONLY_GROUPS',releaseAuthorized:false};
}
async function main(){
 assert.equal(process.env.GITHUB_ACTIONS,'true');
 assert.equal(process.env.GITHUB_REF,'refs/heads/main');
 assert.equal(process.env.GITHUB_WORKFLOW_REF,'hakaru4i-afk/freight-quotes-web/.github/workflows/isolated-qa-oidc-browser.yml@refs/heads/main');
 assert.ok(process.env.GITHUB_OUTPUT&&process.env.QA_BROWSER_BACKEND_PROOF_FILE&&process.env.QA_SESSIONS_FILE);
 const identity={runId:process.env.GITHUB_RUN_ID,attempt:process.env.GITHUB_RUN_ATTEMPT,runtime:JSON.parse(readFileSync(process.env.QA_BROWSER_BACKEND_PROOF_FILE,'utf8'))};
 assert.match(identity.runId,/^[1-9][0-9]*$/);assert.match(identity.attempt,/^[1-9][0-9]*$/);
 // Remove only these exact reports, never another group's evidence.
 for(const g of Object.values(groups))rmSync(g.file,{force:true});
 const result=await executeReadOnlyGroups(async ({id})=>{
  const g=groups[id];
  const exit=await new Promise(resolve=>{
   const child=spawn(process.execPath,[g.script],{env:{...process.env,...g.env,QA_READ_ONLY_GROUP_PARALLEL:'true'},stdio:'inherit'});
   child.once('error',()=>resolve(null));child.once('close',code=>resolve(code));
  });
  if(exit!==0)return 'failure';
  try{verifyReadOnlyReceipt(id,JSON.parse(readFileSync(g.file,'utf8')),identity);return 'success';}
  catch(error){console.error('QA_READ_ONLY_GROUP_RECEIPT_INVALID',id,error.code||error.name);return 'failure';}
 });
 console.log('QA_READ_ONLY_GROUPS',JSON.stringify(result));
 for(const [id,status] of Object.entries(result.results))appendFileSync(process.env.GITHUB_OUTPUT,id.toLowerCase()+'='+status+'\n');
 if(process.env.GITHUB_STEP_SUMMARY)appendFileSync(process.env.GITHUB_STEP_SUMMARY,'## Parallel real E2E groups\n'+Object.entries(result.results).map(([id,status])=>'- '+id+': '+status).join('\n')+'\n');
 // A failing child is represented by its own named gate step; an orchestration
 // failure throws above and prevents subsequent heavy tests.
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main();
