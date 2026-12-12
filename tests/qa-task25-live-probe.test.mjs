import {brokerRuntimeId,exactBrokerAction} from './helpers/task25-broker-binding.mjs';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {cleanupReadbackSql,probeIdentity,probeLifecycle} from './qa-task25-live-probe.mjs';
import {verifyProbeRun,verifyProbeReceipt} from './qa-task25-probe-evidence.mjs';
import {task25} from '../scripts/release/locked-qa-task25.mjs';

import {task25ProbeFixture,bindTask25ProbeUpload} from '../scripts/release/task25-probe-upload.mjs';
import {cleanupTask25Probe,task25StorageServiceHeaders} from '../scripts/release/task25-probe-physical.mjs';

const lock={frontendSha:task25.frontendSha,backendSha:task25.backendSha};
const repo='hakaru4i-afk/freight-quotes-web',workflow='.github/workflows/isolated-qa-oidc-browser.yml';
const env={GITHUB_ACTIONS:'true',GITHUB_REPOSITORY:repo,GITHUB_WORKFLOW_REF:repo+'/'+workflow+'@refs/heads/main',GITHUB_JOB:'task25-probe',
 GITHUB_REF:'refs/heads/main',GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_ACTOR:'hakaru4i-afk',GITHUB_TRIGGERING_ACTOR:'hakaru4i-afk',
 GITHUB_ACTOR_ID:'349383214',FREIGHT_QA_BROKER_WINDOW:'task25-probe',GITHUB_RUN_ATTEMPT:'1',GITHUB_RUN_ID:'48255',GITHUB_SHA:'a'.repeat(40)};
const event={inputs:{diagnostic_mode:'task25_probe',source_run_id:'48254'}};
const intent=probeIdentity(lock,env,event);
const route={deploymentId:'test-deployment'};
const id=await task25ProbeFixture(intent.runId);
const empty={documents:0,access:0,pendingProbe:0,storage:0,sessions:0,lease:1};
test('probe requires separate protected main dispatch and window, never a schedule or retry',()=>{
 assert.equal(intent.order,'QA-CI-48255-TASK25-PROBE');
 for(const change of [{FREIGHT_QA_BROKER_WINDOW:''},{GITHUB_RUN_ATTEMPT:'2'},{GITHUB_EVENT_NAME:'schedule'},{GITHUB_JOB:'real-qa'},{GITHUB_REF:'refs/heads/dev'}]){
  assert.throws(()=>probeIdentity(lock,{...env,...change},event),/CONTEXT_REJECTED/);
 }
 assert.equal(probeIdentity(lock,{...env,GITHUB_RUN_ATTEMPT:'2'},event,{recovery:true}).attempt,'1');
 assert.throws(()=>probeIdentity(lock,env,event,{recovery:true}),/CONTEXT_REJECTED/);
 assert.equal(intent.prepareRunId,'48254');
 for(const source_run_id of ['',env.GITHUB_RUN_ID,'invalid'])
  assert.throws(()=>probeIdentity(lock,env,{inputs:{...event.inputs,source_run_id}}),/CONTEXT_REJECTED/);
});
function simulation({lostUpload=false,lostLogin=false,staleAccepted=false,leftoverStorage=false,foreignId=false}={}){
 const calls=[];
 let file,softRemoved=false,closed=false,physicalStorage=false,sessionIssued=false;
 const fixture={id:foreignId?'00000000-0000-0000-0000-000000000003':id.id,name:intent.filename};
 const types={broker:async action=>{
  calls.push(action);
  if(action==='finish'){closed=true;sessionIssued=false;}
  if(action==='cleanup_probe'&&!leftoverStorage)physicalStorage=false;
  return {status:200,data:{ok:true,qaDataSchema:task25.schema,...(closed?{closed:true,objectKey:id.objectKey,storageMissing:!physicalStorage,metadataRemoved:true}:{prefix:'OWNER',login:'rc20261110-owner',password:'a'.repeat(64)})}};
 },api:async(path,{session,json,form,deploymentId}={})=>{
  if(deploymentId){
   calls.push('stale');
   return Response.json({error:'QA_DEPLOYMENT_MISMATCH'},{status:staleAccepted?200:412});
  }
  if(path==='/api/auth'){
   sessionIssued=true;
   if(lostLogin)throw Error('lost login after session commit');
   return Response.json({sessionToken:'b'.repeat(64)});
  }
  assert.equal(session,'b'.repeat(64));
  if(path==='/api/session')return Response.json(closed?{authenticated:false,role:null}:{authenticated:true,role:'owner'});
  if(path.startsWith('/api/documents/file?'))return file&&!softRemoved?new Response(file):new Response(null,{status:404});
  if(path.startsWith('/api/documents?'))return Response.json({access:'fixture-access',files:file&&!softRemoved?[fixture]:[]});
  if(form){
   assert.equal(form.get('order'),intent.order);
   assert.equal(form.get('uploadId'),id.uploadId);
   assert.equal(form.get('uploadKeys'),JSON.stringify([id.uploadKey]));
   file=await form.get('files').arrayBuffer();physicalStorage=true;
   calls.push('upload');
   if(lostUpload)throw Error('timed out after receiving object');
  }else{
   assert.deepEqual(json,{action:'remove',order:intent.order,id:fixture.id});
   softRemoved=true;
   calls.push('delete');
  }
  return Response.json({removed:true});
 },readCleanup:async()=>({...empty,storage:physicalStorage?1:0,sessions:sessionIssued?1:0})};
 return {calls,types,clean:()=>!physicalStorage&&!sessionIssued&&closed};
}
test('one protected session uploads, reads and removes one object then revokes the session',async()=>{
 const x=simulation();
 const result=await probeLifecycle(intent,route,x.types);
 assert.equal(result.deletedAndUnreadable,true);assert.equal(result.sessionRevoked,true);
 assert.deepEqual(x.calls,['stale','issue','upload','delete','finish','cleanup_probe']);assert.ok(x.clean());
});
test('lost upload response still cleans the exact fixture, without reporting PASS',async()=>{
 const x=simulation({lostUpload:true});
 await assert.rejects(probeLifecycle(intent,route,x.types),/timed out/);
 assert.deepEqual(x.calls,['stale','issue','upload','delete','finish','cleanup_probe']);assert.ok(x.clean());
});
test('lost login response still revokes the committed session without reporting PASS',async()=>{
 const x=simulation({lostLogin:true});
 await assert.rejects(probeLifecycle(intent,route,x.types),/lost login/);
 assert.deepEqual(x.calls,['stale','issue','finish','cleanup_probe']);assert.ok(x.clean());
});
test('application soft-delete hides the object but cannot satisfy physical receipt',async()=>{
 const x=simulation({leftoverStorage:true});
 await assert.rejects(probeLifecycle(intent,route,x.types),/PHYSICAL_CLEANUP_UNVERIFIED/);
 assert.ok(x.calls.includes('delete'));assert.ok(!x.clean());
});
test('stale deployment acceptance stops before issuing a credential',async()=>{
 const x=simulation({staleAccepted:true});
 await assert.rejects(probeLifecycle(intent,route,x.types),/STALE_DEPLOYMENT_NOT_REJECTED/);
 assert.deepEqual(x.calls,['stale']);
});
test('FULL requires exact run and current API/broker with positive cleanup proof',async()=>{
 const now=Date.parse('2026-12-11T07:00:00Z'),h='a'.repeat(40),sha='a'.repeat(64);
 const e={PROBE_RUN:'48255',GITHUB_SHA:h};
 const r={id:48255,run_attempt:1,repository:{full_name:repo},head_sha:h,head_branch:'main',path:workflow,event:'workflow_dispatch',
  status:'completed',conclusion:'success',actor:{id:349383214},triggering_actor:{id:349383214},updated_at:new Date(now).toISOString()};
 const jobs=[{name:'task25-probe',status:'completed',conclusion:'success',run_id:48255,head_sha:h}];
 assert.doesNotThrow(()=>verifyProbeRun(r,jobs,e,now));
 assert.throws(()=>verifyProbeRun(r,jobs,e,now+86400001),/RUN_NOT_TRUSTED/);
 assert.throws(()=>verifyProbeRun(r,[{...jobs[0],name:'real-qa'}],e,now),/JOB_NOT_PASSED/);
 const runtime={...lock,activeRuntimePair:{apiDeploymentId:route.deploymentId},deployment:{bundle:sha},broker:{id:id.id,version:1,bundle:sha}};
 const proof={...intent,upload:true,download:true,deletedAndUnreadable:true,sessionRevoked:true,leaseClosed:true,staleDeploymentRejected:true,
  contentSha256:sha,brokerId:id.id,brokerDeploymentId:task25.project+'_'+id.id+'_1',brokerVersion:1,brokerBundle:sha,
  apiBundle:sha,apiDeploymentId:route.deploymentId,cleanup:{...empty,version:1,objectKey:id.objectKey,storageMissing:true}};
 await verifyProbeReceipt(proof,runtime,e.PROBE_RUN,h);
 for(const bad of [{...proof,leaseClosed:false},{...proof,brokerVersion:2},{...proof,cleanup:undefined},
  {...proof,cleanup:{...proof.cleanup,storage:1}},{...proof,cleanup:{...proof.cleanup,pendingProbe:1}},
  {...proof,brokerId:'wrong'},{...proof,apiBundle:'b'.repeat(64)}]){
   await assert.rejects(verifyProbeReceipt(bad,runtime,e.PROBE_RUN,h),/RECEIPT_MISMATCH/);
 }
 assert.match(cleanupReadbackSql(intent,id),/storage\.objects.*freight-documents-qa-task25dec10/);
 assert.throws(()=>cleanupReadbackSql(intent,{...id,objectKey:'documents/a\'b'}),/SCOPE_REJECTED/);
});

test('physical cleanup verifies exact private provider object and bounded metadata',async()=>{
 const expected='Synthetic QA Storage probe '+intent.runId+'\n';
 let object=expected, metadata=[{id:id.id,name:id.filename,object_key:id.objectKey,upload_key:id.uploadKey}],access=[{order_code:id.order}];
 const calls=[];
 const invoke=(opts={})=>cleanupTask25Probe({...task25,fixture:id,runId:intent.runId,readEnv:n=>n==='SUPABASE_SECRET_KEYS'?'{"default":"sb_secret_mock"}':undefined,
   tx:{unsafe:async (q,v)=>{
     if(q.startsWith('SELECT id'))return metadata;
     if(q.startsWith('DELETE FROM') && q.includes('order_documents')){assert.deepEqual(v,[id.order,id.id,id.filename,id.objectKey,id.uploadKey]);metadata=[];}
     if(q.startsWith('DELETE FROM') && q.includes('order_access')){assert.deepEqual(v,[id.order]);access=[];}
     return access;
   }},request:async (url,{method,body,headers})=>{
     assert.equal(headers.apikey,'sb_secret_mock');assert.ok(!Object.hasOwn(headers,'Authorization'));
     calls.push(method||'GET');
     assert.match(url,/^https:\/\/ibclzdkxiozbzmniiygv\.supabase\.co\/storage\/v1\/object\//);
     if(method==='DELETE'){
      assert.deepEqual(JSON.parse(body),{prefixes:[id.objectKey]});
      assert.ok(url.endsWith('/'+task25.bucket));object=null;
      return Response.json([{name:id.objectKey}]);
     }
     assert.ok(url.endsWith('/'+task25.bucket+'/'+id.objectKey));
     return object===null?Response.json({code:'NoSuchKey'},{status:404}):new Response(object);
   },...opts});
 object='unexpected bytes';
 await assert.rejects(invoke(),/BYTES_MISMATCH/);assert.deepEqual(calls.splice(0),['GET']);
 object=expected;
 assert.deepEqual(await invoke(),{objectKey:id.objectKey,storageMissing:true,metadataRemoved:true});
 assert.deepEqual(calls.splice(0),['GET','DELETE','GET']);assert.deepEqual(metadata,[]);assert.deepEqual(access,[]);
 await assert.rejects(invoke({requireVisible:true}),/AMBIGUOUS_UPLOAD_KEEP_CLOSED/);
 assert.deepEqual(calls.splice(0),['GET']);
 await assert.rejects(invoke({bucket:'freight-documents'}),/SCOPE_REJECTED/);
});
test('reserved probe upload rejects unreviewed API source shape and unstable identities',async()=>{
 assert.throws(()=>bindTask25ProbeUpload('unreviewed'),/UNREVIEWED_PROBE_UPLOAD_LAYOUT/);
 assert.deepEqual(await task25ProbeFixture(intent.runId),id);
 assert.notEqual((await task25ProbeFixture('48256')).id,id.id);
 for(const bad of ['0','01','x','1/2','1234567890123456789']){
   await assert.rejects(task25ProbeFixture(bad),/RUN_ID_INVALID/);
 }
});

test('probe trusts only the Owner first-attempt dedicated PREPARE on the exact main SHA', async () => {
 const {verifyPrepareRun}=await import('./qa-task25-prepare-evidence.mjs');
 const now=Date.parse('2026-12-11T07:00:00Z');
 const cfg={PREPARE_RUN:intent.prepareRunId,GITHUB_SHA:env.GITHUB_SHA,GITHUB_RUN_ID:intent.runId};
 const run={id:Number(cfg.PREPARE_RUN),run_attempt:1,repository:{full_name:repo},head_repository:{full_name:repo},
  head_sha:env.GITHUB_SHA,head_branch:'main',path:'.github/workflows/locked-qa-staging.yml',event:'workflow_dispatch',
  status:'completed',conclusion:'success',actor:{id:349383214},triggering_actor:{id:349383214},
  run_started_at:new Date(now-30000).toISOString(),updated_at:new Date(now-1000).toISOString()};
 const route={name:'task25-route',run_id:run.id,run_attempt:1,head_sha:env.GITHUB_SHA,status:'completed',conclusion:'success'};
 const skipped={...route,name:'prepare-selection',conclusion:'skipped'};
 assert.doesNotThrow(()=>verifyPrepareRun(run,{total_count:2,jobs:[route,skipped]},cfg,now));
 for(const bad of [{...run,run_attempt:2},{...run,head_branch:'wrong'},{...run,head_sha:'b'.repeat(40)},
  {...run,head_repository:{full_name:'some/other'}},{...run,path:workflow},{...run,triggering_actor:{id:1}},
  {...run,updated_at:new Date(now+1).toISOString()},{...run,run_started_at:new Date(now-86400001).toISOString()}]){
  assert.throws(()=>verifyPrepareRun(bad,{total_count:2,jobs:[route,skipped]},cfg,now),/PREPARE_RUN_NOT_TRUSTED/);
 }
 for(const jobs of [[skipped], [route,route], [route,{...skipped,conclusion:'success'}], [{...route,conclusion:'failure'}]]){
  assert.throws(()=>verifyPrepareRun(run,{total_count:jobs.length,jobs},cfg,now),/PREPARE_JOB_NOT_PASSED/);
 }
 for(const jobs of [[{...route,run_attempt:2}], [{...route,run_id:1}]]){
  assert.throws(()=>verifyPrepareRun(run,{total_count:jobs.length,jobs},cfg,now),/PREPARE_JOB_LIST_INVALID/);
 }
 assert.throws(()=>verifyPrepareRun(run,{total_count:2,jobs:[route]},cfg,now),/PREPARE_JOB_LIST_INVALID/);
});

test('protected PREPARE receipt matches the full live API package and broker identity before issue', async () => {
 const {verifyPrepareReceipt}=await import('./qa-task25-prepare-evidence.mjs');
 const sha=ch=>ch.repeat(64);
 const api={project:task25.project,function:task25.api,qaDataSchema:task25.schema,qaStorageBucket:task25.bucket,
  deploymentId:'api-deployed-id',id:'api-id',version:1,bundle:sha('a'),package:{sourceCommit:lock.backendSha,entrySha256:sha('b')}};
 const broker={project:task25.project,slug:task25.broker,id:'broker-id',version:1,bundle:sha('c'),hashes:{'index.ts':sha('d')}};
 const live={route:api,broker};
 const receipt={...lock,kind:'task25-route-prepare',runId:intent.prepareRunId,attempt:'1',workflowSha:intent.workflowSha,
  productionAuthorized:false,...api,broker};
 assert.doesNotThrow(()=>verifyPrepareReceipt(receipt,live,intent));
 for(const bad of [{...receipt,runId:intent.runId},{...receipt,workflowSha:'b'.repeat(40)},
  {...receipt,attempt:'2'},{...receipt,productionAuthorized:true},{...receipt,backendSha:'b'.repeat(40)}]){
  assert.throws(()=>verifyPrepareReceipt(bad,live,intent),/PREPARE_RECEIPT_NOT_TRUSTED/);
 }
 for(const bad of [{...receipt,version:2},{...receipt,deploymentId:'wrong'},{...receipt,bundle:sha('e')},
  {...receipt,package:{...api.package,entrySha256:sha('e')}},{...receipt,broker:{...broker,version:2}},
  {...receipt,broker:{...broker,hashes:{'index.ts':sha('e')}}},{...receipt,unexpected:true}]){
  assert.throws(()=>verifyPrepareReceipt(bad,live,intent),/PREPARE_RECEIPT_RUNTIME_MISMATCH/);
 }
});

test('opaque Storage key uses only apikey and fails closed without a valid default',()=>{
 const from=v=>n=>n==='SUPABASE_SECRET_KEYS'?v:'legacy_key_should_not_be_read';
 assert.deepEqual(task25StorageServiceHeaders(from('{"default":"sb_secret_mock"}')),{apikey:'sb_secret_mock'});
 for(const bad of [undefined,'invalid','[]','{"secondary":"synthetic-secondary-credential"}','{"default":"jwt.legacy.signature"}'])
  assert.throws(()=>task25StorageServiceHeaders(from(bad)),/STORAGE_SECRET_CONFIGURATION_INVALID/);
});

test('every dedicated broker action pins the invoking revision; only finish can rebind after exact byte attestation',async()=>{
 const hash='f'.repeat(64), expected={project:task25.project,slug:task25.broker,id:id.id,version:1,bundle:hash,
  hashes:Object.fromEntries(['deno.json','index.ts','locked-qa-task25.mjs','policy.mjs'].map(k=>[k,hash]))};
 const newer={...expected,version:2};
 const mismatch={status:409,ok:false,region:task25.region,data:{error:'QA_BROKER_REVISION_MISMATCH'}};
 const ack=brokerDeploymentId=>({status:200,ok:true,region:task25.region,data:{ok:true,qaDataSchema:task25.schema,brokerDeploymentId}});
 const initial=brokerRuntimeId(expected), active=brokerRuntimeId(newer);
 for(const action of ['issue','finish','expire_fixture_deadline']){
  const invoke=async v=>{assert.equal(v,initial);return ack(v);};
  assert.equal((await exactBrokerAction({action,expected,invoke})).changed,false);
  await assert.rejects(exactBrokerAction({action,expected,invoke:async()=>ack(active)}),/IDENTITY_MISMATCH/);
 }
 let reads=0;
 const readback=async()=>{reads++;return newer;};
 for(const action of ['issue','expire_fixture_deadline']){
  assert.equal((await exactBrokerAction({action,expected,invoke:async()=>mismatch,readback})).ok,false);
 }
 assert.equal(reads,0);
 const calls=[];
 const result=await exactBrokerAction({action:'finish',expected,readback,invoke:async v=>{
  calls.push(v);return v===initial?mismatch:ack(v);
 }});
 assert.deepEqual(calls,[initial,active]);
 assert.equal(result.changed,true);
 await assert.rejects(exactBrokerAction({action:'finish',expected,invoke:async()=>mismatch,
  readback:async()=>({...newer,hashes:{...newer.hashes,'index.ts':'a'.repeat(64)}})}),/CLEANUP_BYTES_MISMATCH/);
});

test('lost upload response never removes a same-named foreign id',async()=>{
 const x=simulation({lostUpload:true,foreignId:true});
 await assert.rejects(probeLifecycle(intent,route,x.types),/CLEANUP_IDENTITY_MISMATCH/);
 assert.equal(x.calls.includes('delete'),false);
});
