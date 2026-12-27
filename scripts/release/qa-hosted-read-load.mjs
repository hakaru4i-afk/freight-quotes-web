// Exact-pair isolated hosted load diagnostic only; no release evidence, deployment or business mutations.
import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {performance} from 'node:perf_hooks';
import {setTimeout as sleep} from 'node:timers/promises';

export const PAIR=Object.freeze({frontendSha:'f4a52bcc9e7f77f60701f7446be67f300b7b91b9',backendSha:'c08863d3931ace470beb32c54726eb43e51c0aae'});
const PROJECT='ibclzdkxiozbzmniiygv',FUNCTION='freight-api-qa-rc20261110';
const BASE='https://'+PROJECT+'.supabase.co/functions/v1/'+FUNCTION;
const SESSION_FILE='/tmp/freight-ci-qa/sessions.json';
export const EXPECTED_V90_BUNDLE='fa61c9a2248c07d57c5062ee2e830bdce84dc33601d63b3057a115ee0f1a1eae';
export const MAX_BODY_BYTES=10*1024*1024, MAX_DECODED_BYTES=128*1024*1024;
export const WAVES=10, RESPONSE_BUDGET_MS=5000, HTTP_TIMEOUT_MS=15000;
const HEADERS={Origin:'https://hakaru4i-afk.github.io','Cache-Control':'no-store'};
export const ACTORS=Object.freeze({
 owner:['OWNER','owner','/api/shipments','items'],
 carrierA:['CARRIER_A','carrier','/api/shipments','items'],
 carrierB:['CARRIER_B','carrier','/api/shipments','items'],
 ved:['VED','logistic','/api/shipments','items'],
 logistic:['LOGISTIC','logistic','/api/shipments','items'],
 supplier:['SUPPLIER','supplier','/api/supplier-orders','orders'],
 supplierB:['SUPPLIER_B','supplier','/api/supplier-orders','orders'],
 designer:['DESIGNER','designer','/api/supplier-orders','orders'],
 content:['CONTENT','content','/api/access','access'],
 purchasing:['PURCHASING','purchasing','/api/access','access'],
 certification:['CERTIFICATION','certification','/api/access','access']
});
const identities=Object.keys(ACTORS);
const qaLogin=actor=>'rc20261110-'+actor.toLowerCase();
export function authorize(env,event,lock,proof) {
 assert.equal(env.GITHUB_ACTIONS,'true');assert.equal(env.GITHUB_REPOSITORY,'hakaru4i-afk/freight-quotes-web');
 assert.equal(env.GITHUB_REF,'refs/heads/main');assert.equal(env.GITHUB_REF_PROTECTED,'true');assert.equal(env.GITHUB_JOB,'real-qa');
 assert.equal(env.GITHUB_WORKFLOW_REF,'hakaru4i-afk/freight-quotes-web/.github/workflows/isolated-qa-oidc-browser.yml@refs/heads/main');
 assert.equal(env.GITHUB_EVENT_NAME,'workflow_dispatch');assert.equal(env.GITHUB_ACTOR,'hakaru4i-afk');
 assert.equal(env.GITHUB_ACTOR_ID,'349383214');assert.equal(env.GITHUB_TRIGGERING_ACTOR,'hakaru4i-afk');assert.equal(env.GITHUB_RUN_ATTEMPT,'1');
 assert.equal(env.FREIGHT_QA_BROKER_WINDOW,'');assert.equal(env.HOSTED_READ_LOAD,'true');
 assert.equal(event.inputs?.diagnostic_mode,'hosted_read_load');
 assert.ok(Object.entries(event.inputs??{}).every(([k,v])=>k==='diagnostic_mode'||[false,'false','',null].includes(v)),'HOSTED_LOAD_MIXED_INPUTS');
 assert.deepEqual(lock,PAIR);assert.equal(proof.frontendSha,PAIR.frontendSha);assert.equal(proof.backendSha,PAIR.backendSha);
 assert.equal(proof.sourceCommit,PAIR.backendSha);assert.equal(proof.function,FUNCTION);assert.equal(proof.version,90);
 assert.equal(proof.deployment?.project,PROJECT);assert.equal(proof.deployment?.function,FUNCTION);
 assert.equal(proof.bundle,EXPECTED_V90_BUNDLE);assert.equal(proof.deployment?.bundle,proof.bundle);
 assert.equal(proof.deployment?.version,90);assert.match(proof.deployment?.id,/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i);
 const pair=proof.activeRuntimePair;
 assert.equal(pair?.environment,'staging');assert.equal(pair?.productionAuthorized,false);
 assert.equal(pair?.frontendSha,PAIR.frontendSha);assert.equal(pair?.backendSha,PAIR.backendSha);
 assert.equal(pair?.apiProject,PROJECT);assert.equal(pair?.apiFunction,FUNCTION);assert.equal(pair?.apiVersion,90);
 assert.equal(pair?.apiBundleSha256,EXPECTED_V90_BUNDLE);
 assert.equal(pair?.apiDeploymentId,[PROJECT,proof.deployment.id,90].join('_'));
}
const safeHeader=(r,key,pattern)=>{const v=r.headers.get(key);return v&&pattern.test(v)?v:null;};
function urlFor(route){
 assert.ok(['/health','/api/auth','/api/session',...Object.values(ACTORS).map(x=>x[2])].includes(route),'UNAPPROVED_ROUTE');
 const url=new URL(BASE+route);url.searchParams.set('forceFunctionRegion','eu-central-1');return url.href;
}
function safeLabel(error){return /^(HTTP_[0-9]{3}|ROLE_MISMATCH|LIST_SHAPE|ACCESS_IDENTITY|JSON_INVALID|BODY_TOO_LARGE|AGGREGATE_BODY_LIMIT|RESPONSE_BUDGET|TRANSPORT_FAILED)$/.test(error?.message)?error.message:'TRANSPORT_FAILED';}
function checkShape(actor,body){
 const [,role,,key]=ACTORS[actor];
 if(key==='access'){
  if(body?.access?.role!==role||body?.access?.login!==qaLogin(actor)||!Array.isArray(body.access.permissions))throw Error('ACCESS_IDENTITY');
  return {records:body.access.permissions.length,recordType:'permissions'};
 }
 if(body?.role!==role)throw Error('ROLE_MISMATCH');
 if(!Array.isArray(body?.[key])||!body[key].every(x=>x&&typeof x==='object'&&!Array.isArray(x)))throw Error('LIST_SHAPE');
 return {records:body[key].length,recordType:key};
}
// Count decoded bytes before buffering each chunk. This is a diagnostic safety bound,
// not a claim about actual provider-billed egress; cancel oversize bodies promptly.
async function readBounded(response,budget){
 const declared=response.headers.get('content-length');
 if(declared&&/^\d+$/.test(declared)&&Number(declared)>MAX_BODY_BYTES){
  try{await response.body?.cancel();}catch{}throw Error('BODY_TOO_LARGE');
 }
 if(!response.body)throw Error('JSON_INVALID');
 const reader=response.body.getReader(),parts=[];let size=0;
 try{
  for(;;){
   const {done,value}=await reader.read();if(done)break;
   if(size+value.byteLength>MAX_BODY_BYTES)throw Error('BODY_TOO_LARGE');
   if(budget.used+value.byteLength>MAX_DECODED_BYTES)throw Error('AGGREGATE_BODY_LIMIT');
   size+=value.byteLength;budget.used+=value.byteLength;parts.push(Buffer.from(value));
  }
 }catch(error){try{await reader.cancel();}catch{}throw error;}
 finally{reader.releaseLock();}
 return {text:Buffer.concat(parts,size).toString('utf8'),bytes:size};
}
async function fetchMeasured(actor,token,fetchImpl,budget){
 const route=ACTORS[actor][2],started=performance.now();
 let response;
 try{response=await fetchImpl(urlFor(route),{method:'GET',headers:{...HEADERS,Authorization:'Bearer '+token},redirect:'error',signal:AbortSignal.timeout(HTTP_TIMEOUT_MS)});}
 catch{throw Error('TRANSPORT_FAILED');}
 if(response.status!==200){try{await response.body?.cancel();}catch{}throw Error('HTTP_'+response.status);}
 const {text,bytes}=await readBounded(response,budget);
 let body;try{body=JSON.parse(text);}catch{throw Error('JSON_INVALID');}
 const metrics=checkShape(actor,body);const durationMs=+(performance.now()-started).toFixed(2);
 return {actor,route,status:200,durationMs,bytes,...metrics,requestId:safeHeader(response,'x-freight-request-id',/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i),edgeRegion:safeHeader(response,'x-sb-edge-region',/^[a-z]{2}-[a-z]+-\d+$/)};
}
function assertSessions(sessions){
 assert.deepEqual(Object.keys(sessions).sort(),identities.slice().sort(),'ALL_ELEVEN_QA_SESSIONS_REQUIRED');
 assert.ok(Object.values(sessions).every(x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)));
 assert.equal(new Set(Object.values(sessions)).size,identities.length,'DUPLICATE_SESSION');
}
const p95=ns=>ns.slice().sort((a,b)=>a-b)[Math.ceil(ns.length*.95)-1];
export async function measure(sessions,{fetchImpl=fetch,pause=sleep}={}){
 assertSessions(sessions);let active=0,peak=0,attempted=0;const budget={used:0};
 const report={scope:'bounded hosted synthetic read diagnostic',mocks:fetchImpl!==fetch,productionAuthorized:false,releaseAcceptance:false,hostedCapacityAccepted:false,configuredWaves:WAVES,configuredActors:identities.length,responseBudgetMs:RESPONSE_BUDGET_MS,httpTimeoutMs:HTTP_TIMEOUT_MS,maxBodyBytes:MAX_BODY_BYTES,maxDecodedBytes:MAX_DECODED_BYTES,startedAt:new Date().toISOString(),waves:[],status:'RUNNING'};
 const started=performance.now();
 for(let wave=0;wave<WAVES;wave++){
  const start=performance.now(),samples=await Promise.all(identities.map(async actor=>{
   active++;peak=Math.max(peak,active);attempted++;
   try{return await fetchMeasured(actor,sessions[actor],fetchImpl,budget);}
   catch(error){return {actor,route:ACTORS[actor][2],error:safeLabel(error)};}
   finally{active--;}
  }));
  assert.equal(active,0);
  report.waves.push({wave,durationMs:+(performance.now()-start).toFixed(2),samples});
  const firstFailure=samples.find(x=>x.error||x.durationMs>=RESPONSE_BUDGET_MS);
  if(firstFailure){report.status='FAIL';report.primaryBlocker={wave,actor:firstFailure.actor,route:firstFailure.route,reason:firstFailure.error||'RESPONSE_BUDGET'};break;}
  if(wave+1<WAVES)await pause(200);
 }
 report.elapsedSeconds=+((performance.now()-started)/1000).toFixed(3);
 report.attemptedRequests=attempted;report.peakClientInFlight=peak;
 const successful=report.waves.flatMap(x=>x.samples).filter(x=>x.status===200);
 report.successfulRequests=successful.length;report.decodedBytesRead=budget.used;report.bytes=successful.reduce((s,x)=>s+x.bytes,0);
 report.measuredHttpPerSecond=+(successful.length/Math.max(report.elapsedSeconds,.001)).toFixed(3);
 report.p95Ms=successful.length?p95(successful.map(x=>x.durationMs)):null;
 report.perActor=identities.map(actor=>{const xs=successful.filter(x=>x.actor===actor);return {actor,samples:xs.length,p95Ms:xs.length?p95(xs.map(x=>x.durationMs)):null};});
 if(report.status==='RUNNING'){
  assert.equal(attempted,110);assert.equal(successful.length,110);assert.equal(peak,11);
  assert.ok(report.perActor.every(x=>x.samples===WAVES&&x.p95Ms<RESPONSE_BUDGET_MS));
  report.status='PASS_BOUNDED_HOSTED_READ_LOAD';
 }
 report.finishedAt=new Date().toISOString();return report;
}
async function protectedContext(){
 const env=process.env, event=JSON.parse(await readFile(env.GITHUB_EVENT_PATH,'utf8'));
 const lock=JSON.parse(await readFile('release-lock.json','utf8')),proof=JSON.parse(await readFile(env.QA_BROWSER_BACKEND_PROOF_FILE,'utf8'));
 authorize(env,event,lock,proof);return {env,lock,proof};
}
async function login({env,proof}){
 for(const actor of identities){const [prefix]=ACTORS[actor];assert.equal(env['QA_'+prefix+'_LOGIN'],qaLogin(actor),'QA_LOGIN_SCOPE_MISMATCH:'+actor);assert.ok(env['QA_'+prefix+'_PASSWORD'],'QA_BINDING_MISSING:'+actor);}
 const health=await fetch(urlFor('/health'),{method:'GET',redirect:'error',signal:AbortSignal.timeout(HTTP_TIMEOUT_MS),headers:HEADERS});
 assert.equal(health.status,200);const h=await health.json();assert.equal(h.qaRun,'rc20261110');assert.equal(h.projectRef,PROJECT);
 assert.equal(h.backendSha,PAIR.backendSha);assert.equal(h.deploymentId,[PROJECT,proof.deployment.id,proof.version].join('_'));
 await mkdir('/tmp/freight-ci-qa',{recursive:true,mode:0o700});const sessions={},checks=[];
 // Incremental state is compatible with the unchanged protected cleanup steps.
 await writeFile(SESSION_FILE,JSON.stringify(sessions),{flag:'wx',mode:0o600});
 for(const actor of identities){
  const [prefix,role]=ACTORS[actor],response=await fetch(urlFor('/api/auth'),{method:'POST',headers:{...HEADERS,'Content-Type':'application/json'},body:JSON.stringify({action:'login',login:qaLogin(actor),password:env['QA_'+prefix+'_PASSWORD']}),redirect:'error',signal:AbortSignal.timeout(45000)});
  assert.equal(response.status,200,'QA_LOGIN_FAILED:'+actor);const data=await response.json();assert.ok(/^[a-f0-9]{64}$/.test(data.sessionToken??''),'QA_SESSION_INVALID:'+actor);
  sessions[actor]=data.sessionToken;await writeFile(SESSION_FILE,JSON.stringify(sessions),{mode:0o600});
  const profile=await fetch(urlFor('/api/session'),{method:'GET',headers:{...HEADERS,Authorization:'Bearer '+data.sessionToken},redirect:'error',signal:AbortSignal.timeout(HTTP_TIMEOUT_MS)});
  assert.equal(profile.status,200);const identity=await profile.json();assert.equal(identity.authenticated,true);assert.equal(identity.role,role,'QA_ROLE_MISMATCH:'+actor);
  checks.push({actor,role,profileStatus:profile.status});
 }
 assertSessions(sessions);await mkdir('reports',{recursive:true});
 await writeFile('reports/ci-qa-auth.json',JSON.stringify({result:'PASS',scope:'hosted-read-load identity only',fixtureBusinessWrites:0,checks,frontendSha:PAIR.frontendSha,backendSha:PAIR.backendSha,runId:env.GITHUB_RUN_ID,runAttempt:env.GITHUB_RUN_ATTEMPT},null,2)+'\n');
}
async function main(){
 const context=await protectedContext();
 if(process.argv.includes('--preflight')){console.log('HOSTED_READ_LOAD_EXACT_V90_PREFLIGHT');return;}
 if(process.argv.includes('--login')){await login(context);return;}
 const sessions=JSON.parse(await readFile(SESSION_FILE,'utf8'));
 const report=await measure(sessions);
 Object.assign(report,PAIR,{runId:context.env.GITHUB_RUN_ID,runAttempt:context.env.GITHUB_RUN_ATTEMPT,backendVersion:context.proof.version,backendBundle:context.proof.bundle});
 await mkdir('reports/isolated-rc',{recursive:true});await writeFile('reports/isolated-rc/hosted-read-load.json',JSON.stringify(report,null,2)+'\n');
 console.log('HOSTED_READ_LOAD_RESULT',JSON.stringify({status:report.status,attempted:report.attemptedRequests,successful:report.successfulRequests,p95Ms:report.p95Ms,primaryBlocker:report.primaryBlocker||null}));
 assert.equal(report.status,'PASS_BOUNDED_HOSTED_READ_LOAD','HOSTED_READ_LOAD_FAILED');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(error=>{console.error('HOSTED_READ_LOAD_BLOCKED',String(error?.message||'UNEXPECTED').replace(/[^A-Za-z0-9_:,. -]/g,'').slice(0,160));process.exitCode=1;});
