import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {task25DeploymentFromReceipt} from '../../scripts/release/locked-qa-task25.mjs';

export const originalRun='49020144603';
export const auditRetryRun='49160711296';
export const originalSha='ba8e973f80e47d08102cc06c781fb26ddd91419a';
export const seedDirectories=['isolated-rc','nov14-published','map50-published'];
export const browserNames={
 CABINET_READ:'browser-results-all-cabinet-smoke.json',
 CABINET_MATRIX:'browser-results-all-cabinet-read.json',
 REQUEST_CREATE:'browser-results-owner-create.json',
 BID_CSV:'browser-results-carrierA-bid-csv.json',
 BID_XLSX:'browser-results-carrierB-bid-xlsx.json',
 MODE_MATRIX:'browser-results-carrierA-mode-matrix.json'
};
export const carryFiles={
 ...browserNames,
 CARRIER_PREFLIGHT:'business-fixture-preflight.json',
 BUSINESS_API:'business-api-real.json',
 SECURITY:'security-gate-real.json',
 PREVIOUS_UI_COMPATIBILITY:'previous-production-ui-compatibility.json'
};
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
export const readJson=file=>JSON.parse(readFileSync(file,'utf8'));

export function continuation(path,env=process.env){
 if(!env.TASK25_RETRY_FROM)return null;
 assert.ok([originalRun,auditRetryRun].includes(env.TASK25_RETRY_FROM),'TASK25_CONTINUATION_SOURCE');
 assert.equal(env.QA_TASK25_ROUTE,'true');
 assert.equal(env.GITHUB_JOB,'real-qa');
 assert.equal(env.GITHUB_RUN_ATTEMPT,'1');
 const root=join(env.LOCKED_QA_DIR,'task25-continuation');
 const manifest=readJson(join(root,'manifest.json'));
 assert.deepEqual(manifest.current,{
  runId:env.GITHUB_RUN_ID,attempt:env.GITHUB_RUN_ATTEMPT,workflowSha:env.GITHUB_SHA,
  deployment:task25DeploymentFromReceipt(readJson(env.QA_BROWSER_BACKEND_PROOF_FILE))
 },'TASK25_CONTINUATION_CURRENT');
 assert.equal(manifest.original.runId,originalRun);
 assert.equal(manifest.original.attempt,'1');
 assert.equal(manifest.original.workflowSha,originalSha);
 assert.equal(Boolean(manifest.auditRetry),env.TASK25_RETRY_FROM===auditRetryRun,'TASK25_AUDIT_RETRY_SOURCE');
 if(!path)return {root,...manifest};
 assert.ok(Object.hasOwn(manifest.files,path),'TASK25_CONTINUATION_UNBOUND_REPORT');
 const bytes=readFileSync(join(root,'source',path));
 assert.equal(digest(bytes),manifest.files[path],'TASK25_CONTINUATION_REPORT_CHANGED');
 const report=JSON.parse(bytes);
 assert.equal(report.runId,manifest.original.runId);
 assert.equal(report.runAttempt,manifest.original.attempt);
 return {report,root,...manifest};
}

// Called only for SELECT. The same-run create verifier remains unchanged.
export function priorOwnerCreate(evidenceDir,env=process.env){
 const path=evidenceDir.replace(/^reports\//,'');
 if(!seedDirectories.includes(path))return null;
 return continuation(path+'/browser-results-owner-create.json',env);
}

export function businessProof(evidenceDir,current,env=process.env){
 const previous=continuation('isolated-rc/business-api-real.json',env);
 if(!previous)return {report:readJson(join(evidenceDir,'business-api-real.json')),identity:current};
 return {report:previous.report,identity:{runId:previous.original.runId,runAttempt:previous.original.attempt,runtime:previous.runtime},source:previous.original};
}
