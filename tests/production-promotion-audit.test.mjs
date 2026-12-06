import test from 'node:test';
import assert from 'node:assert/strict';
import {auditPromotion,tree} from '../scripts/release/production-promotion-audit.mjs';
const map=obj=>new Map(Object.entries(obj));
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
const blobs=new Map();
const blob=s=>{const b=Buffer.isBuffer(s)?s:Buffer.from(s);const h=createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');blobs.set(h,b);return '100644:'+h;};
const readBlob=h=>blobs.get(h);
test('build marker correction accepts exact bytes only and does not exempt unrelated runtime',()=>{
 const a='const info={currentVersion:"'+'a'.repeat(20)+'"}; function authorize(){return false;}';
 const b=a.replace('a'.repeat(20),'b'.repeat(20));
 const old=blob(a),next=blob(b),root=blob('root stays the same');
 const before=map({'app.js':root,'test/app.js':old});
 const after=map({'app.js':root,'test/app.js':next});
 assert.equal(auditPromotion(before,after).status,'FAIL');
 const result=auditPromotion(before,after,{readBlob});
 assert.equal(result.status,'PASS_STALE_OR_MISSING_GUARD_ONLY');
 assert.equal(result.promoted[0].mode,'verified-generated-build-marker-only');
 for(const value of [b.replace('return false','return true'),b+b,b.replace('currentVersion','wrong'),b.replace('b'.repeat(20),'Z'.repeat(20)),Buffer.concat([Buffer.from(b),Buffer.from([255])])]){
  assert.equal(auditPromotion(before,map({'app.js':root,'test/app.js':blob(value)}),{readBlob}).status,'FAIL');
 }
 for(const readBlob of [()=>Buffer.from(a),()=>{throw Error('missing');}])assert.equal(auditPromotion(before,after,{readBlob}).status,'FAIL');
 assert.equal(auditPromotion(before,map({'app.js':root,'test/app.js':next.replace('100644','100755')}),{readBlob}).status,'FAIL');
 assert.equal(auditPromotion(map({'module.js':root,'test/module.js':old}),map({'module.js':root,'test/module.js':next}),{readBlob}).status,'FAIL');
 assert.equal(auditPromotion(before,map({'test/app.js':next}),{readBlob}).status,'FAIL');
});
test('exact A-04 staging app delta is a build marker only, other promotion findings remain visible',()=>{
 const baseline='e39e3a0a710bee04a649e06932148426f3cc2a6a',candidate='87ce8d30a635abd31fb03101f8496a7a141c11a8';
 const before=tree('.',baseline),after=tree('.',candidate);
 const old=auditPromotion(before,after);
 assert.ok(old.failures.some(f=>f.path==='test/app.js'&&f.reason==='STALE_PRODUCTION_RUNTIME'));
 const next=auditPromotion(before,after,{readBlob:id=>execFileSync('git',['cat-file','blob',id],{maxBuffer:32*1024*1024})});
 assert.ok(next.promoted.some(f=>f.path==='test/app.js'&&f.mode==='verified-generated-build-marker-only'));
 const archived=next.promoted.filter(f=>f.mode==='verified-staging-history-only');
 assert.equal(archived.length,35);
 assert.equal(archived.filter(f=>f.path.includes('/20261201-logic-18/')).length,23);
 assert.equal(archived.filter(f=>!f.path.includes('/20261201-logic-18/')).length,12);
 const proved=new Set(['test/app.js',...archived.map(f=>f.path)]);
 assert.deepEqual(next.failures,old.failures.filter(f=>!proved.has(f.path)));
 assert.deepEqual(next.failures.map(f=>f.path).sort(),['test/business-process-model.json','test/processes/manifest.json']);
 assert.ok(next.promoted.some(f=>f.path==='test/index.html'&&f.mode==='verified-filter-entrypoint-delta'));
 assert.deepEqual(next.review,old.review.filter(f=>f.path!=='test/index.html'));
 assert.deepEqual(next.review.map(f=>f.path),['test/process-map.html']);
 assert.equal(next.status,'FAIL');
 console.log('A04_PROMOTION_REMAINING',JSON.stringify({failures:next.failures,review:next.review,changed:next.changed}));
});

test('SH88-type regression: stale root and new missing modules fail the preflight',()=>{
  const before=map({'app.js':'old-root','test/app.js':'old-stage','owner-command-center-20261108.js':'old','test/owner-command-center-20261108.js':'old'});
  const after=map({'app.js':'old-root','test/app.js':'new-stage','owner-command-center-20261108.js':'old','test/owner-command-center-20261108.js':'fixed','test/procurement-rfq-view.mjs':'new','test/purchasing-execution-view.mjs':'new','test/tests/helper.mjs':'test-only'});
  const r=auditPromotion(before,after);
  assert.equal(r.status,'FAIL');
  assert.equal(r.failures.filter(f=>f.reason==='STALE_PRODUCTION_RUNTIME').length,2);
  assert.equal(r.failures.filter(f=>f.reason==='MISSING_PRODUCTION_RUNTIME').length,2);
  assert.equal(r.changed,4);
});
test('identical promotion passes; unverified divergent runtime blocks promotion',()=>{
  const r=auditPromotion(map({'app.js':'prod-v1','test/app.js':'stage-v1','global-view/map.mjs':'v1','test/global-view/map.mjs':'v1'}),map({'app.js':'prod-v2','test/app.js':'stage-v2','global-view/map.mjs':'v2','test/global-view/map.mjs':'v2'}));
  assert.equal(r.status,'BLOCKED_DIVERGENT_RUNTIME');
  assert.deepEqual(r.review.map(x=>x.root),['app.js']);
  assert.deepEqual(r.promoted.map(x=>x.root),['global-view/map.mjs']);
});
test('existing reviewed feedback packaging is recognized, but no other staging-only runtime is exempt',()=>{
  const r=auditPromotion(map({'portal-feedback-center-20261107.js':'old','test/portal-feedback-center-20261107.js':'old'}),map({'portal-feedback-center-20261107.js':'old','test/portal-feedback-center-20261107.js':'new','test/new.js':'new'}));
  assert.equal(r.promoted[0].mode,'existing-reviewed-package-copy');
  assert.deepEqual(r.failures.map(x=>x.root),['new.js']);
});
test('deleted staging runtime must not silently remain in the root',()=>{
  const r=auditPromotion(map({'global-view/map.mjs':'old','test/global-view/map.mjs':'old'}),map({'global-view/map.mjs':'old'}));
  assert.equal(r.failures[0].reason,'REMOVED_STAGING_RUNTIME_STILL_IN_PRODUCTION');
});
test('unchanged staging and backend-only changes are not flagged as new promotion defects',()=>{
  const same=map({'app.js':'old-root','test/app.js':'old-stage'});
  assert.equal(auditPromotion(same,same).changed,0);
});

test('business process JSON, SVG, maps and other public data assets cannot silently remain stale',()=>{
  const before=map({'test/business-process-model.json':'old','business-process-model.json':'old','test/processes/cabinet-owner.svg':'old','processes/cabinet-owner.svg':'old','test/global-view/countries.json':'old','global-view/countries.json':'old'});
  const after=new Map(before);
  for(const path of ['test/business-process-model.json','test/processes/cabinet-owner.svg','test/global-view/countries.json','test/process-history/20261202/processes/P11.svg','test/global-view/route.wasm','test/global-view/pin.png'])after.set(path,'new');
  const r=auditPromotion(before,after);
  assert.equal(r.status,'FAIL');
  assert.equal(r.failures.filter(f=>f.reason==='STALE_PRODUCTION_RUNTIME').length,3);
  assert.equal(r.failures.filter(f=>f.reason==='MISSING_PRODUCTION_RUNTIME').length,3);
  assert.equal(r.changed,6);
});
test('only explicit root environment metadata and non-public directories are excluded',()=>{
  const after=map({'test/build-info.json':'new','test/site-status.json':'new','test/release-status.json':'new','test/staging-manifest.json':'new','test/release-lock.json':'new','test/tests/helper.json':'new','test/processes/manifest.json':'new'});
  const r=auditPromotion(new Map(),after);
  assert.deepEqual(r.failures.map(f=>f.root),['processes/manifest.json']);
});
test('shared non-code assets can be promoted or removed with the same checks as JavaScript',()=>{
  const before=map({'test/processes/P08.svg':'old','processes/P08.svg':'old','test/business-process-model.json':'old','business-process-model.json':'old'});
  const after=map({'test/business-process-model.json':'new','business-process-model.json':'new'});
  const r=auditPromotion(before,after);
  assert.equal(r.status,'PASS_STALE_OR_MISSING_GUARD_ONLY');
  assert.equal(r.promoted.length,2);
});


test('changing both copies to unrelated bytes is not a successful promotion',()=>{
  const r=auditPromotion(map({'test/module.js':'old','module.js':'old'}),map({'test/module.js':'new-feature','module.js':'unrelated-change'}));
  assert.equal(r.status,'BLOCKED_DIVERGENT_RUNTIME');
  assert.equal(r.failures.length,0);
  assert.equal(r.review[0].reason,'DIVERGENT_ENVIRONMENT_RUNTIME_REQUIRES_FUNCTIONAL_REVIEW');
});
test('an identical shared runtime change remains eligible for the narrow guard',()=>{
  const r=auditPromotion(map({'test/module.js':'old','module.js':'old'}),map({'test/module.js':'new','module.js':'new'}));
  assert.equal(r.status,'PASS_STALE_OR_MISSING_GUARD_ONLY');
  assert.equal(r.review.length,0);
});

// Run the A-04 integration fixture in the existing protected release-contract test group.
import './a04-builder-integration.test.mjs';

import './a04-release-contract.test.mjs';

import './a04-package-gate.test.mjs';

import './a04-archive-proof.test.mjs';

import './a04-entrypoint-proof.test.mjs';

import './a04-process-carry.test.mjs';
