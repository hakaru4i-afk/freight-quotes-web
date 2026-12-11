import assert from 'node:assert/strict';
import {test} from 'node:test';
import {probeIdentity,probeLifecycle} from './qa-task25-live-probe.mjs';
import {verifyProbeRun,verifyProbeReceipt} from './qa-task25-probe-evidence.mjs';
import {task25} from '../scripts/release/locked-qa-task25.mjs';

const lock={frontendSha:task25.frontendSha,backendSha:task25.backendSha};
const repo='hakaru4i-afk/freight-quotes-web',workflow='.github/workflows/isolated-qa-oidc-browser.yml';
const env={GITHUB_ACTIONS:'true',GITHUB_REPOSITORY:repo,GITHUB_WORKFLOW_REF:repo+'/'+workflow+'@refs/heads/main',GITHUB_JOB:'task25-probe',
 GITHUB_REF:'refs/heads/main',GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_ACTOR:'hakaru4i-afk',GITHUB_TRIGGERING_ACTOR:'hakaru4i-afk',
 GITHUB_ACTOR_ID:'349383214',FREIGHT_QA_BROKER_WINDOW:'task25-probe',GITHUB_RUN_ATTEMPT:'1',GITHUB_RUN_ID:'48255'};
const event={inputs:{diagnostic_mode:'task25_probe',source_run_id:''}};
const intent=probeIdentity(lock,env,event);
const route={deploymentId:'test-deployment'};
test('probe requires separate protected main dispatch and window, never a schedule or retry',()=>{
 assert.equal(intent.order,'QA-CI-48255-TASK25-PROBE');
 for(const change of [{FREIGHT_QA_BROKER_WINDOW:''},{GITHUB_RUN_ATTEMPT:'2'},{GITHUB_EVENT_NAME:'schedule'},{GITHUB_JOB:'real-qa'},{GITHUB_REF:'refs/heads/dev'}]){
  assert.throws(()=>probeIdentity(lock,{...env,...change},event),/CONTEXT_REJECTED/);
 }
 assert.throws(()=>probeIdentity(lock,env,{inputs:{...event.inputs,source_run_id:'123'}}),/CONTEXT_REJECTED/);
});
function simulation({lostUpload=false,staleAccepted=false}={}){
 const calls=[];
 let file,closed=false;
 const fixture={id:'fixture-id',name:intent.filename};
 const types={broker:async action=>{
  calls.push(action);
  if(action==='finish')closed=true;
  return {status:200,data:{ok:true,qaDataSchema:task25.schema,...(closed?{closed:true}:{prefix:'OWNER',login:'rc20261110-owner',password:'a'.repeat(64)})}};
 },api:async(path,{session,json,form,deploymentId}={})=>{
  if(deploymentId){
   calls.push('stale');
   return Response.json({error:'QA_DEPLOYMENT_MISMATCH'},{status:staleAccepted?200:412});
  }
  if(path==='/api/auth')return Response.json({sessionToken:'b'.repeat(64)});
  assert.equal(session,'b'.repeat(64));
  if(path==='/api/session')return Response.json(closed?{authenticated:false,role:null}:{authenticated:true,role:'owner'});
  if(path.startsWith('/api/documents/file?'))return file?new Response(file):new Response(null,{status:404});
  if(path.startsWith('/api/documents?'))return Response.json({access:'fixture-access',files:file?[fixture]:[]});
  if(form){
   assert.equal(form.get('order'),intent.order);
   file=await form.get('files').arrayBuffer();
   calls.push('upload');
   if(lostUpload)throw Error('timed out after receiving object');
  }else{
   assert.deepEqual(json,{action:'remove',order:intent.order,id:fixture.id});
   file=undefined;
   calls.push('delete');
  }
  return Response.json({removed:true});
 }};
 return {calls,types,clean:()=>!file&&closed};
}
test('one protected session uploads, reads and removes one object then revokes the session',async()=>{
 const x=simulation();
 const result=await probeLifecycle(intent,route,x.types);
 assert.equal(result.deletedAndUnreadable,true);assert.equal(result.sessionRevoked,true);
 assert.deepEqual(x.calls,['stale','issue','upload','delete','finish']);assert.ok(x.clean());
});
test('lost upload response still cleans the exact fixture, without reporting PASS',async()=>{
 const x=simulation({lostUpload:true});
 await assert.rejects(probeLifecycle(intent,route,x.types),/timed out/);
 assert.deepEqual(x.calls,['stale','issue','upload','delete','finish']);assert.ok(x.clean());
});
test('stale deployment acceptance stops before issuing a credential',async()=>{
 const x=simulation({staleAccepted:true});
 await assert.rejects(probeLifecycle(intent,route,x.types),/STALE_DEPLOYMENT_NOT_REJECTED/);
 assert.deepEqual(x.calls,['stale']);
});
test('FULL requires exact run and current API/broker with positive cleanup proof',()=>{
 const now=Date.parse('2026-12-11T07:00:00Z'),h='a'.repeat(40),sha='a'.repeat(64);
 const e={PROBE_RUN:'48255',GITHUB_SHA:h};
 const r={id:48255,run_attempt:1,repository:{full_name:repo},head_sha:h,head_branch:'main',path:workflow,event:'workflow_dispatch',
  status:'completed',conclusion:'success',actor:{id:349383214},triggering_actor:{id:349383214},updated_at:new Date(now).toISOString()};
 const jobs=[{name:'task25-probe',status:'completed',conclusion:'success',run_id:48255,head_sha:h}];
 assert.doesNotThrow(()=>verifyProbeRun(r,jobs,e,now));
 assert.throws(()=>verifyProbeRun(r,jobs,e,now+86400001),/RUN_NOT_TRUSTED/);
 assert.throws(()=>verifyProbeRun(r,[{...jobs[0],name:'real-qa'}],e,now),/JOB_NOT_PASSED/);
 const runtime={...lock,activeRuntimePair:{apiDeploymentId:route.deploymentId},broker:{version:1,bundle:sha}};
 const proof={...intent,upload:true,download:true,deletedAndUnreadable:true,sessionRevoked:true,leaseClosed:true,staleDeploymentRejected:true,
  contentSha256:sha,brokerVersion:1,brokerBundle:sha,apiDeploymentId:route.deploymentId};
 assert.doesNotThrow(()=>verifyProbeReceipt(proof,runtime,e.PROBE_RUN));
 assert.throws(()=>verifyProbeReceipt({...proof,leaseClosed:false},runtime,e.PROBE_RUN),/RECEIPT_MISMATCH/);
 assert.throws(()=>verifyProbeReceipt({...proof,brokerVersion:2},runtime,e.PROBE_RUN),/RECEIPT_MISMATCH/);
});
