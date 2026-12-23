// Protected dynamic two-run accumulation: every group is independently assigned
// to the exact original run; all 37 business checks still execute on raw receipts.
import assert from 'node:assert/strict';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {ghJson,validId,web,requireFreshTime,readLock,verifyDynamicCompilerRevision} from './locked-release.mjs';
import {downloadVerifiedArtifact,extractVerifiedReports,verifyRuntime} from './locked-cumulative-evidence.mjs';
import {selectRetry,verifySelectedOutcomes,selectRealQaJob} from './qa-select-retry.mjs';
import {qaGroups,evidenceGroup,reconcileGroups,verifyGroupProvenance} from './qa-group-evidence.mjs';
import {compileE2e,candidateRequiresRoleReports} from './locked-e2e-evidence.mjs';
const read=p=>JSON.parse(readFileSync(p,'utf8'));
async function loadSource(id,scope,root,token,workflowSha,compilerWorkflowSha,now){
 assert.ok(validId(id));const path='repos/'+web+'/actions/runs/'+id;
 const run=ghJson(path,token);
 assert.equal(run.id,Number(id));assert.ok(validId(run.run_attempt));
 assert.equal(run.repository?.full_name,web);assert.equal(run.head_repository?.full_name,web);
 assert.equal(run.path,'.github/workflows/isolated-qa-oidc-browser.yml');
 assert.equal(run.head_branch,'main');assert.equal(run.event,'workflow_dispatch');
 assert.equal(run.actor?.login,'hakaru4i-afk');assert.equal(run.triggering_actor?.login,'hakaru4i-afk');
 assert.equal(run.status,'completed');assert.ok(scope==='base'?['success','failure'].includes(run.conclusion):run.conclusion==='success');
 assert.equal(run.head_sha,workflowSha,'DYNAMIC_CUMULATIVE_HARNESS_CHANGED');
 requireFreshTime(run.run_started_at,now-24*60*60*1000,now);
 requireFreshTime(run.updated_at,Date.parse(run.run_started_at),now);
 const jobs=ghJson(path+'/attempts/'+run.run_attempt+'/jobs?per_page=100',token);
 const job=selectRealQaJob(jobs,{run,workflowSha:compilerWorkflowSha});assert.equal(job.name,'real-qa');assert.equal(job.run_id,run.id);assert.equal(job.run_attempt,run.run_attempt);
 assert.equal(job.head_sha,workflowSha);assert.equal(job.status,'completed');assert.equal(job.conclusion,run.conclusion);
 for(const name of ['Verify the live staging assets and deployed isolated API before opening sessions','Verify real QA sessions and role identities','Close issued synthetic QA credentials and revoke their sessions','Verify revocation and remove private runner files',scope==='base'?'Record exact full-run retry source':'Verify selected retry groups without issuing release acceptance']){
  assert.equal(job.steps.filter(s=>s.name===name&&s.conclusion==='success').length,1,'SOURCE_STEP_NOT_PASSED:'+name);
 }
 const inv=ghJson(path+'/artifacts?per_page=100',token);
 assert.equal(inv.total_count,inv.artifacts.length);
 const get=async(name,dir)=>{
  const matches=inv.artifacts.filter(a=>a.name===name+'-attempt-'+run.run_attempt);
  assert.equal(matches.length,1,'DYNAMIC_SOURCE_ARTIFACT_MISSING:'+name);
  const a=matches[0];assert.ok(Date.parse(a.expires_at)>now,'DYNAMIC_SOURCE_EXPIRED');
  requireFreshTime(a.created_at,Date.parse(run.run_started_at),Date.parse(run.updated_at));
  mkdirSync(dir);extractVerifiedReports(await downloadVerifiedArtifact(a,token),dir);return a;
 };
 const metaDir=join(root,scope+'-meta'),dir=join(root,scope+'-reports');
 const meta=await get(scope==='base'?'qa-retry-source':'qa-selected-retry',metaDir);
 const receipt=read(join(metaDir,scope==='base'?'full-retry-source.json':'selected-retry-result.json'));
 const artifact=await get('isolated-qa-redacted-evidence',dir);
 const latest=ghJson(path,token);assert.equal(latest.run_attempt,run.run_attempt);assert.equal(latest.conclusion,run.conclusion);assert.equal(latest.status,'completed');
 const reports=existsSync(join(dir,'isolated-rc'))?dir:join(dir,'reports');
 const source={reports,runtime:receipt.before,runId:String(run.id),attempt:String(run.run_attempt),workflowSha,startedAt:Date.parse(run.run_started_at),endedAt:Date.parse(run.updated_at)};
 const provenance={scope,runId:source.runId,attempt:source.attempt,workflowSha,artifactId:String(artifact.id),artifactDigest:artifact.digest,metaArtifactId:String(meta.id),metaArtifactDigest:meta.digest};
 return {run,job,receipt,source,provenance};
}
// Verify the additional independent probes against the *original* immutable
// browser order/round and the actual new runtime, not a copied success flag.
export function verifyReviewedProbes({security,alignment,original,plan,retry}){
 assert.equal(plan.reuse?.backendReview?.scope,'pdf-priority-independent-v1');
 for(const report of [security,alignment]){
  assert.equal(report.runId,retry.runId);assert.equal(report.runAttempt,retry.attempt);
  requireFreshTime(report.startedAt,retry.startedAt,retry.endedAt);
  requireFreshTime(report.completedAt,Date.parse(report.startedAt),retry.endedAt);
 }
 assert.deepEqual(security.runtime,retry.runtime);assert.equal(security.result,'PASS');
 assert.equal(original.runId,plan.sourceRunId);assert.equal(original.runAttempt,plan.sourceAttempt);
 assert.equal(original.roles.length,1);const role=original.roles[0];
 assert.equal(role.actor,'owner');assert.equal(role.status,'PASS');
 const pdf=security.reviewedOfferPdf;
 assert.equal(pdf?.result,'PASS');assert.equal(pdf.sourceRunId,plan.sourceRunId);assert.equal(pdf.sourceAttempt,plan.sourceAttempt);
 assert.equal(pdf.order,'QA-NOV14-'+plan.sourceRunId+'-'+plan.sourceAttempt);
 assert.equal(pdf.order,role.createdOrder);assert.equal(pdf.round,role.selection.round);
 assert.match(pdf.round,/^[a-f0-9-]{36}$/i);assert.match(pdf.sha256,/^[a-f0-9]{64}$/);
 assert.ok(Number.isSafeInteger(pdf.bytes)&&pdf.bytes>5);
 assert.equal(pdf.verifiedText,true);assert.equal(pdf.foreignDenied,true);assert.equal(pdf.readOnly,true);
 assert.equal(alignment.frontendSha,retry.runtime.frontendSha);
 assert.equal(alignment.backendSourceCommit,retry.runtime.backendSha);
 assert.equal(alignment.backendFunction,retry.runtime.function);
 assert.equal(alignment.backendVersion,retry.runtime.version);
 assert.equal(alignment.backendBundle,retry.runtime.bundle);
 assert.equal(alignment.roles.length,1);const owner=alignment.roles[0];
 assert.equal(owner.actor,'owner');assert.equal(owner.status,'PASS');
 assert.deepEqual(owner.priorityValidation,{result:'PASS',P4:'accepted-before-parent-validation',P5:'rejected',foreignDenied:true,noWrite:true});
 return true;
}
export async function compileDynamic({baseId,retryId,current,after,run,output,token,now=Date.now()}){
 const lock=readLock();verifyRuntime(current,after);
 assert.ok(validId(baseId)&&validId(retryId)&&baseId!==retryId&&baseId!==run.runId&&retryId!==run.runId);
 const root=mkdtempSync(join(tmpdir(),'qa-dynamic-'));
 try{
  const sourceSha=ghJson('repos/'+web+'/actions/runs/'+baseId,token).head_sha;
  const retrySha=ghJson('repos/'+web+'/actions/runs/'+retryId,token).head_sha;
  if(sourceSha===retrySha)verifyDynamicCompilerRevision(sourceSha,run.workflowSha,baseId,retryId);
  else assert.equal(retrySha,run.workflowSha,'CROSS_REVISION_COMPILER_CHANGED');
  const base=await loadSource(baseId,'base',root,token,sourceSha,run.workflowSha,now);
  const retry=await loadSource(retryId,'retry',root,token,retrySha,run.workflowSha,now);
  assert.ok(base.source.endedAt<=retry.source.startedAt,'DYNAMIC_SOURCE_ORDER_INVALID');
  const plan=selectRetry({run:base.run,job:base.job,receipt:base.receipt,lock,runtime:current,workflowSha:retrySha,now});
  const rr=retry.receipt;
  assert.equal(rr.kind,'selected-retry-result-v1');assert.equal(rr.runId,retry.source.runId);assert.equal(rr.attempt,retry.source.attempt);assert.equal(rr.workflowSha,retrySha);assert.deepEqual(rr.lock,lock);
  verifyRuntime(rr.before,rr.after);verifyRuntime(rr.before,current);
  for(const p of [rr.before,rr.after])requireFreshTime(p.observedAt,retry.source.startedAt,retry.source.endedAt);
  assert.ok(Date.parse(rr.before.observedAt)<=Date.parse(rr.after.observedAt));
  assert.deepEqual(rr.plan,{...plan,artifactId:base.provenance.metaArtifactId,artifactDigest:base.provenance.metaArtifactDigest},'DYNAMIC_RETRY_SOURCE_MISMATCH');
  verifySelectedOutcomes(plan,rr.outcomes);
  const groupSources=reconcileGroups(base.receipt.outcomes,rr.outcomes,plan);
  const sources={base,retry};
  const provenance=[base,retry].map(x=>({...x.provenance,groups:qaGroups.filter(n=>groupSources[n]===x.provenance.scope)}));
  verifyGroupProvenance(provenance,groupSources);
  const sourceFor=file=>sources[groupSources[evidenceGroup(file)]].source;
  const auditFile='isolated-rc/site-audit-real.json',auditSource=sourceFor(auditFile),audit=read(join(auditSource.reports,auditFile));
  assert.equal(audit.runId,auditSource.runId);assert.equal(audit.runAttempt,auditSource.attempt);assert.deepEqual(audit.runtime,auditSource.runtime);
  assert.equal(audit.result,'PASS');assert.deepEqual(audit.missing,[]);assert.ok(Array.isArray(audit.evidence)&&audit.evidence.length>=31);
  requireFreshTime(audit.startedAt,auditSource.startedAt,auditSource.endedAt);
  requireFreshTime(audit.completedAt,Date.parse(audit.startedAt),auditSource.endedAt);
  if(plan.reuse?.backendReview?.scope==='pdf-priority-independent-v1'){
   assert.equal(groupSources.SECURITY,'retry');assert.equal(groupSources.OWNER_ALIGNMENT,'retry');assert.equal(groupSources.NOV14,'base');
   verifyReviewedProbes({
    security:read(join(retry.source.reports,'isolated-rc/security-gate-real.json')),
    alignment:read(join(retry.source.reports,'isolated-rc/browser-results-owner-alignment.json')),
    original:read(join(base.source.reports,'nov14-published/browser-results-owner-select.json')),
    plan,retry:retry.source
   });
  }
  const compiled=compileE2e(lock,current,after,root,run,Date.parse(current.observedAt),Date.now(),candidateRequiresRoleReports(lock.frontendSha),{sourceFor,provenance,groupSources,reuse:plan.reuse});
  mkdirSync(output);writeFileSync(join(output,'private-authenticated-e2e.json'),compiled.report,{flag:'wx',mode:0o600});
  writeFileSync(join(output,'release-gate-pair.json'),JSON.stringify(compiled.pair)+'\n',{flag:'wx',mode:0o600});
  console.log('LOCKED_DYNAMIC_CUMULATIVE_37_OF_37_VERIFIED',JSON.stringify({groupSources,provenance}));
 }finally{rmSync(root,{recursive:true,force:true});}
}
