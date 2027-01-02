// Read-only production smoke. Never deploys, changes business data or opens QA sessions.
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {readLock,readCurrentSite,validateLock,targetFunction,project,publishedApiSource} from './locked-release.mjs';
import {loginProductionOwner} from './production-owner-login.mjs';

export async function verifyBaseline({candidate,login,password,fetcher=fetch}){
 const planned=validateLock(candidate),manifest=await readCurrentSite(fetcher);
 const live=validateLock({frontendSha:manifest.frontendSourceCommit,backendSha:manifest.backendSourceCommit});
 const apiSource=publishedApiSource(manifest);
 const slug=targetFunction(apiSource);
 assert.equal(manifest.publicationState,'PUBLISHED','BASELINE_PUBLICATION_NOT_CONFIRMED');
 assert.equal(manifest.apiFunction,slug,'BASELINE_FRONTEND_BACKEND_PAIR_MISMATCH');
 assert.match(manifest.apiDeploymentId,new RegExp('^'+project+'_[a-f0-9-]{36}_[1-9][0-9]*$'));
 const endpoint='https://'+project+'.supabase.co/functions/v1/'+slug;
 const request=(path,options={})=>fetcher(endpoint+path+(path.includes('?')?'&':'?')+'forceFunctionRegion=eu-central-1',{
  ...options,headers:{Origin:'https://hakaru4i-afk.github.io',...options.headers},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(20000)
 });
 const healthResponse=await request('/health');
 assert.equal(healthResponse.status,200,'BASELINE_HEALTH_HTTP_ERROR');
 const health=await healthResponse.json();
 assert.ok(health.ok===true&&health.environment==='production'&&health.projectRef===project&&health.apiFunction===slug&&
  health.release===manifest.businessVersion&&health.frontendSha===apiSource.frontendSha&&health.backendSha===apiSource.backendSha&&health.deploymentId===manifest.apiDeploymentId,
  'BASELINE_LIVE_API_IDENTITY_MISMATCH');
 const denied=await request('/api/owner-register-execution?register=remarks');
 assert.equal(denied.status,403,'BASELINE_ANONYMOUS_ACCESS_NOT_DENIED');
 const token=await loginProductionOwner({endpoint,login,password,fetchImpl:fetcher});
 const headers={Authorization:'Bearer '+token,'Content-Type':'application/json'};
 try{
  const session=await request('/api/session',{headers});
  assert.equal(session.status,200,'BASELINE_OWNER_SESSION_HTTP_ERROR');
  const profile=await session.json();
  assert.ok(profile.authenticated===true&&profile.role==='owner','BASELINE_OWNER_SESSION_INVALID');
 }finally{
  const logout=await request('/api/auth',{method:'POST',headers,body:JSON.stringify({action:'logout'})});
  assert.equal(logout.status,200,'BASELINE_LOGOUT_FAILED');
  const revoked=await request('/api/session',{headers});
  assert.ok(revoked.ok&&(await revoked.json()).authenticated===false,'BASELINE_SESSION_NOT_REVOKED');
 }
 return {status:'PASS',productionProject:project,releaseVersion:manifest.businessVersion,apiFunction:slug,
  live,candidate:planned,candidatePublished:live.frontendSha===planned.frontendSha&&live.backendSha===planned.backendSha,
  ownerLogin:'PASS',ownerSession:'PASS',anonymousDenied:'PASS',sessionRevoked:'PASS'};
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===resolve(process.argv[1])){
 try{
  const env=process.env;
  assert.ok(env.GITHUB_ACTIONS==='true'&&env.GITHUB_REPOSITORY==='hakaru4i-afk/freight-quotes-web'&&
   env.GITHUB_REF==='refs/heads/main'&&env.GITHUB_EVENT_NAME==='workflow_dispatch'&&
   env.GITHUB_WORKFLOW_REF==='hakaru4i-afk/freight-quotes-web/.github/workflows/production-baseline-smoke.yml@refs/heads/main'&&
   env.GITHUB_ACTOR==='hakaru4i-afk'&&env.GITHUB_TRIGGERING_ACTOR==='hakaru4i-afk'&&env.GITHUB_JOB==='production-readonly',
   'PROTECTED_BASELINE_SMOKE_REQUIRED');
  console.log(JSON.stringify(await verifyBaseline({candidate:readLock(),login:env.SMOKE_OWNER_LOGIN,password:env.SMOKE_OWNER_PASSWORD})));
 }catch(error){console.error(/^[A-Z0-9_]+$/.test(error?.message||'')?error.message:'PRODUCTION_BASELINE_SMOKE_FAILED');process.exitCode=1;}
}
