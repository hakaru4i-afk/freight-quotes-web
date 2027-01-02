import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyOrdinaryMode,ordinaryTransportBounds,verifyPublisherSourceLock,attestOrdinaryProductionApi,attestOrdinaryStagingDenial} from '../scripts/release/mac-ordinary-ui-admission.mjs';
import {project} from '../scripts/release/locked-release.mjs';
import {ordinaryPhase,readPagesResponse} from '../scripts/release/mac-ordinary-ui-admission.mjs';
import {githubPagesRequest} from '../scripts/release/staging-pages-window.mjs';
import {live} from '../scripts/release/locked-pages-assets.mjs';
const now=Date.parse('2027-01-01T12:00:00Z');
const lock={frontendSha:'a'.repeat(40),backendSha:'b'.repeat(40)};
const invocation={surface:'staging'};
test('ordinary admission distinguishes access, transport, source drift and unsafe errors',async()=>{
  const secret='fixture-private-value';
  const request=githubPagesRequest('fixture', (url,options)=>readPagesResponse(url,options,async()=>new Response(secret,{status:403})));
  const fail=(phase,action,reason)=>assert.rejects(ordinaryPhase(phase,action),{
    message:'MAC_PREHOST_'+phase+'_'+reason
  });
  await fail('PAGES_INVENTORY',()=>request('/pages'),'HTTP_403');
  await fail('SITE_BASELINE',()=>live('test/example.js',{
    fetcher:async()=>{throw new DOMException(secret,'TimeoutError');},delay:async()=>{}
  }),'TIMEOUT');
  await fail('QA_API',()=>{throw new TypeError('fetch failed',{cause:{code:'ECONNRESET'}});},'NETWORK');
  await fail('GIT_INVENTORY',()=>{throw Error('UNCHANGED_SH92_TREE');},'UNCHANGED_SH92_TREE');
  await fail('GIT_INVENTORY',()=>{throw Object.assign(Error(secret),{status:128,stderr:secret});},'SOURCE_UNAVAILABLE');
  await fail('STAGING_PAIR',()=>JSON.parse(secret),'INVALID_JSON');
  await fail('QA_PACKAGE',()=>{throw Error(secret);},'FAILED');
  await assert.rejects(ordinaryPhase('ATTESTATION',()=>ordinaryPhase('PAGES_CONTROL',()=>request('/environments'))),
    {message:'MAC_PREHOST_PAGES_CONTROL_HTTP_403'});
});
test('exact visual-only mode uses reviewed finite transport bounds, never claims provider observation',()=>{
 const policy={schemaVersion:2,bounds:{...ordinaryTransportBounds}};
 const bound=verifyOrdinaryMode('INTERFACE ONLY',policy);
 assert.equal(bound.providerUsageObserved,false);assert.equal(bound.providerBillingSettingsChanged,false);
 assert.throws(()=>verifyOrdinaryMode('anything',policy),/INTERFACE_MODE/);
 assert.throws(()=>verifyOrdinaryMode('INTERFACE ONLY',{...policy,schemaVersion:1}),/INTERFACE_MODE/);
 assert.throws(()=>verifyOrdinaryMode('INTERFACE ONLY',{...policy,bounds:{...policy.bounds,pagesBytes:2}}),/INTERFACE_MODE/);
});
test('existing protected publisher workflow source has one shared exclusive dispatch concurrency lock',()=>{
  verifyPublisherSourceLock(process.cwd(),'63d8c96574e6b149b01fd84e3994eec21a68c9db');
});
test('ordinary production API proof uses GET-only and checks exact old identity, drift and denial',async()=>{
  const manifest={apiDeploymentId:project+'_11111111-1111-1111-1111-111111111111_9',backendApiVersion:9,
    backendApiBundleSha256:'f'.repeat(64)};
  const plan={api:{...manifest,apiFunction:'freight-api-release-'+'0'.repeat(32),frontendSha:lock.frontendSha,backendSha:lock.backendSha,businessVersion:'SH-01.30.92 v'}};
  const health={ok:true,projectRef:project,environment:'production',deploymentId:manifest.apiDeploymentId,apiFunction:plan.api.apiFunction,
    frontendSha:lock.frontendSha,backendSha:lock.backendSha,release:plan.api.businessVersion,contract:'carrier-remedy-v1'};
  let reads=0;
  const get=(drift=false,denial=403)=>async(url,options)=>{
    assert.equal(options.method,'GET');
    assert.equal(options.redirect,'error');
    assert.equal(options.headers,undefined);
    assert.equal(new URL(url).origin,'https://'+project+'.supabase.co');
    if(url.includes('/api/owner-register-execution'))return new Response(null,{status:denial});
    assert.ok(url.endsWith('/health'));
    reads++;
    return Response.json(drift&&reads>1?{...health,deploymentId:health.deploymentId+'0'}:health);
  };
  const result=await attestOrdinaryProductionApi(plan,manifest,{fetcher:get()});
  assert.equal(result.apiDeploymentId,manifest.apiDeploymentId);assert.equal(result.anonymousDenied,true);
  assert.equal(result.scope,'public-health-and-anonymous-denial');
  assert.equal(reads,2);
  await assert.rejects(attestOrdinaryProductionApi(plan,{...manifest,backendApiBundleSha256:'e'.repeat(64)},{fetcher:get()}),/PRODUCTION_API_IDENTITY/);
  reads=0;await assert.rejects(attestOrdinaryProductionApi(plan,manifest,{fetcher:get(true)}),/PRODUCTION_API_DRIFT/);
  reads=0;await assert.rejects(attestOrdinaryProductionApi(plan,manifest,{fetcher:get(false,200)}),/PRODUCTION_ANONYMOUS_ACCESS/);
  assert.equal(await attestOrdinaryStagingDenial(async(url,options)=>{assert.equal(options.headers,undefined);return new Response(null,{status:403});}),true);
  await assert.rejects(attestOrdinaryStagingDenial(async()=>new Response(null,{status:200})),/STAGING_ANONYMOUS_ACCESS/);
});
