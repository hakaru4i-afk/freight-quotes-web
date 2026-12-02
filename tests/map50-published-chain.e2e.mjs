import {protectedQaEvent} from './helpers/protected-qa-event.mjs';
// Protected workflow reuses the real portal/API harness and its session file.
// No credentials, alternative application, or response fixtures are introduced.
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const evidence='reports/map50-published';
function run(actors,phase){
 const env={...process.env,QA_MAP50:'true',QA_BROWSER_PUBLISHED:'true',QA_BROWSER_EVIDENCE_DIR:evidence,QA_BROWSER_ACTORS:actors,[phase]:'true'};
 const r=spawnSync(process.execPath,['tests/task12-isolated-browser.e2e.mjs'],{env,stdio:'inherit',timeout:300000});
 if(r.error)throw r.error;if(r.status!==0)throw Error('MAP50 phase failed: '+phase+' '+actors);
}
async function prepareSelection(){
 assert.equal(process.env.GITHUB_ACTIONS,'true');
 assert.ok(protectedQaEvent(process.env),'PROTECTED_QA_WORKFLOW_REQUIRED');
 assert.equal(process.env.GITHUB_WORKFLOW_REF,'hakaru4i-afk/freight-quotes-web/.github/workflows/isolated-qa-oidc-browser.yml@refs/heads/main');
 const proof=JSON.parse(readFileSync(process.env.QA_BROWSER_BACKEND_PROOF_FILE,'utf8'));
 assert.equal(proof.function,'freight-api-qa-rc20261110');
 const source=JSON.parse(readFileSync(evidence+'/browser-results-owner.json','utf8'));
 assert.deepEqual([source.runId,source.runAttempt,source.frontendSha,source.backendSourceCommit],[process.env.GITHUB_RUN_ID,process.env.GITHUB_RUN_ATTEMPT,proof.frontendSha,proof.sourceCommit]);
 const owner=source.roles[0],order=owner.createdOrder,round=owner.publication.round;
 assert.match(order,/^QA-UI-\d+$/);assert.match(round,/^[a-f0-9-]{36}$/);
 const session=JSON.parse(readFileSync(process.env.QA_SESSIONS_FILE,'utf8')).owner;
 async function call(path,body){
  const url=new URL('https://ibclzdkxiozbzmniiygv.supabase.co/functions/v1/freight-api-qa-rc20261110'+path);
  url.searchParams.set('forceFunctionRegion','eu-central-1');
  const response=await fetch(url,{method:body?'POST':'GET',headers:{Origin:'https://hakaru4i-afk.github.io',Authorization:'Bearer '+session,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,redirect:'error',signal:AbortSignal.timeout(60000)});
  assert.equal(response.status,200,'MAP50 fixture '+path.split('?')[0]);
  return response.json();
 }
 const current=await call('/api/requests?order='+encodeURIComponent(order));
 assert.equal(current.request.round_id,round);assert.equal(current.request.lifecycle_state,'active');
 for(const login of ['rc20261110-carriera','rc20261110-carrierb']){
  const {policy}=await call('/api/service-level?login='+encodeURIComponent(login));
  assert.equal(policy.tenderEligible,true,'MAP50 carrier must be eligible: '+login);
 }
 const readBids=async()=> (await call('/api/data')).bids.filter(b=>b.round_id===round&&b.order_code===order);
 const bids=await readBids();
 assert.equal(bids.length,2,'MAP50 requires two actual bids');
 assert.deepEqual(bids.map(b=>b.submitted_email).sort(),['rc20261110-carriera','rc20261110-carrierb']);
 for(const bid of bids){
  assert.equal(Number(bid.late),0,'MAP50 requires timely bids');
  assert.ok(['accepted','pending'].includes(bid.decision),'Unexpected source decision');
  if(bid.decision==='pending')await call('/api/review',{id:bid.id,decision:'accepted'});
 }
 assert.ok((await readBids()).every(b=>b.decision==='accepted'),'MAP50 source bids must actually be admitted');
 console.log('MAP50_SELECTION_FIXTURE_READY');
}
run('owner','QA_BROWSER_CREATE');run('carrierA,carrierB','QA_BROWSER_BID');await prepareSelection();run('owner','QA_BROWSER_SELECT');
const winner=JSON.parse(readFileSync(evidence+'/browser-results-owner.json')).roles[0].selection.winnerActor;
if(!['carrierA','carrierB'].includes(winner))throw Error('Invalid selected carrier');
run(winner,'QA_BROWSER_ACCEPT');run('owner','QA_MAP_GEOCODES');run(winner,'QA_MAP_GEOCODES');run('ved','QA_MAP_GEOCODES');
const edits=spawnSync(process.execPath,['tests/map50-real-edits.e2e.mjs'],{env:{...process.env,QA_BROWSER_EVIDENCE_DIR:evidence},stdio:'inherit',timeout:300000});if(edits.error)throw edits.error;if(edits.status!==0)throw Error('MAP50 actual edit/readback failed');
console.log('MAP50_PUBLISHED_CHAIN_PASS');
