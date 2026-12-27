import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ACTORS,PAIR,WAVES,RESPONSE_BUDGET_MS,MAX_BODY_BYTES,EXPECTED_V96_BUNDLE,measure,authorize} from '../scripts/release/qa-hosted-read-load.mjs';
const actorNames=Object.keys(ACTORS);
const sessions=Object.fromEntries(actorNames.map((actor,i)=>[actor,(i+1).toString(16).padStart(64,'0')]));
const binding={GITHUB_ACTIONS:'true',GITHUB_REPOSITORY:'hakaru4i-afk/freight-quotes-web',GITHUB_REF:'refs/heads/main',GITHUB_REF_PROTECTED:'true',GITHUB_JOB:'real-qa',GITHUB_WORKFLOW_REF:'hakaru4i-afk/freight-quotes-web/.github/workflows/isolated-qa-oidc-browser.yml@refs/heads/main',GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_ACTOR:'hakaru4i-afk',GITHUB_ACTOR_ID:'349383214',GITHUB_TRIGGERING_ACTOR:'hakaru4i-afk',GITHUB_RUN_ATTEMPT:'1',FREIGHT_QA_BROKER_WINDOW:'',HOSTED_READ_LOAD:'true'};
const event={inputs:{diagnostic_mode:'hosted_read_load',initialize_standard_owner:'false',qa_request:'',source_run_id:'',second_run_id:'',broker_proof:''}};
const project='ibclzdkxiozbzmniiygv',fn='freight-api-qa-rc20261110',id='11111111-1111-4111-8111-111111111111';
const proof={...PAIR,sourceCommit:PAIR.backendSha,function:fn,version:96,bundle:EXPECTED_V96_BUNDLE,deployment:{id,project,function:fn,version:96,bundle:EXPECTED_V96_BUNDLE},activeRuntimePair:{...PAIR,environment:'staging',productionAuthorized:false,apiProject:project,apiFunction:fn,apiVersion:96,apiBundleSha256:EXPECTED_V96_BUNDLE,apiDeploymentId:[project,id,96].join('_')}};
function transport({fault}={}){
 let calls=0,active=0,peak=0;
 const send=async(url,init)=>{
  const u=new URL(url);assert.equal(u.origin,'https://ibclzdkxiozbzmniiygv.supabase.co');assert.equal(u.searchParams.get('forceFunctionRegion'),'eu-central-1');
  assert.equal(init.method,'GET');assert.equal(init.redirect,'error');assert.equal(init.body,undefined);
  const actor=actorNames.find(a=>init.headers.Authorization==='Bearer '+sessions[a]);assert.ok(actor);const [,role,path,key]=ACTORS[actor];
  assert.equal(u.pathname,'/functions/v1/freight-api-qa-rc20261110'+path);calls++;active++;peak=Math.max(peak,active);
  try{
   // Delegate completion to the event loop to ensure real concurrent callers in the contract test.
   await new Promise(resolve=>setImmediate(resolve));
   if(fault==='http'&&actor==='carrierA')return new Response('{}',{status:503});
   if(fault==='transport'&&actor==='carrierA')throw Error('fake private transport failure');
   if(fault==='json'&&actor==='carrierA')return new Response('invalid json');
   if(fault==='oversize_header'&&actor==='carrierA')return new Response('{}',{headers:{'content-length':String(MAX_BODY_BYTES+1)}});
   if(fault==='oversize_stream'&&actor==='carrierA')return new Response(new ReadableStream({start(controller){controller.enqueue(new Uint8Array(MAX_BODY_BYTES+1));controller.close();}}));

   const body=key==='access'?{access:{role,login:'rc20261110-'+actor.toLowerCase(),permissions:['read']}}:{role,[key]:[{id:'synthetic-record',neverExport:'private'}]};
   if(fault==='role'&&actor==='carrierA')body.role='owner';
   if(fault==='shape'&&actor==='carrierA')body.items={};
   if(fault==='scope'&&actor==='content')body.access.login='another-login';
   return new Response(JSON.stringify(body),{status:200,headers:{'x-freight-request-id':'11111111-1111-4111-8111-111111111111','x-sb-edge-region':'eu-central-1'}});
  }finally{active--;}
 };
 return {send,get calls(){return calls;},get peak(){return peak;}};
}
test('exact protected owner dispatch and v96 proof',()=>assert.doesNotThrow(()=>authorize(binding,event,PAIR,proof)));
test('refuse wrong role, branch, schedule, repeat, production runtime or mixed mode before network',()=>{
 for(const delta of [{GITHUB_ACTOR_ID:'1'},{GITHUB_REF:'refs/heads/test'},{GITHUB_REF_PROTECTED:'false'},{GITHUB_JOB:'wrong'},{GITHUB_EVENT_NAME:'schedule'},{GITHUB_RUN_ATTEMPT:'2'},{FREIGHT_QA_BROKER_WINDOW:'task25-full'}])assert.throws(()=>authorize({...binding,...delta},event,PAIR,proof));
 for(const delta of [{version:90},{version:93},{version:94},{version:95},{function:'freight-api'},{sourceCommit:'b'.repeat(40)},{bundle:'b'.repeat(64)},{activeRuntimePair:{...proof.activeRuntimePair,productionAuthorized:true}}])assert.throws(()=>authorize(binding,event,PAIR,{...proof,...delta}));
 assert.throws(()=>authorize(binding,{inputs:{...event.inputs,initialize_standard_owner:true}},PAIR,proof));
 assert.throws(()=>authorize(binding,{inputs:{...event.inputs,source_run_id:'52065995292'}},PAIR,proof));
 assert.throws(()=>authorize(binding,event,{...PAIR,frontendSha:'b'.repeat(40)},proof));
 assert.throws(()=>authorize(binding,event,{...PAIR,backendSha:'c08863d3931ace470beb32c54726eb43e51c0aae'},proof));
});
test('bounded 10 waves, 11 concurrent actors, GET-only, metrics not bodies/tokens',async()=>{
 const t=transport();const result=await measure(sessions,{fetchImpl:t.send,pause:async()=>{}});
 assert.equal(t.calls,WAVES*11);assert.equal(t.peak,11);assert.equal(result.attemptedRequests,110);
 assert.equal(result.successfulRequests,110);assert.equal(result.peakClientInFlight,11);
 assert.equal(result.status,'PASS_BOUNDED_HOSTED_READ_LOAD');assert.equal(result.mocks,true);
 assert.equal(result.productionAuthorized,false);assert.equal(result.releaseAcceptance,false);assert.equal(result.hostedCapacityAccepted,false);
 assert.ok(result.perActor.every(x=>x.samples===10&&x.p95Ms<RESPONSE_BUDGET_MS));
 const serialized=JSON.stringify(result);assert.ok(!serialized.includes('synthetic-record'));assert.ok(!serialized.includes('private'));assert.ok(Object.values(sessions).every(x=>!serialized.includes(x)));
});
for(const fault of ['http','transport','role','scope','json','shape','oversize_header','oversize_stream'])test('first failed wave stops without retries: '+fault,async()=>{
 const t=transport({fault});const result=await measure(sessions,{fetchImpl:t.send,pause:async()=>{}});
 assert.equal(result.status,'FAIL');assert.equal(t.calls,11);assert.equal(result.attemptedRequests,11);assert.equal(result.waves.length,1);
 assert.equal(result.primaryBlocker.wave,0);assert.ok(result.primaryBlocker.reason);assert.equal(result.releaseAcceptance,false);
});
test('incomplete or duplicate credentials rejected before calling provider',async()=>{
 const t=transport();await assert.rejects(measure({owner:sessions.owner},{fetchImpl:t.send}));
 await assert.rejects(measure({...sessions,carrierA:sessions.owner},{fetchImpl:t.send}));assert.equal(t.calls,0);
});
test('existing workflow mode runs standalone guarded diagnostic only; cleanup and no lock mutation',()=>{
 const w=readFileSync(new URL('../.github/workflows/isolated-qa-oidc-browser.yml',import.meta.url),'utf8');
 assert.match(w,/- hosted_read_load/);
 assert.match(w,/PERFORMANCE_DIAGNOSTIC_RUN_ID:.*hosted-read-load/);
 assert.match(w,/\(env\.PERFORMANCE_DIAGNOSTIC_RUN_ID != ''\) && env\.HOSTED_READ_LOAD != 'true'/);
 assert.ok(w.indexOf('qa-hosted-read-load.mjs --preflight')<w.indexOf('Issue scoped synthetic QA credentials through GitHub OIDC'));
 assert.match(w,/qa-hosted-read-load.mjs --login/);
 assert.match(w,/qa_budget node scripts\/release\/qa-hosted-read-load.mjs/);
 assert.match(w,/continuation_broker_cleanup.outcome == 'success' && steps.continuation_session_cleanup.outcome == 'success'/);
});

const sustainedEvent={inputs:{...event.inputs,diagnostic_mode:'hosted_sustained_read_load'}};
test('sustained mode requires its own protected explicit dispatch binding, no mixed inputs',()=>{
 const sustainedBinding={...binding,HOSTED_SUSTAINED_READ_LOAD:'true'};
 assert.doesNotThrow(()=>authorize(sustainedBinding,sustainedEvent,PAIR,proof));
 assert.throws(()=>authorize(binding,sustainedEvent,PAIR,proof));
 assert.throws(()=>authorize(sustainedBinding,event,PAIR,proof));
 assert.throws(()=>authorize(sustainedBinding,{inputs:{...sustainedEvent.inputs,source_run_id:'52103621002'}},PAIR,proof));
});
test('sustained profile fixes 20 absolute 20s starts and complete 400s observation, 220 offered with 11 overlap',async()=>{
 let clock=0;const t=transport();const sleeps=[];
 const result=await measure(sessions,{sustained:true,fetchImpl:t.send,now:()=>clock,pause:async ms=>{sleeps.push(ms);clock+=ms;}});
 assert.equal(result.status,'PASS_BOUNDED_SUSTAINED_HOSTED_READ_LOAD');
 assert.equal(result.offeredHttpPerSecond,.55);assert.equal(result.measuredHttpPerSecond,.55);
 assert.equal(result.elapsedSeconds,400);assert.equal(result.successfulRequests,220);assert.equal(t.calls,220);assert.equal(t.peak,11);
 assert.deepEqual(result.waves.map(w=>w.actualStartMs),Array.from({length:20},(_,i)=>i*20000));
 assert.deepEqual(sleeps,Array(20).fill(20000));
 assert.ok(result.waves.every(w=>w.scheduleLagMs===0&&w.samples.length===11));
 assert.equal(result.releaseAcceptance,false);assert.equal(result.hostedCapacityAccepted,false);
});
test('sustained absolute start lag fails closed without next wave or retry',async()=>{
 let clock=0;const t=transport();
 const result=await measure(sessions,{sustained:true,fetchImpl:t.send,now:()=>clock,pause:async ms=>{clock+=ms+1001;}});
 assert.equal(result.status,'FAIL');assert.equal(result.primaryBlocker.reason,'SCHEDULE_LAG');assert.equal(result.primaryBlocker.wave,1);assert.equal(t.calls,11);
});
test('sustained first service failure stops immediately and does not wait horizon',async()=>{
 let clock=0;const t=transport({fault:'http'});
 const result=await measure(sessions,{sustained:true,fetchImpl:t.send,now:()=>clock,pause:async ms=>{clock+=ms;}});
 assert.equal(result.status,'FAIL');assert.equal(result.primaryBlocker.reason,'HTTP_503');assert.equal(t.calls,11);assert.equal(clock,0);
});
test('existing workflow includes separate sustained mode and exact native receipt gates',()=>{
 const w=readFileSync(new URL('../.github/workflows/isolated-qa-oidc-browser.yml',import.meta.url),'utf8');
 assert.match(w,/- hosted_sustained_read_load/);assert.match(w,/HOSTED_SUSTAINED_READ_LOAD:.*hosted_sustained_read_load/);
 // Keep the historical diagnostic display title: read-only readiness suppresses this title.
 assert.match(w,/run-name:.*hosted_read_load.*hosted_sustained_read_load.*'Isolated hosted read-load diagnostic'/);
 assert.match(w,/report\.attemptedRequests,sustained\?220:110/);assert.match(w,/report\.elapsedSeconds>=400&&report\.elapsedSeconds<=401/);
});

test('locked backend shared-IP fixed window: old burst fails on actor 11; paced sequence passes without retries',async()=>{
 const {pacedLoginSequence,AUTH_WINDOW_MS,AUTH_COOLDOWN_MS}=await import('../scripts/release/qa-hosted-read-load.mjs');
 let clock=0,windowStart=-1,count=0,calls=[];
 async function loginAttempt(actor){
  calls.push({actor,at:clock});
  if(windowStart<0||windowStart<clock-AUTH_WINDOW_MS){windowStart=clock;count=0;}
  if(++count>10)throw Error('HTTP_429');
  clock+=400; 
 }
 await assert.rejects(async()=>{for(const actor of actorNames)await loginAttempt(actor)},/HTTP_429/);
 assert.equal(calls.length,11);clock=0;windowStart=-1;count=0;calls=[];
 await pacedLoginSequence(loginAttempt,{now:()=>clock,pause:async ms=>{clock+=ms;}});
 assert.deepEqual(calls.map(x=>x.actor),actorNames);assert.equal(calls.length,11);
 assert.ok(calls[10].at>=calls[9].at+400+AUTH_COOLDOWN_MS);
});
test('existing shared-IP congestion: first 429 stops, no retries or sleep; no false PASS',async()=>{
 const {pacedLoginSequence}=await import('../scripts/release/qa-hosted-read-load.mjs');
 let calls=0,sleeps=0;
 await assert.rejects(pacedLoginSequence(async()=>{if(++calls===3)throw Error('HTTP_429')},{now:()=>0,pause:async()=>{sleeps++;}}),/HTTP_429/);
 assert.equal(calls,3);assert.equal(sleeps,0);
});
test('regression #181: an early timer wake re-waits locally; actor 11 never logs in early',async()=>{
 const {pacedLoginSequence,AUTH_COOLDOWN_MS}=await import('../scripts/release/qa-hosted-read-load.mjs');
 let clock=0;const calls=[],waits=[];
 await pacedLoginSequence(async actor=>{calls.push({actor,at:clock});clock+=400;},{
  now:()=>clock,pause:async ms=>{
   waits.push(ms);
   assert.equal(calls.length,10);
   clock+=waits.length===1?AUTH_COOLDOWN_MS-.25:ms;
  }
 });
 assert.deepEqual(calls.map(x=>x.actor),actorNames);
 assert.equal(waits.length,2);
 assert.ok(calls[10].at>=calls[9].at+400+AUTH_COOLDOWN_MS);
 assert.equal(calls.length,11);
});
test('regressing or repeatedly early clock fails closed without actor 11 or login retries',async()=>{
 const {pacedLoginSequence}=await import('../scripts/release/qa-hosted-read-load.mjs');
 for(const delta of [-1,1]){
  let clock=0,calls=0,sleeps=0;
  await assert.rejects(pacedLoginSequence(async()=>{calls++;},{now:()=>clock,pause:async()=>{sleeps++;clock+=delta;}}),/QA_AUTH_PACING_CLOCK_EARLY/);
  assert.equal(calls,10);assert.equal(sleeps,delta<0?1:8);
 }
});
test('nonprogressing clock cannot perform 11th login; budget fails before any credentials',async()=>{
 const {pacedLoginSequence,requireAuthBudget}=await import('../scripts/release/qa-hosted-read-load.mjs');
 let calls=0;
 await assert.rejects(pacedLoginSequence(async()=>{calls++;},{now:()=>0,pause:async()=>{}}),/QA_AUTH_PACING_CLOCK_EARLY/);
 assert.equal(calls,10);
 assert.throws(()=>requireAuthBudget({},1000),/QA_AUTH_PACING_BUDGET_NOT_ADMITTED/);
 assert.throws(()=>requireAuthBudget({QA_E2E_STOP_EPOCH:'200'},1000),/QA_AUTH_PACING_BUDGET_NOT_ADMITTED/);
 assert.doesNotThrow(()=>requireAuthBudget({QA_E2E_STOP_EPOCH:'3301'},1000));
});

test('redacted header, body and validation phases partition end-to-end duration without changing the 5s SLA',async()=>{
 const base=transport();let calls=0;
 const providerId='22222222-2222-4222-8222-222222222222';
 const fetchImpl=async(url,init)=>{
  const response=await base.send(url,init);calls++;
  const headers=new Headers(response.headers);
  headers.set('sb-request-id',calls%2?providerId:'not-an-id-private');
  return new Response(response.body,{status:response.status,headers});
 };
 const r=await measure(sessions,{fetchImpl,pause:async()=>{}});
 assert.equal(r.status,'PASS_BOUNDED_HOSTED_READ_LOAD');assert.equal(r.responseBudgetMs,5000);
 assert.equal(calls,110);assert.equal(r.successfulRequests,110);
 for(const s of r.waves.flatMap(w=>w.samples)){
  for(const key of ['responseHeadersMs','bodyReadMs','jsonValidationMs'])assert.ok(Number.isFinite(s[key])&&s[key]>=0);
  assert.ok(Math.abs(s.responseHeadersMs+s.bodyReadMs+s.jsonValidationMs-s.durationMs)<=0.021);
  assert.ok(s.providerRequestId===providerId||s.providerRequestId===null);
 }
 assert.equal(r.waves.flatMap(w=>w.samples).filter(s=>s.providerRequestId===providerId).length,55);
 assert.doesNotMatch(JSON.stringify(r),/not-an-id-private|synthetic-record/);
});
