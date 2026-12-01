// Protected workflow reuses the real portal/API harness and its session file.
// No credentials, alternative application, or response fixtures are introduced.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
const evidence='reports/map50-published';
function run(actors,phase){
 const env={...process.env,QA_MAP50:'true',QA_BROWSER_PUBLISHED:'true',QA_BROWSER_EVIDENCE_DIR:evidence,QA_BROWSER_ACTORS:actors,[phase]:'true'};
 const r=spawnSync(process.execPath,['tests/task12-isolated-browser.e2e.mjs'],{env,stdio:'inherit',timeout:300000});
 if(r.error)throw r.error;if(r.status!==0)throw Error('MAP50 phase failed: '+phase+' '+actors);
}
// Prepare and read back the real source bids; selection must still succeed in the browser.
async function prepareSelectionFixture(){
 const base='https://ibclzdkxiozbzmniiygv.supabase.co/functions/v1/freight-api-qa-rc20261110';
 assert.equal(process.env.GITHUB_REPOSITORY,'hakaru4i-afk/freight-quotes-web');
 assert.equal(process.env.GITHUB_REF,'refs/heads/main');
 const proof=JSON.parse(readFileSync(process.env.QA_BROWSER_BACKEND_PROOF_FILE,'utf8'));
 assert.equal(proof.function,'freight-api-qa-rc20261110');
 const sessions=JSON.parse(readFileSync(process.env.QA_SESSIONS_FILE,'utf8'));
 const actors=JSON.parse(readFileSync('/tmp/freight-ci-qa/actors.json','utf8'));
 const {createdOrder:order,publication:{round}}=JSON.parse(readFileSync(evidence+'/browser-results-owner.json','utf8')).roles[0];
 assert.ok(order&&round);
 const logins=['carrierA','carrierB'].map(actor=>{
  assert.equal(actors[actor].login,'rc20261110-'+actor.toLowerCase());
  return actors[actor].login;
 });
 async function call(path,body){
  const url=new URL(base+path);url.searchParams.set('forceFunctionRegion','eu-central-1');
  const res=await fetch(url,{method:body?'POST':'GET',headers:{Origin:'https://hakaru4i-afk.github.io',Authorization:'Bearer '+sessions.owner,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined,redirect:'error',signal:AbortSignal.timeout(60000)});
  const data=await res.json();assert.equal(res.status,200,'MAP50 fixture '+path+': '+String(data.error||''));return data;
 }
 const source=await call('/api/requests?order='+encodeURIComponent(order));
 assert.equal(source.request.round_id,round);
 assert.equal(source.request.lifecycle_state,'active');
 const load=async()=> (await call('/api/data')).bids.filter(b=>b.round_id===round&&b.order_code===order);
 const bids=await load();
 assert.equal(bids.length,2,'MAP50_REQUIRES_TWO_REAL_SOURCE_BIDS');
 assert.deepEqual(bids.map(b=>b.submitted_email).sort(),logins.sort());
 for(const b of bids){
  assert.ok(['pending','accepted'].includes(b.decision),'MAP50_SOURCE_BID_NOT_REVIEWABLE');
  if(b.decision==='pending')await call('/api/review',{id:b.id,decision:'accepted'});
 }
 const accepted=await load();
 assert.equal(accepted.length,2);
 assert.deepEqual(accepted.map(b=>b.id).sort(),bids.map(b=>b.id).sort());
 assert.ok(accepted.every(b=>b.decision==='accepted'),'MAP50_SOURCE_BIDS_NOT_ACCEPTED');
 // The shared browser selection phase separately waits for real intake closure
 // and verifies preliminary selection, final confirmation and winner readback.
}
run('owner','QA_BROWSER_CREATE');run('carrierA,carrierB','QA_BROWSER_BID');await prepareSelectionFixture();run('owner','QA_BROWSER_SELECT');
const winner=JSON.parse(readFileSync(evidence+'/browser-results-owner.json')).roles[0].selection.winnerActor;
if(!['carrierA','carrierB'].includes(winner))throw Error('Invalid selected carrier');
run(winner,'QA_BROWSER_ACCEPT');run('owner','QA_MAP_GEOCODES');run(winner,'QA_MAP_GEOCODES');run('ved','QA_MAP_GEOCODES');
const edits=spawnSync(process.execPath,['tests/map50-real-edits.e2e.mjs'],{env:{...process.env,QA_BROWSER_EVIDENCE_DIR:evidence},stdio:'inherit',timeout:300000});if(edits.error)throw edits.error;if(edits.status!==0)throw Error('MAP50 actual edit/readback failed');
console.log('MAP50_PUBLISHED_CHAIN_PASS');
