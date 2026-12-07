import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {verifyParallelMatrix} from './retry-cabinet-matrix.mjs';
import {verifyScaleIdentity} from '../../tests/helpers/qa-browser-scale-policy.mjs';

const root='reports/browser-scale',levels=[1,2,4],env=process.env;
const read=p=>JSON.parse(readFileSync(p,'utf8'));
verifyScaleIdentity(env,read(env.GITHUB_EVENT_PATH));
const runtime=read(env.QA_BROWSER_BACKEND_PROOF_FILE);
const runId=env.GITHUB_RUN_ID,attempt=env.GITHUB_RUN_ATTEMPT;
assert.match(runId,/^\d+$/);assert.match(attempt,/^\d+$/);
const base={scope:'BROWSER_SCALE_READ_ONLY_DIAGNOSTIC',runId,attempt,releaseAuthorized:false,productionAuthorized:false,frontendSha:runtime.frontendSha,backendSha:runtime.sourceCommit};
const keys=['frontendSha','backendSourceCommit','backendBundle','backendVersion','backendFunction','sourceSite','transport','immutableSource','sourceTreeDirty','mocks'];
function verifyLevel(n){
 const report=read(root+'/'+n+'/browser-results-all-cabinet-read.json');
 assert.deepEqual([report.frontendSha,report.backendSourceCommit,report.backendBundle,report.backendVersion,report.backendFunction],[runtime.frontendSha,runtime.sourceCommit,runtime.bundle,runtime.version,runtime.function]);
 assert.ok(report.roles.every(r=>r.status==='PASS'),'DIAGNOSTIC_NO_RETRY');
 const coverage=verifyParallelMatrix(report,()=>{throw Error('DIAGNOSTIC_NO_RETRY')},runId,attempt,n);
 assert.equal(report.blockedDiagnosticWrites||0,0,'UNEXPECTED_MUTATION_BLOCKED');
 assert.ok(report.calls.length>0&&report.calls.every(c=>['GET','HEAD'].includes(c.method)&&!c.error&&Number.isInteger(c.status)&&c.status!==429&&c.status<500),'DIAGNOSTIC_BAD_API_CALL');
 for(const role of report.roles)assert.ok(report.calls.some(c=>c.actor===role.actor&&c.status===200),'MISSING_REAL_ACTOR_READ');
 assert.ok(Date.parse(report.completedAt)>Date.parse(report.startedAt));
 return {report,proof:{parallelism:n,actors:coverage.actors,cells:coverage.cells,peak:coverage.peakConcurrentContexts,requests:report.calls.length,suppressedWrites:report.suppressedWrites||0,durationMs:Date.parse(report.completedAt)-Date.parse(report.startedAt)}};
}
function verifyAll(){
 const results=levels.map(verifyLevel);
 for(const x of results.slice(1))for(const key of keys)assert.deepEqual(x.report[key],results[0].report[key]);
 return results.map(x=>x.proof);
}
if(process.argv.includes('--verify')){
 const summary=read(root+'/summary.json');
 assert.deepEqual(summary,{...base,status:'PASS',levels:verifyAll()});
 console.log('BROWSER_SCALE_DIAGNOSTIC_VERIFIED_NO_RELEASE',JSON.stringify(summary));
}else{
 mkdirSync(root,{recursive:true});
 const completed=[];
 try{
  for(const n of levels){
   console.log('BROWSER_SCALE_LEVEL_START',n);
   const child=spawnSync(process.execPath,['tests/task12-isolated-browser.e2e.mjs'],{env:{...env,QA_BROWSER_MATRIX_EXPERIMENT:String(n),QA_BROWSER_EVIDENCE_DIR:root+'/'+n},stdio:'inherit',timeout:600000});
   assert.ifError(child.error);assert.equal(child.status,0,'BROWSER_SCALE_LEVEL_FAILED:'+n);
   const {proof}=verifyLevel(n);completed.push(proof);
   console.log('BROWSER_SCALE_LEVEL_PASS',JSON.stringify(proof));
  }
  writeFileSync(root+'/summary.json',JSON.stringify({...base,status:'PASS',levels:verifyAll()},null,2)+'\n');
 }catch(e){
  writeFileSync(root+'/summary.json',JSON.stringify({...base,status:'FAIL',levels:completed},null,2)+'\n');
  throw e;
 }
}
