import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {ghJson,digest,readLock,web} from './locked-release.mjs';
import {task25FullRequested} from './locked-qa-task25-mode.mjs';
import {task25,task25DeploymentFromReceipt} from './locked-qa-task25.mjs';
import {downloadVerifiedArtifact,extractVerifiedReports,verifyRuntime} from './locked-cumulative-evidence.mjs';
import {reconstructSeedV2Runtime,verifySeedUpgradeRuntime} from './task25-support-seed-transition.mjs';
import {acceptedFixtureSql,acceptedRun,verifyAcceptedReports,verifyAcceptedRun} from './task25-accepted-award-verifier.mjs';
import {qaGroupDependencies} from './qa-impact-plan.mjs';
import {runReceipt} from './locked-evidence-run.mjs';
import {candidateRequiresRoleReports,compileE2e} from './locked-e2e-evidence.mjs';
import {auditRetryRun,carryFiles,continuation,originalRun,originalSha,readJson,seedDirectories} from '../../tests/helpers/task25-continuation.mjs';

const artifacts={
 'qa-retry-source-attempt-1':[16636809222,'bf843e18a1bf1d03610520e5731f7f4090e9ba6a005f7ff915c9d2f9df267660'],
 'isolated-qa-redacted-evidence-attempt-1':[16636724802,'512c55748fcf6a0f7446e6505d9e95ec3243e0a58350ac4812941ae54ada7577']
};
// Capture of GitHub's metadata and original ZIP bytes, before expiration.
// It is not a new receipt; no alternate URL, identity, or digest is accepted.
const tenderRun='49086096867';
const tenderWorkflowSha='0f5f23e81cbdeff1821356c7da443f2200ab446b';
const tenderFile='isolated-rc/browser-results-owner-cabinet-read.json';
const tenderArtifacts={
 'task25-continuation-attempt-1':[16664676912,'89b9947daa79308f06feaa92954ffc209a72a57a252d5eb6fb4d9810fe5f5210'],
 'isolated-qa-redacted-evidence-attempt-1':[16664377610,'b894ae17cebebd176a59529823aba201fa073feef3b5a5e254b48e2f2d54ad55']
};
const auditRetrySha='19ce9bba24cf2e0f51061255d46afecc2ef300b6';
const auditRetryArtifacts={
 'task25-continuation-attempt-1':[16696937449,'42321e256e0903066587ea75fc57fdbcf4e940b51ca3e20955963be2d46adacd'],
 'isolated-qa-redacted-evidence-attempt-1':[16697191510,'f9c64ef7d1aeca884171b18b5b864ccc7f947c091748a4929c47033d6f258d27']
};
const archivedRetry=JSON.parse(readFileSync(new URL('./task25-archive/retry-source-16636809222.json',import.meta.url)));
export async function verifiedSourceZip(name,[id,sha],inventory,download,now=Date.now()){
 const candidates=inventory.filter(x=>x.id===id||x.name===name);
 assert.ok(candidates.length<=1,'TASK25_SOURCE_ARTIFACT_AMBIGUOUS');
 const [match]=candidates;
 if(match){
  assert.deepEqual([match.id,match.name,match.digest],[id,name,'sha256:'+sha],'TASK25_SOURCE_ARTIFACT_IDENTITY');
  if(match.expired===false)return download(match);
  assert.equal(match.expired,true,'TASK25_SOURCE_ARTIFACT_EXPIRY_UNKNOWN');
 }
 assert.deepEqual([archivedRetry.id,archivedRetry.name,archivedRetry.digest,archivedRetry.runId,archivedRetry.sha,archivedRetry.repoId,archivedRetry.headRepoId,archivedRetry.branch],
  [id,name,'sha256:'+sha,originalRun,originalSha,1437417858,1437417858,'main'],'TASK25_SOURCE_ARCHIVE_IDENTITY');
 assert.ok(now>=Date.parse(archivedRetry.expiresAt),'TASK25_SOURCE_ARCHIVE_BEFORE_EXPIRY');
 if(match)assert.equal(match.expires_at,archivedRetry.expiresAt,'TASK25_SOURCE_ARTIFACT_EXPIRY_CHANGED');
 const zip=Buffer.from(archivedRetry.originalZipBase64,'base64');
 assert.equal(digest(zip),sha,'TASK25_SOURCE_ARCHIVE_DIGEST_CHANGED');
 return zip;
}
const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const groups=Object.keys(qaGroupDependencies);
const retained=Object.keys(carryFiles);
// The reviewed shared harness is unchanged for the carried paths. A later byte
// change needs a fresh review before these original group receipts can be reused.
const changedShared=new Map([
 ['tests/task25-full-package.test.mjs','3418535da47f410cfe22111f4e47608626395b95bfffc98344dffb72edda32d9'],
 ['scripts/release/task25-public-geo.mjs','e2d68cbf667244f882fb17b22aa0446ccd4c047c0e020b953a594529772c2059'],
 ['scripts/release/task25-accepted-award-verifier.mjs','c9426ce50666754a573c9b2f10e23f5e4776dc1bff0b62786d146241a10a9bc3'],
 ['.github/workflows/locked-release-readiness.yml','93575271c3b288eef76457717cfd22f17f60120638c4395907ab56c75048b86c'],
 ['tests/alignment-cabinet-matrix.mjs','3544b9934b9575b3a456a32736c9701012c77683b81f9c5d8a6a691fcd4062ac'],
 ['tests/alignment-real-scenarios.mjs','8ce80da0e293d0064b14833d27e39922317580c57d2e973ee5461f7102b16a50'],
 ['scripts/release/task25-support-seed.verify.sql','f75261d7caca649f35499f436fbf9b417c135f926a2264e118988350f010d532'],
 ['.github/workflows/locked-qa-staging.yml','5e6f1bbd94ef8fe9274fd0d223bb57d1f6d6c83bb9b22a842005752f056d32ce'],
 ['scripts/release/locked-qa-task25-package.mjs','1a0e253937ed437ca795b21c297420b7bfffe5c71351c23676930b4c0a749ab4'],
 ['scripts/release/locked-qa-task25-route.mjs','9b9d427694e9c80384c84bd5b877493cf0c4845ae4383f4b477f6b5b4e50bf19'],
 ['scripts/release/task25-support-seed.mjs','31ca7b1f216ec015b76c6d94fd7ff697d2fabf91990ef572ef5bf8593e7ab9da'],
 ['scripts/release/task25-support-seed-reader.mjs','bb2deb38d498899bb3fee11b9f9a8550b78993a4001aae24aa0e1e13ce45d077'],
 ['scripts/release/task25-support-seed-transition.mjs','b85053acf8cffbc34e5213e5abc94a1aa53805e7b3837c4540a981cd9aeb21ce'],
 ['scripts/release/task25-support-seed.provision.sql','917ad4241d42df03f1e71d165bf8bead0f8ee07826678421e101f257cf374e58'],
 ['tests/locked-qa-task25-route.test.mjs','b831abf50e207179cea52ccedf9b72bdf2591ca2245135c77590265c12805f3e'],
 ['tests/isolated-qa-acceptance.test.mjs','9a0a6f72bdf33311ecd675c8146c245cb89539c444dfba61c57f61b66368d9f9'],
 ['tests/qa-independent-results.test.mjs','fe4d6a2e8dd37bec52a51f2db8cb0ef7f52788c1b259021751fb8671e01b99ff'],
 ['.github/workflows/isolated-qa-oidc-browser.yml','e04f47a144727d0e2c7c0f892984785a57762bfb905daafd340ebaf0af18799d'],
 ['tests/helpers/qa-owner-create-fixture.mjs','6517ca0e2e995a274f1f77cdd14ab164821f8f1b447bc747dd1776886d8675b1'],
 ['tests/helpers/qa-reviewed-browser-scope.mjs','574f130f271f23a3f2207a568732bd62d8f0a444f057648eebf2968e07177385'],
 ['tests/helpers/task25-continuation.mjs','5a0f63aba13f13a36036f56c3e7e6b616591e3c3ae25b553fcc5bad6a16b8dfe'],
 ['tests/task12-isolated-browser.e2e.mjs','c61e2c24a8f9d9b11a3ad7e812890d9c225ee8dc40e04c907adcd606ba591603'],
 ['tests/map50-published-chain.e2e.mjs','aa3c5d38fff83cf5bf7334f742787a2d69144f0be9c4b5456ae1e4d3d52ad127'],
 ['tests/nov14-published-chain.e2e.mjs','3917a0cb792e27b91d47a0453e1bcc58b311d36bad75121f7d8d9b3819685f69'],
 ['tests/site-audit-real.e2e.mjs','b105854256f5464e579235b88f37d0509956f50a9a5a1b4c027b9be2e97b10c9'],
 ['scripts/release/locked-e2e-evidence.mjs','ca142e60dcb16c238f115b13f4e9cf4b093b666dc6b15aaabd51dc08f264c114'],
 ['tests/qa-task25-readback-diagnostic.test.mjs','b4377ab96d581085b01dbe236d73f8d05bb9eefd753108ee255379b9fbe03e91'],
 ['tests/qa-task25-continuation.test.mjs','0a27ea29197d01c7204a3006b51d07344570cb55ee5d2114fcf35cb45909938a'],
 ['tests/helpers/task25-mixed-compiler-fixture.mjs','3ffc3b80c2ba302223939fa96050b8a266a4feb2400f1f0731dbbc9051423185'],
 ['.github/workflows/pr-quick-checks.yml','41b818ce1e7bee146612c73fde9cc4861a72266d21f84f82e8e8c82cc4a44bf6'],
 ['scripts/release/task25-archive/retry-source-16636809222.json','b78127f8beb32356b567f5bf12e997fbdddeaaa53328e00d0fdb887586717dbf'],
]);
const allowedChanges=new Set([
 'tests/task25-full-package.test.mjs',
 'scripts/release/task25-public-geo.mjs',
 'scripts/release/task25-accepted-award-verifier.mjs',
 '.github/workflows/locked-release-readiness.yml',
 'tests/alignment-cabinet-matrix.mjs',
 'tests/alignment-real-scenarios.mjs',
 'scripts/release/task25-support-seed.verify.sql',
 '.github/workflows/locked-qa-staging.yml',
 'scripts/release/locked-qa-task25-package.mjs',
 'scripts/release/locked-qa-task25-route.mjs',
 'scripts/release/task25-support-seed.mjs',
 'scripts/release/task25-support-seed-reader.mjs',
 'scripts/release/task25-support-seed-transition.mjs',
 'scripts/release/task25-support-seed.provision.sql',
 'tests/locked-qa-task25-route.test.mjs',
 'tests/isolated-qa-acceptance.test.mjs',
 'tests/qa-independent-results.test.mjs',
 '.github/workflows/isolated-qa-oidc-browser.yml','.github/workflows/pr-quick-checks.yml',
 'scripts/release/task25-continue.mjs','tests/qa-task25-continuation.test.mjs',
 'scripts/release/locked-e2e-evidence.mjs','tests/qa-task25-readback-diagnostic.test.mjs',
 'tests/helpers/task25-mixed-compiler-fixture.mjs','scripts/release/task25-archive/retry-source-16636809222.json',
 'tests/qa-owner-create-fixture.test.mjs','tests/helpers/qa-owner-create-fixture.mjs','tests/helpers/task25-continuation.mjs',
 'tests/task12-isolated-browser.e2e.mjs','tests/nov14-published-chain.e2e.mjs','tests/map50-published-chain.e2e.mjs',
 'tests/site-audit-real.e2e.mjs','tests/helpers/qa-reviewed-browser-scope.mjs'
]);
function verifyHarness(current){
 git('merge-base','--is-ancestor',originalSha,current);
 const changed=git('diff','--name-only',originalSha,current,'--','.github/workflows','tests','scripts/release','test','release-lock.json').split('\n').filter(Boolean);
 assert.ok(changed.every(path=>allowedChanges.has(path)),'TASK25_CONTINUATION_UNREVIEWED_CHANGE');
 for(const [path,expected] of changedShared){
  assert.equal(digest(readFileSync(path)),expected,'TASK25_CONTINUATION_HARNESS_CHANGED:'+path);
 }
}

export function selectGroups(outcomes) {
 assert.deepEqual(Object.keys(outcomes).sort(),[...groups].sort());
 assert.ok(Object.values(outcomes).every(value=>['success','failure','skipped'].includes(value)));
 const carry=groups.filter(name=>outcomes[name]==='success');
 assert.deepEqual([...carry].sort(),[...retained].sort(),'TASK25_CONTINUATION_CARRIED_SCOPE_CHANGED');
 return {carry,selected:groups.filter(name=>!carry.includes(name))};
}

export function fixtureSql(seeds,tender){
 assert.equal(seeds.length,3);
 assert.ok(seeds.every(({order,round})=>/^QA-(?:UI-\d+|NOV14-49020144603-1)$/.test(order)&&uuid.test(round)));
 assert.equal(new Set(seeds.map(x=>x.order)).size,3);
 assert.match(tender.order,/^QA-CI-49020144603-TENDER-[A-F0-9]{8}$/);
 assert.match(tender.id,uuid);
 assert.match(tender.protocol,/^[А-ЯA-Z]{2}-2026-[0-9]{6}$/u);
 const s='"'+task25.schema+'"';
 const q=seeds.map(({order,round})=>"('"+order+"','"+round+"')").join(',');
 return `WITH wanted(order_code,round_id) AS (VALUES ${q})
 SELECT (SELECT count(*)::int FROM wanted w JOIN ${s}.requests r ON r.order_code=w.order_code AND r.round_id::text=w.round_id
  WHERE (SELECT count(*) FROM ${s}.bids b WHERE b.order_code=w.order_code AND b.round_id::text=w.round_id)=2
    AND (SELECT count(DISTINCT b.submitted_email) FROM ${s}.bids b WHERE b.order_code=w.order_code AND b.round_id::text=w.round_id
     AND b.submitted_email IN ('rc20261110-carriera','rc20261110-carrierb') AND b.decision IN ('accepted','pending') AND b.valid_until::date>=(clock_timestamp() AT TIME ZONE 'Europe/Minsk')::date)=2
    AND NOT EXISTS (SELECT 1 FROM ${s}.activity a WHERE a.round_id::text=w.round_id AND a.type='offer_preselected')
    AND NOT EXISTS (SELECT 1 FROM ${s}.request_lifecycle l WHERE l.source_kind='request' AND l.source_id::text=w.round_id AND (l.hidden=1 OR l.state<>'active'))
    AND NOT EXISTS (SELECT 1 FROM ${s}.offer_selections x WHERE x.order_code=w.order_code OR x.round_id::text=w.round_id)) AS ready,
 (SELECT count(*)::int FROM ${s}.tenders WHERE id::text='${tender.id}' AND order_code='${tender.order}' AND protocol='${tender.protocol}' AND status='finalized') AS tender,
 (SELECT count(*)::int FROM storage.buckets WHERE id='${task25.bucket}' AND NOT public) AS private_bucket,
 (SELECT count(*)::int FROM ${s}.settings WHERE key='task-classification-storage-version' AND value='1') AS classification,
 (SELECT count(*)::int FROM ${s}.sessions) AS sessions,
 (SELECT count(*)::int FROM ${s}.ci_credential_leases WHERE NOT closed OR expires_at>clock_timestamp()) AS leases`;
}
async function readOnly(query,token){
 assert.ok(token,'TASK25_CONTINUATION_READ_ONLY_TOKEN_REQUIRED');
 const response=await fetch('https://api.supabase.com/v1/projects/'+task25.project+'/database/query/read-only',{
  method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
  body:JSON.stringify({query}),redirect:'error',signal:AbortSignal.timeout(20000)
 });
 assert.ok(response.ok,'TASK25_CONTINUATION_READ_ONLY_FAILED');
 const rows=await response.json();
 assert.ok(Array.isArray(rows)&&rows.length===1,'TASK25_CONTINUATION_READ_ONLY_SHAPE');
 return rows[0];
}

function scope(){
 assert.ok([originalRun,auditRetryRun].includes(process.env.TASK25_RETRY_FROM),'TASK25_CONTINUATION_SOURCE');
 assert.ok(task25FullRequested(readLock()));
 assert.equal(process.env.GITHUB_RUN_ATTEMPT,'1');
 assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');
 assert.notEqual(process.env.GITHUB_RUN_ID,originalRun);
 const root=join(process.env.LOCKED_QA_DIR,'task25-continuation');
 const runtime=readJson(process.env.QA_BROWSER_BACKEND_PROOF_FILE);
 return {root,runtime,current:{runId:process.env.GITHUB_RUN_ID,attempt:'1',workflowSha:process.env.GITHUB_SHA,deployment:task25DeploymentFromReceipt(runtime)}};
}

export function verifySource(root,receipt,runtime,lock){
 assert.deepEqual([receipt.kind,receipt.runId,receipt.attempt,receipt.workflowSha,receipt.lock],['full-retry-source-v1',originalRun,'1',originalSha,lock]);
 verifyRuntime(receipt.before,receipt.after);
 try { verifyRuntime(receipt.before,runtime); }
 catch(error) {
  if(!String(error.message).includes('CUMULATIVE_RUNTIME_CHANGED'))throw error;
  verifySeedUpgradeRuntime(receipt.before,runtime);
 }
 const plan=selectGroups(receipt.outcomes);
 const files={};
 const load=(path,check)=>{
  const bytes=readFileSync(join(root,'source',path));
  const evidence=JSON.parse(bytes);
  assert.equal(evidence.runId,originalRun);
  assert.equal(evidence.runAttempt,'1');
  check(evidence);
  files[path]=digest(bytes);
  return evidence;
 };
 const roleReport=(evidence)=>{
  assert.ok(evidence.roles.length&&evidence.roles.every(role=>role.status==='PASS'));
  assert.deepEqual([evidence.frontendSha,evidence.backendSourceCommit,evidence.backendVersion,evidence.backendBundle,evidence.backendFunction],
   [receipt.before.frontendSha,receipt.before.backendSha,receipt.before.version,receipt.before.bundle,receipt.before.function]);
 };
 for(const [group,file] of Object.entries(carryFiles)){
  load('isolated-rc/'+file,evidence=>{
   if(group==='CARRIER_PREFLIGHT'){
    assert.deepEqual(evidence.runtime,receipt.before);
    assert.ok(evidence.policies);
   }else if(group==='PREVIOUS_UI_COMPATIBILITY'||group==='BUSINESS_API'||group==='SECURITY'){
    assert.equal(evidence.result,'PASS');
    assert.deepEqual(evidence.runtime,receipt.before);
   }else roleReport(evidence);
  });
 }
 const seeds=seedDirectories.map(prefix=>{
  const create=load(prefix+'/browser-results-owner-create.json',roleReport).roles[0];
  if(prefix!=='isolated-rc')load(prefix+'/browser-results-carrierA-carrierB-bid-manual.json',roleReport);
  return {order:create.createdOrder,round:create.publication.round};
 });
 const business=readJson(join(root,'source/isolated-rc/business-api-real.json'));
 const tender=business.checks.find(c=>c.id==='competitive_tender_step_final_protocol_and_role_guard');
 assert.equal(tender?.status,'PASS');
 return {plan,files,seeds,tender:tender.evidence};
}

export function recoveredTenderReport(manifest,outcomes,report,runtime,source){
 const deployment=task25DeploymentFromReceipt(runtime);
 assert.deepEqual(manifest.current,{runId:tenderRun,attempt:'1',workflowSha:tenderWorkflowSha,deployment},'TASK25_TENDER_DEPLOYMENT_CHANGED');
 assert.deepEqual(outcomes.current,manifest.current);
 assert.deepEqual(outcomes.original,manifest.original);
 assert.deepEqual([manifest.original.runId,manifest.original.attempt,manifest.original.workflowSha],[originalRun,'1',originalSha]);
 assert.deepEqual([outcomes.cleanup?.sessions,outcomes.cleanup?.leases,outcomes.releaseAuthorized,outcomes.productionAuthorized],[0,0,false,false]);
 assert.equal(outcomes.outcomes.TENDER_PDF,'success','TASK25_TENDER_SOURCE_NOT_PASSED');
 assert.deepEqual([report.runId,report.runAttempt,report.frontendSha,report.backendSourceCommit,report.backendFunction,report.backendBundle,report.backendVersion,report.apiDeploymentId,report.reviewedGroup],
  [tenderRun,'1',runtime.frontendSha,runtime.backendSha,runtime.function,runtime.bundle,runtime.version,deployment,'TENDER_PDF']);
 assert.ok(Date.parse(report.startedAt)>=source.startedAt&&Date.parse(report.completedAt)>=Date.parse(report.startedAt)&&
  Date.parse(report.completedAt)<=source.endedAt,'TASK25_TENDER_SOURCE_TIME');
 assert.equal(report.roles.length,1);
 const [owner]=report.roles;
 assert.deepEqual([owner.actor,owner.status,owner.tenderPdf?.status,owner.tenderPdf?.http,owner.tenderPdf?.serverValuesVerifiedInPdf],
  ['owner','PASS','PASS',200,true]);
 return owner.tenderPdf;
}

async function carryTender(root,runtime,approval,token){
 const path='repos/'+web+'/actions/runs/'+tenderRun;
 const run=ghJson(path,token);
 assert.deepEqual([String(run.id),run.run_attempt,run.head_sha,run.head_branch,run.event,run.status,run.conclusion,run.repository?.full_name,run.head_repository?.full_name,run.path,run.actor?.id,run.triggering_actor?.id],
  [tenderRun,1,tenderWorkflowSha,'main','workflow_dispatch','completed','failure',web,web,'.github/workflows/isolated-qa-oidc-browser.yml',349383214,349383214]);
 const jobs=ghJson(path+'/attempts/1/jobs?per_page=100',token).jobs.filter(job=>job.name==='real-qa');
 assert.equal(jobs.length,1);
 for(const name of ['Verify final tender protocol PDF through published Owner UI','Close issued synthetic QA credentials and revoke their sessions','Verify revocation and remove private runner files']){
  assert.ok(jobs[0].steps.some(step=>step.name===name&&step.conclusion==='success'),'TASK25_TENDER_SOURCE_STEP_NOT_PASSED:'+name);
 }
 const inventory=ghJson(path+'/artifacts?per_page=100',token).artifacts;
 const reports=join(root,'tender-source'), receipts=join(root,'tender-receipts');
 for(const [name,expected] of Object.entries(tenderArtifacts)){
  const target=name.startsWith('task25-continuation')?receipts:reports;
  mkdirSync(target);
  extractVerifiedReports(await verifiedSourceZip(name,expected,inventory,artifact=>downloadVerifiedArtifact(artifact,token)),target);
 }
 const manifest=readJson(join(receipts,'manifest.json'));
 const outcomes=readJson(join(receipts,'outcomes.json'));
 const real=readFileSync(join(reports,tenderFile));
 const original={runId:tenderRun,attempt:'1',workflowSha:tenderWorkflowSha,startedAt:Date.parse(run.run_started_at),endedAt:Date.parse(run.updated_at)};
 const report=recoveredTenderReport(manifest,outcomes,JSON.parse(real),runtime,original);
 assert.deepEqual([report.tenderId,report.order,report.protocolNumber,report.winningAmount],[approval.id,approval.order,approval.protocol,approval.winningAmount],
  'TASK25_TENDER_FIXTURE_CHANGED');
 return {original,sha256:digest(real)};
}

async function carryAwards(root,runtime,expectedOriginal,seeds,token,progress=null){
 const path='repos/'+web+'/actions/runs/'+acceptedRun.runId;
 verifyAcceptedRun(ghJson(path,token),ghJson(path+'/attempts/1/jobs?per_page=100',token).jobs);
 const inventory=ghJson(path+'/artifacts?per_page=100',token).artifacts;
 const reports=join(root,'award-source'), receipts=join(root,'award-receipts');
 for(const [name,id,expected,target] of [
  ['task25-continuation-attempt-1',16665383824,'3b60c88f335226f0dda3889e529e7cb948bdfbcda1ff949d9c83a13b76d9847b',receipts],
  ['isolated-qa-redacted-evidence-attempt-1',16665622728,'984458ea616187b34c786a7e436891e021f8bd1d51d62693f355638fbf05b4f6',reports]
 ]){
  const found=inventory.filter(x=>x.id===id||x.name===name);
  assert.equal(found.length,1,'TASK25_AWARD_ARTIFACT_UNAVAILABLE');
  const [artifact]=found;
  assert.deepEqual([artifact.id,artifact.name,artifact.digest,artifact.expired],[id,name,'sha256:'+expected,false]);
  mkdirSync(target);
  extractVerifiedReports(await downloadVerifiedArtifact(artifact,token),target);
 }
 const proof=verifyAcceptedReports(readJson(join(receipts,'manifest.json')),readJson(join(receipts,'outcomes.json')),
   file=>readFileSync(join(reports,file)),runtime,expectedOriginal,seeds);
 const state=await readOnly(acceptedFixtureSql(proof.awards,progress),process.env.FQ_TASK25_DB_READ_TOKEN);
 assert.deepEqual(state,{accepted:3},'TASK25_ACCEPTED_FIXTURE_DRIFT');
 for(const [file,expected] of Object.entries(proof.files)){
  const bytes=readFileSync(join(reports,file));
  assert.equal(digest(bytes),expected);
  const target=join('reports',file);
  mkdirSync(resolve(target,'..'),{recursive:true});
  writeFileSync(target,bytes,{flag:'wx',mode:0o600});
  if(file.endsWith('owner-select.json'))writeFileSync(target.replace(/owner-select\.json$/,'owner.json'),bytes,{flag:'wx',mode:0o600});
 }
 return proof;
}

export function auditRetryPlan(plan,original,checkpoint,outcomes,runtime){
 const deployment=task25DeploymentFromReceipt(runtime);
 assert.deepEqual(checkpoint.current,{runId:auditRetryRun,attempt:'1',workflowSha:auditRetrySha,deployment},'TASK25_AUDIT_RETRY_IDENTITY');
 assert.deepEqual(outcomes.current,checkpoint.current);
 assert.deepEqual(checkpoint.original,original);
 assert.deepEqual(outcomes.original,original);
 assert.deepEqual([checkpoint.carry,checkpoint.selected,outcomes.carried],[plan.carry,plan.selected,plan.carry]);
 assert.deepEqual([outcomes.cleanup?.sessions,outcomes.cleanup?.leases,outcomes.releaseAuthorized,outcomes.productionAuthorized],[0,0,false,false]);
 assert.deepEqual(outcomes.outcomes,Object.fromEntries(groups.map(name=>[name,
  name==='SITE_AUDIT'?'failure':plan.carry.includes(name)?'skipped':'success'
 ])),'TASK25_AUDIT_RETRY_OUTCOMES');
 return {carry:groups.filter(name=>name!=='SITE_AUDIT'),selected:['SITE_AUDIT']};
}

async function carryAuditRetry(root,runtime,plan,original,token){
 const path='repos/'+web+'/actions/runs/'+auditRetryRun;
 const run=ghJson(path,token);
 assert.deepEqual([String(run.id),run.run_attempt,run.head_sha,run.head_branch,run.event,run.status,run.conclusion,run.repository?.full_name,run.head_repository?.full_name,run.path,run.actor?.id,run.triggering_actor?.id],
  [auditRetryRun,1,auditRetrySha,'main','workflow_dispatch','completed','failure',web,web,'.github/workflows/isolated-qa-oidc-browser.yml',349383214,349383214]);
 const jobs=ghJson(path+'/attempts/1/jobs?per_page=100',token).jobs.filter(job=>job.name==='real-qa');
 assert.equal(jobs.length,1);
 for(const name of ['Verify real QA sessions and role identities','Close issued synthetic QA credentials and revoke their sessions','Verify revocation and remove private runner files']){
  assert.ok(jobs[0].steps.some(step=>step.name===name&&step.conclusion==='success'),'TASK25_AUDIT_RETRY_CLEANUP_UNPROVEN:'+name);
 }
 const inventory=ghJson(path+'/artifacts?per_page=100',token).artifacts;
 const reports=join(root,'audit-retry-source'),receipts=join(root,'audit-retry-receipts');
 for(const [name,expected] of Object.entries(auditRetryArtifacts)){
  const target=name.startsWith('task25-continuation')?receipts:reports;
  mkdirSync(target);
  extractVerifiedReports(await verifiedSourceZip(name,expected,inventory,artifact=>downloadVerifiedArtifact(artifact,token)),target);
 }
 const selected=auditRetryPlan(plan,original,readJson(join(receipts,'manifest.json')),readJson(join(receipts,'outcomes.json')),runtime);
 const source={runId:auditRetryRun,attempt:'1',workflowSha:auditRetrySha,startedAt:Date.parse(run.run_started_at),endedAt:Date.parse(run.updated_at)};
 const auth=readJson(join(reports,'ci-qa-auth.json'));
 assert.deepEqual([auth.runId,auth.runAttempt,auth.environment,auth.result],[source.runId,source.attempt,'isolated-qa','PASS']);
 verifyRuntime(auth.runtime,runtime);
 const files={};
 for(const file of freshEvidenceFiles){
  let bytes;
  try{bytes=readFileSync(join(reports,file));}
  catch(error){if(error.code==='ENOENT')continue;throw error;}
  const report=JSON.parse(bytes);
  if(report.runId!==source.runId)continue; // Awards retain their separately verified source.
  assert.equal(report.runAttempt,source.attempt,'TASK25_AUDIT_RETRY_REPORT_ATTEMPT');
  assert.ok(Date.parse(report.startedAt)>=source.startedAt&&Date.parse(report.completedAt??report.finishedAt)>=Date.parse(report.startedAt)&&
   Date.parse(report.completedAt??report.finishedAt)<=source.endedAt,'TASK25_AUDIT_RETRY_REPORT_TIME:'+file);
  files[file]=digest(bytes);
 }
 for(const file of ['browser-results-ved-ved-work.json','browser-results-logistic-logistic-document.json']){
  assert.ok(files['isolated-rc/'+file],'TASK25_AUDIT_RETRY_REQUIRED_REPORT_MISSING:'+file);
 }
 return {plan:selected,proof:{original:source,runtime:auth.runtime,files,groups:plan.selected.filter(name=>name!=='SITE_AUDIT')}};
}

async function prepare(){
 const {root,runtime,current}=scope();
 assert.equal(runtime.version,3,'TASK25_FOLLOWUP_API_NOT_ATTESTED');
 verifyHarness(current.workflowSha);
 const path='repos/'+web+'/actions/runs/'+originalRun;
 const token=process.env.GH_TOKEN;
 const run=ghJson(path,token);
 assert.deepEqual([String(run.id),run.run_attempt,run.head_sha,run.head_branch,run.event,run.status,run.conclusion,run.repository?.full_name,run.head_repository?.full_name,run.path,run.actor?.id,run.triggering_actor?.id],
  [originalRun,1,originalSha,'main','workflow_dispatch','completed','failure',web,web,'.github/workflows/isolated-qa-oidc-browser.yml',349383214,349383214]);
 const jobs=ghJson(path+'/attempts/1/jobs?per_page=100',token).jobs.filter(job=>job.name==='real-qa');
 assert.equal(jobs.length,1);
 for(const name of ['Verify real QA sessions and role identities','Close issued synthetic QA credentials and revoke their sessions','Verify revocation and remove private runner files']){
  assert.ok(jobs[0].steps.some(step=>step.name===name&&step.conclusion==='success'),'TASK25_ORIGINAL_CLEANUP_UNPROVEN');
 }
 const inventory=ghJson(path+'/artifacts?per_page=100',token).artifacts;
 mkdirSync(root);
 for(const [name,[id,sha]] of Object.entries(artifacts)){
  const zip=await verifiedSourceZip(name,[id,sha],inventory,artifact=>downloadVerifiedArtifact(artifact,token));
  const target=join(root,name.startsWith('qa-retry-source')?'receipt':'source');
  mkdirSync(target);
  extractVerifiedReports(zip,target);
 }
 const receipt=readJson(join(root,'receipt/full-retry-source.json'));
 const {plan,files,seeds,tender}=verifySource(root,receipt,runtime,readLock());
 const {classification,...observed}=await readOnly(fixtureSql(seeds,tender),process.env.FQ_TASK25_DB_READ_TOKEN);
 assert.deepEqual(observed,{ready:0,tender:1,private_bucket:1,sessions:0,leases:0},'TASK25_CONTINUATION_FIXTURE_DRIFT');
 assert.equal(classification,1,'TASK25_CONTINUATION_CLASSIFICATION_READBACK');
 const verifiedSource={runId:originalRun,attempt:'1',workflowSha:originalSha,startedAt:Date.parse(run.run_started_at),endedAt:Date.parse(run.updated_at)};
 const historical=reconstructSeedV2Runtime(receipt.before);
 const preservedTender=await carryTender(root,historical,tender,token);
 const added=['TENDER_PDF','SELECTION','CARRIER_ACCEPT'];
 for(const name of added)assert.ok(plan.selected.includes(name));
 plan.selected=plan.selected.filter(group=>!added.includes(group));
 plan.carry.push(...added);
 assert.deepEqual([plan.carry.length,plan.selected.length],[13,11],'TASK25_FOLLOWUP_SCOPE_DRIFT');
 const retry=process.env.TASK25_RETRY_FROM===auditRetryRun?await carryAuditRetry(root,runtime,plan,verifiedSource,token):null;
 const preservedAwards=await carryAwards(root,historical,verifiedSource,seeds,token,retry?.proof.original??null);
 if(retry)Object.assign(plan,retry.plan);
 writeFileSync(join(root,'manifest.json'),JSON.stringify({original:verifiedSource,current,runtime:receipt.before,files,classificationReady:classification===1,preservedTender,preservedAwards,...plan,
  ...(retry?{auditRetry:retry.proof}:{})}),{flag:'wx',mode:0o600});
 writeFileSync(process.env.GITHUB_OUTPUT,'groups='+JSON.stringify(plan.selected)+'\naudit_only='+Boolean(retry)+'\nclassification_ready='+(classification===1)+'\ntender_carried=true\nselection_carried=true\ncarried_winner='+preservedAwards.winner+'\n',{flag:'a'});
 console.log('TASK25_CONTINUATION_READY',JSON.stringify({carried:plan.carry.length,remaining:plan.selected.length}));
}

// Only these paths can contribute current-run evidence. Original seed reports
// outside isolated-rc are inputs to resume a chain, not scenario PASS receipts.
export const freshEvidenceFiles=Object.freeze([
 'isolated-rc/browser-results-owner-select.json','isolated-rc/browser-results-owner-alignment.json',
 'isolated-rc/browser-results-owner-cabinet-read.json','isolated-rc/issue99-real-performance.json',
 'isolated-rc/browser-results-ved-ved-work.json','isolated-rc/browser-results-ved-ved-verify.json',
 'isolated-rc/browser-results-logistic-logistic-document.json','isolated-rc/browser-results-logistic-logistic-security.json',
 ...['carrierA','carrierB'].flatMap(actor=>[
  'isolated-rc/browser-results-'+actor+'-accept.json',
  ...['carrier','stages','claim-propose','claim-fulfill'].map(phase=>'nov14-published/browser-results-'+actor+'-nov14-'+phase+'.json')
 ]),
 'nov14-published/browser-results-owner-select.json',
 ...['start-review','claim-open','claim-approve','claim-resolve','finish','approve-cost-revision'].map(phase=>'nov14-published/browser-results-owner-nov14-'+phase+'.json'),
 ...['remarks','approve'].map(phase=>'nov14-published/browser-results-ved-nov14-'+phase+'.json'),
 ...['finish','approve-cost'].map(phase=>'nov14-ordinary/browser-results-owner-nov14-'+phase+'.json')
]);
export function mixedEvidence(manifest,source,reports,verifyOriginal,tenderSource=null,awardSource=null,auditSource=null){
 const fresh=new Map();
 for(const path of freshEvidenceFiles){
  let bytes;
  try{bytes=readFileSync(join(reports,path));}
  catch(error){if(error.code==='ENOENT')continue;throw error;}
  fresh.set(path,digest(bytes));
 }
 const originals=new Set(Object.values(carryFiles).map(name=>'isolated-rc/'+name));
 return {
  reuse:true,dedicatedMixed:true,provenance:[manifest.original,...(tenderSource?[manifest.preservedTender.original]:[]),...(awardSource?[manifest.preservedAwards.original]:[]),...(auditSource?[manifest.auditRetry.original]:[])],
  groupSources:Object.fromEntries(manifest.carry.map(name=>[name,auditSource&&manifest.auditRetry.groups.includes(name)?manifest.auditRetry.original:name==='TENDER_PDF'?manifest.preservedTender.original:awardSource&&['SELECTION','CARRIER_ACCEPT'].includes(name)?manifest.preservedAwards.original:manifest.original])),
  bind(file){
   if(file===tenderFile&&tenderSource)return {origin:'original',source:tenderSource,sha256:manifest.preservedTender.sha256};
   if(awardSource&&Object.hasOwn(manifest.preservedAwards.files,file))return {origin:'original',source:awardSource,sha256:manifest.preservedAwards.files[file]};
   if(originals.has(file)){
    assert.ok(Object.hasOwn(manifest.files,file),'TASK25_CARRIED_RECEIPT_MISSING:'+file);
    verifyOriginal(file);
    return {origin:'original',source,sha256:manifest.files[file]};
   }
   if(auditSource&&Object.hasOwn(manifest.auditRetry.files,file))return {origin:'original',source:auditSource,sha256:manifest.auditRetry.files[file]};
   if(fresh.has(file))return {origin:'current',sha256:fresh.get(file)};
   throw Error('TASK25_CURRENT_RECEIPT_MISSING_OR_UNREVIEWED:'+file);
  }
 };
}

async function finish(){
 const {root,runtime}=scope();
 const manifest=continuation();
 const after=readJson(join(process.env.LOCKED_QA_DIR,'continuation-after.json'));
 verifyRuntime(runtime,after);
 const cleanup=await readOnly(`SELECT (SELECT count(*)::int FROM "${task25.schema}".sessions) AS sessions,
 (SELECT count(*)::int FROM "${task25.schema}".ci_credential_leases WHERE NOT closed OR expires_at>clock_timestamp()) AS leases,
 (SELECT count(*)::int FROM storage.objects WHERE bucket_id='${task25.bucket}') AS objects`,process.env.FQ_TASK25_DB_READ_TOKEN);
 assert.ok(cleanup.sessions===0&&cleanup.leases===0&&Number.isSafeInteger(cleanup.objects)&&cleanup.objects>=0,
  'TASK25_CONTINUATION_SESSION_RESIDUE');
 const outcomes=Object.fromEntries(groups.map(name=>[name,process.env['QA_RESULT_'+name]]));
 writeFileSync(join(root,'outcomes.json'),JSON.stringify({original:manifest.original,current:manifest.current,
  carried:manifest.carry,outcomes,cleanup,releaseAuthorized:false,productionAuthorized:false})+'\n',{flag:'wx',mode:0o600});
 for(const name of manifest.carry)assert.equal(outcomes[name],'skipped','TASK25_CONTINUATION_UNEXPECTED_CARRIED_EXECUTION');
 for(const name of manifest.selected)assert.equal(outcomes[name],'success','TASK25_CONTINUATION_INCOMPLETE:'+name);
 const source={...manifest.original,reports:join(root,'source'),runtime:manifest.runtime};
 const historical=reconstructSeedV2Runtime(manifest.runtime);
 const preserved={...manifest.preservedTender.original,reports:join(root,'tender-source'),runtime:historical};
 const awards={...manifest.preservedAwards.original,reports:join(root,'award-source'),runtime:historical};
 const audit=manifest.auditRetry?{...manifest.auditRetry.original,runtime:manifest.auditRetry.runtime,reports:join(root,'audit-retry-source')}:null;
 if(audit)verifyRuntime(audit.runtime,runtime);
 const both=mixedEvidence(manifest,source,'reports',continuation,preserved,awards,audit);
 const lock=readLock(),run=runReceipt(lock,'task25-continuation');
 const reply=compileE2e(lock,runtime,after,'reports',run,Date.parse(runtime.observedAt),Date.now(),candidateRequiresRoleReports(lock.frontendSha),both);
 const output=join(root,'verified-continuation.json');
 const {scenarios,mixedReceiptRefs}=JSON.parse(reply.report);
 writeFileSync(output,JSON.stringify({releaseAuthorized:false,productionAuthorized:false,original:manifest.original,current:manifest.current,
  carried:manifest.carry,replayed:manifest.selected,outcomes,cleanup,storageCleanupComplete:cleanup.objects===0,scenarios,mixedReceiptRefs})+'\n',{flag:'wx',mode:0o600});
 // Preserve the results even when storage still needs a separately approved cleanup.
 assert.equal(cleanup.objects,0,'TASK25_CONTINUATION_STORAGE_CLEANUP_PENDING');
}
if(process.argv[1]&&resolve(process.argv[1])===resolve(import.meta.filename)){
 assert.ok(['prepare','finish'].includes(process.argv[2]));
 await (process.argv[2]==='prepare'?prepare():finish());
}
