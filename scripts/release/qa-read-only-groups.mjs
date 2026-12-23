// Two reviewed E2E groups with independent browser contexts and evidence files.
// This executor runs within the existing protected job, after authentication.
// It never issues credentials, deploys a runtime or authorizes publication.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {readFileSync,rmSync,appendFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {executeChecks} from './qa-dependency-planner.mjs';
import {businessReadScope} from '../../tests/helpers/qa-reviewed-browser-scope.mjs';
const allActors=['owner','carrierA','carrierB','ved','logistic','supplier','supplierB','designer','content','purchasing','certification'];
export const groups=Object.freeze({
 CABINET_READ:{script:'tests/task12-isolated-browser.e2e.mjs',file:'reports/isolated-rc/browser-results-all-cabinet-smoke.json',actors:allActors,env:{QA_BROWSER_SMOKE:'true'}},
 PREVIOUS_UI_COMPATIBILITY:{script:'tests/production-previous-ui-compatibility.e2e.mjs',file:'reports/isolated-rc/previous-production-ui-compatibility.json',actors:['owner','carrierA'],env:{}}
});
export const businessGroups=Object.freeze({
 MODE_MATRIX:{script:'tests/task12-isolated-browser.e2e.mjs',file:'reports/isolated-rc/browser-results-carrierA-mode-matrix.json',actors:['carrierA'],env:{QA_BROWSER_ACTORS:'carrierA',QA_BROWSER_MODE_MATRIX:'true',QA_MAP50:'true'}},
 TENDER_PDF:{script:'tests/task12-isolated-browser.e2e.mjs',file:'reports/isolated-rc/browser-results-owner-cabinet-read.json',actors:['owner'],env:{QA_BROWSER_ACTORS:'owner',QA_BROWSER_TENDER:'true'}}
});
export function verifyBusinessReadReceipt(id,report,{runId,attempt,runtime,scope}){
 assert.ok(Object.hasOwn(businessGroups,id));
 assert.equal(report.runId,runId);assert.equal(report.runAttempt,attempt);
 assert.equal(report.frontendSha,runtime.frontendSha);assert.equal(report.backendSourceCommit,runtime.sourceCommit);
 assert.equal(report.backendFunction,runtime.function);assert.equal(report.backendVersion,runtime.version);assert.equal(report.backendBundle,runtime.bundle);
 assert.equal(report.transport,'TLS_VERIFIED_REAL_HTTP');assert.equal(report.mocks,false);assert.equal(report.sourceTreeDirty,false);assert.equal(report.immutableSource,true);
 assert.equal(report.reviewedGroup,id);assert.equal(report.actorConcurrency,1);
 assert.deepEqual(report.roles.map(r=>r.actor),businessGroups[id].actors);
 assert.ok(report.roles.every(r=>r.status==='PASS'));
 assert.ok(report.calls.some(c=>c.method==='GET'&&c.status===200));
 assert.ok(report.calls.every(c=>['GET','HEAD'].includes(c.method)||id==='MODE_MATRIX'&&
  c.method==='POST'&&((c.path==='/api/route-distance'&&c.reviewedOperation==='cache')||(c.path==='/api/task2'&&c.reviewedOperation==='scoped-geocode'))));
 if(id==='MODE_MATRIX'){
  assert.deepEqual(report.reviewedFixtureOrders,scope.modeOrders);
  assert.equal(report.scenario,'mode-matrix');
  const rows=report.roles[0].modeMatrix;
  assert.deepEqual(rows.map(x=>x.order).sort(),[...scope.modeOrders].sort());
  assert.ok(rows.every(x=>x.reloadPreserved&&x.noGuessedCoordinates&&x.screenshots.length===4));
 }else{
  assert.deepEqual(report.reviewedFixtureOrders,[scope.tenderOrder]);assert.equal(report.scenario,'cabinet-read');
  assert.equal(report.roles[0].tenderPdf?.status,'PASS');assert.equal(report.roles[0].tenderPdf?.order,scope.tenderOrder);
  assert.equal(report.roles[0].tenderPdf?.serverValuesVerifiedInPdf,true);
 }
 return true;
}
export function verifyReadOnlyReceipt(id,report,{runId,attempt,runtime}){
 assert.ok(Object.hasOwn(groups,id));
 assert.equal(report.runId,runId);assert.equal(report.runAttempt,attempt);
 assert.equal(report.frontendSha,runtime.frontendSha);
 assert.equal(report.actorConcurrency,1);
 assert.deepEqual(report.roles.map(r=>r.actor),groups[id].actors);
 assert.ok(report.roles.every(r=>r.status==='PASS'));
 if(id==='CABINET_READ'){
  assert.equal(report.scenario,'cabinet-smoke');assert.equal(report.mocks,false);
  assert.equal(report.reviewedGroup,'CABINET_READ');
  assert.ok(report.calls.some(c=>c.method==='GET'&&c.status===200));
  assert.ok(report.calls.every(c=>['GET','HEAD'].includes(c.method)));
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
export async function executeReadOnlyGroups(run,selected=groups){
 const graph=Object.keys(selected).map(id=>({id,needs:[],resources:['browser-context:'+id,'receipt:'+selected[id].file]}));
 const result=await executeChecks(graph,run,{maxParallel:2});
 const [a,b]=Object.keys(selected).map(id=>result.timings[id]);
 assert.ok(a&&b&&Math.min(a.finishedMs,b.finishedMs)>Math.max(a.startedMs,b.startedMs),'QA_READ_ONLY_GROUP_OVERLAP_REQUIRED');
 return {...result,scope:'READ_ONLY_GROUPS',releaseAuthorized:false};
}
async function main(){
 assert.equal(process.env.GITHUB_ACTIONS,'true');
 assert.equal(process.env.GITHUB_REF,'refs/heads/main');
 assert.equal(process.env.GITHUB_WORKFLOW_REF,'hakaru4i-afk/freight-quotes-web/.github/workflows/isolated-qa-oidc-browser.yml@refs/heads/main');
 assert.ok(process.env.GITHUB_OUTPUT&&process.env.QA_BROWSER_BACKEND_PROOF_FILE&&process.env.QA_SESSIONS_FILE);
 const identity={runId:process.env.GITHUB_RUN_ID,attempt:process.env.GITHUB_RUN_ATTEMPT,runtime:JSON.parse(readFileSync(process.env.QA_BROWSER_BACKEND_PROOF_FILE,'utf8'))};
 assert.match(identity.runId,/^[1-9][0-9]*$/);assert.match(identity.attempt,/^[1-9][0-9]*$/);
 const business=process.argv[2]==='business-read';
 assert.ok(process.argv.length===2||business&&process.argv.length===3);
 const selected=business?businessGroups:groups;
 if(business)identity.scope=businessReadScope(JSON.parse(readFileSync('reports/isolated-rc/business-api-real.json','utf8')),{runId:identity.runId,runAttempt:identity.attempt,runtime:identity.runtime});
 // Remove only these exact reports, never another group's evidence.
 for(const g of Object.values(selected))rmSync(g.file,{force:true});
 const result=await executeReadOnlyGroups(async ({id})=>{
  const g=selected[id];
  const exit=await new Promise(resolve=>{
   const child=spawn('bash',['scripts/release/qa-budget.sh',process.execPath,g.script],{env:{...process.env,...g.env,QA_READ_ONLY_GROUP_PARALLEL:'true',...(id==='PREVIOUS_UI_COMPATIBILITY'?{}:{QA_REVIEWED_BROWSER_GROUP:id})},stdio:'inherit'});
   child.once('error',()=>resolve(null));child.once('close',code=>resolve(code));
  });
  if(exit!==0)return 'failure';
  try{(business?verifyBusinessReadReceipt:verifyReadOnlyReceipt)(id,JSON.parse(readFileSync(g.file,'utf8')),identity);return 'success';}
  catch(error){console.error('QA_READ_ONLY_GROUP_RECEIPT_INVALID',id,error.code||error.name);return 'failure';}
 },selected);
 console.log('QA_READ_ONLY_GROUPS',JSON.stringify(result));
 for(const [id,status] of Object.entries(result.results))appendFileSync(process.env.GITHUB_OUTPUT,id.toLowerCase()+'='+status+'\n');
 if(process.env.GITHUB_STEP_SUMMARY)appendFileSync(process.env.GITHUB_STEP_SUMMARY,'## Parallel real E2E groups\n'+Object.entries(result.results).map(([id,status])=>'- '+id+': '+status).join('\n')+'\n');
 // A failing child is represented by its own named gate step; an orchestration
 // failure throws above and prevents subsequent heavy tests.
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main();
