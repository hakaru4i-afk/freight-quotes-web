import test from 'node:test';
import assert from 'node:assert/strict';
import {auditPromotion} from '../scripts/release/production-promotion-audit.mjs';
const map=obj=>new Map(Object.entries(obj));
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


test('root-only changes or deletion cannot silently break an identical shared runtime pair',()=>{
 const before=map({'test/module.js':'same','module.js':'same','test/global-view/pin.svg':'old','global-view/pin.svg':'old'});
 const after=new Map(before);after.set('module.js','new');after.delete('global-view/pin.svg');
 const r=auditPromotion(before,after);assert.equal(r.status,'FAIL');
 assert.deepEqual(r.failures.map(x=>[x.root,x.reason]),[['global-view/pin.svg','MISSING_PRODUCTION_RUNTIME']]);
 assert.deepEqual(r.review.map(x=>[x.root,x.reason]),[['module.js','ROOT_ONLY_CHANGE_BREAKS_SHARED_RUNTIME_PARITY']]);
});
test('historical divergent files and the existing feedback package copy remain outside the root-only parity guard',()=>{
 const before=map({'test/app.js':'stage','app.js':'prod','test/portal-feedback-center-20261107.js':'same','portal-feedback-center-20261107.js':'same'});
 const after=new Map(before);after.set('app.js','new-prod');after.set('portal-feedback-center-20261107.js','new-root');
 assert.equal(auditPromotion(before,after).changed,0);
});
