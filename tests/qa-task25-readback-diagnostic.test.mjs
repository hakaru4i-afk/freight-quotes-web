import assert from 'node:assert/strict';
import test from 'node:test';
import {assertTask25AuthEvidence,checkTask25AnonymousRefusal,readTask25SessionCounts,task25SessionCountSql} from './qa-task25-auth-gate.mjs';
import {classifyQaResponseCookies,verifyMalformedQaLogin} from './helpers/qa-malformed-login.mjs';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {inspectTask25Readback,requireTask25Readback,task25ReadbackBeforeMint} from './qa-task25-readback.mjs';
import {diagnoseReadback,fixedDiagnosticIntent,verifyReadbackEvidence} from './qa-task25-readback-diagnostic.mjs';
import {task25} from '../scripts/release/locked-qa-task25.mjs';

const repo='hakaru4i-afk/freight-quotes-web', workflow='.github/workflows/isolated-qa-oidc-browser.yml';
const sha='e298cc80c4638595accc8acae08b26c08a2bddd9', actor={id:349383214};
const lock={frontendSha:task25.frontendSha,backendSha:task25.backendSha};
const env={GITHUB_ACTIONS:'true',GITHUB_REPOSITORY:repo,GITHUB_WORKFLOW_REF:repo+'/'+workflow+'@refs/heads/main',
 GITHUB_JOB:'task25-readback-diagnostic',GITHUB_REF:'refs/heads/main',GITHUB_EVENT_NAME:'workflow_dispatch',
 GITHUB_ACTOR:'hakaru4i-afk',GITHUB_TRIGGERING_ACTOR:'hakaru4i-afk',GITHUB_ACTOR_ID:'349383214',
 GITHUB_SHA:'a'.repeat(40),GITHUB_WORKFLOW_SHA:'a'.repeat(40),GITHUB_RUN_ATTEMPT:'1',
 GITHUB_RUN_ID:'50000000000',FREIGHT_QA_BROKER_WINDOW:'task25-probe',SUPABASE_ACCESS_TOKEN:'mock-edge-only',FQ_TASK25_DB_READ_TOKEN:'mock-db-read-only'};
const event={ref:'refs/heads/main',sender:actor,inputs:{diagnostic_mode:'task25_readback',source_run_id:'48968705667',
 qa_request:'',second_run_id:'',broker_proof:''}};
const cleared={documents:0,access:0,pendingProbe:0,storage:0,sessions:0,lease:1};

test('fixed diagnostic sends one exact read-only query and redacts provider payload',async()=>{
 const exact=await fixedDiagnosticIntent(), rawIntent=JSON.stringify(exact);let calls=0;
 const got=await diagnoseReadback({lock,env,event,rawIntent,fetcher:async(url,opts)=>{
  calls++;
  assert.equal(url,'https://api.supabase.com/v1/projects/'+task25.project+'/database/query/read-only');
  assert.equal(opts.headers.Authorization,'Bearer mock-db-read-only');
  assert.equal(opts.method,'POST');assert.equal(opts.redirect,'error');
  const {query}=JSON.parse(opts.body);
  assert.match(query,/^SELECT\b/);assert.match(query,/QA-CI-48968705667-TASK25-PROBE/);
  assert.match(query,/documents\/f3513236-8da3-5161-8959-744fdfb192b4/);assert.ok(query.includes(sha));
  return Response.json({code:'42501',message:'DO-NOT-PRINT provider message',details:'DO-NOT-PRINT query'},{
   status:403,headers:{'sb-request-id':'fb004444-1234-5333-9754-cd0add0add00','x-request-id':'DO-NOT-PRINT'}});
 }});
 assert.equal(calls,1);
 assert.deepEqual(got,{status:'READBACK_ERROR',sourceRunId:'48968705667',httpStatus:403,
  requestId:'fb004444-1234-5333-9754-cd0add0add00',providerCode:'42501',
  error:'TASK25_PROBE_READBACK_FAILED',readOnly:true,productionAuthorized:false});
});

test('wrong context or drifted intent fail before any provider call',async()=>{
 const exact=await fixedDiagnosticIntent(), rawIntent=JSON.stringify(exact);
 let calls=0;const fetcher=async()=>{calls++;return Response.json([cleared]);};
 const variants=[{env:{...env,GITHUB_JOB:'task25-probe'}},{env:{...env,GITHUB_RUN_ATTEMPT:'2'}},
  {env:{...env,GITHUB_WORKFLOW_SHA:'b'.repeat(40)}},{env:{...env,GITHUB_ACTOR_ID:'1'}},
  {env:{...env,FREIGHT_QA_BROKER_WINDOW:''}},{env:{...env,FQ_TASK25_DB_READ_TOKEN:''}},
  {event:{...event,inputs:{...event.inputs,source_run_id:'48968705668'}}},
  {event:{...event,inputs:{...event.inputs,second_run_id:'2'}}},
  {rawIntent:JSON.stringify({...exact,workflowSha:env.GITHUB_SHA})},
  {rawIntent:JSON.stringify({...exact,productionAuthorized:true})}];
 for(const varying of variants)await assert.rejects(diagnoseReadback({lock,env,event,rawIntent,fetcher,...varying}),/TASK25_/);
 assert.equal(calls,0);
 const read=await diagnoseReadback({lock,env,event,rawIntent,fetcher});
 assert.deepEqual(read,{status:'READBACK_OBSERVED',sourceRunId:'48968705667',httpStatus:200,
  cleanupComplete:true,readOnly:true,productionAuthorized:false});
});

test('failed source job and unexpired intent artifact must match immutable provenance',()=>{
 const run={id:48968705667,workflow_id:418947981,run_attempt:1,
  repository:{full_name:repo},head_repository:{full_name:repo},head_sha:sha,head_branch:'main',
  path:workflow,event:'workflow_dispatch',status:'completed',conclusion:'failure',actor,triggering_actor:actor};
 const failed={id:150614345047,run_id:run.id,run_attempt:1,status:'completed',head_sha:sha,
  name:'task25-probe',conclusion:'failure',
  steps:[{name:'Verify isolated OIDC, one Storage object and session revocation',conclusion:'failure'}]};
 const jobs={total_count:1,jobs:[failed]};
 const art={id:16614557306,name:'task25-probe-intent-attempt-1',expired:false,workflow_run:{id:run.id,head_sha:sha},
  digest:'sha256:6253f7c29dd51a2ad25afcba20bf99c3226d5fa60ed8e8a78de0731932b0c316'};
 const artifacts={total_count:1,artifacts:[art]};
 assert.doesNotThrow(()=>verifyReadbackEvidence(run,jobs,artifacts));
 assert.throws(()=>verifyReadbackEvidence({...run,run_attempt:2},jobs,artifacts),/SOURCE_RUN_UNTRUSTED/);
 assert.throws(()=>verifyReadbackEvidence(run,{...jobs,jobs:[{...failed,id:7}]},artifacts),/SOURCE_JOB_MISMATCH/);
 assert.throws(()=>verifyReadbackEvidence(run,jobs,{...artifacts,artifacts:[{...art,expired:true}]}),/ARTIFACT_UNTRUSTED/);
 assert.throws(()=>verifyReadbackEvidence(run,jobs,{...artifacts,artifacts:[{...art,digest:'sha256:wrong'}]}),/ARTIFACT_UNTRUSTED/);
});

test('same helper fails closed on malformed API response and fences normal probe before mint',async()=>{
 const intent=await fixedDiagnosticIntent(), body=async()=>Response.json({leak:'private error'},
  {status:200,headers:{'sb-request-id':'Bearer private'}}), diag=[];
 await assert.rejects(requireTask25Readback(intent,intent,{token:'mock',fetcher:body,onDiagnostic:x=>diag.push(x)}),
  /TASK25_PROBE_READBACK_INVALID/);
 assert.deepEqual(diag,[{httpStatus:200}]);
 await assert.rejects(task25ReadbackBeforeMint(intent,intent,async()=>cleared),/PREFLIGHT_NOT_CLEAN/);
 await assert.rejects(task25ReadbackBeforeMint(intent,intent,async()=>({...cleared,lease:0,sessions:1})),/PREFLIGHT_NOT_CLEAN/);
 await task25ReadbackBeforeMint(intent,intent,async (i,f,phase)=>{
  assert.equal(i,intent);assert.equal(f,intent);assert.equal(phase,'preflight');
  return {...cleared,lease:0};
 });
 const response=await inspectTask25Readback(intent,intent,{token:'mock',fetcher:async()=>{
  throw new DOMException('token must not appear','TimeoutError');
 }});
 assert.deepEqual(response,{error:'TASK25_PROBE_READBACK_FAILED',diagnostic:{transport:'timeout'}});
});

test('protected entry grants no OIDC and is excluded from all mutating modes',()=>{
 const y=readFileSync(new URL('../'+workflow,import.meta.url),'utf8');
 const job=y.split('\n  task25-readback-diagnostic:\n')[1].split('\n  real-qa:\n')[0];
 assert.match(job,/environment: isolated-qa/);assert.doesNotMatch(job,/id-token|--recover|candidate-backend|upload-artifact/);
 assert.match(job,/inputs\.source_run_id == '48968705667'/);assert.match(job,/github\.run_attempt == 1/);
 assert.doesNotMatch(job,/SUPABASE_ACCESS_TOKEN/);
 assert.ok(job.indexOf('--verify-source')<job.indexOf('secrets.FQ_TASK25_DB_READ_TOKEN'));
 const readerSteps=y.split(/\n(?=      - )/).filter(step=>step.includes('secrets.FQ_TASK25_DB_READ_TOKEN'));
 assert.deepEqual(readerSteps.map(step=>step.match(/^      - name: (.+)/m)?.[1]),[
  'Verify isolated OIDC, one Storage object and session revocation',
  'Recover the original run only; never issue credentials on a rerun',
  'Diagnose the exact cleanup SELECT without OIDC or recovery writes',
  'Verify the live staging assets and deployed isolated API before opening sessions',
  'Select required retry groups from verified full-run receipt',
  'Read dedicated QA session state before the existing login rejection check',
  'Read dedicated QA session state immediately after login rejection',
  'Verify continued groups after revocation and reattestation',
 ]);
 assert.equal([...y.matchAll(/secrets\.FQ_TASK25_DB_READ_TOKEN/g)].length,readerSteps.length);
 for(const step of readerSteps.slice(5,7)){
  assert.match(step,/env\.QA_TASK25_FULL_REQUESTED == 'true'/);
  assert.doesNotMatch(step,/SUPABASE_ACCESS_TOKEN|id-token|GITHUB_ENV/);
 }
 const select=readerSteps[4], finish=readerSteps[7];
 assert.match(select,/FQ_TASK25_DB_READ_TOKEN: \$\{\{ env\.TASK25_RETRY_FROM != '' && secrets\.FQ_TASK25_DB_READ_TOKEN \|\| '' \}\}/);
 assert.match(select,/test "\$QA_TASK25_FULL_REQUESTED" = true[\s\S]*?if \[ -n "\$TASK25_RETRY_FROM" \]; then[\s\S]*?task25-continue\.mjs prepare/);
 assert.doesNotMatch(select,/SUPABASE_ACCESS_TOKEN|id-token|GITHUB_ENV/);
 for(const gate of ['select_retry','qa_auth','continuation_broker_cleanup','continuation_session_cleanup']){
  assert.ok(finish.includes("steps."+gate+".outcome == 'success'"),'UNGUARDED_CONTINUATION_READBACK:'+gate);
 }
 assert.match(finish,/if: [^\n]+env\.TASK25_RETRY_FROM != ''/);
 assert.match(finish,/FQ_TASK25_DB_READ_TOKEN: \$\{\{ env\.TASK25_RETRY_FROM != '' && secrets\.FQ_TASK25_DB_READ_TOKEN \|\| '' \}\}/);
 assert.match(finish,/locked-qa-runtime\.mjs attest[^\n]*continuation-after\.json[\s\S]*?task25-continue\.mjs finish/);
 assert.doesNotMatch(finish,/id-token|GITHUB_ENV/);
 assert.match(y,/inputs\.diagnostic_mode != 'task25_readback'/);
 const live=readFileSync(new URL('./qa-task25-live-probe.mjs',import.meta.url),'utf8');
 assert.ok(live.indexOf('await task25ReadbackBeforeMint')<live.indexOf('TASK25_PROBE_OIDC_REQUIRED'));
 assert.match(live,/verifyPrepareReceipt[^\n]*\n\s+await task25ReadbackBeforeMint/);
});

test('dedicated FULL reads fixtures with its own step-local credential before opening sessions',()=>{
 const y=readFileSync(new URL('../'+workflow,import.meta.url),'utf8');
 const name='Verify the live staging assets and deployed isolated API before opening sessions';
 const real=y.split('\n  real-qa:\n')[1].split('\n  maintenance-rehearsal:\n')[0];
 const step=real.split('      - name: '+name+'\n')[1].split('\n      - ')[0];
 assert.match(step,/FQ_TASK25_DB_READ_TOKEN: \$\{\{ env\.QA_TASK25_FULL_REQUESTED == 'true' && secrets\.FQ_TASK25_DB_READ_TOKEN \|\| '' \}\}/);
 assert.match(step,/SUPABASE_ACCESS_TOKEN: \$\{\{ secrets\.SUPABASE_ACCESS_TOKEN \}\}/);
 assert.doesNotMatch(step.split('        run:')[1],/FQ_TASK25_DB_READ_TOKEN/);
 assert.doesNotMatch(y.split('\n  maintenance-rehearsal:\n')[1],/FQ_TASK25_DB_READ_TOKEN/);
 const runtime=readFileSync(new URL('../scripts/release/locked-qa-runtime.mjs',import.meta.url),'utf8');
 const dedicated=runtime.split('async function attestDedicated(')[1];
 assert.equal((dedicated.match(/verifyTask25SecurityFixtures\(lock,process\.env\.FQ_TASK25_DB_READ_TOKEN\)/g)||[]).length,1);
 assert.ok(dedicated.indexOf('await verifyTask25SecurityFixtures')<dedicated.indexOf('await attestTask25Route'));
 assert.match(dedicated,/attestTask25Route\(lock,proof,process\.env\.SUPABASE_ACCESS_TOKEN\)/);
 assert.match(dedicated,/prepareTask25Broker\(lock,process\.env\.SUPABASE_ACCESS_TOKEN\)/);
});

test('protected FULL CLI settles the dedicated import and fails closed at source checkout',()=>{
 const scratch=mkdtempSync(join(tmpdir(),'task25-full-entry-'));
 try{
  const runtime=fileURLToPath(new URL('../scripts/release/locked-qa-runtime.mjs',import.meta.url));
  writeFileSync(join(scratch,'release-lock.json'),JSON.stringify(lock));
  const preload=join(scratch,'no-network.mjs');
  writeFileSync(preload,"globalThis.fetch = () => { throw Error('TEST_NETWORK_FORBIDDEN'); };\n");
  const child=spawnSync(process.execPath,[
   '--import',pathToFileURL(preload).href,runtime,'select-and-attest',
   join(scratch,'missing-candidate'),join(scratch,'backend'),join(scratch,'package.json'),join(scratch,'receipt.json')
  ],{cwd:scratch,encoding:'utf8',timeout:10000,env:{
   PATH:process.env.PATH??'',GITHUB_ACTIONS:'true',GITHUB_REPOSITORY:repo,
   GITHUB_WORKFLOW_REF:repo+'/'+workflow+'@refs/heads/main',GITHUB_JOB:'real-qa',
   GITHUB_REF:'refs/heads/main',GITHUB_EVENT_NAME:'workflow_dispatch',
   GITHUB_ACTOR:'hakaru4i-afk',GITHUB_TRIGGERING_ACTOR:'hakaru4i-afk',GITHUB_ACTOR_ID:'349383214',
   GITHUB_SHA:sha,GITHUB_RUN_ID:'50000000000',GITHUB_RUN_ATTEMPT:'1',
   FREIGHT_QA_BROKER_WINDOW:'task25-full',QA_TASK25_FULL_REQUESTED:'true'
  }});
  assert.ifError(child.error);
  assert.equal(child.status,1,child.stderr);
  assert.match(child.stderr,/rev-parse HEAD/);
  assert.doesNotMatch(child.stderr,/unsettled top-level await|TEST_NETWORK_FORBIDDEN/);
 }finally{rmSync(scratch,{recursive:true,force:true});}
});

const strictQaRejection={status:400,setCookiePresent:false,data:{error:'safe mock'}};
test('passive malformed-login diagnostics does not change any original rejection predicate',async()=>{
 const cases=[
  [{status:403},'statusIs400',false],[{setCookiePresent:true},'cookieAbsent',false],
  [{data:null},'jsonObject',false],[{data:[]},'jsonObject',false],
  [{data:{ok:true,error:'mock'}},'okIsTrue',true],[{data:{error:' '}},'errorNonEmptyString',false],
  [{data:{error:'mock',sessionToken:null}},'ownSessionToken',true],
 ];
 for(const [delta,key,expected] of cases){
  let evidence;
  await assert.rejects(verifyMalformedQaLogin(async()=>({...strictQaRejection,...delta}),value=>evidence=value),
   {message:'QA_MALFORMED_LOGIN_NOT_DENIED'});
  assert.equal(evidence[key],expected);
  assert.ok(Object.isFrozen(evidence));
  assert.ok(Object.values(evidence).every(v=>typeof v==='boolean'));
 }
 const pass=await verifyMalformedQaLogin(async()=>strictQaRejection,()=>assert.fail('unexpected telemetry'));
 assert.equal(pass.result,'PASS');
});

test('passive malformed-login cookie diagnostics classifies presence without leaking response data',async()=>{
 const cases=[
  [[],true,false,false],
  [['freight_session=private-session-value'],true,true,false],
  [['mock_infra=private-other-value; Expires=Wed, 21 Oct 2030 07:28:00 GMT'],true,false,true],
  [['mock_infra=private-other-value','freight_session=private-session-value'],true,true,true],
  [['freight_session_extra=private-other-value'],true,false,true],
  [['malformed-cookie-without-separator'],false,false,false],
 ];
 for(const [raw,available,app,other] of cases){
  const headers=new Headers();
  for(const entry of raw)headers.append('set-cookie',entry);
  const cookieEvidence=classifyQaResponseCookies(headers);
  assert.deepEqual(cookieEvidence,{cookieClassificationAvailable:available,
   applicationSessionCookiePresent:app,otherCookiePresent:other,cloudflareBotCookieOnly:false});
  if(!raw.length)continue;
  const data={error:'private-response-body'};
  let evidence;
  await assert.rejects(verifyMalformedQaLogin(async()=>({...strictQaRejection,data,
   setCookiePresent:headers.has('set-cookie'),cookieEvidence}),value=>evidence=value),
   {message:'QA_MALFORMED_LOGIN_NOT_DENIED'});
  assert.equal(evidence.cookieAbsent,false);
  assert.equal(evidence.applicationSessionCookiePresent,app);
  assert.equal(evidence.otherCookiePresent,other);
  assert.doesNotMatch(JSON.stringify(evidence),/private-|mock_infra|freight_session/);
  assert.equal(Object.keys(evidence).length,9);
 }
 assert.equal(classifyQaResponseCookies({has:()=>true}).cookieClassificationAvailable,false);
});

test('task25 auth gate binds the three proofs and fails closed on missing or inconsistent evidence',()=>{
 const identity={runId:'123',attempt:'1',mainSha:'mock',deploymentId:'mock'};
 const counts={sessions:0,leases:0,logins:7};
 const before={identity,counts}, negative={identity,result:'PASS',otherCookiePresent:true}, after={identity,counts};
 assert.equal(assertTask25AuthEvidence(identity,before,negative,after).result,'PASS');
 for(const bad of [
  [before,null,after],[before,negative,{identity:{...identity,runId:'456'},counts}],
  [before,negative,{identity,counts:{...counts,sessions:1}}],
  [before,negative,{identity,counts:{...counts,logins:8}}],
  [before,negative,{identity,counts:{...counts,leases:1}}],
  [before,{...negative,result:'FAIL'},after],[before,{...negative,otherCookiePresent:'true'},after],
 ])assert.throws(()=>assertTask25AuthEvidence(identity,...bad),/TASK25_AUTH_EVIDENCE_/);
});

test('task25 auth gate requests only aggregate read-only evidence',async()=>{
 const token='offline-mock-read-token';
 const counts={sessions:0,leases:0,logins:7};
 assert.deepEqual(await readTask25SessionCounts(token,async(url,init)=>{
  assert.equal(new URL(url).pathname,'/v1/projects/'+task25.project+'/database/query/read-only');
  assert.equal(init.redirect,'error');
  assert.equal(init.headers.Authorization,'Bearer '+token);
  assert.deepEqual(JSON.parse(init.body),{query:task25SessionCountSql});
  assert.match(task25SessionCountSql,/^SELECT /);
  return Response.json([counts]);
 }),counts);
 await assert.rejects(readTask25SessionCounts('',()=>assert.fail()),/READ_TOKEN_MISSING/);
 await assert.rejects(readTask25SessionCounts(token,async()=>Response.json([{...counts,sessions:1}])),/READ_NOT_CLEAN/);
 await assert.rejects(readTask25SessionCounts(token,async()=>{throw Error('offline secret marker');}),/^Error: TASK25_AUTH_READ_UNAVAILABLE$/);
});

test('task25 auth gate checks real HTTP contracts in mocked transport without replaying credentials',async()=>{
 const id=task25.project+'_12345678-0000-1111-2222-123456789abc_1';
 const health={ok:true,projectRef:task25.project,environment:'staging',qaRun:task25.runtimeRun,
  qaGatewayRun:task25.gatewayRun,backendSha:task25.backendSha,qaDataSchema:task25.schema,qaStorageBucket:task25.bucket,
  legacyQaSchemaReady:true,deploymentId:id};
 const normal=[
  [200,health,[]],[400,{error:'mock validation error'},['mock_non_session=private-value']],
  [200,{authenticated:false,role:null},[]],[403,{error:'OWNER_ONLY'},[]],
 ];
 const choices=[
  [1,[401,{error:'bad'},[]]], [1,[400,[],[]]], [1,[400,{error:'bad',ok:true},[]]],
  [1,[400,{error:'bad',sessionToken:null},[]]], [1,[400,{error:'bad'},['freight_session=private-value']]],
  [1,[400,{error:'bad'},['unparseable']]], [2,[200,{authenticated:true,role:null},[]]],
  [2,[200,{authenticated:false,role:'owner'},[]]], [2,[503,{authenticated:false,role:null},[]]],
  [3,[200,{error:'OWNER_ONLY'},[]]], [3,[403,{error:'gateway block'},[]]],
 ];
 const run=(cases,seen)=>checkTask25AnonymousRefusal(id,async(url,init)=>{
  assert.equal(url.origin,'https://'+task25.project+'.supabase.co');
  assert.equal(url.searchParams.get('forceFunctionRegion'),task25.region);
  assert.equal(init.headers['x-freight-qa-deployment'],id);
  assert.equal(init.credentials,'omit');
  assert.equal(init.redirect,'error');
  assert.equal(Object.keys(init.headers).some(key=>/authorization|cookie/i.test(key)),false);
  const route=url.pathname.split('/'+task25.api)[1];
  seen.push([init.method,route]);
  const [status,data,cookies]=cases[seen.length-1], headers=new Headers();
  for(const cookie of cookies)headers.append('set-cookie',cookie);
  return Response.json(data,{status,headers});
 });
 const seen=[];
 const ok=await run(normal,seen);
 assert.deepEqual(ok,{result:'PASS',otherCookiePresent:true});
 assert.deepEqual(seen,[['GET','/health'],['POST','/api/auth'],['GET','/api/session'],['GET','/api/owner-register-execution']]);
 assert.doesNotMatch(JSON.stringify(ok),/mock_non_session|private-value|mock validation error/);
 assert.equal((await run(normal.map((x,i)=>i===1?[400,{error:'bad'},[]]:x),[])).otherCookiePresent,false);
 for(const [index,bad] of choices)
  await assert.rejects(run(normal.map((x,i)=>i===index?bad:x),[]),/TASK25_AUTH_/);
});

test('task25 auth gate occurs after proof and before OIDC; AFTER is checked on negative failure',()=>{
 const y=readFileSync(new URL('../'+workflow,import.meta.url),'utf8');
 const real=y.split('\n  real-qa:\n')[1].split('\n  maintenance-rehearsal:\n')[0];
 const steps=real.split(/\n(?=      - )/);
 const markers=['qa-task25-probe-evidence.mjs --receipt','qa-task25-auth-gate.mjs --before','qa-task25-auth-gate.mjs --negative',
  'qa-task25-auth-gate.mjs --after','task12-ci-oidc-bindings.mjs','id: qa_auth','id: qa_acceptance'];
 const indexes=markers.map(m=>steps.findIndex(s=>s.includes(m)));
 assert.ok(indexes[0]>=0&&indexes.every((n,i)=>i===0||n>indexes[i-1]));
 const negative=steps[indexes[2]],after=steps[indexes[3]],mint=steps[indexes[4]],final=steps[indexes[6]];
 assert.match(negative,/steps\.task25_auth_before\.outcome == 'success'/);
 assert.match(negative,/env -u ACTIONS_ID_TOKEN_REQUEST_TOKEN -u ACTIONS_ID_TOKEN_REQUEST_URL/);
 assert.doesNotMatch(negative,/secrets\.|GITHUB_ENV/);
 assert.match(after,/!cancelled\(\).*steps\.task25_auth_before\.outcome == 'success'/);
 assert.doesNotMatch(after,/task25_auth_negative\.outcome/);
 assert.ok(mint.indexOf('--require')<mint.indexOf('node tests/task12-ci-oidc-bindings.mjs'));
 assert.match(final,/qa-task25-auth-gate\.mjs --require/);
 const auth=readFileSync(new URL('./task12-ci-auth.mjs',import.meta.url),'utf8');
 assert.match(auth,/report\.task25AuthPrecheck=requireTask25AuthEvidence\(\);[\s\S]+?\}else if\(!ownerOnly\)\{\n\s+report\.malformedLogin=await verifyMalformedQaLogin/);
});

test('ordinary staging accepts only the single known edge cookie and no credential', async()=>{
 const options={standardStagingEdge:true};
 const mock=(entries,over={})=>{
  const headers=new Headers();
  for(const entry of entries)headers.append('set-cookie',entry);
  return {...strictQaRejection,setCookiePresent:headers.has('set-cookie'),
   cookieEvidence:classifyQaResponseCookies(headers),...over};
 };
 const edge='__cf_bm=synthetic-edge-cookie';
 const cases=[
  ['no cookie',mock([]),{},true],
  ['ordinary staging edge cookie',mock([edge]),options,true],
  ['strict default',mock([edge]),undefined,false],
  ['application session',mock(['freight_session=synthetic-session']),options,false],
  ['mixed cookies',mock([edge,'freight_session=synthetic-session']),options,false],
  ['unknown cookie',mock(['unknown=synthetic-other']),options,false],
  ['duplicate edge cookies',mock([edge,edge]),options,false],
  ['valid Expires comma',mock([edge+'; Expires=Wed, 21 Oct 2030 07:28:00 GMT']),options,true],
  ['combined cookies',mock([edge+', freight_session=synthetic-session']),options,false],
  ['combined cookies after attributes',mock([edge+'; Secure, freight_session=synthetic-session']),options,false],
  ['empty edge value',mock(['__cf_bm=']),options,false],
  ['token present',mock([edge],{data:{error:'safe mock',sessionToken:null}}),options,false],
  ['wrong status',mock([edge],{status:200}),options,false],
  ['unclassifiable header',mock([edge],{cookieEvidence:classifyQaResponseCookies({has:()=>true})}),options,false],
  ['single unparseable header',mock(['invalid-cookie-without-separator']),options,false],
 ];
 for(const [name,response,scope,pass] of cases){
  const promise=verifyMalformedQaLogin(async()=>response,()=>{},scope);
  if(pass)assert.deepEqual(await promise,{result:'PASS',status:400,sessionCredentialIssued:false},name);
  else await assert.rejects(promise,{message:'QA_MALFORMED_LOGIN_NOT_DENIED'},name);
 }
});
