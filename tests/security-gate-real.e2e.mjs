// Real isolated HTTP/Storage proof; no response fixtures and no production URLs.
import assert from'node:assert/strict';import{readFile,writeFile,mkdir}from'node:fs/promises';import{createHash,randomUUID}from'node:crypto';
import {readLock} from '../scripts/release/locked-release.mjs';
import {candidateRequiresRoleReports,ROLE_REPORT_SECURITY_ID} from '../scripts/release/locked-e2e-evidence.mjs';
const dir=process.env.QA_SCENARIO_STATE_DIR||'/tmp/freight-rc20261110-private',sessions=JSON.parse(await readFile(process.env.QA_SESSIONS_FILE||dir+'/sessions.json','utf8')),actors=JSON.parse(await readFile(process.env.QA_ACTORS_FILE||dir+'/actors.json','utf8'));
const base='https://ibclzdkxiozbzmniiygv.supabase.co/functions/v1/freight-api-qa-rc20261110';
const report={runId:process.env.GITHUB_RUN_ID,runAttempt:process.env.GITHUB_RUN_ATTEMPT,gate:'SECURITY-GATE-12NOV',startedAt:new Date().toISOString(),environment:'isolated-qa-rc20261110',mocks:false,checks:[],calls:[]};
const proof=JSON.parse(await readFile(process.env.QA_BROWSER_BACKEND_PROOF_FILE||'test/build-info.json','utf8'));const runtime=proof.function?proof:{function:'freight-api-qa-rc20261110',version:proof.stabilizationQa20261110.isolatedQaVersion,bundle:proof.stabilizationQa20261110.isolatedQaBundleSha256,sourceCommit:proof.stabilizationQa20261110.isolatedQaSourceCommit};report.runtime=runtime;assert.equal(runtime.function,'freight-api-qa-rc20261110');assert.match(runtime.bundle,/^[a-f0-9]{64}$/);
let state={nonce:Date.now()};try{state=JSON.parse(await readFile(dir+'/security-state.json','utf8'));}catch{}
const checkpoint=()=>writeFile(dir+'/security-state.json',JSON.stringify(state),{mode:0o600});await checkpoint();
const digest=b=>createHash('sha256').update(b).digest('hex');
async function call(actor,path,body){const response=await fetch(base+path+(path.includes('?')?'&':'?')+'forceFunctionRegion=eu-central-1',{method:body?'POST':'GET',headers:{Origin:'https://hakaru4i-afk.github.io',...(actor?{Authorization:'Bearer '+sessions[actor]}:{}),...(body&&!(body instanceof FormData)?{'Content-Type':'application/json'}:{})},body:body instanceof FormData?body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(45000)});const bytes=Buffer.from(await response.arrayBuffer());let data;try{data=JSON.parse(bytes);}catch{}report.calls.push({actor:actor||'anonymous',path:path.split('?')[0],method:body?'POST':'GET',status:response.status});return{status:response.status,data,bytes};}
async function check(id,fn){console.log('SECURITY_START',id);try{await fn();report.checks.push({id,result:'PASS'});console.log('SECURITY_PASS',id);}catch(e){let error=String(e.message).slice(0,1800);for(const token of Object.values(sessions))error=error.replaceAll(token,'[REDACTED]');report.checks.push({id,result:'FAIL',error});console.log('SECURITY_FAIL',id,JSON.stringify({error,lastCall:report.calls.at(-1)}));}}
const denied=r=>{assert.ok([401,403,404].includes(r.status),'Expected denial, actual HTTP '+r.status);assert.ok(r.bytes.length<1200,'Denial must contain no business data');};
const assertPrivate=(item,foreign)=>{const text=JSON.stringify(item);for(const marker of foreign.filter(Boolean))assert.ok(!text.includes(marker),'Foreign source field exposed');};
// Legacy single-participant tenders are retained read-only. New auctions must originate from a request with two accepted bids.
async function retainedExclusive(key,actor){
 const list=await call('owner','/api/tenders');assert.equal(list.status,200);
 const prefix='QA_ONLY_SG_'+key.toUpperCase()+'_';
 const found=list.data.items.find(x=>x.tender.order_code.startsWith(prefix)&&x.participants.length===1&&x.participants[0].login===actors[actor].login);
 assert.ok(found,'Retained isolated exclusive tender required: '+actor);
 return {id:found.tender.id,order:found.tender.order_code};
}
async function linkedMarket(kind,amountB){
 const protectedRun=process.env.GITHUB_WORKFLOW_REF==='hakaru4i-afk/freight-quotes-web/.github/workflows/isolated-qa-oidc-browser.yml@refs/heads/main';
 const runId=process.env.GITHUB_RUN_ID||'';
 if(protectedRun)assert.match(runId,/^\d{1,18}$/);
 const orderKey='marketOrder_'+kind;
 if(protectedRun&&!state[orderKey]){state[orderKey]='QA-CI-'+runId+'-SECURITY-'+randomUUID().slice(0,8).toUpperCase();await checkpoint();}
 const order=protectedRun?state[orderKey].toUpperCase():'QA_ONLY_SG_LINKED_'+state.nonce+'_'+kind+'_'+(process.env.GITHUB_RUN_ATTEMPT||'1');
 if(protectedRun)assert.match(order,/^QA-CI-\d{1,18}-SECURITY-[A-F0-9]{8}$/,'Canonical synthetic request code required');
 console.log('SECURITY_FIXTURE_START',kind);
 const list=await call('owner','/api/tenders');assert.equal(list.status,200);
 const existing=list.data.items.find(x=>x.tender.order_code===order);
 if(existing)return {id:existing.tender.id,order};
 const ok=(r,operation)=>{assert.equal(r.status,200,operation+': '+String(r.data?.error||''));return r.data;};
 // A fresh linked market must use eligible dedicated synthetic carriers.
 for(const actor of ['carrierA','carrierB']){
  const login=actors[actor].login;
  assert.equal(login,'rc20261110-'+actor.toLowerCase());
  const policyPath='/api/service-level?login='+encodeURIComponent(login);
  const current=ok(await call('owner',policyPath),'read fixture policy');
  assert.equal(current.policy.login,login);assert.equal(current.policy.blocked,false,'SECURITY_FIXTURE_CARRIER_BLOCKED:'+actor);
  if(current.policy.score<85){
   assert.ok(protectedRun&&runtime.function==='freight-api-qa-rc20261110','PROTECTED_QA_SCORE_PREPARATION_REQUIRED');
   const requestId=randomUUID();
   ok(await call('owner','/api/service-level',{login,action:'set_score',value:90,expectedRevision:current.revision,requestId,reason:'Prepare dedicated synthetic privacy auction carrier'}),'prepare fixture carrier score');
   const confirmed=ok(await call('owner',policyPath),'verify fixture score');
   assert.equal(confirmed.policy.score,90);assert.ok(confirmed.corrections.some(c=>c.id===requestId&&c.action==='set_score'));
  }
  const {policy}=ok(await call('owner',policyPath),'verify fixture eligibility');
  assert.ok(policy.score>=85&&policy.tenderEligible===true&&!policy.blocked,'SECURITY_FIXTURE_CARRIER_NOT_ELIGIBLE:'+actor);
 }
 const form=new FormData();form.set('order',order);form.append('files',new Blob(['Synthetic QA privacy source']),'qa-security-source.txt');
 ok(await call('owner','/api/documents',form),'upload');
 const deadline=new Date(Date.now()+3*60000+3*3600000).toISOString().slice(0,16);
 const logistics={sender_contact:'Synthetic QA sender',origin:'Brest, Belarus',destination:'Minsk, Belarus',cargo:'Synthetic QA pallets',volume:'12.5',weight:'1250',ready_date:'2099-12-01',incoterm:'EXW',incoterm_place:'Brest warehouse',dangerous_goods:'no'};
 const {round}=ok(await call('owner','/api/requests',{order,summary:'Synthetic isolated QA security auction',deadline,bitrixTask:'910001',logistics}),'create source request');
 assert.ok(round);
 for(const [actor,amount] of [['carrierA',1000],['carrierB',amountB]]){
  const quote={mode:'Авто',currency:'USD',amount,pickup:'2099-12-05',days:21,insurance:'Включено',includes:'Transport and documents',extras:'No extras',validUntil:'2099-12-20',incotermPlace:'Brest warehouse',dangerousGoods:'no',note:'PRIVATE_TERMS_'+actor+'_'+state.nonce,requestId:randomUUID()};
  ok(await call(actor,'/api/quote',{order,carrier:'Synthetic '+actor,contact:'Synthetic QA contact',consent:true,variants:[quote]}),'submit source bid');
 }
 const initial=ok(await call('owner','/api/data'),'read source bids').bids.filter(b=>b.round_id===round);
 assert.equal(initial.length,2);
 for(const bid of initial)ok(await call('owner','/api/review',{id:bid.id,decision:'accepted'}),'accept source bid');
 const bids=ok(await call('owner','/api/data'),'read accepted source bids').bids.filter(b=>b.round_id===round);
 assert.equal(bids.length,2,'SECURITY_FIXTURE_REQUIRES_TWO_SOURCE_BIDS');
 assert.deepEqual(bids.map(b=>b.submitted_email).sort(),[actors.carrierA.login,actors.carrierB.login].sort());
 assert.ok(bids.every(b=>b.decision==='accepted'),'SECURITY_FIXTURE_BIDS_NOT_ACCEPTED');
 const bid=bids.find(b=>b.submitted_email===actors.carrierA.login);
 const notice=ok(await call('carrierA','/api/carrier'),'read notification').notifications.find(n=>n.round_id===round);
 assert.ok(bid&&notice);
 console.log('SECURITY_FIXTURE_BIDS_ACCEPTED',kind);
 if(protectedRun){
  // Existing broker restricts this to the current isolated run's own synthetic order.
  const identityUrl=new URL(process.env.ACTIONS_ID_TOKEN_REQUEST_URL);
  assert.equal(identityUrl.protocol,'https:');identityUrl.searchParams.set('audience','freight-isolated-qa-credentials');
  const identityResponse=await fetch(identityUrl,{headers:{Authorization:'Bearer '+process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN},signal:AbortSignal.timeout(30000)});
  assert.equal(identityResponse.status,200);const identity=(await identityResponse.json()).value;assert.ok(identity);
  const expire=await fetch('https://ibclzdkxiozbzmniiygv.supabase.co/functions/v1/freight-qa-credential-broker',{method:'POST',headers:{Authorization:'Bearer '+identity,'Content-Type':'application/json'},body:JSON.stringify({action:'expire_fixture_deadline',actor:'owner',order}),redirect:'error',signal:AbortSignal.timeout(45000)});
  const expiration=await expire.json();assert.equal(expire.status,200,'Security fixture deadline broker rejected request: '+String(expiration.error||'unknown'));assert.equal(expiration.fixtureExpired,true);
  const source=ok(await call('owner','/api/requests?order='+encodeURIComponent(order)),'read expired deadline');assert.equal(source.request.round_id,round);assert.equal(source.closed,true,'Synthetic intake must actually be closed');
 }else{
  const limit=Date.now()+4*60000;
  for(;;){const source=ok(await call('owner','/api/requests?order='+encodeURIComponent(order)),'read deadline');assert.equal(source.request.round_id,round);if(source.closed===true)break;assert.ok(Date.now()<limit,'Privacy fixture intake did not close');await new Promise(resolve=>setTimeout(resolve,3000));}
 }
 console.log('SECURITY_FIXTURE_INTAKE_CLOSED',kind);
 const pre=ok(await call('owner','/api/offer-selection',{action:'preliminary',id:notice.id,bidId:bid.id,requestId:randomUUID(),revision:0,reason:'Synthetic QA security preliminary selection',expected:bid}),'preliminary selection');
 assert.equal(pre.preliminary,true);
 const source=ok(await call('owner','/api/requests?order='+encodeURIComponent(order)),'verify source lifecycle');
 assert.equal(source.request.round_id,round);assert.equal(source.request.lifecycle_state,'active');assert.equal(source.closed,true);
 const eligible=ok(await call('owner','/api/tenders?eligible=1&order='+encodeURIComponent(order)+'&round='+encodeURIComponent(round)),'read actual auction eligibility');
 assert.equal(eligible.awardSchemaReady,true);
 assert.ok(eligible.items.some(row=>row.round_id===round),'SECURITY_FIXTURE_AUCTION_SOURCE_NOT_ELIGIBLE:'+order);
 const opened=ok(await call('owner','/api/tenders',{action:'create',order,sourceRound:round,currency:'USD',timing:{durationMinutes:47,idleMinutes:0}}),'open linked auction');
 assert.ok(opened.id);
 const full=ok(await call('owner','/api/tenders?id='+opened.id),'read linked auction').item;
 assert.equal(full.participants.length,2);assert.equal(full.offers.length,2);
 assert.ok(full.events.some(e=>e.type==='created'&&e.detail?.source_round_id===round));
 return {id:opened.id,order,round};
}
async function supplier(actor){const key='supply_'+actor;if(!state[key]){state[key]={requestId:randomUUID(),order:'QA_ONLY_SG_SUPPLY_'+actor.toUpperCase()+'_'+state.nonce};await checkpoint();}const record=state[key];if(!record.id){const form=new FormData();for(const[k,v]of Object.entries({action:'create',order:record.order,supplier:actors[actor].login,requestId:record.requestId,kind:'proforma'}))form.set(k,v);form.set('file',new Blob([Buffer.from('SYNTHETIC QA signed proforma '+actor+' '+state.nonce+'\n')],{type:'text/plain'}),'qa-signed-proforma.txt');const r=await call('owner','/api/supplier-orders',form);assert.equal(r.status,200);record.id=r.data.id;await checkpoint();}return record;}
const health=await call(null,'/health');assert.equal(health.status,200);assert.equal(health.data.qaRun,'rc20261110');assert.equal(health.data.projectRef,'ibclzdkxiozbzmniiygv');for(const a of ['owner','carrierA','carrierB','supplier','supplierB','ved','logistic'])assert.ok(sessions[a]&&actors[a]);
let exclusiveA,exclusiveB,supplyA,supplyB,market,cancelMarket;
await check('fixtures-real-owner-assignments',async()=>{exclusiveA=await retainedExclusive('exclusiveA','carrierA');exclusiveB=await retainedExclusive('exclusiveB','carrierB');supplyA=await supplier('supplier');supplyB=await supplier('supplierB');market=await linkedMarket('CLOSE_TIE_V2',1000);cancelMarket=await linkedMarket('CANCEL_V2',900);});
if(exclusiveA&&exclusiveB)for(const[actor,mine,foreign]of [['carrierA',exclusiveA,exclusiveB],['carrierB',exclusiveB,exclusiveA]])await check(actor+'-cross-id-list-export-notifications',async()=>{assert.equal((await call(actor,'/api/tenders?id='+mine.id)).status,200);for(const path of ['/api/tenders?id='+foreign.id,'/api/tenders?protocol='+foreign.id,'/api/requests?order='+foreign.order,'/api/documents?order='+foreign.order,'/api/bids?id='+foreign.id])denied(await call(actor,path));for(const path of ['/api/tenders','/api/tenders?search='+foreign.order+'&export=csv','/api/carrier','/api/chats']){const r=await call(actor,path);assert.ok([200,403].includes(r.status),'Unexpected isolation status: '+path);if(r.status===403){denied(r);assertPrivate(r.bytes.toString('utf8'),[foreign.id,foreign.order]);}else{assert.ok(r.data&&typeof r.data==='object');assertPrivate(r.data,[foreign.id,foreign.order]);}}denied(await call(actor,'/api/tenders',{action:'offer',id:foreign.id,requestId:randomUUID(),amount:100,days:5,terms:'Must not be inserted'}));});
if(supplyA&&supplyB)for(const[actor,mine,foreign]of [['supplier',supplyA,supplyB],['supplierB',supplyB,supplyA]])await check(actor+'-cross-supplier-order-files-chat-export',async()=>{const own=await call(actor,'/api/supplier-orders?id='+mine.id);assert.equal(own.status,200);assert.ok(own.data.files.length);const ownFile=await call(actor,'/api/supplier-files?id='+own.data.files[0].id);assert.equal(ownFile.status,200);assert.equal(digest(ownFile.bytes),digest(Buffer.from('SYNTHETIC QA signed proforma '+actor+' '+state.nonce+'\n')));const other=await call('owner','/api/supplier-orders?id='+foreign.id);assert.equal(other.status,200);for(const path of ['/api/supplier-orders?id='+foreign.id,'/api/supplier-orders?id='+foreign.id+'&chat=1','/api/supplier-files?id='+other.data.files[0].id])denied(await call(actor,path));const exported=await call(actor,'/api/reports?order='+foreign.order);if(exported.status===200){assertPrivate(exported.data,[foreign.id,foreign.order,other.data.files[0].id]);assert.equal(exported.data.users.length,0);assert.ok(exported.data.rows.every(row=>row.person===actors[actor].login));}else denied(exported);for(const path of ['/api/supplier-orders','/api/supplier-orders?search='+foreign.order+'&export=csv']){const r=await call(actor,path);assert.equal(r.status,200);assertPrivate(r.data,[foreign.id,foreign.order,other.data.files[0].id]);assert.equal(r.data.users.length,0);assert.equal(r.data.notifications.length,0);}denied(await call(actor,'/api/supplier-orders',{action:'chat_send',id:foreign.id,body:'Must not be sent',requestId:randomUUID()}));});
// Linked auctions deliberately expose company names and accepted prices, never the
// underlying foreign participant, offer, contact or commercial-source records.
function assertAuctionPrivacy(full,actor,item){
 const foreign=full.participants.find(p=>p.login!==actors[actor].login);
 const own=full.participants.find(p=>p.login===actors[actor].login);
 assert.ok(foreign&&own);
 const foreignOffers=full.offers.filter(o=>o.participant_id===foreign.id);
 const markers=[foreign.id,foreign.login,...foreignOffers.flatMap(o=>[o.id,...full.offers.some(x=>x.participant_id===own.id&&x.terms===o.terms)?[]:[o.terms]])];
 const {publicAuction,...privateView}=item;
 assertPrivate(privateView,[...markers,foreign.name]);
 assert.equal(item.participants.length,1);
 assert.equal(item.participants[0].id,own.id);
 assert.ok(item.offers.every(o=>o.participant_id===own.id));
 const linked=full.events.some(e=>e.type==='created'&&e.detail?.source_round_id);
 if(linked&&full.tender.status!=='cancelled'){
  assert.ok(publicAuction,'Expected named linked-auction public history');
  assert.deepEqual(Object.keys(publicAuction).sort(),['companies','currency','history','leader','minimum','step','winner']);
  assert.deepEqual([...publicAuction.companies].sort(),full.participants.map(p=>p.name).sort());
  const expected=full.offers.filter(o=>(o.decision??'accepted')==='accepted'&&![0,'0',false].includes(o.currently_eligible)&&Number.isFinite(Number(o.amount))&&Number(o.amount)>0).sort((a,b)=>a.seq-b.seq).map(o=>({company:full.participants.find(p=>p.id===o.participant_id).name,amount:Number(o.amount),currency:full.tender.currency,created:o.created,kind:o.kind==='initial'?'initial':'bid'}));
  assert.deepEqual(publicAuction.history,expected);
  assert.equal(publicAuction.winner,full.tender.status==='finalized'?full.participants.find(p=>p.id===full.tender.winner)?.name??null:null);
  assertPrivate(publicAuction,markers);
 }else assert.equal(publicAuction,undefined);
}
async function readMarket(fixture){
 const r=await call('owner','/api/tenders?id='+fixture.id);assert.equal(r.status,200);return r.data.item;
}
if(market&&cancelMarket)await check('active-tender-minimal-anonymous-exception',async()=>{
 for(const fixture of [market,cancelMarket]){
  const full=await readMarket(fixture);assert.equal(full.tender.status,'active','A fresh active fixture is required');assert.equal(full.participants.length,2);assert.equal(full.offers.length,2);
  for(const actor of ['carrierA','carrierB']){
   const r=await call(actor,'/api/tenders?id='+fixture.id+'&export=csv');assert.equal(r.status,200);const d=r.data.item;
   assertAuctionPrivacy(full,actor,d);assert.equal(d.competitionVisible,true);assert.equal(d.competition.length,1);assert.deepEqual(Object.keys(d.competition[0]).sort(),['amount','currency','rank','step']);
   denied(await call(actor,'/api/tenders?protocol='+fixture.id));
  }
 }
});
if(market&&cancelMarket)await check('closed-and-cancelled-tenders-revoke-exception',async()=>{
 // A tied minimum has no automatic award and remains closed. Cancellation is a separate non-tied auction.
 let full=await readMarket(market);assert.equal(full.tender.status,'active');
 const close=await call('owner','/api/tenders',{action:'close',id:market.id,reason:'Synthetic security closure check'});assert.equal(close.status,200);
 full=await readMarket(market);assert.equal(full.tender.status,'closed');assert.ok(!full.tender.winner);
 for(const actor of ['carrierA','carrierB']){
  const r=await call(actor,'/api/tenders?id='+market.id);assert.equal(r.status,200);assertAuctionPrivacy(full,actor,r.data.item);
  assert.deepEqual(r.data.item.competition,[]);assert.equal(r.data.item.best,null);assert.equal(r.data.item.competitionVisible,false);
 }
 const before=await readMarket(cancelMarket);assert.equal(before.tender.status,'active');
 const round=before.events.find(e=>e.type==='created')?.detail?.source_round_id;assert.ok(round);
 const dataBefore=await call('owner','/api/data');assert.equal(dataBefore.status,200);
 const original=dataBefore.data.bids.filter(b=>b.round_id===round);assert.equal(original.length,2);const analysisBefore=await call('owner','/api/offer-analysis');assert.equal(analysisBefore.status,200);assert.equal(analysisBefore.data.selections.filter(x=>x.round_id===round).length,0);const preBefore=analysisBefore.data.preselections.filter(x=>x.round_id===round);assert.equal(preBefore.length,1);assert.equal(preBefore[0].auctionActive,true);
 const noReason=await call('owner','/api/tenders',{action:'cancel',id:cancelMarket.id,reason:''});assert.equal(noReason.status,400);assert.equal(noReason.data.error,'AUCTION_CANCEL_REASON_REQUIRED');
 assert.equal((await readMarket(cancelMarket)).tender.status,'active');
 const cancelled=await call('owner','/api/tenders',{action:'cancel',id:cancelMarket.id,reason:'Synthetic security cancellation check'});assert.equal(cancelled.status,200);
 full=await readMarket(cancelMarket);assert.equal(full.tender.status,'cancelled');assert.ok(!full.tender.winner);
 assert.ok(full.events.some(e=>e.type==='cancelled'&&e.detail.source_round_id===round&&e.detail.reason==='Synthetic security cancellation check'));
 assert.deepEqual(full.offers.map(o=>o.id).sort(),before.offers.map(o=>o.id).sort());
 const dataAfter=await call('owner','/api/data');assert.equal(dataAfter.status,200);
 const remaining=dataAfter.data.bids.filter(b=>b.round_id===round);assert.deepEqual(remaining.map(b=>[b.id,b.amount,b.decision]).sort(),original.map(b=>[b.id,b.amount,b.decision]).sort());
 const analysisAfter=await call('owner','/api/offer-analysis');assert.equal(analysisAfter.status,200);assert.equal(analysisAfter.data.selections.filter(x=>x.round_id===round).length,0);const preAfter=analysisAfter.data.preselections.filter(x=>x.round_id===round);assert.deepEqual(preAfter,preBefore.map(x=>({...x,auctionActive:false})));
 for(const actor of ['carrierA','carrierB']){
  const r=await call(actor,'/api/tenders?id='+cancelMarket.id);assert.equal(r.status,200);assertAuctionPrivacy(full,actor,r.data.item);
  assert.deepEqual(r.data.item.competition,[]);assert.equal(r.data.item.best,null);assert.equal(r.data.item.competitionVisible,false);
 }
});
await check('finalized-tender-retains-only-own-source-records',async()=>{
 const all=await call('owner','/api/tenders');assert.equal(all.status,200);
 const item=all.data.items.find(x=>x.tender.status==='finalized'&&['carrierA','carrierB'].every(a=>x.participants.some(p=>p.login===actors[a].login)));assert.ok(item,'Existing finalized real tender fixture required');
 const full=await readMarket({id:item.tender.id});
 for(const actor of ['carrierA','carrierB']){const r=await call(actor,'/api/tenders?id='+item.tender.id);assert.equal(r.status,200);assertAuctionPrivacy(full,actor,r.data.item);assert.deepEqual(r.data.item.competition,[]);assert.equal(r.data.item.best,null);}
});
await check('addressed-logistic-no-ved-authority-or-unrelated-shipment',async()=>{
 const access=await call('logistic','/api/access');assert.equal(access.status,200);assert.equal(access.data.access.addressedOnly,true);assert.ok(!access.data.access.permissions.includes('execution.review'));const list=await call('logistic','/api/task2');assert.equal(list.status,200);assert.equal(list.data.addressedOnly,true);
 for(const own of list.data.items){const detail=await call('logistic','/api/task2?order='+encodeURIComponent(own.order_code));assert.equal(detail.status,200);assert.equal(detail.data.addressedOnly,true);assert.ok(!('amount' in detail.data.shipment));assert.ok(!('carrier_login' in detail.data.shipment));assert.deepEqual(detail.data.messages,[]);assert.ok(detail.data.tasks.every(t=>t.task_type==='ved_request_logistic'&&t.assigned_login===actors.logistic.login));}
 const all=await call('owner','/api/task2');assert.equal(all.status,200);const foreign=all.data.items.find(i=>!list.data.items.some(o=>o.order_code===i.order_code));assert.ok(foreign,'Unassigned shipment fixture required');denied(await call('logistic','/api/task2?order='+encodeURIComponent(foreign.order_code)));denied(await call('logistic','/api/task2',{order:foreign.order_code,action:'manual_pto_review',reason:'Must never create a VED review',evidence:'Not authorized'}));for(const path of ['/api/chats','/api/requests','/api/registry','/api/task2?logistic_recipients=1'])denied(await call('logistic',path));const feed=await call('logistic','/api/pending-tasks');assert.equal(feed.status,200);assert.ok(feed.data.items.every(t=>t.assigned_login===actors.logistic.login));
});
await check('supplier-ved-logistic-anonymous-cannot-open-tender-data',async()=>{for(const actor of ['supplier','supplierB','ved','logistic',null])for(const path of ['/api/tenders','/api/tenders?id='+(market?.id||exclusiveA?.id),'/api/tenders?protocol='+(market?.id||exclusiveA?.id)])denied(await call(actor,path));for(const path of ['/api/requests','/api/supplier-orders','/api/chats','/api/registry'])denied(await call(null,path));});
// Role reporting acceptance on the exact protected candidate. No production data,
// mock identities or new credentials. Use the existing synthetic actors and fixtures.
if(candidateRequiresRoleReports(readLock().frontendSha))await check(ROLE_REPORT_SECURITY_ID,async()=>{
 const expected={owner:'owner',carrierA:'carrier',carrierB:'carrier',ved:'logistic',logistic:'logistic',supplier:'supplier',supplierB:'supplier',designer:'designer',content:'content',purchasing:'purchasing',certification:'certification'};
 const snapshots=new Map(),reports=new Map();
 denied(await call(null,'/api/reports'));
 for(const [actor,role] of Object.entries(expected)){
  assert.ok(sessions[actor]&&actors[actor],'REPORT_ACTOR_MISSING:'+actor);
  const access=await call(actor,'/api/access');assert.equal(access.status,200,'REPORT_ACCESS_READ:'+actor);
  const allowed=actor==='owner'||access.data.access.permissions.includes('reports.read');
  const res=await call(actor,'/api/reports');
  if(!allowed){
   denied(res);
   denied(await call(actor,'/api/reports',{action:'snapshot',filters:{archive:true}}));
   // Only the deliberately restricted addressed Logistic profile is expected to lack this permission.
   assert.equal(actor,'logistic','REPORT_PERMISSION_MISSING:'+actor);
   continue;
  }
  assert.equal(res.status,200,'REPORT_READ:'+actor);
  const d=res.data;assert.equal(d.role,role);assert.equal(d.viewer,actors[actor].login);
  assert.equal(d.owner,actor==='owner');assert.ok(Array.isArray(d.rows)&&Array.isArray(d.sources));
  assert.equal(new Set(d.rows.map(row=>row.id)).size,d.rows.length,'REPORT_DUPLICATE_ID:'+actor);
  if(actor!=='owner')assert.deepEqual(d.users,[]);
  if(['carrier','supplier'].includes(role))assert.ok(d.rows.every(row=>row.person===actors[actor].login),'REPORT_FOREIGN_PERSON:'+actor);
  if(['designer','content','purchasing','certification'].includes(role)){
   const type=role==='designer'?'designer':role+'_assignment';
   assert.ok(d.rows.every(row=>row.type===type&&(row.person===actors[actor].login||!row.person)),'REPORT_FOREIGN_ROLE_OR_PERSON:'+actor);
  }
  const created=await call(actor,'/api/reports',{action:'snapshot',filters:{archive:true}});
  assert.equal(created.status,200,'REPORT_SNAPSHOT_CREATE:'+actor);
  assert.match(created.data.id,/^[a-f0-9-]{36}$/i);
  assert.deepEqual(created.data.rows.map(row=>row.id).sort(),d.rows.map(row=>row.id).sort(),'REPORT_SNAPSHOT_ROWS:'+actor);
  const q='/api/reports?snapshot='+encodeURIComponent(created.data.id);
  const saved=await call(actor,q);assert.equal(saved.status,200,'REPORT_SNAPSHOT_READ:'+actor);
  assert.deepEqual(saved.data.rows,created.data.rows,'REPORT_SNAPSHOT_DATA:'+actor);
  const pdf=await call(actor,q+'&format=pdf');assert.equal(pdf.status,200,'REPORT_PDF:'+actor);
  assert.equal(pdf.bytes.subarray(0,5).toString(),'%PDF-','REPORT_PDF_MAGIC:'+actor);
  snapshots.set(actor,q);reports.set(actor,d);
 }
 // Cross-company pairs plus every actor against a different Owner/non-Owner snapshot.
 // Bound the number of HTTP requests to keep the existing protected run within its lease.
 const cross=new Set();
 const pair=(a,b)=>{if(snapshots.has(a)&&snapshots.has(b)&&a!==b)cross.add(a+':'+b);};
 for(const actor of snapshots.keys()){pair(actor,'owner');pair('owner',actor);}
 for(const [a,b] of [['carrierA','carrierB'],['supplier','supplierB'],['content','purchasing'],['purchasing','certification'],['designer','content']]){pair(a,b);pair(b,a);}
 for(const key of cross){const [actor,other]=key.split(':'),foreign=snapshots.get(other);denied(await call(actor,foreign));denied(await call(actor,foreign+'&format=pdf'));}

 if(supplyA&&supplyB)for(const [actor,mine,foreign]of [['supplier',supplyA,supplyB],['supplierB',supplyB,supplyA]]){
  const d=reports.get(actor);assert.ok(d.rows.some(row=>row.order===mine.order),'REPORT_OWN_SUPPLIER_FIXTURE:'+actor);
  assertPrivate(d,[foreign.order,foreign.id]);
 }
 for(const [actor,foreign] of [['carrierA',exclusiveB],['carrierB',exclusiveA]]){
  const d=reports.get(actor);assert.ok(d.rows.length,'REPORT_OWN_CARRIER_FIXTURE:'+actor);
  if(foreign)assertPrivate(d,[foreign.id,foreign.order]);
 }
 const all=reports.get('owner');assert.ok(all?.users?.length&&all.rows.length,'OWNER_REPORT_GLOBAL_FIXTURE');
 for(const actor of ['content','purchasing','certification']){
  const d=reports.get(actor),type=actor+'_assignment';
  const visible=new Set(all.rows.filter(row=>row.type===type&&(row.person===actors[actor].login||!row.person)).map(row=>row.id));
  assert.ok(d.rows.every(row=>visible.has(row.id)),'REPORT_ASSIGNMENT_OUTSIDE_OWNER_SOURCE:'+actor);
 }
 console.log('ROLE_REPORT_REAL_EXPORT_SCOPE_PASS',snapshots.size);
});
await mkdir('reports/isolated-rc',{recursive:true});report.completedAt=new Date().toISOString();report.result=report.checks.some(x=>x.result==='FAIL')?'FAIL':'PASS';await writeFile('reports/isolated-rc/security-gate-real.json',JSON.stringify(report,null,2)+'\n');if(report.result!=='PASS')process.exitCode=1;
