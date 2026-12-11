import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {task25,task25DeploymentFromReceipt} from '../scripts/release/locked-qa-task25.mjs';
import {task25Transport} from '../scripts/release/task25-qa-transport.mjs';
import {digest,stagingUrl} from '../scripts/release/locked-release.mjs';

const lock={frontendSha:task25.frontendSha,backendSha:task25.backendSha};
const apiDeploymentId=task25.project+'_2cd97831-34e4-4403-909c-03a87a2e7b19_4';
const bytes=Buffer.from('exact frozen frontend bytes');
const pair={...lock,apiDeploymentId,apiProject:task25.project,apiFunction:task25.api,environment:'staging',
 productionAuthorized:false,assets:{'index.html':digest(bytes)}};
const receipt={...lock,function:task25.api,stagingUrl:task25.browserSite,frontendTransport:'RUNNER_FROZEN_GIT',activeRuntimePair:pair,
 qaDataSchema:task25.schema,qaStorageBucket:task25.bucket};
const edge='https://'+task25.project+'.supabase.co/functions/v1/';
const old='freight-api-qa-'+task25.gatewayRun;
const unexpected=()=>assert.fail('unexpected network call');

test('routes the immutable frontend API alias to the dedicated deployment and preserves request bytes',async()=>{
 let seen;
 const send=async request=>{seen=request;return Response.json({ok:true});};
 const fetcher=task25Transport(receipt,()=>bytes,send);
 await fetcher(edge+old+'/api/documents?forceFunctionRegion=wrong',{method:'POST',body:'fixture bytes'});
 const target=new URL(seen.url);
 assert.equal(target.pathname,'/functions/v1/'+task25.api+'/api/documents');
 assert.equal(target.searchParams.get('forceFunctionRegion'),task25.region);
 assert.equal(seen.headers.get('x-freight-qa-deployment'),apiDeploymentId);
 assert.equal(await seen.text(),'fixture bytes');
});

test('serves the frozen exact browser bytes without reaching shared Pages',async()=>{
 const fetcher=task25Transport(receipt,()=>bytes,unexpected);
 assert.deepEqual(Buffer.from(await (await fetcher(task25.browserSite)).arrayBuffer()),bytes);
 assert.deepEqual(Buffer.from(await (await fetcher(stagingUrl)).arrayBuffer()),bytes);
 assert.equal((await (await fetcher(task25.browserSite+'active-runtime-pair.json')).json()).apiDeploymentId,apiDeploymentId);
 await assert.rejects(task25Transport(receipt,()=>Buffer.from('drift'),unexpected)(task25.browserSite),/FRONTEND_BYTES_MISMATCH/);
});

test('rejects wrong schema, bucket, API slug or frontend before any request',async()=>{
 for(const drift of [{qaDataSchema:'other'},{qaStorageBucket:'other'},{function:old},{frontendSha:'z'.repeat(40)}]){
  assert.throws(()=>task25Transport({...receipt,...drift},()=>bytes,unexpected),/RECEIPT_MISMATCH/);
 }
 assert.equal(task25DeploymentFromReceipt(receipt),apiDeploymentId);
 const fetcher=task25Transport(receipt,()=>bytes,unexpected);
 await assert.rejects(fetcher(edge+'freight-api/api/documents',{method:'POST'}),/SHARED_QA_ACCESS_BLOCKED/);
 await assert.rejects(fetcher('https://ooclsrndeygojtofuyte.supabase.co/functions/v1/freight-api/health'),/PRODUCTION_ACCESS_BLOCKED/);
});

test('protected workflow selects the dedicated transport only after attestation and keeps its FULL artifact outside promotion',()=>{
 const yml=readFileSync('.github/workflows/isolated-qa-oidc-browser.yml','utf8');
 assert.ok(yml.indexOf(' select-and-attest ')<yml.indexOf('echo "QA_TASK25_ROUTE=true"'));
 assert.match(yml,/task25-isolated-e2e/);
 const recipe=readFileSync('scripts/release/locked-qa-task25-package.mjs','utf8');
 assert.match(recipe,/incoming.headers.get\("x-freight-qa-deployment"\) !== Deno.env.get\("DENO_DEPLOYMENT_ID"\)/);
});
