import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyOrdinaryMode,ordinaryTransportBounds,verifyPublisherSourceLock,attestOrdinaryProductionApi,attestOrdinaryStagingDenial} from '../scripts/release/mac-ordinary-ui-admission.mjs';
import {project} from '../scripts/release/locked-release.mjs';
const now=Date.parse('2027-01-01T12:00:00Z');
const lock={frontendSha:'a'.repeat(40),backendSha:'b'.repeat(40)};
const invocation={surface:'staging'};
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
  const plan={api:{apiFunction:'freight-api-release-'+'0'.repeat(32),frontendSha:lock.frontendSha,backendSha:lock.backendSha,businessVersion:'SH-01.30.92 v'}};
  const meta={slug:plan.api.apiFunction,status:'ACTIVE',verify_jwt:false,id:'11111111-1111-1111-1111-111111111111',version:9,ezbr_sha256:'f'.repeat(64)};
  const health={ok:true,projectRef:project,environment:'production',deploymentId:manifest.apiDeploymentId,apiFunction:plan.api.apiFunction,
    frontendSha:lock.frontendSha,backendSha:lock.backendSha,release:plan.api.businessVersion,contract:'carrier-remedy-v1'};
  let reads=0;
  const get=(drift=false,denial=403)=>async(url,options)=>{
    assert.ok(!options.method||options.method==='GET');
    assert.equal(options.redirect,'error');
    if(url.endsWith('/health')){assert.deepEqual(options.headers,{});return Response.json(health);}
    if(url.includes('/api/owner-register-execution')){assert.equal(options.headers,undefined);return new Response(null,{status:denial});}
    reads++;
    assert.equal(options.headers.Authorization,'Bearer fixture-read-only');
    return Response.json(drift&&reads>1?{...meta,version:10}:meta);
  };
  const result=await attestOrdinaryProductionApi(plan,manifest,'fixture-read-only',{fetcher:get()});
  assert.equal(result.apiDeploymentId,manifest.apiDeploymentId);assert.equal(result.anonymousDenied,true);
  reads=0;await assert.rejects(attestOrdinaryProductionApi(plan,manifest,'fixture-read-only',{fetcher:get(true)}),/PRODUCTION_API_DRIFT/);
  reads=0;await assert.rejects(attestOrdinaryProductionApi(plan,manifest,'fixture-read-only',{fetcher:get(false,200)}),/PRODUCTION_ANONYMOUS_ACCESS/);
  assert.equal(await attestOrdinaryStagingDenial(async(url,options)=>{assert.equal(options.headers,undefined);return new Response(null,{status:403});}),true);
  await assert.rejects(attestOrdinaryStagingDenial(async()=>new Response(null,{status:200})),/STAGING_ANONYMOUS_ACCESS/);
});
