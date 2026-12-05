import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {rootIdentity,actors,origin,prefix,isolated,verifyRootIdentity,verifyIsolatedRuntime,classifyRootRequest} from './helpers/sh87-root-cabinet-diagnostic.mjs';
const endpoint='https://ooclsrndeygojtofuyte.supabase.co/functions/v1/'+rootIdentity.apiFunction;
test('exact historical SH87 pair is mandatory; SH88 or unverified production cannot pass',()=>{
 const m={...rootIdentity,environment:'production',publicationState:'PUBLISHED'};
 verifyRootIdentity(m);
 for(const bad of [{businessVersion:'SH-01.30.88 v'},{backendSourceCommit:'0'.repeat(40)},{environment:'staging'},{publicationState:'DRAFT'}])assert.throws(()=>verifyRootIdentity({...m,...bad}));
 assert.equal(Object.keys(actors).length,11);
});
test('all browser business API reads resolve to the already attested isolated project, never production',()=>{
 for(const route of [endpoint+'/api/session?x=1',origin+'/api/carrier']){
  const decision=classifyRootRequest(route,'GET');assert.equal(decision.kind,'isolated');assert.ok(decision.target.startsWith(isolated+'/api/'));assert.equal(new URL(decision.target).searchParams.get('forceFunctionRegion'),'eu-central-1');
 }
 assert.throws(()=>classifyRootRequest(endpoint.replace(rootIdentity.apiFunction,'freight-api')+'/api/data','GET'));
 assert.equal(classifyRootRequest('https://ibclzdkxiozbzmniiygv.supabase.co/functions/v1/freight-api-qa-rc20261110/api/session','GET').kind,'blocked');
});
test('write requests never forward, and staging assets cannot enter the published-root diagnostic',()=>{
 assert.equal(classifyRootRequest(endpoint+'/api/requests','POST').kind,'mutation');
 assert.equal(classifyRootRequest(endpoint+'/api/site-events','POST').kind,'suppressed');
 assert.equal(classifyRootRequest(endpoint+'/api/route-distance','POST').kind,'suppressed');
 assert.equal(classifyRootRequest(endpoint+'/api/session','OPTIONS').kind,'preflight');
 assert.equal(classifyRootRequest(origin+prefix+'app.js','GET').kind,'asset');
 assert.equal(classifyRootRequest(origin+prefix+'test/app.js','GET').kind,'blocked');
 assert.equal(classifyRootRequest('https://example.invalid/','GET').kind,'blocked');
});
test('root diagnostic uses isolated auth and cannot enter release evidence gate',()=>{
 verifyIsolatedRuntime({deployment:{project:'ibclzdkxiozbzmniiygv'},function:'freight-api-qa-rc20261110',backendSha:'a'.repeat(40),sourceCommit:'a'.repeat(40)});
 assert.throws(()=>verifyIsolatedRuntime({deployment:{project:'ooclsrndeygojtofuyte'}}));
 const w=readFileSync('.github/workflows/isolated-qa-oidc-browser.yml','utf8');
 assert.ok(w.includes("(inputs.diagnostic_mode == 'cabinets') || (inputs.diagnostic_mode == 'published_root')"));
 const blocks=w.split(/^      - /m);
 assert.ok(blocks.find(b=>b.startsWith('name: Verify eleven cabinets')).includes("env.PRODUCTION_ROOT_ONLY != 'true'"));
 const diagnostic=blocks.find(b=>b.startsWith('name: Diagnose exact SH87 published root'));
 assert.ok(diagnostic.includes("env.PRODUCTION_ROOT_ONLY == 'true'")&&diagnostic.includes('sh87-root-cabinet-diagnostic.e2e.mjs'));
 assert.ok(blocks.find(b=>b.startsWith('name: Confirm SH87 root diagnostic')).includes('attest candidate-web candidate-backend'));
 for(const b of blocks.filter(b=>b.includes('name: locked-release-evidence-attempt-')))assert.ok(b.includes("env.CABINET_ONLY != 'true'"));
});
