import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyBaseline} from '../scripts/release/production-baseline-smoke.mjs';
import {targetFunction,project} from '../scripts/release/locked-release.mjs';
const live={frontendSha:'a'.repeat(40),backendSha:'b'.repeat(40)};
const candidate={frontendSha:'c'.repeat(40),backendSha:'d'.repeat(40)};
const slug=targetFunction(live),deployment=project+'_479d5a9b-62c2-41b2-9854-e81d4b06e4c8_1',version='SH-01.30.82 v';
function fixture({wrongProject=false,loginStatus=200,wrongRole=false,revoked=true,anonymousStatus=403}={}){
 const calls=[];let loggedOut=false;
 const fetcher=async(url,options={})=>{
  const u=new URL(url),path=u.pathname;calls.push({path,host:u.hostname,method:options.method||'GET'});
  assert.equal(options.redirect,'error');
  if(u.hostname==='hakaru4i-afk.github.io'){
   if(path.endsWith('/production-release-manifest.json'))return Response.json({environment:'production',publicationState:'PUBLISHED',businessVersion:version,frontendBuild:'fixture',frontendSourceCommit:live.frontendSha,backendSourceCommit:live.backendSha,apiFunction:slug,apiDeploymentId:deployment});
   if(path.endsWith('/build-info.json'))return Response.json({environment:'production',releaseVersion:version,build:'fixture'});
   throw Error('Unexpected public path');
  }
  assert.equal(u.hostname,project+'.supabase.co');
  assert.ok(path.startsWith('/functions/v1/'+slug+'/'));
  assert.equal(u.searchParams.get('forceFunctionRegion'),'eu-central-1');
  if(path.endsWith('/health'))return Response.json({ok:true,environment:'production',projectRef:wrongProject?'wrong':project,apiFunction:slug,release:version,...live,deploymentId:deployment});
  if(path.endsWith('/api/owner-register-execution'))return Response.json({},{status:anonymousStatus});
  if(path.endsWith('/api/auth')){
   const body=JSON.parse(options.body);
   if(body.action==='login')return Response.json({ok:true,sessionToken:'f'.repeat(64)},{status:loginStatus});
   assert.equal(body.action,'logout');loggedOut=true;return Response.json({ok:true});
  }
  if(path.endsWith('/api/session'))return Response.json({authenticated:!loggedOut||!revoked,role:wrongRole?'carrier':'owner'});
  throw Error('Unexpected endpoint');
 };
 return {fetcher,calls};
}
const run=(f,lock=candidate)=>verifyBaseline({candidate:lock,login:'synthetic-owner',password:'fixture-only',fetcher:f.fetcher});
test('reports the live pair separately from unpublished lock and verifies real-route auth contract',async()=>{
 const f=fixture(),proof=await run(f);
 assert.deepEqual(proof.live,live);assert.deepEqual(proof.candidate,candidate);
 assert.equal(proof.candidatePublished,false);assert.equal(proof.ownerLogin,'PASS');assert.equal(proof.sessionRevoked,'PASS');
 assert.equal((await run(fixture(),live)).candidatePublished,true);
});
test('wrong project and missing anonymous denial stop before any credential request',async()=>{
 for(const [opts,error] of [[{wrongProject:true},/BASELINE_LIVE_API_IDENTITY_MISMATCH/],[{anonymousStatus:200},/BASELINE_ANONYMOUS_ACCESS_NOT_DENIED/]]){
  const f=fixture(opts);await assert.rejects(run(f),error);assert.ok(!f.calls.some(c=>c.path.endsWith('/api/auth')));
 }
});
test('HTTP 401 is a failure, never a successful baseline',async()=>{
 await assert.rejects(run(fixture({loginStatus:401})),/PRODUCTION_LOGIN_REJECTED_401/);
});
test('failed role verification still revokes the session; unsuccessful revocation fails the smoke',async()=>{
 const f=fixture({wrongRole:true});await assert.rejects(run(f),/BASELINE_OWNER_SESSION_INVALID/);
 assert.equal(f.calls.filter(c=>c.path.endsWith('/api/auth')).length,2);
 await assert.rejects(run(fixture({revoked:false})),/BASELINE_SESSION_NOT_REVOKED/);
});
