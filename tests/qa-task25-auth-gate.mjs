// Verification only, in existing protected FULL; never replay a response cookie.
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {assertTask25Health,task25,task25DeploymentFromReceipt,task25FunctionUrl} from '../scripts/release/locked-qa-task25.mjs';
import {task25FullRequested} from '../scripts/release/locked-qa-task25-mode.mjs';
import {readLock} from '../scripts/release/locked-release.mjs';
import {classifyQaResponseCookies,requestMalformedQaLogin} from './helpers/qa-malformed-login.mjs';

const check=(condition,code)=>{if(!condition)throw Error('TASK25_AUTH_'+code);};
const own=(v,k)=>Object.hasOwn(v,k);
const object=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
const read=file=>JSON.parse(readFileSync(file,'utf8'));
const same=(a,b)=>object(a)&&object(b)&&Object.keys(a).length===Object.keys(b).length&&
 Object.keys(b).every(k=>own(a,k)&&a[k]===b[k]);
const save=(file,data)=>{mkdirSync(dirname(file),{recursive:true,mode:0o700});writeFileSync(file,JSON.stringify(data),{flag:'wx',mode:0o600});};

export const task25SessionCountSql =
 'SELECT (SELECT count(*)::int FROM "'+task25.schema+'".sessions) AS sessions, '+
 '(SELECT count(*)::int FROM "'+task25.schema+'".ci_credential_leases WHERE NOT closed OR expires_at>clock_timestamp()) AS leases, '+
 '(SELECT count(*)::int FROM "'+task25.schema+'".activity WHERE type=\'auth_login\') AS logins';
const databaseUrl='https://api.supabase.com/v1/projects/'+task25.project+'/database/query/read-only';
function validCounts(counts){
 return object(counts)&&Object.keys(counts).length===3&&counts.sessions===0&&counts.leases===0&&
  Number.isSafeInteger(counts.logins)&&counts.logins>=0;
}
export async function readTask25SessionCounts(token,fetcher=fetch){
 check(typeof token==='string'&&token.length>0,'READ_TOKEN_MISSING');
 let rows;
 try{
  const res=await fetcher(databaseUrl,{method:'POST',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000),
   headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({query:task25SessionCountSql})});
  check(res.ok,'READ_HTTP');
  rows=await res.json();
 }catch{throw Error('TASK25_AUTH_READ_UNAVAILABLE');}
 check(Array.isArray(rows)&&rows.length===1&&validCounts(rows[0]),'READ_NOT_CLEAN');
 return {sessions:rows[0].sessions,leases:rows[0].leases,logins:rows[0].logins};
}

export async function checkTask25AnonymousRefusal(deploymentId,fetcher=fetch){
 const request=async(route,body)=>{
  const url=task25FunctionUrl(task25.api);
  url.pathname+=route;
  const response=await fetcher(url,{method:body?'POST':'GET',headers:{
   Origin:'https://hakaru4i-afk.github.io','Content-Type':'application/json','x-freight-qa-deployment':deploymentId,
  },redirect:'error',cache:'no-store',credentials:'omit',
  body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(20000)});
  return {status:response.status,data:await response.json(),cookieEvidence:classifyQaResponseCookies(response.headers)};
 };
 const runtime=await request('/health');
 check(runtime.status===200,'HEALTH_HTTP');
 assertTask25Health(runtime.data,deploymentId);
 const bad=await requestMalformedQaLogin(request);
 const body=bad.data;
 check(bad.status===400&&object(body)&&body.ok!==true&&typeof body.error==='string'&&body.error.trim()&&!own(body,'sessionToken'),'REJECTION_CONTRACT');
 const noCredential=res=>res.cookieEvidence.cookieClassificationAvailable===true&&
  res.cookieEvidence.applicationSessionCookiePresent===false&&object(res.data)&&!own(res.data,'sessionToken');
 check(noCredential(bad),'REJECTION_CREDENTIAL');
 const session=await request('/api/session');
 check(session.status===200&&noCredential(session)&&session.data.authenticated===false&&session.data.role===null,'ANONYMOUS_SESSION');
 const owner=await request('/api/owner-register-execution');
 check(owner.status===403&&noCredential(owner)&&owner.data.error==='OWNER_ONLY','OWNER_REFUSAL');
 return {result:'PASS',otherCookiePresent:bad.cookieEvidence.otherCookiePresent===true};
}

function context(env=process.env){
 check(task25FullRequested(readLock(),env)&&env.QA_TASK25_ROUTE==='true'&&env.GITHUB_RUN_ATTEMPT==='1'&&
  /^[1-9]\d*$/.test(env.GITHUB_RUN_ID||'')&&/^[a-f0-9]{40}$/.test(env.GITHUB_SHA||'')&&
  env.LOCKED_QA_DIR&&env.QA_BROWSER_BACKEND_PROOF_FILE===join(env.LOCKED_QA_DIR,'before.json'),'CONTEXT');
 const identity={runId:env.GITHUB_RUN_ID,attempt:env.GITHUB_RUN_ATTEMPT,mainSha:env.GITHUB_SHA,
  frontendSha:task25.frontendSha,backendSha:task25.backendSha,project:task25.project,schema:task25.schema,
  deploymentId:task25DeploymentFromReceipt(read(env.QA_BROWSER_BACKEND_PROOF_FILE))};
 return {identity,files:Object.fromEntries(['before','negative','after'].map(p=>[p,join(env.LOCKED_QA_DIR,'auth-precheck-'+p+'.json')]))};
}

const savePhase=(files,phase,data)=>{
 save(files[phase],data);
 save(join('reports','task25-auth-precheck-'+phase+'.json'),data);
};

export function assertTask25AuthEvidence(identity,before,negative,after){
 check([before,negative,after].every(x=>same(x?.identity,identity)),'EVIDENCE_IDENTITY');
 check(validCounts(before.counts)&&validCounts(after.counts)&&same(before.counts,after.counts),'EVIDENCE_DB');
 check(negative.result==='PASS'&&typeof negative.otherCookiePresent==='boolean','EVIDENCE_NEGATIVE');
 return {result:'PASS',identity,before:before.counts,after:after.counts,otherCookiePresent:negative.otherCookiePresent};
}
export function requireTask25AuthEvidence(){
 const {identity,files}=context();
 return assertTask25AuthEvidence(identity,read(files.before),read(files.negative),read(files.after));
}

async function main(mode,env=process.env){
 if(mode==='--require'){
  requireTask25AuthEvidence();
  console.log('TASK25_AUTH_PRECHECK_PASS');
  return;
 }
 const {identity,files}=context(env);
 if(mode==='--negative'){
  check(!env.FQ_TASK25_DB_READ_TOKEN&&!env.SUPABASE_ACCESS_TOKEN&&!env.ACTIONS_ID_TOKEN_REQUEST_TOKEN&&!env.ACTIONS_ID_TOKEN_REQUEST_URL,'UNEXPECTED_AUTH_SECRETS');
  const before=read(files.before);
  check(same(before.identity,identity)&&validCounts(before.counts),'BEFORE_EVIDENCE');
  let verdict;
  try{verdict=await checkTask25AnonymousRefusal(identity.deploymentId);}
  catch(error){
   savePhase(files,'negative',{identity,result:'FAIL'});
   throw error;
  }
  savePhase(files,'negative',{identity,...verdict});
  return;
 }
 check(mode==='--before'||mode==='--after','MODE');
 const phase=mode.slice(2);
 if(phase==='after'){
  const before=read(files.before);
  check(same(before.identity,identity)&&validCounts(before.counts),'BEFORE_EVIDENCE');
 }
 const counts=await readTask25SessionCounts(env.FQ_TASK25_DB_READ_TOKEN);
 savePhase(files,phase,{identity,counts});
 if(phase==='after')check(same(read(files.before).counts,counts),'SESSION_ACTIVITY_CHANGED');
 console.log('TASK25_AUTH_READBACK',phase,JSON.stringify(counts));
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 main(process.argv[2]).catch(e=>{
  const code=/^TASK25_[A-Z_]+$/.test(e?.message||'')?e.message:'TASK25_AUTH_PRECHECK_FAILED';
  console.error(code);
  process.exitCode=1;
 });
}
