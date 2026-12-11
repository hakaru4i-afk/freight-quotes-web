import assert from 'node:assert/strict';
import test from 'node:test';
import {assertTask25Health,task25,task25DeploymentFromReceipt,task25FunctionUrl} from '../scripts/release/locked-qa-task25.mjs';
import {buildBroker} from '../scripts/release/prepare-task25-qa-broker.mjs';

const id=task25.project+'_2cd97831-34e4-4403-909c-03a87a2e7b19_4';
const apiFunction=task25.api;
const lock={frontendSha:task25.frontendSha,backendSha:task25.backendSha};
const pair={...lock,apiDeploymentId:id,apiProject:task25.project,apiFunction,environment:'staging',productionAuthorized:false};
const receipt={...lock,function:apiFunction,stagingUrl:task25.browserSite,frontendTransport:'RUNNER_FROZEN_GIT',activeRuntimePair:pair,qaDataSchema:task25.schema,qaStorageBucket:task25.bucket};
const health={ok:true,projectRef:task25.project,environment:'staging',qaRun:task25.gatewayRun,
  backendSha:task25.backendSha,qaDataSchema:task25.schema,qaStorageBucket:task25.bucket,legacyQaSchemaReady:true,deploymentId:id};

test('2.5 requires schema, bucket and the same deployed candidate in staging attestation and health',()=>{
  assert.equal(task25DeploymentFromReceipt(receipt),id);
  assert.doesNotThrow(()=>assertTask25Health(health,id));
  for(const key of ['qaDataSchema','qaStorageBucket','backendSha']){
    assert.throws(()=>task25DeploymentFromReceipt({...receipt,[key]:'wrong'}),/TASK25_QA_RECEIPT_MISMATCH/);
    assert.throws(()=>assertTask25Health({...health,[key]:'wrong'},id),/TASK25_QA_RUNTIME_IDENTITY_MISMATCH/);
  }
  assert.throws(()=>task25DeploymentFromReceipt({...receipt,activeRuntimePair:{...pair,frontendSha:'wrong'}}),/TASK25_QA_RECEIPT_MISMATCH/);
  for(const [key,value] of [['legacyQaSchemaReady',false],['deploymentId',id.slice(0,-1)+'5'],['environment','production']]){
    assert.throws(()=>assertTask25Health({...health,[key]:value},id),/TASK25_QA_RUNTIME_IDENTITY_MISMATCH/);
  }
});

test('2.5 sends broker and API traffic to the same staging region without selecting a schema by URL',()=>{
  for(const slug of [task25.broker,apiFunction]){
    const url=task25FunctionUrl(slug);
    assert.equal(url.origin,'https://'+task25.project+'.supabase.co');
    assert.equal(url.pathname,'/functions/v1/'+slug);
    assert.equal(url.search,'?forceFunctionRegion=eu-central-1');
  }
});

test('broker build rejects an altered or unrelated readback',()=>{
  assert.throws(()=>buildBroker({version:9,files:{}}),/TASK25_UNVERIFIED_BROKER_SOURCE/);
  assert.throws(()=>buildBroker({version:10,slug:'freight-qa-credential-broker',files:{'index.ts':'unknown'}}),
    /TASK25_UNVERIFIED_BROKER_SOURCE/);
});
