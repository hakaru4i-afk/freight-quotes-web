import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import test from 'node:test';
import {assertTask25Health,task25,task25DeploymentFromReceipt,task25FunctionUrl} from '../scripts/release/locked-qa-task25.mjs';
import {buildBroker} from '../scripts/release/prepare-task25-qa-broker.mjs';

const id=task25.project+'_2cd97831-34e4-4403-909c-03a87a2e7b19_4';
const apiFunction=task25.api;
const lock={frontendSha:task25.frontendSha,backendSha:task25.backendSha};
const pair={...lock,apiDeploymentId:id,apiProject:task25.project,apiFunction,environment:'staging',productionAuthorized:false};
const receipt={...lock,function:apiFunction,stagingUrl:task25.browserSite,frontendTransport:'RUNNER_FROZEN_GIT',activeRuntimePair:pair,qaDataSchema:task25.schema,qaStorageBucket:task25.bucket};
const health={ok:true,projectRef:task25.project,environment:'staging',qaRun:task25.runtimeRun,qaGatewayRun:task25.gatewayRun,
  backendSha:task25.backendSha,qaDataSchema:task25.schema,qaStorageBucket:task25.bucket,legacyQaSchemaReady:true,deploymentId:id};

test('2.5 requires schema, bucket and the same deployed candidate in staging attestation and health',()=>{
  assert.equal(task25DeploymentFromReceipt(receipt),id);
  assert.doesNotThrow(()=>assertTask25Health(health,id));
  for(const key of ['qaDataSchema','qaStorageBucket','backendSha']){
    assert.throws(()=>task25DeploymentFromReceipt({...receipt,[key]:'wrong'}),/TASK25_QA_RECEIPT_MISMATCH/);
    assert.throws(()=>assertTask25Health({...health,[key]:'wrong'},id),/TASK25_QA_RUNTIME_IDENTITY_MISMATCH/);
  }
  assert.throws(()=>task25DeploymentFromReceipt({...receipt,activeRuntimePair:{...pair,frontendSha:'wrong'}}),/TASK25_QA_RECEIPT_MISMATCH/);
  for(const [key,value] of [['qaRun',task25.gatewayRun],['qaGatewayRun',task25.runtimeRun],['legacyQaSchemaReady',false],['deploymentId',id.slice(0,-1)+'5'],['environment','production']]){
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

test('isolated entry startup reaches Deno.serve with the pinned Backend validator and fails closed on tuple drift',t=>{
  // Resolve the temporary-directory alias before granting the child access to the fixture file.
  const directory=realpathSync(mkdtempSync(join(tmpdir(),'task25-startup-')));
  t.after(()=>rmSync(directory,{recursive:true,force:true}));
  const path=join(directory,'index.ts');
  // Exact validator from Backend SHA 8e71a83. The protected build also checks the complete emitted entry.
  const validate=`function validateDeployment(config) {
  const projects = { staging: "ibclzdkxiozbzmniiygv", production: "ooclsrndeygojtofuyte" };
  if (projects[config.environment] !== config.projectRef) throw Error("Deployment project/environment mismatch");
  const run = config.qaRun;
  if (run) {
    if (config.environment !== "staging" || !/^[a-z0-9]{8,24}$/.test(run)) throw Error("QA isolation is allowed only in staging");
    if (config.schema !== "freight_qa_" + run || config.bucket !== "freight-documents-qa-" + run || config.functionName !== "freight-api-qa-" + run) throw Error("Incomplete QA isolation");
  } else if (config.schema !== "freight" || config.bucket !== "freight-documents" || config.functionName !== "freight-api") throw Error("Unexpected default deployment targets");
  return config;
}`;
  const options={environment:'staging',projectRef:task25.project,schema:task25.schema,
    bucket:task25.bucket,functionName:task25.api,qaRun:task25.runtimeRun};
  const smoke=new URL('../scripts/release/verify-task25-api-startup.mjs',import.meta.url);
  const run=config=>{
    writeFileSync(path,'import postgres from "npm:postgres@3.4.9";\n'+validate+'\nvalidateDeployment('+
      JSON.stringify(config)+');\npostgres(Deno.env.get("SUPABASE_DB_URL"));\nDeno.serve(()=>new Response());');
    return spawnSync(process.execPath,['--permission','--allow-fs-read='+fileURLToPath(new URL('.',smoke)),
      '--allow-fs-read='+path,fileURLToPath(smoke),pathToFileURL(path).href],{encoding:'utf8',timeout:5000});
  };
  const live=run(options);
  assert.equal(live.status,0,live.stderr);assert.match(live.stdout,/TASK25_ENTRY_STARTUP_OK_NO_NETWORK/);
  for(const changed of [{qaRun:task25.gatewayRun},{schema:'freight_qa_'+task25.gatewayRun},
    {bucket:'freight-documents-qa-'+task25.gatewayRun},{functionName:'freight-api-qa-'+task25.gatewayRun}]){
    const rejected=run({...options,...changed});
    assert.equal(rejected.status,1,rejected.stderr);
    assert.match(rejected.stderr,/Incomplete QA isolation/);
    assert.doesNotMatch(rejected.stdout,/TASK25_ENTRY_STARTUP_OK/);
  }
});
