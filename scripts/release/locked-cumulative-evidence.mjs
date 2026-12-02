// Protected, read-only aggregation of original GitHub Actions receipts.
// No production calls, fabricated statuses, or rewriting of source receipts.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync,mkdirSync,readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {readLock,ghJson,validId,sha40,sha64,digest,requireFreshTime,web} from './locked-release.mjs';
import {runReceipt,readJson} from './locked-evidence-run.mjs';
import {compileE2e,candidateRequiresRoleReports} from './locked-e2e-evidence.mjs';

export const carriedGroups = ['CABINET_READ','NOV14','API_PERFORMANCE','OWNER_ALIGNMENT','PRIVATE_DENIALS','CABINET_MATRIX','PREVIOUS_UI_COMPATIBILITY'];
export const retryGroups = ['CARRIER_PREFLIGHT','REQUEST_CREATE','BID_CSV','BID_XLSX','SELECTION','CARRIER_ACCEPT','CARRIER_TRACK','VED_WORK','LOGISTIC_DOCUMENT','VED_VERIFY','LOGISTIC_SECURITY','SECURITY','MAP50','BUSINESS_API','MODE_MATRIX','TENDER_PDF','SITE_AUDIT'];
export function verifyGroupOutcomes(base,retry) {
  const keys=[...carriedGroups,...retryGroups].map(x=>'QA_RESULT_'+x).sort();
  for(const outcomes of [base,retry]){
    assert.deepEqual(Object.keys(outcomes).sort(),keys,'QA_OUTCOME_SET_MISMATCH');
    assert.ok(Object.values(outcomes).every(x=>['success','failure','skipped'].includes(x)),'UNKNOWN_QA_OUTCOME');
  }
  for(const name of carriedGroups)assert.equal(base['QA_RESULT_'+name],'success','CARRIED_GROUP_NOT_PASSED:'+name);
  for(const name of retryGroups)assert.equal(retry['QA_RESULT_'+name],'success','RETRY_GROUP_NOT_PASSED:'+name);
  assert.ok(Object.values(retry).every(x=>x!=='failure'),'RETRY_HAS_FAILURE');
}
export function sourceScope(file) {
  if (/^nov14-(published|ordinary)\/browser-results-[\w-]+\.json$/.test(file)) return 'base';
  if (/^isolated-rc\/(?:browser-results-all-cabinet-read|browser-results-[\w-]+-matrix-retry|browser-results-owner-alignment|previous-production-ui-compatibility|issue99-real-performance)\.json$/.test(file))return 'base';
  if (/^isolated-rc\/(?:browser-results-[\w-]+|business-api-real|security-gate-real|site-audit-real)\.json$/.test(file))return 'retry';
  throw Error('UNKNOWN_CUMULATIVE_RECEIPT:'+file);
}
const identity=({observedAt,...rest})=>rest;
export function verifyRuntime(source,current){
  assert.deepEqual(identity(source),identity(current),'CUMULATIVE_RUNTIME_CHANGED');
}
const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
const reviewedBase='8e039459990be07b889d34e2d3d43ae6c34a8e12';
const reviewedRetry='da038db436bbcce0628d081bba4ffa501e38e521';
function verifyHarness(base,retry,current) {
  git('merge-base','--is-ancestor',base,current);
  git('merge-base','--is-ancestor',retry,current);
  git('merge-base','--is-ancestor',base,retry);
  // A narrowly reviewed SH86 exception: the two modified tests change CSV fixture
  // construction, pre-submission validation and fixture refresh only. All of these
  // are rerun in the retry group. No other harness change is silently accepted.
  const changed=git('diff','--name-only',base,retry,'--','tests','scripts/release').split('\n').filter(Boolean).sort();
  if(changed.length){
    assert.equal(base,reviewedBase,'UNREVIEWED_CARRIED_HARNESS_CHANGE');
    assert.equal(retry,reviewedRetry,'UNREVIEWED_RETRY_HARNESS_CHANGE');
    assert.deepEqual(changed,['tests/task12-business-api.e2e.mjs','tests/task12-isolated-browser.e2e.mjs']);
  }
  assert.equal(git('diff','--name-only',retry,current,'--','tests/*.e2e.mjs','tests/helpers','tests/task12-ci-*.mjs'),'','QA_HARNESS_CHANGED_AFTER_RETRY');
}
// Download by the immutable artifact ID; compare the actual ZIP bytes with
// the provider digest before any report is extracted or credited.
export async function downloadVerifiedArtifact(artifact,token,fetcher=fetch){
  assert.ok(validId(artifact?.id)&&artifact.expired===false,'SOURCE_ARTIFACT_EXPIRED');
  assert.match(artifact.digest??'',/^sha256:[a-f0-9]{64}$/,'SOURCE_ARTIFACT_DIGEST_MISSING');
  assert.ok(typeof token==='string'&&token.length>0,'RELEASE_GITHUB_CREDENTIAL_UNAVAILABLE');
  const maxBytes=128*1024*1024;
  assert.ok(Number.isSafeInteger(artifact.size_in_bytes)&&artifact.size_in_bytes>0&&artifact.size_in_bytes<=maxBytes,'SOURCE_ARTIFACT_SIZE_INVALID');
  const response=await fetcher('https://api.github.com/repos/'+web+'/actions/artifacts/'+artifact.id+'/zip',{
    headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'},
    redirect:'manual',signal:AbortSignal.timeout(30000)
  });
  assert.equal(response.status,302,'SOURCE_ARTIFACT_REDIRECT_REQUIRED');
  let url;
  try{url=new URL(response.headers.get('location'));}catch{throw Error('SOURCE_ARTIFACT_REDIRECT_INVALID');}
  assert.ok(url.protocol==='https:'&&!url.username&&!url.password,'SOURCE_ARTIFACT_REDIRECT_INVALID');
  // The signed storage URL does not receive GitHub credentials.
  const download=await fetcher(url.href,{redirect:'error',signal:AbortSignal.timeout(120000)});
  assert.ok(download.ok,'SOURCE_ARTIFACT_DOWNLOAD_FAILED');
  const chunks=[];let total=0;
  assert.ok(download.body,'SOURCE_ARTIFACT_BODY_MISSING');
  for await(const chunk of download.body){
    total+=chunk.byteLength;
    assert.ok(total<=artifact.size_in_bytes&&total<=maxBytes,'SOURCE_ARTIFACT_SIZE_MISMATCH');
    chunks.push(Buffer.from(chunk));
  }
  assert.equal(total,artifact.size_in_bytes,'SOURCE_ARTIFACT_SIZE_MISMATCH');
  const bytes=Buffer.concat(chunks,total);
  assert.equal('sha256:'+digest(bytes),artifact.digest,'SOURCE_ARTIFACT_DIGEST_MISMATCH');
  return bytes;
}
export function extractVerifiedReports(bytes,dir){
  const zip=join(dir,'verified-source.zip');
  writeFileSync(zip,bytes,{flag:'wx',mode:0o600});
  try{
    const names=execFileSync('unzip',['-Z1',zip],{encoding:'utf8',timeout:30000,maxBuffer:2*1024*1024}).trim().split(/\r?\n/);
    assert.ok(names.length<=5000&&new Set(names).size===names.length,'SOURCE_ARCHIVE_ENTRIES_INVALID');
    for(const name of names){
      assert.match(name,/^(?:[A-Za-z0-9_.-]+\/)*[A-Za-z0-9_.-]+\/?$/,'UNSAFE_SOURCE_ARCHIVE_ENTRY');
      assert.ok(name.split('/').every(part=>part!=='.'&&part!=='..'),'UNSAFE_SOURCE_ARCHIVE_ENTRY');
      if(!name.endsWith('.json'))continue;
      const report=execFileSync('unzip',['-p',zip,name],{timeout:30000,maxBuffer:16*1024*1024});
      const path=join(dir,name);
      mkdirSync(resolve(path,'..'),{recursive:true});
      writeFileSync(path,report,{flag:'wx',mode:0o600});
    }
  }finally{rmSync(zip,{force:true});}
}
async function sourceRun(id,scope,lock,root,token,current,now){
  assert.ok(validId(id),'INVALID_SOURCE_RUN');
  const path='repos/'+web+'/actions/runs/'+id;
  const run=ghJson(path,token);
  assert.equal(run.id,Number(id));assert.equal(run.repository?.full_name,web);
  assert.equal(run.head_repository?.full_name,web);
  assert.equal(run.path,'.github/workflows/isolated-qa-oidc-browser.yml');
  assert.equal(run.head_branch,'main');assert.equal(run.event,'workflow_dispatch');
  assert.equal(run.actor?.login,'hakaru4i-afk');assert.equal(run.triggering_actor?.login,'hakaru4i-afk');
  assert.equal(run.status,'completed');
  assert.ok(scope==='base'?['success','failure'].includes(run.conclusion):run.conclusion==='success');
  assert.ok(validId(run.run_attempt)&&sha40.test(run.head_sha));
  requireFreshTime(run.run_started_at,now-24*60*60*1000,now);
  requireFreshTime(run.updated_at,Date.parse(run.run_started_at),now);
  assert.deepEqual(JSON.parse(git('show',run.head_sha+':release-lock.json')),lock,'SOURCE_RELEASE_LOCK_MISMATCH');
  const jobs=ghJson(path+'/attempts/'+run.run_attempt+'/jobs?per_page=100',token);
  assert.equal(jobs.total_count,jobs.jobs.length);
  const matching=jobs.jobs.filter(x=>x.name==='real-qa');
  assert.equal(matching.length,1);
  const job=matching[0];
  assert.equal(job.run_attempt,run.run_attempt);
  assert.equal(job.status,'completed');
  assert.equal(job.conclusion,run.conclusion);
  const passed=name=>assert.equal(job.steps.filter(x=>x.name===name&&x.conclusion==='success').length,1,'SOURCE_STEP_NOT_PASSED:'+name);
  for(const name of ['Verify the live staging assets and deployed isolated API before opening sessions','Verify real QA sessions and role identities','Close issued synthetic QA credentials and revoke their sessions','Verify revocation and remove private runner files'])passed(name);
  if(scope==='retry'){
    passed('Verify actual audit records for every QA cabinet and business operations');
    passed('Verify unchanged live runtime after targeted audit');
    passed('Report QA outcomes without failing on skipped dependencies');
  }
  const logs=execFileSync('gh',['run','view',String(id),'--repo',web,'--attempt',String(run.run_attempt),'--job',String(job.id),'--log'],{encoding:'utf8',env:{...process.env,GH_TOKEN:token},timeout:120000,maxBuffer:64*1024*1024});
  const rows=[...logs.matchAll(/QA_TEST_OUTCOMES (\{[^\r\n]+\})/g)];
  assert.equal(rows.length,1,'SOURCE_OUTCOMES_NOT_UNIQUE');
  assert.match(logs,/QA_SESSION_CLEANUP PASS/);
  if(scope==='retry')assert.match(logs,/SITE_AUDIT_REAL_PASS [1-9]\d*/);
  const outcomes=JSON.parse(rows[0][1]);
  const inventory=ghJson(path+'/artifacts?per_page=100',token);
  assert.equal(inventory.total_count,inventory.artifacts.length);
  const name='isolated-qa-redacted-evidence-attempt-'+run.run_attempt;
  const matches=inventory.artifacts.filter(a=>a.name===name);
  assert.equal(matches.length,1);
  const artifact=matches[0];
  assert.ok(validId(artifact.id)&&artifact.expired===false&&Date.parse(artifact.expires_at)>now,'SOURCE_ARTIFACT_EXPIRED');
  assert.match(artifact.digest??'',/^sha256:[a-f0-9]{64}$/,'SOURCE_ARTIFACT_DIGEST_MISSING');
  requireFreshTime(artifact.created_at,Date.parse(run.run_started_at),Date.parse(run.updated_at));
  const dir=join(root,scope);mkdirSync(dir);
  extractVerifiedReports(await downloadVerifiedArtifact(artifact,token),dir);
  const reports=existsSync(join(dir,'isolated-rc'))?dir:join(dir,'reports');
  const runtimeReport=readJson(join(reports,'isolated-rc',scope==='base'?'previous-production-ui-compatibility.json':'business-api-real.json'));
  assert.equal(runtimeReport.runId,String(id));assert.equal(runtimeReport.runAttempt,String(run.run_attempt));
  assert.equal(runtimeReport.result,'PASS');
  const runtime=runtimeReport.runtime;verifyRuntime(runtime,current);
  requireFreshTime(runtime.observedAt,Date.parse(run.run_started_at),Date.parse(run.updated_at));
  const final=ghJson(path,token);
  assert.equal(final.run_attempt,run.run_attempt);assert.equal(final.conclusion,run.conclusion);assert.equal(final.status,'completed');
  const source={reports,runtime,runId:String(id),attempt:String(run.run_attempt),workflowSha:run.head_sha,startedAt:Date.parse(run.run_started_at),endedAt:Date.parse(run.updated_at)};
  const provenance={scope,runId:source.runId,attempt:source.attempt,workflowSha:source.workflowSha,artifactId:String(artifact.id),artifactDigest:artifact.digest};
  return {source,provenance,outcomes};
}
async function main(){
  const [beforeFile,afterFile,output]=process.argv.slice(2);
  const lock=readLock(),run=runReceipt(lock,'e2e'),now=Date.now();
  const current=readJson(beforeFile),after=readJson(afterFile);
  verifyRuntime(current,after);
  const baseId=process.env.CUMULATIVE_BASE_RUN_ID,retryId=process.env.CUMULATIVE_RETRY_RUN_ID;
  assert.ok(validId(baseId)&&validId(retryId)&&baseId!==retryId&&baseId!==run.runId&&retryId!==run.runId);
  // New full runs carry a protected group-source manifest; never fall back
  // to the legacy route if its dynamic retry proof is missing or invalid.
  const baseRun=ghJson('repos/'+web+'/actions/runs/'+baseId,process.env.GH_TOKEN);
  const inventory=ghJson('repos/'+web+'/actions/runs/'+baseId+'/artifacts?per_page=100',process.env.GH_TOKEN);
  assert.equal(inventory.total_count,inventory.artifacts.length);
  if(inventory.artifacts.some(a=>a.name.startsWith('qa-retry-source-attempt-'))){
    const {compileDynamic}=await import('./locked-dynamic-cumulative.mjs');
    await compileDynamic({baseId,retryId,current,after,run,output,token:process.env.GH_TOKEN,now});
    return;
  }
  assert.ok(!git('show',baseRun.head_sha+':.github/workflows/isolated-qa-oidc-browser.yml').includes('Record exact full-run retry source'),'DYNAMIC_SOURCE_MANIFEST_REQUIRED');
  const root=mkdtempSync(join(tmpdir(),'locked-cumulative-'));
  try{
    const base=await sourceRun(baseId,'base',lock,root,process.env.GH_TOKEN,current,now);
    const retry=await sourceRun(retryId,'retry',lock,root,process.env.GH_TOKEN,current,now);
    assert.ok(base.source.endedAt<=retry.source.startedAt,'SOURCE_RUN_ORDER_INVALID');
    verifyHarness(base.source.workflowSha,retry.source.workflowSha,run.workflowSha);
    verifyGroupOutcomes(base.outcomes,retry.outcomes);
    const audit=readJson(join(retry.source.reports,'isolated-rc/site-audit-real.json'));
    assert.equal(audit.runId,retry.source.runId);assert.equal(audit.runAttempt,retry.source.attempt);
    assert.deepEqual(audit.runtime,retry.source.runtime);
    assert.equal(audit.result,'PASS');assert.deepEqual(audit.missing,[]);
    assert.ok(Array.isArray(audit.evidence)&&audit.evidence.length>=31,'AUDIT_EVIDENCE_INCOMPLETE');
    requireFreshTime(audit.startedAt,retry.source.startedAt,retry.source.endedAt);
    requireFreshTime(audit.completedAt,Date.parse(audit.startedAt),retry.source.endedAt);
    const provenance=[base.provenance,retry.provenance];
    const {report,pair}=compileE2e(lock,current,after,root,run,Date.parse(current.observedAt),Date.now(),candidateRequiresRoleReports(lock.frontendSha),{sourceFor:file=>({base,retry})[sourceScope(file)].source,provenance});
    mkdirSync(output);
    writeFileSync(join(output,'private-authenticated-e2e.json'),report,{flag:'wx',mode:0o600});
    writeFileSync(join(output,'release-gate-pair.json'),JSON.stringify(pair)+'\n',{flag:'wx',mode:0o600});
    console.log('LOCKED_CUMULATIVE_E2E_37_OF_37_VERIFIED',JSON.stringify(provenance));
  } finally {rmSync(root,{recursive:true,force:true});}
}
// The dynamic compiler imports these shared verification helpers. Do not hold
// module evaluation open while importing it, or Node exits 13 on the cycle.
if(process.argv[1]&&resolve(process.argv[1])===resolve(import.meta.filename)){
  main().catch(error=>{console.error(error);process.exitCode=1;});
}
