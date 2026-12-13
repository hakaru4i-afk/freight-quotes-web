import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {createHash} from 'node:crypto';
import {task25} from '../../scripts/release/locked-qa-task25.mjs';
import {carryFiles,originalRun,originalSha} from './task25-continuation.mjs';

const hash='a'.repeat(64),start=Date.UTC(2026,11,12,20);
const iso=n=>new Date(n).toISOString();
const truth=(...keys)=>Object.fromEntries(keys.map(k=>[k,true]));
const actors=['owner','carrierA','carrierB','ved','logistic','supplier','supplierB','designer','content','purchasing','certification'];
export function mixedCompilerFixture(dir,originalFixtureDir){
 const sourceDir=join(dir,'source'),currentDir=join(dir,'current');
 const historical=originalFixtureDir?JSON.parse(readFileSync(join(originalFixtureDir,'full-retry-source.json'),'utf8')):null;
 const lock=historical?.lock??{frontendSha:task25.frontendSha,backendSha:task25.backendSha};
 const runtime={...lock,function:task25.api,stagingUrl:task25.browserSite,frontendTransport:'RUNNER_FROZEN_GIT',
  qaDataSchema:task25.schema,qaStorageBucket:task25.bucket,bundle:hash,version:1,sourceCommit:lock.backendSha,qaEntrySha256:hash,
  activeRuntimePair:{...lock,apiProject:task25.project,apiFunction:task25.api,apiDeploymentId:task25.project+'_01234567-89ab-cdef-0123-456789abcdef_1',environment:'staging',productionAuthorized:false},
  servedHashes:{'app.js':hash,'style.css':hash,'index.html':hash},...historical?.before,observedAt:iso(start+3600000)};
 const originalRuntime=historical?.before??{...runtime,observedAt:iso(start)};
 const after={...runtime,observedAt:iso(start+3600004)};
 const original={runId:originalRun,attempt:'1',workflowSha:originalSha,startedAt:start,endedAt:start+3600000};
 const run={runId:'49111111111',attempt:'1',workflowSha:'b'.repeat(40)};
 const manifest={original,files:{},carry:Object.keys(carryFiles)};
 const source={...original,reports:sourceDir,runtime:originalRuntime};
 const time=(old)=>({runId:old?originalRun:run.runId,runAttempt:'1',startedAt:iso(old?start+1:start+3600001),completedAt:iso(old?start+2:start+3600003)});
 const browser=(old,roles)=>{
  const r=old?originalRuntime:runtime;
  return {...time(old),frontendSha:r.frontendSha,backendSourceCommit:r.backendSha,backendFunction:r.function,backendVersion:r.version,
   backendBundle:r.bundle,sourceSite:r.stagingUrl,frontendTransport:'RUNNER_FROZEN_GIT',transport:'TLS_VERIFIED_REAL_HTTP',mocks:false,immutableSource:true,sourceTreeDirty:false,
   servedAssetHashes:r.servedHashes,roles:roles.map(role=>({...role,status:'PASS'})),
   calls:roles.map(({actor})=>({actor,path:'/api/synthetic',method:'GET',status:200}))};
 };
 const dirWrite=(file,data)=>{mkdirSync(dirname(file),{recursive:true});writeFileSync(file,data);};
 const save=(path,body,old=false)=>{
  const bytes=old&&originalFixtureDir?readFileSync(join(originalFixtureDir,'source',path)):Buffer.from(JSON.stringify(body));
  dirWrite(join(old?sourceDir:currentDir,path),bytes);
  if(old)manifest.files[path]=createHash('sha256').update(bytes).digest('hex');
 };
 const key=(actor,phase,prefix='isolated-rc')=>prefix+'/browser-results-'+actor+'-'+phase+'.json';
 const one=(actor,phase,extra,{old=false,prefix='isolated-rc'}={})=>save(key(actor,phase,prefix),browser(old,[{actor,...extra}]),old);
 const shipments=['sea','air','multimodal'].map(mode=>({order:mode,mode}));
 const tender={...truth('duplicateOfferProtected','preliminaryWinnerChanged','originalBidsPreserved','executionBlockedDuringAuction','ownerTimingVerified','uniqueSourceAward','final'),step:15,acceptedImprovement:20,winningAmount:1480,id:'id',order:'order',protocol:'protocol'};
 const business={
  required_fields_server_negatives:{serverRejectsMissingFields:true,rejectedFields:Array(8).fill('missing')},
  published_fields_files_and_incoterms_survive_owner_edit:{...truth('sourceFieldsAndIncotermPlacePreserved','staleEditDenied','ownerOnlyEdit','removedOnce'),bitrixNumbers:2,uploadedTogether:2,downloadedByRoles:3,sha256:hash},
  multiple_variants_currency_edit_and_stale_write:{...truth('replayDidNotDuplicate','sourceFieldsPreserved'),variants:2,currency:'EUR',staleWrite:409,forbiddenRoles:3},
  late_preparation_blocks_winner_and_submitted_offer_stays_reviewable:{...truth('winnerSelectedAfterSubmission','applicationClockUnchanged','lateBidDoesNotRestoreScore','onePenaltyEvent','qaPenaltyNeutralized'),lateVariants:2,activePreparationWinnerStatus:409},
  timely_refusal_requires_reason_and_never_penalizes_service_level:truth('emptyReasonDenied','ownerCannotImpersonateCarrier','resumedBeforeDeadline','timelyRefusalNoPenalty'),
  two_sessions_and_three_wrong_passwords:{...truth('oldSessionRevoked','recoveryRequested'),maximumActiveSessions:2,wrongAttempts:3},
  competitive_tender_step_final_protocol_and_role_guard:tender,
  sea_air_multimodal_shipments_retain_actual_tracking_without_guessed_coordinates:{shipments,...truth('unchangedReplay','roleDenials')},
 };
 const businessReport={...time(true),runtime:originalRuntime,frontendSha:lock.frontendSha,environment:'isolated-qa',mode:'AUTHENTICATED_QA_API',productionDataUsed:false,result:'PASS',calls:[{status:200}],
  checks:Object.entries(business).map(([id,evidence])=>({id,evidence,status:'PASS'}))};
 if(originalFixtureDir){
  const b=JSON.parse(readFileSync(join(originalFixtureDir,'source/isolated-rc/business-api-real.json'),'utf8'));
  Object.assign(tender,b.checks.find(c=>c.id==='competitive_tender_step_final_protocol_and_role_guard').evidence);
 }
 save('isolated-rc/business-api-real.json',businessReport,true);
 save('isolated-rc/business-fixture-preflight.json',{...time(true),runtime:originalRuntime},true);
 save('isolated-rc/browser-results-all-cabinet-smoke.json',browser(true,actors.map(actor=>({actor}))),true);
 const ids=['fixtures-real-owner-assignments','carrierA-cross-id-list-export-notifications','carrierB-cross-id-list-export-notifications','supplier-cross-supplier-order-files-chat-export','supplierB-cross-supplier-order-files-chat-export','active-tender-minimal-anonymous-exception','closed-and-cancelled-tenders-revoke-exception','finalized-tender-retains-only-own-source-records','addressed-logistic-no-ved-authority-or-unrelated-shipment','supplier-ved-logistic-anonymous-cannot-open-tender-data'];
 if(originalFixtureDir){
  const r=JSON.parse(readFileSync(join(originalFixtureDir,'source/isolated-rc/security-gate-real.json'),'utf8'));
  if(r.checks.some(c=>c.id==='role-reports-real-authorization-and-export'))ids.push('role-reports-real-authorization-and-export');
 }
 save('isolated-rc/security-gate-real.json',{...time(true),runtime:originalRuntime,result:'PASS',mocks:false,checks:ids.map(id=>({id,result:'PASS'}))},true);
 save('isolated-rc/browser-results-all-cabinet-read.json',browser(true,actors.map((actor,i)=>({actor,cabinetMatrixFailures:[],runtimeErrors:[],
  cabinetMatrix:Array.from({length:i<8?9:8},()=>({width:390,scroll:390,axe:{violations:[]},screenshotSha256:hash}))}))),true);
 save('isolated-rc/previous-production-ui-compatibility.json',{...time(true),runtime:originalRuntime,frontendSha:lock.frontendSha,result:'PASS',productionApiAccessed:false,productionWrites:false,roles:['owner','carrierA'].map(actor=>({actor,status:'PASS',readOnly:true})),calls:[{method:'GET'}]},true);
 one('owner','create',{publication:{http:200,recipients:2,bitrixNumbers:2,registrationNumber:'TR-1'},requiredFieldUiValidation:truth('numberOnlyDisabled','numberAndDeadlineDisabled'),fileInputs:1},{old:true});
 const quote={http:200,readbackVerified:true};
 one('carrierA','bid-csv',{quote,csvImport:truth('utf8Bom','invalidDateRejectedAtomically','previewConfirmed','importDidNotSubmit')},{old:true});
 one('carrierB','bid-xlsx',{quote,workbookImport:{status:'PASS',...truth('previewConfirmed','importDidNotSubmit')}},{old:true});
 one('carrierA','mode-matrix',{modeMatrix:shipments.map(x=>({...x,...truth('noGuessedCoordinates','reloadPreserved'),screenshots:Array(4).fill('image')}))},{old:true});
 save('isolated-rc/issue99-real-performance.json',{...time(false),status:'PASS',mocks:false,frontendSha:lock.frontendSha,backendSourceCommit:runtime.backendSha,backendVersion:runtime.version,backendBundle:runtime.bundle,roles:Array.from({length:3},()=>({samples:Array(15).fill({status:200}),p95Ms:30}))});
 const selection={winnerActor:'carrierA',uniqueWinnerReadback:true,comparedBids:2,notificationId:'n'};
 one('owner','select',{selection});one('carrierA','accept',{acceptance:{...truth('loserDenied','vedDeniedBefore','vedAvailableAfter'),http:200}});
 one('owner','cabinet-read',{tenderPdf:{status:'PASS',serverValuesVerifiedInPdf:true,tenderId:tender.id,order:tender.order,protocolNumber:tender.protocol,winningAmount:1480,final:true}});
 one('owner','alignment',{alignment:{processEditor:truth('reopened','approvedModelUnchanged')},publicSupport:truth('publicFormSubmitted','foreignReadsAndWritesDenied')});
 one('ved','ved-work',{sharedChat:{realRecipients:3,files:1,loserDenied:true}});
 one('ved','ved-verify',{persistence:{...truth('draftPreserved','reloadVerified'),submissionRequests:0}});
 one('logistic','logistic-document',{documentHandoff:truth('completed','wrongActorDenied','ptoReviewUnchanged')});
 one('logistic','logistic-security',{addressedSecurity:truth('retryDeduplicated','ptoUnchanged')});
 const nov={prefix:'nov14-published'},ord={prefix:'nov14-ordinary'};
 const rail=(actor,phase,nov14,opts=nov)=>one(actor,'nov14-'+phase,{nov14},opts);
 one('owner','select',{selection},nov);
 rail('carrierA','carrier',{...truth('futureRejected','fourReschedules','reloadPreserved'),weeklyRows:10,stationPoints:2,mutationsAfterReload:0,routeStops:4});
 rail('carrierA','stages',truth('stagesSaved')); rail('carrierA','claim-propose',truth('carrierProposed'));rail('carrierA','claim-fulfill',truth('freshOwnProofSubmitted'));
 rail('ved','remarks',{...truth('replayAndReloadDeduplicated','remarksDeliveredToThreeRoles'),sameOpenTask:'n'});
 rail('ved','approve',{approvedTask:'n'});
 rail('owner','start-review',{reviewTask:'n'});rail('owner','claim-open',truth('noticeSentWithoutFormalAct'));rail('owner','claim-approve',truth('exactProposalApproved'));rail('owner','claim-resolve',truth('claimSettledWithoutAutomaticShipmentCompletion'));
 rail('owner','finish',truth('completedAndArchived','dashboardAgrees'));rail('owner','approve-cost-revision',{finalCostApproved:truth('staleApprovalDenied')});
 rail('owner','finish',{...truth('completedAndArchived','dashboardAgrees'),ordinaryCompletion:truth('noContainer','explicitOwnerDecision','replayIdempotent','noClaim','carrierDenied')},ord);
 rail('owner','approve-cost',{finalCostApproved:truth('ownerOnly')},ord);
 return {source,manifest,currentDir,runtime,after,lock,run,startedAt:start+3600000,now:start+3600010,roleReports:ids.length===11};
}
