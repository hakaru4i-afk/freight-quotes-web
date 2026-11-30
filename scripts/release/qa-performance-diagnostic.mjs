// Read-only diagnostic: reuse an existing synthetic shipment on the exact unchanged
// runtime. Never emits release-gate receipts and never changes the 5s threshold.
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,copyFileSync,existsSync,mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {gh,ghJson,readLock,validId,web} from './locked-release.mjs';
const id=process.env.PERFORMANCE_DIAGNOSTIC_RUN_ID,token=process.env.GH_TOKEN,lock=readLock();
assert.ok(validId(id),'INVALID_DIAGNOSTIC_RUN');
const base='repos/'+web+'/actions/runs/'+id,run=ghJson(base,token);
assert.equal(run.id,Number(id));assert.equal(run.repository.full_name,web);
assert.equal(run.path,'.github/workflows/isolated-qa-oidc-browser.yml');assert.equal(run.head_branch,'main');
assert.equal(run.event,'workflow_dispatch');assert.equal(run.actor.login,'hakaru4i-afk');
assert.equal(run.triggering_actor.login,'hakaru4i-afk');assert.equal(run.status,'completed');assert.equal(run.conclusion,'failure');
const file=ghJson('repos/'+web+'/contents/release-lock.json?ref='+run.head_sha,token);
assert.equal(file.encoding,'base64');assert.deepEqual(JSON.parse(Buffer.from(file.content,'base64')),lock);
const label='isolated-qa-redacted-evidence-attempt-'+run.run_attempt;
const artifacts=ghJson(base+'/artifacts?per_page=100',token).artifacts.filter(a=>a.name===label&&!a.expired);
assert.equal(artifacts.length,1,'DIAGNOSTIC_ARTIFACT_MISSING');
const root=mkdtempSync(join(tmpdir(),'qa-perf-diagnostic-'));
try{
 gh(['run','download',id,'--repo',web,'--name',label,'--dir',root],token);
 const current=ghJson(base,token);assert.equal(current.run_attempt,run.run_attempt);assert.equal(current.conclusion,'failure');
 const read=path=>JSON.parse(readFileSync(join(root,path),'utf8'));
 const prior=read('isolated-rc/issue99-real-performance.json');
 const runtime=JSON.parse(readFileSync(process.env.QA_BROWSER_BACKEND_PROOF_FILE,'utf8'));
 const owner=read('nov14-published/browser-results-owner.json');
 for(const report of [prior,owner]){
  assert.equal(report.runId,String(run.id));assert.equal(report.runAttempt,String(run.run_attempt));
  assert.equal(report.frontendSha,lock.frontendSha);assert.equal(report.backendSourceCommit,lock.backendSha);
  assert.equal(report.backendVersion,runtime.version);assert.equal(report.backendBundle,runtime.bundle);
  assert.equal(report.mocks,false);
 }
 assert.equal(prior.status,'FAIL');assert.ok(prior.roles.some(r=>r.p95Ms>=5000));
 assert.equal(owner.roles[0].status,'PASS');assert.equal(owner.roles[0].actor,'owner');
 assert.match(owner.roles[0].createdOrder,/^QA-NOV14-/);
 const target='reports/nov14-published/browser-results-owner.json';assert.ok(!existsSync(target));mkdirSync('reports/nov14-published',{recursive:true});copyFileSync(join(root,'nov14-published/browser-results-owner.json'),target);
 console.log('QA_PERFORMANCE_DIAGNOSTIC_ONLY',id,'same locked runtime, original threshold unchanged');
 const result=spawnSync(process.execPath,['tests/issue99-real-performance.mjs'],{stdio:'inherit',env:process.env});
 assert.equal(result.status,0,'QA_PERFORMANCE_DIAGNOSTIC_FAILED');
}finally{rmSync(root,{recursive:true,force:true});}
