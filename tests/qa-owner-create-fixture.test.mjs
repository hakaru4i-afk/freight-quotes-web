import assert from 'node:assert/strict';
import test from 'node:test';
import {ownerCreateFixture, publishSharedBrowserReport} from './helpers/qa-owner-create-fixture.mjs';

const identity={
 runId:'49020144603',runAttempt:'1',frontendSha:'a'.repeat(40),backendSourceCommit:'b'.repeat(40),
 backendBundle:'c'.repeat(64),backendVersion:1,backendFunction:'freight-api-qa-task25dec10',
 frontendTransport:'RUNNER_FROZEN_GIT',environment:'isolated-qa-rc20261110',apiDeploymentId:'qa-deployment-v1'
};
const round='a8a3071f-0c71-49e8-90e0-8d9dabd05c56';
const receipt=(scenario='create',status='PASS')=>({...identity,scenario,roles:[
 {actor:'owner',status,createdOrder:'QA-NOV14-49020144603-1',publication:{round}}
]});

test('selection uses the completed owner create fixture and its exact round',()=>{
 assert.deepEqual(ownerCreateFixture(receipt(),identity),{order:'QA-NOV14-49020144603-1',round});
});
test('a different run, attempt, pair, region-independent deployment or bundle is rejected',()=>{
 for(const field of Object.keys(identity)){
  assert.throws(()=>ownerCreateFixture(receipt(),{...identity,[field]:'different'}),new RegExp(field));
 }
});
test('failed and unrelated browser reports cannot supply a create fixture',()=>{
 assert.throws(()=>ownerCreateFixture(receipt('select'),identity),/PHASE_REQUIRED/);
 assert.throws(()=>ownerCreateFixture(receipt('create','FAIL'),identity),/MUST_PASS/);
 assert.throws(()=>ownerCreateFixture({...receipt(),roles:[{...receipt().roles[0],publication:{}}]},identity),/ROUND_INVALID/);
});
test('a failed selection never replaces the successful shared create report',()=>{
 assert.equal(publishSharedBrowserReport('owner',receipt('select','FAIL')),false);
 assert.equal(publishSharedBrowserReport('owner',receipt('create','FAIL')),false);
 assert.equal(publishSharedBrowserReport('owner',receipt()),true);
 assert.equal(publishSharedBrowserReport('owner',receipt('select')),true);
});
test('cabinet smoke and matrix retry stay isolated from the shared report',()=>{
 for(const phase of ['matrix-retry','cabinet-smoke']){
  assert.equal(publishSharedBrowserReport('all',receipt(phase)),false);
 }
 assert.equal(publishSharedBrowserReport('carrierA',receipt('bid-csv')),true);
});
