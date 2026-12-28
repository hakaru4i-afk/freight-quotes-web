import{ensureAddressedLogistic}from'./qa-addressed-logistic-profile.mjs';
import{classifyQaResponseCookies,verifyMalformedQaLogin}from'./helpers/qa-malformed-login.mjs';
import {requireTask25AuthEvidence} from './qa-task25-auth-gate.mjs';
import {readQaStagingLock} from '../scripts/release/locked-qa-owner-staging-lock.mjs';
import {requireIntakeJob} from '../scripts/release/isolated-owner-task-handoff.mjs';
import {task25FullRequested} from '../scripts/release/locked-qa-task25-mode.mjs';
import {assertTask25Health,task25DeploymentFromReceipt,task25} from '../scripts/release/locked-qa-task25.mjs';
import {mkdir,readFile,writeFile,rm} from 'node:fs/promises';
const path='/tmp/freight-ci-qa/sessions.json',base='https://ibclzdkxiozbzmniiygv.supabase.co/functions/v1/freight-api-qa-rc20261110';
const ownerOnly=process.argv.includes('--owner-only');
if(ownerOnly)requireIntakeJob(process.env);
const actors=ownerOnly?{owner:['OWNER','owner']}:{owner:['OWNER','owner'],carrierA:['CARRIER_A','carrier'],carrierB:['CARRIER_B','carrier'],ved:['VED','logistic'],logistic:['LOGISTIC','logistic'],supplier:['SUPPLIER','supplier'],supplierB:['SUPPLIER_B','supplier'],designer:['DESIGNER','designer'],content:['CONTENT','content'],purchasing:['PURCHASING','purchasing'],certification:['CERTIFICATION','certification']};
const dedicated=task25FullRequested(readQaStagingLock());
if(ownerOnly&&dedicated)throw Error('OWNER_INTAKE_REQUIRES_STANDARD_QA');
async function request(route,body,token,{redirect}={}){const url=new URL(base+route);if(dedicated)url.searchParams.set('forceFunctionRegion',task25.region);const r=await fetch(url.href,{method:body?'POST':'GET',headers:{Origin:'https://hakaru4i-afk.github.io','Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(45000),redirect});return{status:r.status,data:await r.json(),requestId:r.headers.get('x-freight-request-id'),setCookiePresent:r.headers.has('set-cookie'),cookieEvidence:classifyQaResponseCookies(r.headers)};}
async function verifyTask25Transport(proof) {
 const id=task25DeploymentFromReceipt(proof);
 const health=await request('/health',null,null,{redirect:'error'});
 if(health.status!==200)throw Error('TASK25_QA_HEALTH_UNAVAILABLE');
 assertTask25Health(health.data,id);
}
async function readSessions(){
 try{const saved=JSON.parse(await readFile(path,'utf8'));
 if(!saved||typeof saved!=='object'||Array.isArray(saved)||Object.entries(saved).some(([actor,token])=>!Object.hasOwn(actors,actor)||typeof token!=='string'||! /^[a-f0-9]{64}$/.test(token)))throw Error('INVALID_QA_SESSION_FILE');
 return saved;}catch(e){if(e.code==='ENOENT')return {};throw e;}
}
async function revoked(token){
 for(let attempt=0;attempt<2;attempt++){
  try{const profile=await request('/api/session',null,token);if(profile.status===200&&profile.data.authenticated===false&&profile.data.role===null)return true;}catch{}
 }
 return false;
}
if(process.argv.includes('--logout')||process.argv.includes('--verify-revoked')){
 const verify=process.argv.includes('--verify-revoked'),defer=process.argv.includes('--defer-cleanup');
 const protectedJob=process.env.GITHUB_ACTIONS==='true'&&process.env.GITHUB_WORKFLOW_REF==='hakaru4i-afk/freight-quotes-web/.github/workflows/isolated-qa-oidc-browser.yml@refs/heads/main';
 if((verify||defer)&&!protectedJob)throw Error('PROTECTED_CLEANUP_REQUIRED');
 let failed=0;
 try{
  const sessions=await readSessions();
  if(dedicated&&Object.keys(sessions).length)await verifyTask25Transport(JSON.parse(await readFile(process.env.QA_BROWSER_BACKEND_PROOF_FILE,'utf8')));
  if(verify&&process.env.QA_EXPECT_ALL_SESSIONS==='true'&&Object.keys(sessions).length!==Object.keys(actors).length)throw Error('QA_SESSION_EVIDENCE_INCOMPLETE');
  for(const [actor,token] of Object.entries(sessions)){
   let ok=false;
   if(!verify){
    try{const result=await request('/api/auth',{action:'logout'},token);ok=result.status===200;if(!ok)console.log('QA_LOGOUT_HTTP',actor,result.status);}catch(e){console.log('QA_LOGOUT_TRANSPORT',actor,e.name);}
   }
   if(!ok)ok=await revoked(token);
   if(!ok){failed++;console.log('QA_SESSION_REVOCATION_UNCONFIRMED',actor);}
   else console.log('QA_SESSION_REVOCATION_CONFIRMED',actor);
  }
  if(defer){console.log('QA_SESSION_CLEANUP','AWAITING_BROKER_AND_FINAL_READBACK',failed);}
  else{console.log('QA_SESSION_CLEANUP',failed?'FAILED':'PASS');if(failed)process.exitCode=1;}
 }catch(e){console.log('QA_SESSION_CLEANUP_FAILED',e.name);process.exitCode=1;}
 finally{if(!defer)await rm('/tmp/freight-ci-qa',{recursive:true,force:true});}
}else{
 const report={result:'BLOCKED',environment:'isolated-qa',startedAt:new Date().toISOString(),runId:process.env.GITHUB_RUN_ID,runAttempt:process.env.GITHUB_RUN_ATTEMPT,checks:[]};
 try{
  const proofFile=process.env.QA_BROWSER_BACKEND_PROOF_FILE;
  if(proofFile)report.runtime=JSON.parse(await readFile(proofFile,'utf8'));
  const missing=Object.entries(actors).filter(([, [prefix]])=>!process.env['QA_'+prefix+'_LOGIN']||!process.env['QA_'+prefix+'_PASSWORD']).map(([id])=>id);
  if(missing.length)throw Error('MISSING_PROTECTED_QA_BINDINGS:'+missing.join(','));
  for(const [id,[prefix]]of Object.entries(actors))if(process.env['QA_'+prefix+'_LOGIN']!=='rc20261110-'+id.toLowerCase())throw Error('QA_LOGIN_SCOPE_MISMATCH:'+id);
  if(dedicated)await verifyTask25Transport(report.runtime);
  else {
   const h=await request('/health');
   if(h.status!==200||h.data.qaRun!=='rc20261110'||h.data.projectRef!=='ibclzdkxiozbzmniiygv')throw Error('QA_ISOLATION_NOT_VERIFIED');
  }
  if(dedicated){
   report.task25AuthPrecheck=requireTask25AuthEvidence();
   report.malformedLogin={result:'PASS',status:400,sessionCredentialIssued:false};
  }else if(!ownerOnly){
   report.malformedLogin=await verifyMalformedQaLogin(request,flags=>{
    report.malformedLoginChecks=flags;
    console.log('QA_MALFORMED_LOGIN_CONTRACT_FLAGS',JSON.stringify(flags));
   },{standardStagingEdge:true});
   console.log('QA_MALFORMED_LOGIN_REJECTED',400);
  }
  await mkdir('/tmp/freight-ci-qa',{recursive:true,mode:0o700});await writeFile('/tmp/freight-ci-qa/actors.json',JSON.stringify(Object.fromEntries(Object.entries(actors).map(([id,[prefix,role]])=>[id,{login:process.env['QA_'+prefix+'_LOGIN'],role}]))),{mode:0o600});const sessions={};
  for(const [id,[prefix,role]]of Object.entries(actors)){
   const auth=await request('/api/auth',{action:'login',login:process.env['QA_'+prefix+'_LOGIN'],password:process.env['QA_'+prefix+'_PASSWORD']});
   if(auth.status!==200||! /^[a-f0-9]{64}$/.test(auth.data.sessionToken||''))throw Error('QA_LOGIN_FAILED:'+id+':'+auth.status);
   sessions[id]=auth.data.sessionToken;await writeFile(path,JSON.stringify(sessions),{mode:0o600});
   const profile=await request('/api/session',null,sessions[id]);if(profile.status!==200||profile.data.role!==role)throw Error('QA_ROLE_MISMATCH:'+id);
   report.checks.push({actor:id,result:'PASS',profileStatus:profile.status,loginRequestId:auth.requestId});console.log('QA_REAL_AUTH_PASS',id);
  }
  if(!ownerOnly)await ensureAddressedLogistic(request,process.env.QA_LOGISTIC_LOGIN,sessions.owner);
  report.result='PASS';
 }catch(e){report.reason=String(e.message).replace(/[^A-Za-z0-9_:,-]/g,'').slice(0,250);console.log('QA_AUTH_BLOCKED',report.reason);process.exitCode=1;}
 report.completedAt=new Date().toISOString();
 await mkdir('reports',{recursive:true});await writeFile('reports/ci-qa-auth.json',JSON.stringify(report,null,2));
}
