import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createStagingPair,stagingIdentityAssets,stagingPairBytes} from '../scripts/release/locked-qa-runtime.mjs';
import test from 'node:test';
import {fixtureSummary,latePenaltyCorrection,securityFixturePenaltyCorrection,businessDependencyReady,modeCheck,previousUiApiPath,previousUiSuppression,previousUiSessionRetryable,requireBusinessFixture,tenderCheck,browserRuntimeReceipt,isolatedHealthRequest,verifyBrowserHealth} from './helpers/isolated-qa-acceptance.mjs';
import {assertQaSession,expectAuditRequest,requireCertificationAuditEvidence,sessionPolicyCheck,verifyAuditRecord,requireChatSendAuditEvidence} from './helpers/isolated-qa-acceptance.mjs';

const runId = '45648242961';
const runAttempt = '2';
const runtime = {frontendSha: 'web', backendSha: 'api', bundle: 'digest'};
const source = {runId, runAttempt, runtime};
const business = {
  ...source, environment: 'isolated-qa', productionDataUsed: false,
  checks: [{id:tenderCheck, status:'PASS', evidence:{order:`QA-CI-${runId}-TENDER-ABCDEF12`}}, {id:modeCheck, status:'FAIL'}],
};

test('browser acceptance needs a successful fixture from the current run, attempt and runtime', () => {
  assert.equal(requireBusinessFixture(business,tenderCheck,source).order, `QA-CI-${runId}-TENDER-ABCDEF12`);
  for (const drift of [{runId:'1234'}, {runAttempt:'1'}, {runtime:{...runtime,bundle:'other'}}]) {
    assert.throws(() => requireBusinessFixture(business,tenderCheck,{...source,...drift}), /VERSION_MISMATCH:BUSINESS_FIXTURE_RUN/);
  }
  assert.throws(() => requireBusinessFixture(business,modeCheck,source), /DATA_FIXTURE_ERROR:BUSINESS_CHECK/);
  assert.throws(() => requireBusinessFixture({...business,productionDataUsed:true},tenderCheck,source));
});

const auditRun = {...source,runtime:{...runtime,function:'freight-api-qa-rc20261110',version:55}};
const requestId = index => `aaaaaaaa-aaaa-4aaa-8aaa-${String(index).padStart(12,'0')}`;
function certificationAuditFixture() {
  const calls = [
    {path:'/api/session',status:200,authenticated:true,role:'certification'},
    {path:'/api/site-monitor',status:403},
    {path:'/api/session',status:200,authenticated:false,role:null},
    {path:'/api/site-monitor',status:403},
  ].map((call,index)=>({...call,actor:'certification',method:'GET',requestId:requestId(index+1)}));
  const auditDenials = {
    before:{sessionRequestId:requestId(1),requestId:requestId(2)},
    after:{sessionRequestId:requestId(3),requestId:requestId(4)},
  };
  const evidence = {oldSessionRevoked:true,auditDenials};
  const report = {...auditRun,result:'PASS',environment:'isolated-qa',productionDataUsed:false,calls,
    checks:[{id:sessionPolicyCheck,status:'PASS',evidence}]};
  return {report,auditDenials};
}

test('certification audit needs both HTTP denials from the exact run, attempt and deployed pair', () => {
  const {report} = certificationAuditFixture();
  assert.deepEqual(requireCertificationAuditEvidence(report,auditRun),{before:requestId(2),after:requestId(4)});
  for (const drift of [{runId:'1234'},{runAttempt:'1'},...[
    {frontendSha:'other-web'},{backendSha:'other-api'},{function:'other-function'},{version:56},{bundle:'other-bundle'},
  ].map(value=>({runtime:{...auditRun.runtime,...value}}))]) {
    assert.throws(()=>requireCertificationAuditEvidence({...report,...drift},auditRun),/AUDIT_EVIDENCE_CONTEXT_MISMATCH/);
  }
  assert.throws(()=>requireCertificationAuditEvidence({...report,result:'FAIL'},auditRun),/CERTIFICATION_AUDIT_BUSINESS_REPORT_FAILED/);
  assert.throws(()=>requireCertificationAuditEvidence({...report,checks:[]},auditRun),/CERTIFICATION_AUDIT_CHECK_NOT_UNIQUE/);
  for (const phase of ['before','after']) {
    const fixture = certificationAuditFixture();
    delete fixture.auditDenials[phase];
    assert.throws(()=>requireCertificationAuditEvidence(fixture.report,auditRun),/CERTIFICATION_AUDIT_REQUEST_ID_MISSING/);
  }
});

test('certification audit rejects missing, substituted and reused request IDs', () => {
  const scenarios = [
    [({report})=>report.calls.splice(3,1), /CERTIFICATION_AUDIT_REQUEST_NOT_UNIQUE/],
    [({report})=>report.calls.push({...report.calls[1]}), /CERTIFICATION_AUDIT_REQUEST_NOT_UNIQUE/],
    [({report})=>{report.calls[3].actor='purchasing';}, /CERTIFICATION_AUDIT_REQUEST_MISMATCH/],
    [({report})=>{report.calls[2].authenticated=true;}, /CERTIFICATION_AUDIT_REVOKED_SESSION_MISMATCH/],
    [({report})=>{report.calls[1].status=401;}, /CERTIFICATION_AUDIT_DENIAL_MISMATCH/],
    [({auditDenials})=>{auditDenials.after.requestId=auditDenials.before.requestId;}, /CERTIFICATION_AUDIT_REQUEST_ID_REUSED/],
    [({auditDenials})=>{[auditDenials.before.requestId,auditDenials.after.requestId]=[auditDenials.after.requestId,auditDenials.before.requestId];}, /CERTIFICATION_AUDIT_DENIAL_ORDER/],
  ];
  for (const [alter, error] of scenarios) {
    const fixture = certificationAuditFixture();
    alter(fixture);
    assert.throws(()=>requireCertificationAuditEvidence(fixture.report,auditRun),error);
  }
  const required = new Map();
  expectAuditRequest(required,requestId(2),{label:'first'});
  assert.throws(()=>expectAuditRequest(required,requestId(2),{label:'second'}),/AUDIT_REQUEST_ID_REUSED/);
  assert.throws(()=>expectAuditRequest(required,undefined,{label:'missing'}),/AUDIT_REQUEST_ID_MISSING/);
});

test('server audit distinguishes the authenticated employee and the revoked session', () => {
  const identity = {login:'rc20261110-certification',role:'certification'};
  const actors = {certification:identity};
  const expected = {label:'certification',actor:'certification',path:'/api/site-monitor',status:403,
    kind:'denied',reasonCode:'ACCESS_DENIED',action:'get',phase:'access_denied'};
  const detail = {reasonCode:expected.reasonCode,phase:expected.phase};
  const row = {source:'server',path:expected.path,status:403,kind:'denied',action:'get'};
  const active = {...row,actor:identity.login,role:identity.role,detail:{...detail,effectiveRole:identity.role},request_id:requestId(2)};
  const revoked = {...row,actor:'',role:'',detail,request_id:requestId(4)};
  const authenticatedDenial = {...expected,sessionState:'authenticated'};
  const revokedDenial = {...expected,sessionState:'revoked'};
  assert.equal(verifyAuditRecord(active,authenticatedDenial,actors).actor,identity.login);
  assert.equal(verifyAuditRecord(revoked,revokedDenial,actors).actor,'');
  assert.throws(()=>verifyAuditRecord(active,revokedDenial,actors),/: actor/);
  assert.throws(()=>verifyAuditRecord(revoked,authenticatedDenial,actors),/: actor/);
  assert.throws(()=>verifyAuditRecord({...revoked,detail:{...detail,effectiveRole:identity.role}},revokedDenial,actors),/: effective role/);
  assert.throws(()=>verifyAuditRecord({...active,source:'client'},authenticatedDenial,actors),/: source/);
  assertQaSession({status:200,data:{authenticated:true,role:'supplier'}},'supplier','session');
  assert.throws(()=>assertQaSession({status:200,data:{authenticated:false,role:null}},'supplier','session'),/session/);
});

test('compatibility suppresses only the two expected background posts before any forwarding', () => {
  assert.equal(previousUiSuppression('POST','/api/site-events'), 'telemetry');
  assert.equal(previousUiSuppression('POST','/api/route-distance'), 'routeCalculation');
  for (const path of ['/api/route-distance/update', '/api/requests', '/api/task2', null]) assert.equal(previousUiSuppression('POST',path),null);
  assert.equal(previousUiSuppression('PATCH','/api/route-distance'),null);
  assert.equal(previousUiSuppression('GET','/api/route-distance'),null);
});

function lateFixture() {
  const order = `QA-CI-${runId}-LATE-ABCDEF12`;
  const round = '0f1d1ea3-61c8-4303-a724-d7cb84d9c845';
  const notificationId = '60ab8605-e6e0-4dc8-a95f-84e4e5c12084';
  const login = 'rc20261110-carriera';
  const event = {
    id:'581be892-49a6-451c-be28-f7cd34c7e95f', login, order_code:order, kind:'no_response', actor:'system',
    source_kind:'request', source_id:round, event_key:`response-missing:${notificationId}`, requested_delta:-3, delta:-3,
  };
  return {
    order, round, login, runId,
    request:{order_code:order, round_id:round, summary:fixtureSummary},
    notification:{order_code:order, round_id:round, summary:fixtureSummary, id:notificationId, recipient:login},
    ledger:{policy:{login}, events:[event], revision:7},
  };
}

test('forced deadline cleanup neutralizes the exact synthetic penalty with an idempotent audited action', () => {
  const fixture = lateFixture();
  const command = latePenaltyCorrection(fixture);
  assert.equal(command.action,'void_event');
  assert.equal(command.login,fixture.login);
  assert.equal(command.eventId,fixture.ledger.events[0].id);
  assert.equal(command.expectedRevision,7);
  assert.deepEqual(latePenaltyCorrection(fixture),command);
  const [event] = fixture.ledger.events;
  fixture.ledger.events = [{...event,corrected:true,original_delta:-3,requested_delta:0,delta:0}];
  const receipt = {id:command.requestId,event_id:event.id,login:fixture.login,revision:8,action:'void_event',value:0};
  fixture.ledger.corrections = [receipt];
  assert.equal(latePenaltyCorrection(fixture),null);
  fixture.ledger.corrections = [];
  assert.throws(() => latePenaltyCorrection(fixture), /QA_FIXTURE_CORRECTION_RECEIPT_MISSING/);
  fixture.ledger.corrections = [receipt,{...receipt,revision:9,action:'adjust_event'}];
  assert.throws(() => latePenaltyCorrection(fixture), /QA_FIXTURE_CORRECTION_RECEIPT_MISSING/);
  fixture.ledger.corrections = [receipt];
  fixture.ledger.events = [{...event,corrected:true,original_delta:-5,requested_delta:0,delta:0}];
  assert.throws(() => latePenaltyCorrection(fixture), /QA_PENALTY_PROVENANCE_MISMATCH/);
  fixture.ledger.events = [{...event,corrected:true,original_delta:-3,requested_delta:0,delta:-1}];
  assert.throws(() => latePenaltyCorrection(fixture), /QA_PENALTY_NOT_NEUTRALIZED/);
});

test('fixture cleanup rejects foreign requests, notifications, ledger identities and event provenance', () => {
  const fixture = lateFixture();
  assert.throws(() => latePenaltyCorrection({...fixture,runId:'1234'}), /CURRENT_QA_FIXTURE_REQUIRED/);
  assert.throws(() => latePenaltyCorrection({...fixture,login:'carrier'}), /UNAPPROVED_QA_CARRIER/);
  assert.throws(() => latePenaltyCorrection({...fixture,request:{...fixture.request,summary:'other'}}), /QA_REQUEST_PROVENANCE_MISMATCH/);
  assert.throws(() => latePenaltyCorrection({...fixture,notification:{...fixture.notification,recipient:'rc20261110-carrierb'}}), /QA_NOTIFICATION_PROVENANCE_MISMATCH/);
  assert.throws(() => latePenaltyCorrection({...fixture,ledger:{...fixture.ledger,policy:{login:'rc20261110-carrierb'}}}), /QA_LEDGER_ACCOUNT_MISMATCH/);
  const [event] = fixture.ledger.events;
  fixture.ledger.events = [{...event,source_id:event.id}];
  assert.throws(() => latePenaltyCorrection(fixture), /QA_PENALTY_PROVENANCE_MISMATCH/);
  fixture.ledger.events = [event,event];
  assert.throws(() => latePenaltyCorrection(fixture), /QA_MULTIPLE_FIXTURE_PENALTIES/);
  fixture.ledger.events = [];
  assert.equal(latePenaltyCorrection(fixture),null);
});

test('fixture policy preflight precedes Chromium and dependent checks cannot use a failed fixture', () => {
  const workflow = readFileSync('.github/workflows/isolated-qa-oidc-browser.yml','utf8');
  const preflight = workflow.indexOf('node tests/task12-business-api.e2e.mjs --preflight');
  assert.ok(preflight > workflow.indexOf('node tests/task12-ci-auth.mjs') && preflight < workflow.indexOf('npx playwright install'));
  assert.match(workflow,/id: mode_matrix\n\s+if: \(?env\.CUMULATIVE_MODE != 'true' && \(env\.PERFORMANCE_DIAGNOSTIC_RUN_ID == ''[^\n]+steps\.business_api\.outcome == 'success'/);
  assert.match(workflow,/id: tender_pdf\n\s+if: \(?env\.CUMULATIVE_MODE != 'true' && \(env\.PERFORMANCE_DIAGNOSTIC_RUN_ID == ''[^\n]+steps\.business_api\.outcome == 'success'/);
  assert.match(workflow,/name: Diagnose only the previous failed performance measurement\n\s+if: env\.CUMULATIVE_MODE != 'true' && \(env\.PERFORMANCE_DIAGNOSTIC_RUN_ID != ''/);
  assert.match(workflow,/name: Verify the same live runtime and compile 37 browser and API receipts\n\s+if: env\.CUMULATIVE_MODE != 'true' && \(env\.PERFORMANCE_DIAGNOSTIC_RUN_ID == ''/);
  assert.match(workflow,/name: Require every independent acceptance result before declaring success\n\s+id: qa_acceptance\n\s+if: env\.TASK25_RETRY_FROM == '' && env\.CUMULATIVE_MODE != 'true' && \(env\.PERFORMANCE_DIAGNOSTIC_RUN_ID == '' && \(always\(\) && env\.LOCKED_QA_DIR != ''\)/);
});


test('previous production compatibility routes the attested legacy or immutable slug to the isolated API',()=>{
 const host='https://ooclsrndeygojtofuyte.supabase.co/functions/v1/';
 const slug='freight-api-release-50cbee0bfac84e62b1eafee17012491e';
 for(const name of ['freight-api',slug]){
  for(const endpoint of ['session','data','carrier','site-events','route-distance']){
   assert.equal(previousUiApiPath(host+name+'/api/'+endpoint+'?forceFunctionRegion=eu-central-1',name),'/api/'+endpoint);
  }
  assert.equal(previousUiSuppression('POST',previousUiApiPath(host+name+'/api/site-events',name)),'telemetry');
  assert.equal(previousUiSuppression('POST',previousUiApiPath(host+name+'/api/route-distance',name)),'routeCalculation');
 }
 assert.equal(previousUiApiPath('https://hakaru4i-afk.github.io/api/data',slug),'/api/data');
 assert.equal(previousUiApiPath('https://hakaru4i-afk.github.io/freight-quotes-web/app.js',slug),null);
 assert.equal(previousUiApiPath('https://example.com/api/session',slug),null);
 for(const name of ['freight-api','freight-api-release-'+'a'.repeat(32),'freight-api-release-bad',slug+'-other']){
  assert.throws(()=>previousUiApiPath(host+name+'/api/session',slug),/PRODUCTION_API_ROUTE_MISMATCH/);
 }
 assert.throws(()=>previousUiApiPath(host+slug+'/health',slug),/PRODUCTION_API_ROUTE_MISMATCH/);
 assert.throws(()=>previousUiApiPath(host+slug+'/api/session','invalid'),/INVALID_PUBLISHED_API_SLUG/);
 const script=readFileSync('tests/production-previous-ui-compatibility.e2e.mjs','utf8');
 assert.match(script,/JSON\.parse\(manifest\)\.apiFunction/);
 assert.match(script,/previousUiApiPath\(u,publishedSlug\)/);
 assert.doesNotMatch(script,/\.split\('\/freight-api'\)/);
});

test('generated active staging receipt is reconstructed only from exact frozen source and attested deployment',t=>{
 const root=mkdtempSync(join(tmpdir(),'qa-receipt-'));t.after(()=>rmSync(root,{recursive:true,force:true}));mkdirSync(join(root,'test'));
 const project='ibclzdkxiozbzmniiygv',fn='freight-api-qa-rc20261110',sha='a'.repeat(40),backend='b'.repeat(40),build='c'.repeat(20),v='SH-01.30.59 v';
 const assets={'index.html':'index','app.js':'app','style.css':'css','build-info.json':{environment:'staging',primaryBusinessVersion:v,stagingAssetBuildId:build,version:build},'staging-manifest.json':{environment:'staging',primaryBusinessVersion:v},'site-status.json':{environment:'staging',version:build,release:{version:v}},'release-status.json':{version:v},'staging-transport-20261111.js':'LOCKED_STAGING_ISOLATION_V1'};
 for(const [n,x] of Object.entries(assets))writeFileSync(join(root,'test',n),typeof x==='string'?x:JSON.stringify(x));
 const lock={frontendSha:sha,backendSha:backend},deployment={project,function:fn,id:'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',version:55,bundle:'d'.repeat(64)};
 const pair=createStagingPair(lock,deployment,stagingIdentityAssets(root));
 const runtime={...lock,sourceCommit:backend,function:fn,version:55,bundle:deployment.bundle,deployment,activeRuntimePair:pair};
 assert.deepEqual(browserRuntimeReceipt(root,runtime,sha),stagingPairBytes(pair));
 assert.throws(()=>browserRuntimeReceipt(root,{...runtime,activeRuntimePair:undefined},sha),/BROWSER_RUNTIME_RECEIPT_MISMATCH/);
 assert.throws(()=>browserRuntimeReceipt(root,{...runtime,version:56},sha),/BROWSER_RUNTIME_DEPLOYMENT_MISMATCH/);
 assert.throws(()=>browserRuntimeReceipt(root,runtime,'e'.repeat(40)),/BROWSER_RUNTIME_FRONTEND_MISMATCH/);
 writeFileSync(join(root,'test/app.js'),'drift');
 assert.throws(()=>browserRuntimeReceipt(root,runtime,sha),/BROWSER_RUNTIME_RECEIPT_MISMATCH/);
 const health={ok:true,environment:'staging',projectRef:project,qaRun:'rc20261110',backendSha:backend,deploymentId:pair.apiDeploymentId};
 verifyBrowserHealth(health,runtime);
 assert.throws(()=>verifyBrowserHealth({...health,deploymentId:'different'},runtime),/BROWSER_HEALTH_RUNTIME_MISMATCH/);
 const url='https://'+project+'.supabase.co/functions/v1/'+fn+'/health?t=1';
 assert.equal(isolatedHealthRequest(url,'GET',fn),true);
 for(const u of [url.replace(project,'ooclsrndeygojtofuyte'),url.replace(fn,'freight-api'),url.replace('/health','/api/session'),url.replace('https:','http:')])assert.equal(isolatedHealthRequest(u,'GET',fn),false);
 assert.equal(isolatedHealthRequest(url,'POST',fn),false);
});

test('audit selects the actual VED message with attachment, never a successful background read POST',()=>{
 const ctx={runId:'1234',runAttempt:'1',runtime:{frontendSha:'a'.repeat(40),backendSha:'b'.repeat(40),function:'freight-api-qa-rc20261110',version:55,bundle:'c'.repeat(64)}};
 const id=n=>'aaaaaaaa-aaaa-4aaa-8aaa-'+String(n).padStart(12,'0');
 const report={runId:ctx.runId,runAttempt:ctx.runAttempt,frontendSha:ctx.runtime.frontendSha,backendSourceCommit:ctx.runtime.backendSha,
   backendFunction:ctx.runtime.function,backendVersion:ctx.runtime.version,backendBundle:ctx.runtime.bundle,environment:'isolated-qa-rc20261110',
   scenario:'ved-work',mocks:false,immutableSource:true,roles:[{actor:'ved',status:'PASS',sharedChat:{http:200,manualMessages:1,files:1,realRecipients:3,loserDenied:true,automaticTemplates:0,sendRequestId:id(2)}}],
   calls:[{actor:'ved',path:'/api/chats',method:'POST',status:200,requestId:id(1)},{actor:'ved',path:'/api/chats',method:'POST',status:200,requestId:id(2),chatOperation:'send'}]};
 assert.equal(requireChatSendAuditEvidence(report,ctx),id(2));
 for(const [alter,expected] of [
  [r=>r.roles[0].sharedChat.sendRequestId=id(1),/CHAT_SEND_HTTP_EVIDENCE_MISMATCH/],
  [r=>delete r.roles[0].sharedChat.sendRequestId,/CHAT_SEND_REQUEST_ID_REQUIRED/],
  [r=>r.calls.push({...r.calls[1]}),/CHAT_SEND_REQUEST_ID_NOT_UNIQUE/],
  [r=>r.calls[1].actor='owner',/CHAT_SEND_HTTP_EVIDENCE_MISMATCH/],
  [r=>r.roles[0].sharedChat.realRecipients=2,/CHAT_AUDIT_MESSAGE_READBACK_REQUIRED/],
  [r=>r.runAttempt='2',/AUDIT_EVIDENCE_CONTEXT_MISMATCH/],
  [r=>r.scenario='ved-verify',/CHAT_AUDIT_SCENARIO/]
 ]){const copy=structuredClone(report);alter(copy);assert.throws(()=>requireChatSendAuditEvidence(copy,ctx),expected);}
});


test('reviewed SECURITY recovery is event-specific and cannot correct unrelated orders',()=>{
 const fixture=lateFixture();
 const order='QA-CI-46613492860-SECURITY-FAB30839',round='f0015a17-e672-4179-9f5c-3a54b3a79e54',summary='Synthetic isolated QA security auction';
 const request={...fixture.request,order_code:order,round_id:round,summary};
 const notification={...fixture.notification,order_code:order,round_id:round,summary};
 const event={...fixture.ledger.events[0],id:'b884820f-bfa2-4ab3-bd7b-7fa9ccbec42d',order_code:order,source_id:round,score_before:76};
 const scope={...fixture,order,round,request,notification,ledger:{...fixture.ledger,events:[event]}};
 const cmd=securityFixturePenaltyCorrection(scope);
 assert.equal(cmd.action,'void_event');assert.equal(cmd.eventId,event.id);
 assert.throws(()=>securityFixturePenaltyCorrection({...scope,order:'QA-CI-46613492860-SECURITY-AAAAAAAA'}),/UNREVIEWED_SECURITY_FIXTURE/);
 assert.throws(()=>securityFixturePenaltyCorrection({...scope,ledger:{...scope.ledger,events:[{...event,id:fixture.ledger.events[0].id}]}}),/UNREVIEWED_SECURITY_PENALTY/);
 assert.throws(()=>securityFixturePenaltyCorrection({...scope,notification:{...notification,recipient:'rc20261110-carrierb'}}),/QA_NOTIFICATION_PROVENANCE_MISMATCH/);
});

test('previous UI retries only the observed idempotent session resource limit',()=>{assert.equal(previousUiSessionRetryable('GET','/api/session',546),true);for(const [method,path,status] of [['POST','/api/session',546],['GET','/api/data',546],['GET','/api/session',409],['GET','/api/session',403],['GET','/api/session',500]])assert.equal(previousUiSessionRetryable(method,path,status),false);});

test('certification receipts are collected in business finalization without weakening overall acceptance',()=>{const script=readFileSync('tests/task12-business-api.e2e.mjs','utf8');const final=script.lastIndexOf('}finally{\n // Certification');assert.ok(final>0);assert.ok(script.indexOf('await check(sessionPolicyCheck',final)>final);assert.ok(script.indexOf("report.result=!report.aborted&&report.checks.length===8",final)>final);const audit=readFileSync('tests/site-audit-real.e2e.mjs','utf8');assert.ok(audit.includes('CERTIFICATION_AUDIT_DEPENDENCY_FAILED'));assert.ok(audit.includes('businessProof(evidenceDir,run)'));assert.ok(audit.includes('requireCertificationAuditEvidence(business,businessSource.identity)'));});

test('dependent MODE_MATRIX and TENDER_PDF require a unique real PASS receipt',()=>{for(const id of [modeCheck,tenderCheck]){const passed={id,status:'PASS',evidence:{order:'QA'}};assert.equal(businessDependencyReady({checks:[passed]},id),true);for(const checks of [[],[{...passed,status:'FAIL'}],[{...passed,evidence:undefined}],[passed,passed]])assert.equal(businessDependencyReady({checks},id),false);}});

test('previous production compatibility uses separate read-only contexts, waits for both and records measured overlap',()=>{
 const script=readFileSync('tests/production-previous-ui-compatibility.e2e.mjs','utf8');
 assert.match(script,/const actors=\['owner','carrierA'\],roleResults=new Map\(\)/);
 assert.match(script,/await runActors\(actors,async actor=>\{/);
 assert.match(script,/\},\{concurrency\}\)/);
 assert.match(script,/QA_READ_ONLY_GROUP_PARALLEL==='true'\?1:2/);
 assert.match(script,/finally\{transport\.closing=true;for\(const controller of transport\.controllers\)controller\.abort\(\)/);
 assert.match(script,/report\.roles=actors\.map\(actor=>roleResults\.get\(actor\)/);
 assert.match(script,/PREVIOUS_UI_REAL_CONTEXT_OVERLAP_REQUIRED/);
 assert.match(script,/!\['GET','HEAD'\]\.includes\(req\.method\(\)\)/);
 assert.ok(script.indexOf('PREVIOUS_UI_REAL_CONTEXT_OVERLAP_REQUIRED')<script.indexOf("report.result='PASS'"));
});

test('dedicated health validates the exact receipt before providing a browser-only gateway alias', async () => {
 const {task25}=await import('../scripts/release/locked-qa-task25.mjs');
 const {task25BrowserHealthView,task25BrowserPairView}=await import('./helpers/isolated-qa-acceptance.mjs');
 const id=task25.project+'_aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa_54';
 const lock={frontendSha:task25.frontendSha,backendSha:task25.backendSha};
 const pair={...lock,environment:'staging',productionAuthorized:false,apiProject:task25.project,
  apiFunction:task25.api,apiVersion:54,apiDeploymentId:id};
 const runtime={...lock,function:task25.api,stagingUrl:task25.browserSite,frontendTransport:'RUNNER_FROZEN_GIT',
  qaDataSchema:task25.schema,qaStorageBucket:task25.bucket,activeRuntimePair:pair};
 const health={ok:true,environment:'staging',projectRef:task25.project,qaRun:task25.runtimeRun,qaGatewayRun:task25.gatewayRun,
  backendSha:task25.backendSha,qaDataSchema:task25.schema,qaStorageBucket:task25.bucket,legacyQaSchemaReady:true,deploymentId:id};
 verifyBrowserHealth(health,runtime,{dedicated:true});
 assert.throws(()=>verifyBrowserHealth(health,runtime),/BROWSER_HEALTH_DEDICATED_MODE_REQUIRED/);
 for(const bad of [{qaRun:task25.gatewayRun},{qaGatewayRun:task25.runtimeRun},{qaDataSchema:'freight'},
  {qaStorageBucket:'freight-documents'},{deploymentId:id.replace('_54','_55')},{backendSha:'0'.repeat(40)},
  {legacyQaSchemaReady:false}]){
  assert.throws(()=>task25BrowserHealthView({...health,...bad},runtime),/TASK25_QA_RUNTIME_IDENTITY_MISMATCH/);
 }
 const view=task25BrowserHealthView(health,runtime);
 assert.deepEqual(view,{...health,qaRun:task25.gatewayRun,qaRuntimeRun:task25.runtimeRun});
 assert.throws(()=>verifyBrowserHealth(view,runtime,{dedicated:true}),/TASK25_QA_RUNTIME_IDENTITY_MISMATCH/);
 const pairView=task25BrowserPairView(pair,runtime);
 assert.deepEqual(pairView,{...pair,apiFunction:'freight-api-qa-'+task25.gatewayRun,runtimeApiFunction:task25.api});
 assert.throws(()=>task25BrowserPairView(pairView,runtime),/BROWSER_RUNTIME_RECEIPT_MISMATCH/);
 assert.throws(()=>verifyBrowserHealth(health,{...runtime,activeRuntimePair:pairView},{dedicated:true}),/TASK25_QA_RECEIPT_MISMATCH/);
 assert.equal(pair.apiFunction,task25.api);
 assert.equal(health.qaRun,task25.runtimeRun);
});
