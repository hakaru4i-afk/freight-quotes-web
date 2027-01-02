import assert from 'node:assert/strict';
import test from 'node:test';
import {digest, project, qaFunction, qaProject, targetFunction, validateFrontendPlan, verifyFrontendProjection} from '../scripts/release/locked-release.mjs';
import {manifestIdentity} from '../scripts/release/a04-release-contract.mjs';
import {verifyAdmissionEvidence} from '../scripts/release/mac-prehost-admission.mjs';

test('a different UI revision uses the same protected scope and rejects stale or missing admission', () => {
  const lock = {frontendSha:'a'.repeat(40),backendSha:'b'.repeat(40)};
  const origin = {...lock,frontendSha:'c'.repeat(40)};
  const id = '11111111-2222-4333-8444-555555555555';
  const api = {...origin,apiFunction:targetFunction(origin),businessVersion:'SH-01.30.94 v',
    apiDeploymentId:project+'_'+id+'_1',backendApiVersion:1,backendApiBundleSha256:'d'.repeat(64),
    databaseSchemaVersion:'20261201000000'};
  const {frontendSha,backendSha,...identity} = api;
  const baseline = {...identity,environment:'production',publicationState:'PUBLISHED',
    frontendSourceCommit:frontendSha,backendSourceCommit:backendSha,assets:{}};
  const version = 'f'.repeat(20);
  const css = Buffer.from('button:focus-visible { outline: 2px solid currentColor }');
  const app = Buffer.from('currentVersion:"'+version+'"');
  const files = new Map([
    ['accessibility.css',css],['test/accessibility.css',css],['test/app.js',app],
    ['test/build-info.json',Buffer.from(JSON.stringify({version,stagingAssetBuildId:version,currentAssetSha256:{'app.js':digest(app)}}))],
    ['test/site-status.json',Buffer.from(JSON.stringify({version}))]
  ]);
  const root = {'accessibility.css':digest(css)};
  const stage = Object.fromEntries([...files].filter(([p])=>p.startsWith('test/')).map(([p,b])=>[p.slice(5),digest(b)]));
  const review = {candidate:lock,baseline:{...origin,manifestSha256:manifestIdentity(baseline)},
    changes:[...files.keys()].map(path=>({path,before:null,after:'100644:'+'e'.repeat(40)})),
    frontendOnly:{sourceCommit:lock.frontendSha,backupControlSha:'9'.repeat(40),root,stage,published:root,api,
      qa:{project:qaProject,function:qaFunction,id,version:3,bundle:'1'.repeat(64),entrySha256:'2'.repeat(64),configSha256:'3'.repeat(64)}}};
  const plan = validateFrontendPlan(lock,review);
  assert.equal(verifyFrontendProjection(lock,baseline,files,plan).api.frontendSha,origin.frontendSha);
  assert.throws(()=>verifyFrontendProjection(lock,baseline,files,null),/FRONTEND_REVIEW_REQUIRED/);
  assert.throws(()=>verifyFrontendProjection(lock,{...baseline,backendApiVersion:2},files,plan),/FRONTEND_BASELINE_MISMATCH/);
  const unauthorized = structuredClone(review);
  unauthorized.changes[0].path='auth.js';
  assert.throws(()=>validateFrontendPlan(lock,unauthorized),/FRONTEND_CHANGE_SCOPE_INVALID/);
  const now=Date.parse('2027-01-01T10:00:00Z');
  const run={run_started_at:'2027-01-01T09:55:00Z',updated_at:'2027-01-01T09:59:00Z'};
  const invocation={surface:'locked-release-readiness',invocationSha256:digest('readiness'),writes:false,live:false};
  const observedAt=run.updated_at;
  const evidence={schemaVersion:1,...invocation,source:lock,observedAt,expiresAt:'2027-01-01T10:04:00Z',
    observations:Object.fromEntries(['baseline','graph','entryPoints','archivalScope','localChecks'].map(k=>[k,digest(k)])),
    quota:{spendCapMicros:0,meters:['github-hosted-minutes','github-artifact-bytes'].map(name=>({
      name,observedAt,periodEndsAt:'2027-02-01T00:00:00Z',observationSha256:digest(name),includedRemaining:5,plannedUpperBound:1
    }))}};
  verifyAdmissionEvidence(evidence,lock,invocation,now,run);
  assert.throws(()=>verifyAdmissionEvidence({},lock,invocation,now,run),/MAC_PREHOST_EVIDENCE_SOURCE/);
  assert.throws(()=>verifyAdmissionEvidence(evidence,lock,invocation,now+300000,run),/MAC_PREHOST_EVIDENCE_EXPIRED/);
});
