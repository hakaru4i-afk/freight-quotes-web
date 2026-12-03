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
test('identical promotion passes; environment-specific differences remain explicit review items',()=>{
  const r=auditPromotion(map({'app.js':'prod-v1','test/app.js':'stage-v1','global-view/map.mjs':'v1','test/global-view/map.mjs':'v1'}),map({'app.js':'prod-v2','test/app.js':'stage-v2','global-view/map.mjs':'v2','test/global-view/map.mjs':'v2'}));
  assert.equal(r.status,'PASS_STALE_OR_MISSING_GUARD_ONLY');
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
