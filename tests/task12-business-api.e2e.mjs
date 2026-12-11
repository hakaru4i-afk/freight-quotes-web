import {task25,task25DeploymentFromReceipt} from '../scripts/release/locked-qa-task25.mjs';
import {protectedQaEvent} from './helpers/protected-qa-event.mjs';
// Actual isolated QA HTTP requests. No fixture can target staging or production.
// API-only results remain API-only; browser acceptance is recorded separately.
import assert from 'node:assert/strict';
import {fetchWithRetry} from './helpers/fetch-with-retry.mjs';
import {prepareTenderCarrier} from './helpers/qa-carrier-fixture.mjs';
import {appendFile,readFile,writeFile,mkdir} from 'node:fs/promises';
import {randomUUID,createHash} from 'node:crypto';
import {assertQaSession,fixtureSummary,latePenaltyCorrection,securityFixturePenaltyCorrection,businessDependencyReady,modeCheck,sessionPolicyCheck,tenderCheck} from './helpers/isolated-qa-acceptance.mjs';
const base='https://ibclzdkxiozbzmniiygv.supabase.co/functions/v1/freight-api-qa-rc20261110';
const root='/tmp/freight-ci-qa',sessions=JSON.parse(await readFile(root+'/sessions.json','utf8')),actors=JSON.parse(await readFile(root+'/actors.json','utf8'));
assert.equal(process.env.GITHUB_REPOSITORY,'hakaru4i-afk/freight-quotes-web');assert.equal(process.env.GITHUB_REF,'refs/heads/main');assert.match(process.env.GITHUB_RUN_ID||'',/^\d+$/);
for(const [id,a]of Object.entries(actors))assert.equal(a.login,'rc20261110-'+id.toLowerCase());
const proofFile=process.env.QA_BROWSER_BACKEND_PROOF_FILE;
const runtime=proofFile?JSON.parse(await readFile(proofFile,'utf8')):undefined;
const report={startedAt:new Date().toISOString(),runtime,runAttempt:process.env.GITHUB_RUN_ATTEMPT,environment:'isolated-qa',mode:'AUTHENTICATED_QA_API',runId:process.env.GITHUB_RUN_ID,frontendSha:runtime?.frontendSha||process.env.GITHUB_SHA,productionDataUsed:false,checks:[],calls:[]};
async function call(actor,path,body,method,token=sessions[actor]){
 const url=new URL(base+path);url.searchParams.set('forceFunctionRegion','eu-central-1');const multipart=body instanceof FormData;
 const verb=method||(body?'POST':'GET');
 const r=await fetchWithRetry(url,{method:verb,headers:{Origin:'https://hakaru4i-afk.github.io',Authorization:'Bearer '+token,...(multipart?{}:{'Content-Type':'application/json'})},body:multipart?body:body?JSON.stringify(body):undefined,redirect:'error'});
 const context={actor,path:url.pathname.slice(new URL(base).pathname.length),method:verb,status:r.status,requestId:r.headers.get('x-freight-request-id')};
 if(typeof body?.action==='string')context.action=body.action;
 report.calls.push(context);
 const data=await r.json();
 if(context.path==='/api/session')Object.assign(context,{authenticated:data.authenticated,role:data.role});
 return {status:r.status,data,context};
}
function ok(result){
 if(result.status!==200){
  const {data,context}=result;
  const reason=/Service Level|недоступен для выполнения заявки|согласуйте перевозчика/i.test(data.error ?? '')?'CARRIER_ELIGIBILITY_OR_ADMISSION':undefined;
  throw Object.assign(new Error('QA_HTTP_STATUS_MISMATCH'),{code:'QA_HTTP_STATUS_MISMATCH',actual:result.status,expected:200,context:{...context,reason}});
 }
 return result.data;
}
async function check(id,run){const entry={id,status:'FAIL',mode:'AUTHENTICATED_QA_API'};report.checks.push(entry);try{entry.evidence=await run();entry.status='PASS';console.log('QA_BUSINESS_API_PASS',id);}catch(e){entry.errorType=e.code||e.name;for(const key of ['actual','expected'])if(['number','boolean'].includes(typeof e[key]))entry[key]=e[key];if(e.context)entry.http=e.context;console.log('QA_BUSINESS_API_FAIL',id,JSON.stringify({errorType:entry.errorType,actual:entry.actual,expected:entry.expected,http:entry.http}));process.exitCode=1;}}
const makeOrder=kind=>'QA-CI-'+process.env.GITHUB_RUN_ID+'-'+kind+'-'+randomUUID().slice(0,8).toUpperCase();
const logistics={sender_contact:'Synthetic QA sender',origin:'Brest, Belarus',destination:'Minsk, Belarus',cargo:'Synthetic QA pallets',volume:'12.5',weight:'1250',ready_date:'2099-12-01',incoterm:'EXW',incoterm_place:'Brest warehouse',dangerous_goods:'no'};
async function upload(order,name,bytes){const f=new FormData();f.set('order',order);f.append('files',new Blob([bytes]),name);return ok(await call('owner','/api/documents',f));}
async function create(order,sourceLogistics=logistics,deadline='2099-12-15T12:00'){await upload(order,'qa-required.txt','Synthetic QA attachment');const data=ok(await call('owner','/api/requests',{order,summary:fixtureSummary,deadline,bitrixTask:'910001,910002',logistics:sourceLogistics}));assert.equal(data.recipients,2);return data;}
const variant=(amount=1500)=>({mode:'Авто',currency:'USD',amount,pickup:'2099-12-05',days:21,insurance:'Включено',includes:'Transport and documents',extras:'No extras',validUntil:'2099-12-20',incotermPlace:'Brest warehouse',dangerousGoods:'no',note:'Synthetic isolated QA offer',requestId:randomUUID()});
const carriers=['carrierA','carrierB'];
async function awaitIntake(order,round){
 const limit=Date.now()+4*60000;
 for(;;){
  const payload=ok(await call('owner','/api/requests?order='+encodeURIComponent(order)));
  assert.equal(payload.request.round_id,round);assert.equal(payload.request.lifecycle_state,'active');
  if(payload.closed===true)return;
  assert.ok(Date.now()<limit&&Date.parse(payload.request.deadline+'+03:00')<=limit,'Synthetic intake must close before selection');
  await new Promise(resolve=>setTimeout(resolve,3000));
 }
}
async function confirmSelection(order,round,body){
 await awaitIntake(order,round);
 const pre=ok(await call('owner','/api/offer-selection',{...body,action:'preliminary'}));
 assert.equal(pre.preliminary,true);assert.ok(pre.preliminaryId);
 const data=ok(await call('owner','/api/offer-analysis'));
 assert.equal(data.selections.filter(row=>row.round_id===round).length,0);
 assert.equal(data.preselections.find(row=>row.round_id===round).id,pre.preliminaryId);
 const final={...body,action:'confirm',preliminaryId:pre.preliminaryId,requestId:randomUUID()};
 ok(await call('owner','/api/offer-selection',final));
 ok(await call('owner','/api/offer-selection',final));
 const after=ok(await call('owner','/api/offer-analysis'));
 assert.equal(after.selections.filter(row=>row.round_id===round).length,1);
}
async function verifyFixturePolicies(){
 const policies=await Promise.all(carriers.map(async actor=>{
  const login=actors[actor].login;
  const {policy,events,revision}=ok(await call('owner','/api/service-level?login='+encodeURIComponent(login)));
  assert.equal(policy.login,login);
  assert.ok(Number.isInteger(policy.score));
  const observed={actor,score:policy.score,blocked:policy.blocked,tenderEligible:policy.tenderEligible,revision};
  if(!policy.tenderEligible){
   observed.unreconciledLateOrders=events.filter(event=>event.login===login&&event.actor==='system'&&event.kind==='no_response'&&
    event.source_kind==='request'&&Number(event.requested_delta)===-3&&!event.corrected&&
    /^QA-CI-\d{1,18}-LATE-[A-F0-9]{8}$/.test(event.order_code)&&
    /^response-missing:[a-f0-9-]{36}$/.test(event.event_key)).map(event=>({
     order:event.order_code,round:event.source_id,eventId:event.id,notificationId:event.event_key.split(':')[1],
    }));
  }
  return observed;
 }));
 console.log('QA_CARRIER_FIXTURE_POLICIES',JSON.stringify(policies.map(({actor,score,blocked,tenderEligible})=>({actor,score,blocked,tenderEligible}))));
 if(process.argv.includes('--preflight')){
  await mkdir('reports/isolated-rc',{recursive:true});
  await writeFile('reports/isolated-rc/business-fixture-preflight.json',JSON.stringify({runId:report.runId,runAttempt:report.runAttempt,runtime,policies},null,2)+'\n');
 }
 assert.ok(policies.every(policy=>policy.tenderEligible===true&&policy.blocked===false),'DATA_FIXTURE_ERROR:QA_CARRIERS_MUST_BE_TENDER_ELIGIBLE');
}
async function cleanForcedDeadline(order,round,notifications){
 assert.equal(process.env.GITHUB_ACTIONS,'true','PROTECTED_QA_WORKFLOW_REQUIRED');
 assert.ok(protectedQaEvent(process.env),'PROTECTED_QA_WORKFLOW_REQUIRED');
 assert.equal(process.env.GITHUB_WORKFLOW_REF,'hakaru4i-afk/freight-quotes-web/.github/workflows/isolated-qa-oidc-browser.yml@refs/heads/main','PROTECTED_QA_WORKFLOW_REQUIRED');
 assert.equal(runtime?.function,process.env.QA_TASK25_ROUTE==='true'?(task25DeploymentFromReceipt(runtime),task25.api):'freight-api-qa-rc20261110','ATTESTED_ISOLATED_QA_RUNTIME_REQUIRED');
 const ownerFixture=ok(await call('owner','/api/requests?order='+encodeURIComponent(order))).request;
 const results=await Promise.allSettled(carriers.map(async actor=>{
  const login=actors[actor].login,path='/api/service-level?login='+encodeURIComponent(login);
  const ledger=ok(await call('owner',path));
  const scope={request:ownerFixture,notification:notifications[actor],login,order,round,runId:report.runId};
  const command=latePenaltyCorrection({...scope,ledger});
  if(!command)return null;
  ok(await call('owner','/api/service-level',command));
  const confirmed=ok(await call('owner',path));
  assert.equal(latePenaltyCorrection({...scope,ledger:confirmed}),null,'QA_FIXTURE_CORRECTION_NOT_CONFIRMED');
  assert.ok(confirmed.corrections.some(receipt=>receipt.id===command.requestId&&receipt.event_id===command.eventId&&receipt.action==='void_event'),'QA_FIXTURE_CORRECTION_RECEIPT_MISSING');
  return {actor,order,penaltyEventId:command.eventId,correctionId:command.requestId};
 }));
 report.fixtureCorrections=results.filter(result=>result.status==='fulfilled'&&result.value).map(result=>result.value);
 const failed=results.find(result=>result.status==='rejected');
 if(failed)throw failed.reason;
}
async function recoverReviewedSecurityFixture(){
 assert.equal(process.env.GITHUB_ACTIONS,'true');
 assert.equal(process.env.GITHUB_EVENT_NAME,'workflow_dispatch');
 assert.equal(process.env.GITHUB_WORKFLOW_REF,'hakaru4i-afk/freight-quotes-web/.github/workflows/isolated-qa-oidc-browser.yml@refs/heads/main');
 assert.equal(runtime?.function,process.env.QA_TASK25_ROUTE==='true'?(task25DeploymentFromReceipt(runtime),task25.api):'freight-api-qa-rc20261110');
 const order='QA-CI-46613492860-SECURITY-FAB30839',round='f0015a17-e672-4179-9f5c-3a54b3a79e54';
 for(const actor of carriers){
  const login=actors[actor].login,path='/api/service-level?login='+encodeURIComponent(login);
  const ledger=ok(await call('owner',path));
  // No automatic correction of arbitrary events, sticky blocks, or missing fixtures.
  const penalty=ledger.events.find(e=>e.order_code===order&&e.kind==='no_response'&&!e.corrected);
  if(!penalty)continue;
  assert.equal(ledger.policy.blocked,false,'UNEXPECTED_QA_STICKY_BLOCK');
  const request=ok(await call('owner','/api/requests?order='+encodeURIComponent(order))).request;
  const registry=ok(await call('owner','/api/registry?kind=request&id='+encodeURIComponent(round)));
  const notification=registry.recipients.find(n=>n.recipient===login);
  assert.ok(notification,'REVIEWED_SECURITY_NOTIFICATION_REQUIRED');
  const bids=ok(await call('owner','/api/data')).bids.filter(b=>b.round_id===round&&b.submitted_email===login);
  assert.equal(bids.length,1);
  assert.equal(bids[0].decision,'accepted');assert.equal(Number(bids[0].late),0);
  const scope={request,notification,login,order,round,ledger};
  const command=securityFixturePenaltyCorrection(scope);
  if(!command)continue;
  ok(await call('owner','/api/service-level',command));
  const confirmed=ok(await call('owner',path));
  assert.equal(securityFixturePenaltyCorrection({...scope,ledger:confirmed}),null);
  assert.ok(confirmed.corrections.some(c=>c.id===command.requestId&&c.event_id===command.eventId&&c.action==='void_event'));
  console.log('QA_REVIEWED_SECURITY_PENALTY_VOIDED',actor,confirmed.policy.score);
 }
}
if(process.argv.includes('--fq-r01-only')){
 assert.equal(process.env.GITHUB_ACTIONS,'true');
 assert.equal(process.env.GITHUB_EVENT_NAME,'workflow_dispatch');
 assert.equal(process.env.GITHUB_WORKFLOW_REF,'hakaru4i-afk/freight-quotes-web/.github/workflows/isolated-qa-oidc-browser.yml@refs/heads/main');
 assert.equal(runtime?.function,process.env.QA_TASK25_ROUTE==='true'?(task25DeploymentFromReceipt(runtime),task25.api):'freight-api-qa-rc20261110');
 assert.equal(runtime?.frontendSha,'7216364ccf34c9e79f6e1d0ad4cb02bcd52d08eb');
 assert.equal(runtime?.backendSha,'7be5b14eb4f64869f5a754d8428b066a16fa51d0');
 const order=makeOrder('FQ-R01');
 const deadline=()=>new Date(Date.now()+3*60000+3*3600000).toISOString().slice(0,16);
 const registry=async round=>ok(await call('owner','/api/registry?kind=request&id='+encodeURIComponent(round)));
 const snapshot=async actor=>ok(await call(actor,'/api/task2?order='+encodeURIComponent(order)));
 const quote=async(actor,round,amount)=>{
  const v=variant(amount);
  ok(await call(actor,'/api/quote',{order,carrier:'Synthetic '+actor,contact:'Synthetic QA',consent:true,variants:[v]}));
  const bid=ok(await call('owner','/api/data')).bids.find(b=>b.round_id===round&&b.request_id===v.requestId);
  assert.ok(bid);assert.equal(Number(bid.late),0);
  ok(await call('owner','/api/review',{id:bid.id,decision:'accepted'}));
  const accepted=ok(await call('owner','/api/data')).bids.find(b=>b.id===bid.id);
  assert.equal(accepted.decision,'accepted');return accepted;
 };
 const steps=[];const pass=name=>{steps.push({name,status:'PASS'});console.log('FQ_R01_PASS',name);};
 let phase='fixture';
 try{
  for(const actor of carriers)await prepareTenderCarrier({actor,login:actors[actor].login,runtime,env:process.env,call});
  await verifyFixturePolicies();pass(phase);
  phase='first_round_two_accepted_bids';
  const first=await create(order,logistics,deadline()),a=await quote('carrierA',first.round,1400),b=await quote('carrierB',first.round,1650);
  const reg=await registry(first.round);
  const noticeA=reg.recipients.find(n=>n.recipient===actors.carrierA.login);
  assert.ok(noticeA);assert.equal(reg.bids.filter(x=>x.decision==='accepted').length,2);
  assert.notEqual(a.id,b.id);pass(phase);
  phase='first_winner_takes_and_tracks';
  await confirmSelection(order,first.round,{id:noticeA.id,bidId:a.id,requestId:randomUUID(),revision:0,reason:'',expected:a});
  ok(await call('carrierA','/api/task2',{order,action:'take'}));
  ok(await call('carrierA','/api/task2',{order,action:'actual_departure',date:'2026-11-02T06:00:00+03:00'}));
  const marker='FQ-R01 synthetic private A '+randomUUID();
  ok(await call('carrierA','/api/task2',{order,action:'save',fields:{location:'Brest, Belarus',location_date:'2026-11-13T06:00:00+03:00',location_comment:marker}}));
  const old=await snapshot('carrierA');assert.equal(old.state.award_id,noticeA.id);assert.ok(old.state.actual_departure);assert.ok(old.points.length);assert.ok(JSON.stringify(old.points).includes(marker));
  assert.equal((await call('carrierB','/api/task2?order='+order)).status,403);pass(phase);
  phase='failure_exclusion_and_single_sl_penalty';
  const failure={kind:'request',id:first.round,awardId:noticeA.id,action:'failure',failureStage:'after',reason:'Synthetic FQ-R01 failed after acceptance'};
  ok(await call('owner','/api/registry',failure));ok(await call('owner','/api/registry',failure));
  const failed=await registry(first.round);const f=failed.failures.filter(x=>x.carrier_login===actors.carrierA.login);assert.equal(f.length,1);assert.equal(f[0].reason,failure.reason);assert.ok(failed.exclusions.some(x=>x.carrier_login===actors.carrierA.login&&x.failure_id===f[0].id));
  const ledger=ok(await call('owner','/api/service-level?login='+encodeURIComponent(actors.carrierA.login)));
  const penalties=ledger.events.filter(e=>e.order_code===order&&e.event_key==='failure:'+f[0].id);assert.equal(penalties.length,1);assert.equal(Number(penalties[0].requested_delta),-20);pass(phase);
  phase='second_round_only_b';
  const second=ok(await call('owner','/api/requests',{order,sourceRound:first.round,summary:fixtureSummary,deadline:deadline(),bitrixTask:'910001,910002',logistics}));
  assert.notEqual(second.round,first.round);assert.equal(second.recipients,1);
  const next=await registry(second.round);assert.deepEqual(next.recipients.map(x=>x.recipient),[actors.carrierB.login]);assert.ok(next.history.some(x=>x.source_id===first.round&&x.target_id===second.round));
  const secondBid=await quote('carrierB',second.round,1500),noticeB=next.recipients[0];pass(phase);
  phase='second_winner_takes_http_200';
  await confirmSelection(order,second.round,{id:noticeB.id,bidId:secondBid.id,requestId:randomUUID(),revision:0,reason:'',expected:secondBid});
  ok(await call('carrierB','/api/task2',{order,action:'take'}));ok(await call('carrierB','/api/task2',{order,action:'take'}));
  const current=await snapshot('carrierB');assert.equal(current.state.award_id,noticeB.id);assert.equal(current.state.status,'in_progress');assert.ok(!current.state.actual_departure);pass(phase);
  phase='role_isolation_and_owner_history';
  assert.ok(!Object.hasOwn(current,'assignmentHistory'));assert.ok(!Object.hasOwn(current,'assignmentArchive'));
  assert.ok(!JSON.stringify(current).includes(marker));assert.equal(current.points.length,0);
  for(const key of ['tasks','plans','points','containers','acts','events'])assert.ok(current[key].every(x=>x.award_id===noticeB.id),key);
  assert.equal((await call('carrierA','/api/task2?order='+order)).status,403);
  assert.equal((await call('carrierA','/api/task2',{order,action:'take'})).status,403);
  const owner=await snapshot('owner');assert.equal(owner.state.award_id,noticeB.id);assert.ok(owner.assignmentHistory.some(x=>x.award_id===noticeA.id&&x.actual_departure));assert.ok(owner.assignmentArchive.points.some(x=>x.award_id===noticeA.id&&JSON.stringify(x).includes(marker)));assert.ok(owner.events.some(x=>x.award_id===noticeA.id));assert.ok(owner.events.some(x=>x.award_id===noticeB.id));pass(phase);
  report.result='PASS';
 }catch(error){
  steps.push({name:phase,status:'FAIL',type:error.code||error.name,actual:typeof error.actual==='number'?error.actual:undefined,expected:typeof error.expected==='number'?error.expected:undefined,http:error.context});console.log('FQ_R01_FAIL',phase,JSON.stringify(steps.at(-1)));report.result='FAIL';process.exitCode=1;
 }finally{
  report.mode='FQ_R01_AUTHENTICATED_API_ONLY';report.releaseApproval=false;report.order=order;report.checks=steps;report.completedAt=new Date().toISOString();
  await mkdir('reports/isolated-rc',{recursive:true});await writeFile('reports/isolated-rc/fq-r01-acceptance.json',JSON.stringify(report,null,2)+'\n');
 }
}else if(process.argv.includes('--preflight')||process.argv.includes('--refresh-fixtures')){
 if(process.argv.includes('--preflight')&&process.env.GITHUB_EVENT_NAME==='workflow_dispatch')await recoverReviewedSecurityFixture();
 for(const actor of carriers){
  const result=await prepareTenderCarrier({actor,login:actors[actor].login,runtime,env:process.env,call});
  console.log('QA_RESULT_'+(actor==='carrierA'?'CARRIER_A':'CARRIER_B')+'=success',JSON.stringify(result));
 }
 await verifyFixturePolicies();
}else try{
 await check('required_fields_server_negatives',async()=>{const order=makeOrder('REQUIRED');await upload(order,'qa-validation.txt','Synthetic negative validation');const fields=['sender_contact','origin','destination','cargo','volume','ready_date','incoterm','dangerous_goods'];for(const field of fields){const r=await call('owner','/api/requests',{order,deadline:'2099-12-15T12:00',logistics:{...logistics,[field]:field==='dangerous_goods'?'unknown':''}});assert.equal(r.status,400);assert.ok(r.data.fields.includes(field));}return{rejectedFields:fields,serverRejectsMissingFields:true};});
 await check('published_fields_files_and_incoterms_survive_owner_edit',async()=>{
  const order=makeOrder('DOCUMENTS');await create(order);const bytesA=Buffer.from('Synthetic multi-file A'),bytesB=Buffer.from('Synthetic multi-file B'),form=new FormData();form.set('order',order);form.append('files',new Blob([bytesA]),'qa-multi-a.txt');form.append('files',new Blob([bytesB]),'qa-multi-b.txt');ok(await call('owner','/api/documents',form));const docs=ok(await call('owner','/api/documents?order='+order));assert.equal(docs.files.length,3);const before=ok(await call('owner','/api/requests?order='+order)).request;assert.match(before.registration_no,/TR-/);assert.deepEqual(before.bitrix_task.split(/[,;\s]+/).filter(Boolean),['910001','910002']);const fields={...logistics,cargo:'Synthetic edited cargo'};delete fields.sender_contact;delete fields.incoterm_place;const body={action:'save_logistics',order,roundId:before.round_id,expectedRevision:Number(before.logistics_revision),logistics:fields};for(const actor of['carrierA','carrierB','ved','supplier'])assert.equal((await call(actor,'/api/requests',body)).status,403);ok(await call('owner','/api/requests',body));assert.equal((await call('owner','/api/requests',body)).status,409);for(const actor of['owner','carrierA','carrierB']){const after=ok(await call(actor,'/api/requests?order='+order)).request;assert.equal(after.cargo,fields.cargo);for(const key of['origin','destination','weight','volume','ready_date','sender_contact','incoterm','incoterm_place','round_id','bitrix_task','registration_no'])assert.equal(after[key],before[key]);const access=actor==='owner'?docs.access:ok(await call(actor,'/api/carrier')).notifications.find(x=>x.order_code===order)?.access_token;assert.ok(access);if(actor!=='owner')assert.equal((await call(actor,'/api/documents?order='+order)).status,403);assert.equal(ok(await call(actor,'/api/documents?order='+order+'&access='+encodeURIComponent(access))).files.length,3);}const a=docs.files.find(x=>x.name==='qa-multi-a.txt'),b=docs.files.find(x=>x.name==='qa-multi-b.txt');assert.ok(a&&b);for(const actor of['owner','carrierA','carrierB']){const access=actor==='owner'?docs.access:ok(await call(actor,'/api/carrier')).notifications.find(x=>x.order_code===order)?.access_token;assert.ok(access);const r=await fetchWithRetry(base+'/api/documents/file?id='+a.id+'&access='+encodeURIComponent(access)+'&forceFunctionRegion=eu-central-1',{headers:{Origin:'https://hakaru4i-afk.github.io',Authorization:'Bearer '+sessions[actor]}});assert.equal(r.status,200);report.calls.push({actor,path:'/api/documents/file',method:'GET',status:r.status,requestId:r.headers.get('x-freight-request-id'),download:true});assert.deepEqual(Buffer.from(await r.arrayBuffer()),bytesA);}assert.equal((await call('carrierA','/api/documents',{action:'remove',order,id:b.id})).status,403);assert.equal(ok(await call('owner','/api/documents',{action:'remove',order,id:b.id})).removed,true);assert.equal(ok(await call('owner','/api/documents',{action:'remove',order,id:b.id})).removed,false);assert.equal(ok(await call('owner','/api/documents?order='+order)).files.length,2);report.editedRequest={order,cargo:fields.cargo};return{order,ownerOnlyEdit:true,staleEditDenied:true,sourceFieldsAndIncotermPlacePreserved:true,bitrixNumbers:2,uploadedTogether:2,downloadedByRoles:3,sha256:createHash('sha256').update(bytesA).digest('hex'),removedOnce:true};
 });
 await check('timely_refusal_requires_reason_and_never_penalizes_service_level',async()=>{
  const order=makeOrder('REFUSAL');await create(order);const before=ok(await call('carrierA','/api/service-level'));assert.equal((await call('carrierA','/api/decline',{order,reason:''})).status,400);assert.equal((await call('owner','/api/decline',{order,reason:'Synthetic timely refusal'})).status,403);ok(await call('carrierA','/api/decline',{order,reason:'Synthetic timely refusal: equipment unavailable'}));let after=ok(await call('carrierA','/api/service-level'));assert.equal(after.policy.score,before.policy.score);assert.equal(after.events.filter(x=>x.order_code===order).length,0);ok(await call('carrierA','/api/decline',{order,action:'resume'}));after=ok(await call('carrierA','/api/service-level'));assert.equal(after.policy.score,before.policy.score);return{order,emptyReasonDenied:true,ownerCannotImpersonateCarrier:true,timelyRefusalNoPenalty:true,resumedBeforeDeadline:true};
 });
 await check('multiple_variants_currency_edit_and_stale_write',async()=>{
  const order=makeOrder('VARIANTS');await create(order);const a=variant(),b=variant(1650);const request={order,carrier:'Synthetic carrier A',contact:'Synthetic QA contact',consent:true,variants:[a,b]};ok(await call('carrierA','/api/quote',request));ok(await call('carrierA','/api/quote',request));let data=ok(await call('owner','/api/data'));const rows=data.bids.filter(x=>x.order_code===order);assert.equal(rows.length,2);const original=rows.find(x=>x.request_id===a.requestId);assert.ok(original);const edit={...original,expected:original,amount:1600,currency:'EUR'};for(const actor of ['carrierA','carrierB','ved'])assert.equal((await call(actor,'/api/bids',edit,'PATCH')).status,403);ok(await call('owner','/api/bids',edit,'PATCH'));const current=ok(await call('owner','/api/data')).bids.find(x=>x.id===original.id);assert.equal(Number(current.amount),1600);assert.equal(current.currency,'EUR');for(const k of ['route','origin','destination','weight','order_code','round_id','bitrix_task'])assert.equal(current[k],original[k]);assert.equal((await call('owner','/api/bids',edit,'PATCH')).status,409);return{order,variants:2,replayDidNotDuplicate:true,currency:'EUR',staleWrite:409,forbiddenRoles:3,sourceFieldsPreserved:true};
 });
 let forcedDeadline;
 await check('late_preparation_blocks_winner_and_submitted_offer_stays_reviewable',async()=>{
  const order=makeOrder('LATE'),deadline=new Date(Date.now()+3*60000+3*3600000).toISOString().slice(0,16),{round}=await create(order,logistics,deadline);const b=variant(1400);ok(await call('carrierB','/api/quote',{order,carrier:'Synthetic timely carrier',contact:'Synthetic QA contact',variants:[b]}));
  const data=ok(await call('owner','/api/registry?kind=request&id='+encodeURIComponent(round)));
  assert.deepEqual([data.item.id,data.item.order_code,data.item.summary],[round,order,fixtureSummary]);
  const notifications=Object.fromEntries(carriers.map(actor=>{
   const notice=data.recipients.find(row=>row.recipient===actors[actor].login);
   assert.ok(notice,'CURRENT_QA_NOTIFICATION_REQUIRED');
   return [actor,notice];
  }));
  const timely=ok(await call('owner','/api/data')).bids.find(x=>x.round_id===round&&x.request_id===b.requestId);
  assert.ok(timely);assert.equal(Number(timely.late),0,'Carrier B must bid before the real deadline');
  forcedDeadline={order,round,notifications};
  // Do not backdate the deadline: this would wrongly penalize timely carrier B.
  await awaitIntake(order,round);
  const timelyPolicy=ok(await call('owner','/api/service-level?login='+encodeURIComponent(actors.carrierB.login)));
  assert.equal(timelyPolicy.policy.tenderEligible,true,'Timely carrier B must remain eligible');
  assert.ok(!timelyPolicy.events.some(e=>e.order_code===order&&e.kind==='no_response'&&!e.corrected),'Timely carrier B must not be penalized');
  const n=ok(await call('carrierA','/api/carrier')).notifications.find(x=>x.order_code===order);assert.ok(n);const prepare={action:'start',order,notificationId:n.id};ok(await call('carrierA','/api/late-bid-drafts',prepare));ok(await call('carrierA','/api/late-bid-drafts',prepare));const before=ok(await call('carrierA','/api/service-level'));assert.ok(Number.isFinite(Number(before.policy.score)));assert.equal(before.events.filter(e=>e.order_code===order).length,1);
  let bid=ok(await call('owner','/api/data')).bids.find(x=>x.order_code===order&&x.request_id===b.requestId);assert.ok(bid);ok(await call('owner','/api/review',{id:bid.id,decision:'accepted'}));bid=ok(await call('owner','/api/data')).bids.find(x=>x.id===bid.id);const notice=ok(await call('carrierB','/api/carrier')).notifications.find(x=>x.order_code===order);const select={id:notice.id,bidId:bid.id,requestId:randomUUID(),revision:0,reason:'',expected:bid};const blocked=await call('owner','/api/offer-selection',{...select,action:'preliminary'});assert.equal(blocked.status,409);assert.match(blocked.data.error,/подготов|поздн/i);
  const a=variant(1700),a2=variant(1800);ok(await call('carrierA','/api/quote',{order,carrier:'Synthetic late carrier',contact:'Synthetic QA contact',variants:[a,a2]}));const late=ok(await call('owner','/api/data')).bids.filter(x=>x.order_code===order&&[a.requestId,a2.requestId].includes(x.request_id));assert.equal(late.length,2);for(const row of late){assert.equal(Number(row.late),1);assert.equal(row.decision,'pending');}for(const [i,row]of late.entries())ok(await call('owner','/api/review',{id:row.id,decision:i?'rejected':'accepted',reason:'Synthetic explicit late-offer review'}));const after=ok(await call('carrierA','/api/service-level'));assert.equal(after.policy.score,before.policy.score,'A late bid must not restore the missed-deadline penalty');const events=after.events.filter(e=>e.order_code===order);assert.equal(events.filter(e=>e.kind==='no_response').length,1,'The missed deadline is penalized once');assert.equal(events.filter(e=>e.kind==='late_response_after_no_response').length,1,'The later submission has one separate informational audit');assert.equal(events.find(e=>e.kind==='late_response_after_no_response').delta,0);assert.equal(events.reduce((sum,e)=>sum+Number(e.delta),0),before.events.filter(e=>e.order_code===order).reduce((sum,e)=>sum+Number(e.delta),0),'The informational audit must not change the penalty');await confirmSelection(order,round,select);return{order,fixtureDeadlineOnly:true,applicationClockUnchanged:true,activePreparationWinnerStatus:409,lateVariants:2,explicitOwnerDecisions:['accepted','rejected'],winnerSelectedAfterSubmission:true,lateBidDoesNotRestoreScore:true,onePenaltyEvent:true};
 });
 if(forcedDeadline){
  try{
   await cleanForcedDeadline(forcedDeadline.order,forcedDeadline.round,forcedDeadline.notifications);
   const late=report.checks.find(check=>check.id==='late_preparation_blocks_winner_and_submitted_offer_stays_reviewable');
   if(late.status==='PASS'){
    assert.ok(report.fixtureCorrections.some(correction=>correction.actor==='carrierA'&&correction.order===late.evidence.order));
    late.evidence.qaPenaltyNeutralized=true;
   }
   await verifyFixturePolicies();
  }catch(error){
   report.fixtureCleanup={status:'FAIL',type:'DATA_FIXTURE_ERROR',code:error.code||error.name};
   console.log('QA_FIXTURE_CLEANUP_FAIL',JSON.stringify(report.fixtureCleanup));
   throw error;
  }
 }
 // Prepare each round sequentially to avoid competing for one Edge worker's CPU.
 // Genuine intake clocks may overlap; all original business assertions remain mandatory.
 const modeItems=[{tag:'SEA',mode:'Море',origin:'Китай, Нинбо',destination:'Россия, Владивосток',location:'Китай, Нинбо, порт Ningbo Zhoushan Port'},{tag:'AIR',mode:'Авиа',origin:'Китай, Пекин',destination:'Германия, Франкфурт-на-Майне',location:'Германия, Франкфурт-на-Майне, аэропорт Frankfurt Airport'},{tag:'MULTI',mode:'Мультимодальная',origin:'Китай, Нинбо',destination:'Беларусь, Минск',location:'Россия, Забайкальск, станция Забайкальск'}];
 const prepareMode=async item=>{
  const order=makeOrder(item.tag),lg={...logistics,origin:item.origin,destination:item.destination};
  const deadline=new Date(Date.now()+3*60000+3*3600000).toISOString().slice(0,16);
  const {round}=await create(order,lg,deadline);
  const quote={...variant(1500),mode:item.mode};
  ok(await call('carrierA','/api/quote',{order,carrier:'Synthetic mode carrier',contact:'Synthetic QA contact',variants:[quote]}));
  ok(await call('carrierB','/api/quote',{order,carrier:'Synthetic comparison carrier',contact:'Synthetic QA contact',variants:[{...variant(1800),mode:item.mode}]}));
  return {item,order,round,quote};
 };
 const modePreparation=[];
 for(const item of modeItems)modePreparation.push((await Promise.allSettled([prepareMode(item)]))[0]);
 const tenderPreparation=await Promise.allSettled([(async()=>{
  const order=makeOrder('TENDER'),deadline=new Date(Date.now()+3*60000+3*3600000).toISOString().slice(0,16),{round}=await create(order,logistics,deadline);
  const a=variant(1500),b=variant(1600);
  for(const [role,quote] of [['carrierA',a],['carrierB',b]])ok(await call(role,'/api/quote',{order,carrier:'Synthetic '+role,contact:'Synthetic QA contact',variants:[quote]}));
  return {order,round,a,b};
 })()]);
 await check(modeCheck,async()=>{
  const shipments=[];
  for(const prepared of await modePreparation){
   if(prepared.status==='rejected')throw prepared.reason;
   const {item,order,round,quote}=prepared.value;let bid=ok(await call('owner','/api/data')).bids.find(x=>x.order_code===order&&x.request_id===quote.requestId);assert.ok(bid);ok(await call('owner','/api/review',{id:bid.id,decision:'accepted'}));bid=ok(await call('owner','/api/data')).bids.find(x=>x.id===bid.id);const notice=ok(await call('carrierA','/api/carrier')).notifications.find(x=>x.order_code===order);await confirmSelection(order,round,{id:notice.id,bidId:bid.id,requestId:randomUUID(),revision:0,reason:'',expected:bid});ok(await call('carrierA','/api/task2',{order,action:'take'}));ok(await call('carrierA','/api/task2',{order,action:'actual_departure',date:'2026-11-02T06:00:00+03:00'}));const point={order,action:'save',fields:{location:item.location,location_date:'2026-11-13T06:00:00+03:00',location_comment:'Synthetic mode-specific tracking observation'}};ok(await call('carrierA','/api/task2',point));const d=ok(await call('carrierA','/api/task2?order='+order));ok(await call('carrierA','/api/task2',point));const after=ok(await call('carrierA','/api/task2?order='+order));assert.deepEqual(after.points.map(x=>x.id),d.points.map(x=>x.id));assert.equal(d.shipment.mode,item.mode);assert.equal(d.points.length,1);assert.ok(d.state.actual_departure);assert.equal((await call('carrierB','/api/task2?order='+order)).status,403);assert.equal((await call('supplier','/api/task2?order='+order)).status,403);assert.equal((await call('ved','/api/task2?order='+order)).status,200);shipments.push({order,mode:item.mode,tag:item.tag,pointIds:d.points.map(x=>x.id),geocodeStatus:d.points[0].geocode?.status||'unverified'});
  }report.modeShipments=shipments;return{shipments,unchangedReplay:true,roleDenials:true};
 });
 await check(tenderCheck,async()=>{
  const [prepared]=await tenderPreparation;
  if(prepared.status==='rejected')throw prepared.reason;
  const {order,round,a,b}=prepared.value;
  const initial=ok(await call('owner','/api/data')).bids.filter(row=>row.round_id===round);assert.equal(initial.length,2);
  for(const bid of initial)ok(await call('owner','/api/review',{id:bid.id,decision:'accepted'}));
  const bids=ok(await call('owner','/api/data')).bids.filter(row=>row.round_id===round),first=bids.find(row=>row.submitted_email===actors.carrierA.login),second=bids.find(row=>row.submitted_email===actors.carrierB.login);
  assert.ok(first&&second);
  const notice=ok(await call('carrierA','/api/carrier')).notifications.find(row=>row.round_id===round);assert.ok(notice);
  const selection={id:notice.id,bidId:first.id,requestId:randomUUID(),revision:0,reason:'Synthetic preliminary choice',expected:first};
  const timing={durationMinutes:47,idleMinutes:9},body={action:'create',order,sourceRound:round,currency:'USD',timing};
  assert.equal((await call('carrierA','/api/tenders',body)).status,403);
  await awaitIntake(order,round);
  const before=await call('owner','/api/tenders',body);assert.equal(before.status,409);
  const pre=ok(await call('owner','/api/offer-selection',{...selection,action:'preliminary'}));assert.equal(pre.preliminary,true);
  const eligible=ok(await call('owner','/api/tenders?eligible=1&order='+encodeURIComponent(order)+'&round='+encodeURIComponent(round)));
  assert.equal(eligible.awardSchemaReady,true);assert.ok(eligible.items.some(row=>row.round_id===round));
  const opened=ok(await call('owner','/api/tenders',body)),{id,protocol:protocolNumber}=opened;assert.ok(id&&protocolNumber);
  assert.equal(Date.parse(opened.hardDeadline)-Date.parse(opened.deadline),38*60000);
  assert.equal((await call('owner','/api/offer-selection',{...selection,action:'confirm',preliminaryId:pre.preliminaryId,requestId:randomUUID()})).status,409);
  for(const role of ['carrierA','carrierB'])assert.ok([403,404,409].includes((await call(role,'/api/task2',{order,action:'take'})).status),'Active auction cannot assign execution');
  assert.equal(ok(await call('owner','/api/offer-analysis')).selections.filter(row=>row.round_id===round).length,0);
  const offer={action:'offer',id,requestId:randomUUID(),amount:1490};
  assert.equal((await call('carrierB','/api/tenders',offer)).status,409);
  offer.amount=1480;
  const {offerId}=ok(await call('carrierB','/api/tenders',offer));assert.ok(offerId);
  assert.equal(ok(await call('carrierB','/api/tenders',offer)).offerId,offerId);
  ok(await call('owner','/api/tenders',{action:'close',id,reason:'Synthetic early close after both offers'}));
  const d=ok(await call('owner','/api/tenders?id='+id)),winner=d.item.participants.find(p=>p.login===actors.carrierB.login);assert.ok(winner);
  ok(await call('owner','/api/tenders',{action:'finalize',id,winner:winner.id,reason:'Synthetic lowest eligible offer'}));
  const protocol=ok(await call('owner','/api/tenders?protocol='+id));assert.equal(protocol.final,true);
  const {tender,offers,events}=protocol.protocol;
  assert.deepEqual([tender.id,tender.order_code,tender.protocol,tender.title,tender.winner,tender.currency],[id,order,protocolNumber,fixtureSummary,winner.id,body.currency]);
  const winningOffer=offers.find(row=>row.id===offerId);assert.equal(Number(winningOffer?.amount),offer.amount);assert.equal(winningOffer.participant_id,winner.id);assert.equal(winningOffer.decision,'accepted');
  const openedEvent=events.find(event=>event.type==='created');assert.deepEqual(openedEvent.detail.timing,timing);assert.equal(openedEvent.detail.preliminary_selection,pre.preliminaryId);assert.equal(openedEvent.detail.source_round_id,round);
  const finalEvent=events.filter(event=>event.type==='finalized');assert.equal(finalEvent.length,1);assert.equal(finalEvent[0].detail.offer_id,offerId);
  const selected=ok(await call('owner','/api/offer-analysis')).selections.filter(row=>row.round_id===round);assert.equal(selected.length,1);assert.equal(selected[0].bidId,second.id);assert.equal(Number(selected[0].bid.amount),offer.amount);assert.equal(selected[0].bid.submitted_email,actors.carrierB.login);
  const originals=ok(await call('owner','/api/data')).bids.filter(row=>row.round_id===round);
  assert.equal(Number(originals.find(row=>row.id===first.id).amount),1500);assert.equal(Number(originals.find(row=>row.id===second.id).amount),1600);
  assert.equal((await call('carrierA','/api/tenders?protocol='+id)).status,403);
  assert.equal((await call('carrierA','/api/task2?order='+encodeURIComponent(order))).status,403);
  ok(await call('carrierB','/api/task2',{order,action:'take'}));
  return {order,id,step:15,acceptedImprovement:a.amount-offer.amount,duplicateOfferProtected:true,final:true,protocol:protocolNumber,title:fixtureSummary,winningAmount:offer.amount,winningOffer:offerId,winner:winner.id,currency:body.currency,sourceRound:round,preliminaryWinnerChanged:true,originalBidsPreserved:true,executionBlockedDuringAuction:true,ownerTimingVerified:true,uniqueSourceAward:true};
 });
}catch(error){
 report.aborted={type:error.code||error.name};
 throw error;
}finally{
 // Certification is an independent real session/authorization scenario. Collect
 // its actual request receipts even if an earlier business fixture aborts.
 await check(sessionPolicyCheck,async()=>{
  const actor='certification', original=sessions[actor], replacements=[];
  const originalSession=await call(actor,'/api/session');
  assertQaSession(originalSession,'certification','QA_CERTIFICATION_ORIGINAL_SESSION');
  const before=await call(actor,'/api/site-monitor');
  assert.equal(before.status,403,'QA_CERTIFICATION_AUTHENTICATED_DENIAL');
  try{
   for(let i=0;i<2;i++){
    const {sessionToken}=ok(await call(actor,'/api/auth',{
     action:'login',login:actors[actor].login,password:process.env.QA_CERTIFICATION_PASSWORD
    }));
    assert.ok(/^[a-f0-9]{64}$/.test(sessionToken??'')&&sessionToken!==original&&!replacements.includes(sessionToken),
     'QA_CERTIFICATION_REPLACEMENT_SESSION');
    replacements.push(sessionToken);
   }
   const revokedSession=await call(actor,'/api/session');
   assertQaSession(revokedSession,null,'QA_CERTIFICATION_REVOKED_SESSION');
   const after=await call(actor,'/api/site-monitor');
   assert.equal(after.status,403,'QA_CERTIFICATION_REVOKED_DENIAL');
   for(const token of replacements){
    assertQaSession(await call(actor,'/api/session',undefined,'GET',token),'certification','QA_CERTIFICATION_ACTIVE_REPLACEMENT');
   }
   let failure;
   for(let i=0;i<3;i++){
    failure=await call(actor,'/api/auth',{action:'login',login:actors[actor].login,password:'Synthetic-deliberately-wrong-password'});
    assert.equal(failure.status,401);
   }
   assert.equal(failure.data.recoveryRequested,true);
   return {oldSessionRevoked:true,maximumActiveSessions:2,wrongAttempts:3,recoveryRequested:true,auditDenials:{
    before:{sessionRequestId:originalSession.context.requestId,requestId:before.context.requestId},
    after:{sessionRequestId:revokedSession.context.requestId,requestId:after.context.requestId}
   }};
  }finally{
   const cleanup=await Promise.allSettled(replacements.map(async token=>ok(await call(actor,'/api/auth',{action:'logout'},'POST',token))));
   assert.ok(cleanup.every(result=>result.status==='fulfilled'),'QA_CERTIFICATION_REPLACEMENT_CLEANUP');
  }
 });
 report.result=!report.aborted&&report.checks.length===8&&report.checks.every(c=>c.status==='PASS')?'PASS':'FAIL';if(report.result!=='PASS')process.exitCode=1;
 report.completedAt=new Date().toISOString();
 await mkdir('reports/isolated-rc',{recursive:true});
 await writeFile('reports/isolated-rc/business-api-real.json',JSON.stringify(report,null,2)+'\n');
 if(process.env.GITHUB_OUTPUT){
  const modeReady=businessDependencyReady(report,modeCheck),tenderReady=businessDependencyReady(report,tenderCheck);
  console.log('QA_DEPENDENT_FIXTURE_READINESS',JSON.stringify({MODE_MATRIX:modeReady,TENDER_PDF:tenderReady,failed:report.checks.filter(check=>check.status!=='PASS').map(check=>check.id),aborted:report.aborted?.type??null}));
  await appendFile(process.env.GITHUB_OUTPUT,`mode_ready=${modeReady}\ntender_ready=${tenderReady}\naudit_ready=${report.result==='PASS'}\n`);
 }
}
