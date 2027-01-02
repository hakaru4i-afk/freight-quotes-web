import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {digest, frontendPlan, ghJson, protectedBackupSafetySource, qaFunction, qaProject, requireCheck,
  requireFreshTime, sha40, sha64, stagingUrl, validId, web} from './locked-release.mjs';
import {assertUnchangedSh92Review} from './locked-candidate-source-scope.mjs';
import {verifyStagingRun, verifyStagingProof, stagingArtifact} from './locked-qa-provenance.mjs';
import {downloadOwner467VerifiedArchive, decodeOwner467Archive} from './owner-467-external-authorizer.mjs';
import {verifyQaPackageProof} from './locked-qa-package.mjs';

const maxAge = 24 * 60 * 60 * 1000;
const repository = 'repos/' + web + '/actions/';
const member = 'locked-staging-attestation.json';
const stagePath = 'locked-qa-staging.yml';
const backupPath = 'locked-backend-regression.yml';
const type = 'ordinary-interface-only';
const hash = value => digest(JSON.stringify(value));
const check = (ok, reason) => requireCheck(ok, 'ORDINARY_UI_' + reason);

function checkIdentity(value, lock, workflowSha) {
  check(sha40.test(workflowSha) && value?.workflowSha === workflowSha &&
    value.frontendSha === lock.frontendSha && value.backendSha === lock.backendSha, 'IDENTITY');
}

export function checkScope(scope, lock, plan, workflowSha) {
  const pinned = assertUnchangedSh92Review(lock, plan);
  checkIdentity(scope, lock, workflowSha);
  check(scope.kind === type && scope.baselineSha256 === plan.baseline.manifestSha256 &&
    scope.backendTree === pinned.tree && scope.frontendTree === '8c16a959fce1756ab85df9e6aeebc37b58b4060f' &&
    scope.projectionSha256 === hash({root:plan.root,stage:plan.stage,published:plan.published}) &&
    scope.apiIdentitySha256 === hash(plan.api) && scope.qaIdentitySha256 === hash(plan.qa) &&
    scope.backupControlSha === plan.backupControlSha &&
    scope.reviewSha256 === 'c4157ee953d969e896339bc928554333ad14c7e984477caa40c7da190b7e62d9' &&
    sha64.test(scope.qaInputSha256) && scope.writerSha256 === hash({
      backendTree:scope.backendTree,frontendTree:scope.frontendTree,qaInputSha256:scope.qaInputSha256
    }), 'SCOPE');
}

// Bind the served runtime independently of the time of the second readback.
export function ordinaryRuntimeDigest(runtime) {
  const {deployment, activeRuntimePair, servedHashes, qaInputSha256, qaEntrySha256, manualStaging} = runtime;
  return hash({deployment,activeRuntimePair,servedHashes,qaInputSha256,qaEntrySha256,manualStaging});
}

export function verifyOrdinaryAttestation({lock,plan,workflowSha,run,proof,now=Date.now()}) {
  verifyStagingProof(proof,run);
  checkIdentity(proof,lock,workflowSha);
  check(run.head_sha === workflowSha && run.run_attempt === 1 && proof.scope === type &&
    proof.productionAuthorized === false && proof.dataMutationAuthorized === false, 'STAGING_ADMISSION');
  requireFreshTime(run.run_started_at, now-maxAge, now);
  requireFreshTime(run.updated_at, Date.parse(run.run_started_at), now);
  requireFreshTime(proof.observedAt, Date.parse(run.run_started_at), Date.parse(proof.generatedAt));
  const {scope,visual,readback} = proof.ordinaryUi;
  checkScope(scope,lock,plan,workflowSha);
  const {qa} = plan;
  const deploymentId = [qaProject,qa.id,qa.version].join('_');
  verifyQaPackageProof(proof.package,lock,scope.qaInputSha256,false,false);
  assert.deepEqual(proof.deployment,{project:qaProject,function:qaFunction,id:qa.id,version:qa.version,bundle:qa.bundle},
    'ORDINARY_UI_API_DEPLOYMENT');
  const pair = proof.activeRuntimePair;
  check(proof.sourceCommit === lock.backendSha && proof.qaInputSha256 === scope.qaInputSha256 &&
    proof.qaEntrySha256 === qa.entrySha256 && proof.function === qaFunction && proof.version === qa.version &&
    proof.bundle === qa.bundle && proof.stagingUrl === stagingUrl &&
    pair?.schemaVersion === 1 && pair.environment === 'staging' && pair.productionAuthorized === false &&
    pair.apiProject === qaProject && pair.apiFunction === qaFunction && pair.apiVersion === qa.version &&
    pair.apiDeploymentId === deploymentId && pair.apiBundleSha256 === qa.bundle &&
    pair.frontendSha === lock.frontendSha && pair.backendSha === lock.backendSha, 'RUNTIME');
  assert.deepEqual(proof.servedHashes,{'index.html':plan.stage['index.html'],'app.js':plan.stage['app.js'],
    'style.css':pair.assets['style.css']},'ORDINARY_UI_BROWSER_HASHES');
  check(sha64.test(pair.assets['style.css']) && Object.keys(pair.assets).length===8 &&
    ['index.html','app.js','style.css','build-info.json','site-status.json','staging-manifest.json',
      'release-status.json','staging-transport-20261111.js'].every(name=>sha64.test(pair.assets[name]) &&
      (!Object.hasOwn(plan.stage,name) || pair.assets[name]===plan.stage[name])), 'RUNTIME_ASSETS');
  // SH92 has 641 published test paths including the active pair. P-001
  // adds three new paths. A partial readback cannot satisfy the contract.
  check(readback?.status==='PASS' && readback.checked===644 &&
    sha64.test(readback.scoringSha256) && proof.manualStaging?.verifiedAssets===4 &&
    proof.manualStaging.productionAuthorized===false && readback.anonymousDenied===true, 'READBACK');
  check(visual?.kind==='ordinary-interface-only-browser' && visual.status==='PASS' &&
    visual.frontendSha===lock.frontendSha && visual.backendSha===lock.backendSha && visual.apiDeploymentId===deploymentId &&
    visual.anonymousSession===true && visual.loginForm===true && visual.navigation===true &&
    Number.isFinite(visual.minimumContrast) && visual.minimumContrast>=4.5, 'VISUAL');
  requireFreshTime(visual.observedAt,Date.parse(proof.observedAt),Date.parse(proof.generatedAt));
  assert.deepEqual(visual.assets,plan.stage,'ORDINARY_UI_VISUAL_ASSETS');
  assert.deepEqual(visual.locales,['ru','en','zh'],'ORDINARY_UI_VISUAL_LANGUAGES');
  assert.deepEqual(visual.widths,[390,1440],'ORDINARY_UI_VISUAL_VIEWPORTS');
  return {scope,runtimeSha256:ordinaryRuntimeDigest(proof)};
}

export function verifyOrdinaryEvidence(evidence,lock,workflowSha,now=Date.now()) {
  const plan = frontendPlan(lock);
  check(evidence?.kind === type && evidence.frontendSha===lock.frontendSha && evidence.backendSha===lock.backendSha &&
    sha64.test(evidence.runtimeSha256) && !evidence.e2e && !evidence.backend && !evidence.frontend, 'EVIDENCE');
  checkScope(evidence.scope,lock,plan,workflowSha);
  const {staging,backupSafety} = evidence;
  for (const run of [staging,backupSafety]) {
    check(validId(run?.runId) && run.attempt==='1' && run.workflowSha===workflowSha,'RUN');
    requireFreshTime(run.observedAt,now-maxAge,now);
  }
  check(validId(staging.artifactId) && sha64.test(staging.artifactSha256) && sha64.test(staging.receiptSha256) &&
    validId(backupSafety.jobId) && backupSafety.backupControlSha===protectedBackupSafetySource(lock) &&
    staging.runId!==backupSafety.runId, 'BACKUP_OR_STAGING');
  return evidence;
}

// Both jobs are in the same protected run. Only the direct job reads
// isolated-qa secrets. The reusable job checks its immutable receipt.
export function verifyInterfaceJobs(run, inventory, verifying) {
  const name='Verify the exact candidate before hosted jobs';
  const jobs=inventory.jobs;
  const direct=jobs.filter(job=>job.name===name);
  const consumer=jobs.filter(job=>job.name==='mac-prehost-admission / '+name);
  check(direct.length===1 && consumer.length===1 && inventory.total_count===jobs.length,'MAC_INVENTORY');
  const [issuer]=direct;
  const [gate]=consumer;
  check([issuer,gate].every(job=>validId(job.id) && job.run_id===run.id && job.head_sha===run.head_sha &&
    job.run_attempt===1 && job.runner_id===21 && job.runner_name==='freight-mac-web-qa' &&
    ['self-hosted','macOS','ARM64','freight-mac-qa'].every(label=>job.labels?.includes(label))) &&
    issuer.id!==gate.id && issuer.status==='completed' && issuer.conclusion==='success' &&
    (verifying ? gate.status==='in_progress' : gate.status==='completed' && gate.conclusion==='success'),
    'MAC');
  const required=['Verify isolated QA credentials before checkout','Read the trusted control revision',
    'Resolve independently verified evidence for this invocation',
    'Verify isolated QA credentials for the locked interface before private checkout',
    'Read the exact Backend source as data','Read the exact Frontend source as data',
    'Verify the exact source, readiness and budget evidence','Upload the native ordinary UI-only receipt',
    'Clear the local ordinary UI-only receipt'];
  const succeeded=(job,step)=>job.steps?.filter(item=>item.name===step && item.status==='completed' &&
    item.conclusion==='success').length===1;
  check(required.every(step=>succeeded(issuer,step)) &&
    (verifying || succeeded(gate,'Verify the exact source, readiness and budget evidence')),'MAC_STEPS');
  return issuer;
}

async function latestRun(path, workflowSha, read, now) {
  // Select the newest dispatch even if it failed. A stale success cannot
  // override a failed attempt or a change of protected workflow revision.
  const list = await read(repository+'workflows/'+path+'/runs?branch=main&event=workflow_dispatch&per_page=1');
  const selected = list.workflow_runs?.[0];
  check(validId(selected?.id), 'RUN_MISSING');
  const base = repository+'runs/'+selected.id;
  const run = await read(base);
  check(run.id===selected.id && run.run_attempt===1 && selected.run_attempt===1 &&
    run.path==='.github/workflows/'+path && run.event==='workflow_dispatch' && run.head_branch==='main' &&
    run.head_sha===workflowSha && run.status==='completed' && run.conclusion==='success' &&
    run.repository?.full_name===web && run.head_repository?.full_name===web &&
    run.repository.id===1437417858 && run.head_repository.id===1437417858 &&
    run.actor?.login==='hakaru4i-afk' && run.triggering_actor?.login==='hakaru4i-afk' &&
    run.actor.id===349383214 && run.triggering_actor.id===349383214,'NATIVE_RUN');
  requireFreshTime(run.run_started_at,now-maxAge,now);
  requireFreshTime(run.updated_at,Date.parse(run.run_started_at),now);
  const jobs=await read(base+'/attempts/1/jobs?per_page=100');
  check(Array.isArray(jobs.jobs) && jobs.total_count===jobs.jobs.length &&
    jobs.jobs.every(job=>job.run_id===run.id && job.head_sha===workflowSha && job.run_attempt===1 &&
      job.status==='completed' && ['success','skipped'].includes(job.conclusion)), 'JOB_INVENTORY');
  verifyInterfaceJobs(run,jobs,false);
  const confirm=async()=>{
    const current=await read(base);
    check(current.id===run.id && current.head_sha===workflowSha && current.run_attempt===1 &&
      current.status==='completed' && current.conclusion==='success' && current.updated_at===run.updated_at,'RUN_CHANGED');
  };
  return {base,run,jobs,confirm};
}

function verifiedBackupSafety({run,jobs},scope) {
  const matches=jobs.jobs.filter(job=>job.name==='backup-safety');
  check(matches.length===1 && matches[0].conclusion==='success' && validId(matches[0].id) &&
    ['regression','schema-transition'].every(name=>jobs.jobs.filter(job=>job.name===name &&
      job.conclusion==='skipped').length===1), 'BACKUP_SAFETY_JOB');
  const job=matches[0];
  const required=['Run the backup regression suite against the exact deployed backup control',
    'Require and execute reviewed Storage write backup admission tests',
    'Bind the tested controller after backup and recovery checks'];
  check(required.every(name=>job.steps?.filter(step=>step.name===name && step.status==='completed' &&
    step.conclusion==='success').length===1),'BACKUP_SAFETY_STEPS');
  return {runId:String(run.id), attempt:'1', workflowSha:run.head_sha, jobId:String(job.id),
    observedAt:run.updated_at, backupControlSha:scope.backupControlSha};
}

async function readVerifiedReceipt(artifact,token) {
  const archive=await downloadOwner467VerifiedArchive(artifact,token,fetch);
  return Buffer.from(JSON.stringify(decodeOwner467Archive(archive,member)));
}

export async function fetchOrdinaryEvidence(lock,env,options={}) {
  const workflowSha=env.GITHUB_SHA;
  check(env.ORDINARY_UI_MODE==='INTERFACE ONLY' && env.GITHUB_REF==='refs/heads/main' &&
    env.GITHUB_ACTIONS==='true' && env.GITHUB_REPOSITORY_ID==='1437417858' && validId(env.GITHUB_RUN_ID) &&
    env.GITHUB_REF_PROTECTED==='true' && env.GITHUB_EVENT_NAME==='workflow_dispatch' &&
    env.GITHUB_REPOSITORY===web && env.GITHUB_ACTOR==='hakaru4i-afk' && env.GITHUB_ACTOR_ID==='349383214' &&
    env.GITHUB_TRIGGERING_ACTOR===env.GITHUB_ACTOR && env.GITHUB_RUN_ATTEMPT==='1' &&
    env.GITHUB_WORKFLOW_REF===web+'/.github/workflows/owner-portal-release.yml@refs/heads/main' &&
    env.APPROVED_WORKFLOW_SHA===workflowSha && sha40.test(workflowSha) &&
    !env.EVIDENCE_RUN_IDS && !env.FRONTEND_RUN_ID && !env.BACKEND_RUN_ID && !env.E2E_RUN_ID, 'RELEASE_CONTEXT');
  const event=JSON.parse(readFileSync(env.GITHUB_EVENT_PATH,'utf8'));
  check(event.inputs?.ordinary_ui_mode==='INTERFACE ONLY' && event.inputs.workflow_sha===workflowSha &&
    ['true',true].includes(event.inputs.publish),'RELEASE_INPUTS');
  return readOrdinaryReceipts(lock,env,options);
}

export async function ordinaryReadiness(lock,env,options={}) {
  check(env.GITHUB_ACTIONS==='true' && env.GITHUB_REPOSITORY===web && env.GITHUB_REPOSITORY_ID==='1437417858' &&
    env.GITHUB_WORKFLOW_REF===web+'/.github/workflows/locked-release-readiness.yml@refs/heads/main' &&
    env.GITHUB_REF==='refs/heads/main' && env.GITHUB_REF_PROTECTED==='true' && sha40.test(env.GITHUB_SHA) &&
    ['workflow_dispatch','workflow_run'].includes(env.GITHUB_EVENT_NAME),'READINESS_CONTEXT');
  const receipts=await readOrdinaryReceipts(lock,env,options);
  return {receipts,productionAuthorized:false};
}

async function readOrdinaryReceipts(lock,env,{read=path=>ghJson(path,env.WEB_TOKEN),
  download=(_run,artifact)=>readVerifiedReceipt(artifact,env.WEB_TOKEN),now=Date.now()}={}) {
  const workflowSha=env.GITHUB_SHA;
  const plan=frontendPlan(lock);
  assertUnchangedSh92Review(lock,plan);
  const source=await latestRun(stagePath,workflowSha,read,now);
  const {run,jobs}=source;
  const inventory=await read(source.base+'/artifacts?per_page=100');
  check(inventory.total_count===inventory.artifacts?.length,'ARTIFACT_INVENTORY');
  const matches=inventory.artifacts.filter(item=>item.name===stagingArtifact(1));
  check(matches.length===1,'STAGING_ARTIFACT');
  const artifact=matches[0];
  verifyStagingRun(run,jobs,artifact,now);
  check(artifact.workflow_run?.id===run.id && artifact.workflow_run.head_sha===workflowSha &&
    artifact.workflow_run.head_branch==='main' && artifact.workflow_run.repository_id===1437417858 &&
    artifact.workflow_run.head_repository_id===1437417858 && /^sha256:[a-f0-9]{64}$/.test(artifact.digest) &&
    Number.isSafeInteger(artifact.size_in_bytes) && artifact.size_in_bytes>0 && artifact.size_in_bytes<=65536,'ARTIFACT_BINDING');
  const bytes=await download(run,artifact);
  check(Buffer.isBuffer(bytes) && bytes.length>0 && bytes.length<=16384,'RECEIPT_SIZE');
  const proof=JSON.parse(bytes);
  const verified=verifyOrdinaryAttestation({lock,plan,workflowSha,run,proof,now});
  const backup=await latestRun(backupPath,workflowSha,read,now);
  const backupSafety=verifiedBackupSafety(backup,verified.scope);
  await Promise.all([source.confirm(),backup.confirm()]);
  const staging={runId:String(run.id),attempt:'1',workflowSha,artifactId:String(artifact.id),
    artifactSha256:artifact.digest.slice(7),receiptSha256:hash(proof),observedAt:proof.generatedAt};
  return verifyOrdinaryEvidence({kind:type,...lock,staging,backupSafety,...verified},lock,workflowSha,now);
}
