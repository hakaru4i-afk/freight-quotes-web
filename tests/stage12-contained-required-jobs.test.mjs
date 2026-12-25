import test from 'node:test';
import assert from 'node:assert/strict';
import {evidenceWorkflows,verifyEvidenceRun,web} from '../scripts/release/locked-release.mjs';
const now=Date.now(),iso=value=>new Date(value).toISOString();
for(const [kind,workflow] of Object.entries(evidenceWorkflows)){
 function fixture(){
  const id=87123,run={id,repository:{full_name:web},head_repository:{full_name:web},path:'.github/workflows/'+workflow.path,head_branch:'main',head_sha:'c'.repeat(40),event:'workflow_dispatch',status:'completed',conclusion:'success',actor:{login:'hakaru4i-afk'},triggering_actor:{login:'hakaru4i-afk'},run_attempt:1,run_started_at:iso(now-60000),updated_at:iso(now-1000)};
  const jobs={total_count:workflow.jobs.length,jobs:workflow.jobs.map((name,j)=>({id:90000+j,name,run_attempt:1,status:'completed',conclusion:'success'}))};
  const artifacts={total_count:1,artifacts:[{id:21343,name:workflow.artifact+'-attempt-1',expired:false,created_at:iso(now-2000),expires_at:iso(now+3600000)}]};
  return {run,jobs,artifacts,verify:()=>verifyEvidenceRun(kind,run,jobs,artifacts,id,now)};
 }
 test(kind+': exactly one successful required job is accepted',()=>assert.equal(fixture().verify(),workflow.artifact+'-attempt-1'));
 for(const conclusion of ['failure','cancelled','success']){
  test(kind+': duplicate job '+conclusion+' is denied',()=>{
   const f=fixture();f.jobs.jobs.push({...f.jobs.jobs[0],id:99999,conclusion});f.jobs.total_count++;
   assert.throws(f.verify,/REQUIRED_RELEASE_JOB_NOT_PASSED/);
  });
 }
 test(kind+': prior-attempt job is denied',()=>{
  const f=fixture();f.jobs.jobs[0].run_attempt=2;
  assert.throws(f.verify,/REQUIRED_RELEASE_JOB_NOT_PASSED/);
 });
}
