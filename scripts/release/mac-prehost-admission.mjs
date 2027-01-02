import {execFileSync} from 'node:child_process';
import {appendFileSync, readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {digest, qaProject, qaRun, sha40, sha64, validateLock, web} from './locked-release.mjs';
import {assertCandidateSourceScope,assertUnchangedSh92Backend} from './locked-candidate-source-scope.mjs';
import {readFiles, stagingFiles} from './locked-pages-assets.mjs';
import {readOwner467CustodyStagingLock,readOwnerSingleIntakeLock, readQaStagingLock} from './locked-qa-owner-staging-lock.mjs';
import {owner472AdmissionInputs, parseOwner472Budget, issueOwner472MacEvidence} from './mac-owner472-admission.mjs';
import {decodeOwner467Archive, downloadOwner467VerifiedArchive, readOwner467AuthenticatedJson} from './owner-467-external-authorizer.mjs';
import {resolveOrdinaryUi,attestOrdinaryUi,ordinaryPhase} from './mac-ordinary-ui-admission.mjs';
import {checkScope,verifyInterfaceJobs} from './ordinary-ui-evidence.mjs';
import {readGuardedStorageRollbackReview} from './locked-qa-protected-storage-rollback.mjs';
import {
  bindOwnerSingleStageEvidence, ownerSingleStagingInputs, readOwnerSingleStagingReceipt, reviewedOwnerSingleStagingIssuer,
  verifyActiveGuardedStageBaseline, verifyClosedOwnerSingleStageMarker, verifyUniqueOwnerSingleStageConsumer,
} from './mac-owner-single-staging.mjs';

const owner = 'hakaru4i-afk', ownerId = 349383214, repositoryId = 1437417858;
const backendRepo = 'hakaru4i-afk/freight-quotes';
const main = 'refs/heads/main';
const approvalPath = 'release/reviewed-mac-prehost-admission.v1.json';
const archiveMember = 'mac-prehost-evidence.json';
const quotaMaxAgeMs = 15 * 60 * 1000;
const dependentFiles = [
  '.github/workflows/mac-prehost-admission.yml',
  'scripts/release/mac-prehost-admission.mjs',
  'scripts/release/locked-candidate-source-scope.mjs',
  'scripts/release/locked-pages-assets.mjs',
  'scripts/release/locked-qa-package.mjs',
];
const workflows = Object.freeze({
  staging: 'locked-qa-staging.yml',
  'isolated-e2e': 'isolated-qa-oidc-browser.yml',
  'quick-pr': 'pr-quick-checks.yml',
  release: 'owner-portal-release.yml',
  'backend-regression': 'locked-backend-regression.yml',
  'release-stabilization': 'release-stabilization.yml',
  'carrier-acceptance-singleton': 'carrier-acceptance-singleton.yml',
  'issue47-i18n': 'issue47-i18n.yml',
  'owner-acceptance-regression': 'owner-acceptance-regression.yml',
  'portal-contrast-accessibility': 'portal-contrast-accessibility.yml',
  'staging-alignment': 'staging-alignment.yml',
  'locked-release-readiness': 'locked-release-readiness.yml',
  'owner-release-preflight': 'owner-release-preflight.yml',
});
const downstream = {
  'locked-release-readiness': ['locked-backend-regression.yml','release-stabilization.yml','isolated-qa-oidc-browser.yml'],
  'staging-alignment': ['reconcile-staging-provenance.yml'],
};
const channels = [
  'auth', 'background', 'edge_functions', 'external_effects', 'management_sql',
  'pg_cron', 'pg_net', 'postgres_direct', 'postgres_pooler', 'postgrest', 'storage_http_rest',
  'storage_http_signed_tus', 'storage_http_tus', 'storage_s3',
];
const qaMeters = ['supabase-edge-invocations','supabase-egress','supabase-log-ingestion','supabase-storage'];
const checkoutOptions = {encoding:'utf8', stdio:['ignore','pipe','pipe'], timeout:30000, maxBuffer:16*1024*1024};
const check = (condition, code) => { if (!condition) throw Error('MAC_PREHOST_' + code); };
const positive = value => Number.isSafeInteger(value) && value > 0;
const natural = value => Number.isSafeInteger(value) && value >= 0;
const own = (value, key) => Boolean(value && Object.hasOwn(value,key));
const realOwner = value => value?.login === owner && value.id === ownerId;
const sameSource = (first, second) => first && Object.keys(first).length===Object.keys(second).length &&
  Object.entries(second).every(([key,value])=>first[key]===value);
const enabled = value => value === true || value === 'true';
const interfaceWorkflows = Object.freeze({staging:430050506,release:426860313,'backend-regression':429580577});
const interfaceReceipt = 'ordinary-ui-native-admission.json';

export function matchesIssuerMac(job, runner) {
  return positive(runner?.id) && typeof runner.name==='string' && runner.name.length>0 &&
    job?.runner_id===runner.id && job.runner_name===runner.name && Array.isArray(job.labels) &&
    ['self-hosted','macOS','ARM64','freight-mac-qa'].every(label=>job.labels.includes(label));
}

function git(directory, ...args) {
  return execFileSync('git',['--no-replace-objects','-C',directory,...args],checkoutOptions).trim();
}

export function admissionInvocation(surface, env, event) {
  const sourceCallers = ['pr-quick-checks.yml','actions-runtime-policy.yml','controlled-sh59-publish.yml',
    'locked-qa-staging.yml','owner-portal-release.yml',
    'issue47-staging-check.yml','owner-three-registers-stage1.yml','qa-publication-security.yml'];
  const workflow = surface === 'quick-pr' ? sourceCallers.map(name => '.github/workflows/'+name)
    .find(path => env.GITHUB_WORKFLOW_REF?.startsWith(web+'/'+path+'@')) :
    own(workflows,surface) ? '.github/workflows/' + workflows[surface] : '';
  check(workflow && env.GITHUB_ACTIONS === 'true' && env.GITHUB_REPOSITORY === web &&
    env.GITHUB_REPOSITORY_ID === String(repositoryId) && env.GITHUB_WORKFLOW_REF?.startsWith(web+'/'+workflow+'@') &&
    env.GITHUB_ACTOR === owner && env.GITHUB_ACTOR_ID === String(ownerId) && env.GITHUB_TRIGGERING_ACTOR === owner &&
    positive(Number(env.GITHUB_RUN_ATTEMPT)) && positive(Number(env.GITHUB_RUN_ID)) && sha40.test(env.GITHUB_SHA ?? ''), 'UNTRUSTED_RUN');
  const kind=env.GITHUB_EVENT_NAME, pr=event.pull_request, inputs=event.inputs ?? {};
  if(kind==='pull_request') {
    check(/^refs\/pull\/[1-9][0-9]*\/merge$/.test(env.GITHUB_REF ?? '') && pr?.base?.ref==='main' &&
      realOwner(pr.user) && pr.head?.repo?.id===repositoryId && pr.base?.repo?.id===repositoryId &&
      sha40.test(pr.head.sha) && sha40.test(pr.base.sha), 'UNTRUSTED_PR');
  } else {
    check(['workflow_dispatch','workflow_run','push','schedule'].includes(kind) && env.GITHUB_REF===main &&
      env.GITHUB_REF_PROTECTED==='true','UNPROTECTED_REF');
  }
  const parent=event.workflow_run;
  if(kind==='workflow_run') {
    check(downstream[surface]?.some(path=>parent?.path==='.github/workflows/'+path) && positive(parent?.id) &&
      parent.head_repository?.id===repositoryId && parent.head_branch==='main' && parent.event==='workflow_dispatch' &&
      realOwner(parent.actor) && sha40.test(parent.head_sha??''),'UNTRUSTED_PARENT');
  }
  const ownerSingleStaging=ownerSingleStagingInputs(surface,kind,env,inputs);
  let owner472;
  if(surface==='isolated-e2e') {
    if (enabled(inputs.owner_472_native_dispatch)) {
      check(kind==='workflow_dispatch' && env.GITHUB_RUN_ATTEMPT==='1', 'OWNER_472_CONTEXT');
      owner472=owner472AdmissionInputs(inputs);
    } else {
      check(!inputs.owner_472_budget_evidence && inputs.diagnostic_mode!=='owner_472_native_ack_courier' &&
        !(inputs.diagnostic_mode==='owner_task_intake' && inputs.owner_task_confirmation==='ONE NEW OWNER TASK'), 'OWNER_SINGLE_JOB_CONTRACT');
    }
  }
  const mode=kind==='pull_request' ? 'source-review' : inputs.confirmation || inputs.diagnostic_mode || kind;
  // These modes build or restore source material outside the release lock.
  check(surface!=='staging' || !['PREPARE SELECTION','RECOVER STAGING','PREPARE ISOLATED 2.5'].includes(mode),
    'MODE_EVIDENCE_CONTRACT');
  const live=kind!=='pull_request' && ['staging','isolated-e2e','release','staging-alignment',
    'carrier-acceptance-singleton','portal-contrast-accessibility','owner-acceptance-regression'].includes(surface);
  const writes=(surface==='staging' && ['STAGING ONLY','RECOVER STAGING','RECONCILE QA CHECKPOINT','PREPARE ISOLATED 2.5'].includes(mode)) ||
    (surface==='release' && enabled(inputs.publish));
  check(live===false || env.GITHUB_RUN_ATTEMPT==='1','LIVE_RERUN');
  const checkout=kind==='pull_request'?pr.base.sha:env.GITHUB_SHA;
  const head=kind==='pull_request'?pr.head.sha:env.GITHUB_SHA;
  return {surface,workflow,kind,mode,live,writes,runId:Number(env.GITHUB_RUN_ID),attempt:Number(env.GITHUB_RUN_ATTEMPT),
    ...(owner472?{owner472}:{}),
    ...(ownerSingleStaging?{ownerSingleStaging}:{}),
    checkout,head,executionSha:env.GITHUB_SHA,
    invocationSha256:digest(JSON.stringify([kind,env.GITHUB_REF,head,checkout,env.GITHUB_SHA,mode,parent?.id??null,
      Object.entries(inputs).sort(([a],[b])=>a.localeCompare(b))]))};
}

async function admitOwnerSingleStaging({phase,env,control,frontend,backend,invocation,approval}) {
  const policy=reviewedOwnerSingleStagingIssuer(approval?.surfaces?.['staging-owner-single']);
  const scopedEnv={...env,FREIGHT_OWNER_SINGLE_TASK_STAGING_LOCK:'true',
    FREIGHT_OWNER_TASK_STAGING_LOCK:'true',FREIGHT_ISOLATED_CANDIDATE_LOCK:'false',
    FREIGHT_OWNER_467_CUSTODY_STAGING_LOCK:String(invocation.ownerSingleStaging.custody===true)};
  const lock=readOwner467CustodyStagingLock(scopedEnv,control) || readOwnerSingleIntakeLock(scopedEnv,control);
  if (phase==='resolve') {
    appendFileSync(env.GITHUB_OUTPUT,`frontend=${lock.frontendSha}\nbackend=${lock.backendSha}\nownerSingleStaging=true\n`);
    return;
  }
  check(phase==='verify' && env.RUNNER_TEMP && env.GITHUB_TOKEN && invocation.live && invocation.writes, 'STAGING_CONTEXT');
  const rollbackReview=readGuardedStorageRollbackReview(control);
  check(git(backend,'rev-parse','refs/remotes/origin/main')===policy.workflowSha &&
    git(backend,'rev-parse',policy.workflowSha+':'+policy.workflowPath)===policy.workflowBlob,'STAGING_ISSUER_SOURCE');
  const actual=gitInventory({control,frontend,backend},lock,invocation,{});
  const binding=invocation.ownerSingleStaging;
  const {run,receipt}=await readOwnerSingleStagingReceipt({policy,binding,token:env.STAGE_EVIDENCE_TOKEN});
  const evidence=bindOwnerSingleStageEvidence({receipt,issuer:run,invocation,rollbackReview});
  verifyAdmissionEvidence(evidence,actual,invocation,Date.now(),run);
  await verifyUniqueOwnerSingleStageConsumer(invocation,binding,run,env.GITHUB_TOKEN);
  await Promise.all([
    verifyActiveGuardedStageBaseline(rollbackReview,env.SUPABASE_ACCESS_TOKEN),
    verifyClosedOwnerSingleStageMarker(evidence.writeWindow,env.STAGE_CATALOG_TOKEN,env.SUPABASE_ACCESS_TOKEN),
  ]);
  verifyAdmissionEvidence(evidence,actual,invocation,Date.now(),run);
  const bytes=Buffer.from(JSON.stringify({...evidence,source:actual,issuerRunId:run.id,
    issuerArtifactId:binding.artifactId,issuerArchiveSha256:binding.archiveSha256})+'\n');
  check(bytes.length<=16384,'STAGING_EVIDENCE_SIZE');
  writeFileSync(join(env.RUNNER_TEMP,archiveMember),bytes,{flag:'wx',mode:0o600});
  appendFileSync(env.GITHUB_OUTPUT,`admission-digest=${digest(bytes)}\n`);
}

function verifySelectedLock(control, lock, invocation, env, inputs) {
  if(invocation.kind==='pull_request') return;
  const {surface,mode}=invocation;
  if(surface==='owner-release-preflight') {
    check(inputs?.frontend_sha===lock.frontendSha && inputs?.backend_sha===lock.backendSha &&
      invocation.executionSha===lock.frontendSha,'LOCK_CHANGED');
    return;
  }
  const stageLock=surface==='staging'&&['STAGING ONLY','RECOVER STAGING'].includes(mode);
  const stageHandoff=surface==='staging'&&mode==='PREPARE STAGING TASK HANDOFF';
  const single=stageLock&&enabled(inputs.owner_single_task_staging);
  const ownerTask=single||((stageLock||stageHandoff)&&enabled(inputs.owner_task_staging))||
    (surface==='isolated-e2e'&&mode==='owner_task_intake');
  const isolated=(stageLock&&enabled(inputs.isolated_candidate))||
    (surface==='isolated-e2e'&&mode.startsWith('owner_candidate'))||
    (['backend-regression','release-stabilization'].includes(surface)&&enabled(inputs.isolated_candidate));
  const selected=readQaStagingLock({...env,
    FREIGHT_OWNER_SINGLE_TASK_STAGING_LOCK:String(single), FREIGHT_OWNER_TASK_STAGING_LOCK:String(ownerTask),
    FREIGHT_ISOLATED_CANDIDATE_LOCK:String(isolated)},control);
  check(selected.frontendSha===lock.frontendSha && selected.backendSha===lock.backendSha,'LOCK_CHANGED');
}

function gitInventory(sources, lock, invocation, policy, ordinaryPlan=null) {
  const {control, frontend, backend}=sources;
  check(git(control,'rev-parse','HEAD')===invocation.checkout,'CONTROL_CHECKOUT');
  git(control,'merge-base','--is-ancestor',lock.frontendSha,'refs/remotes/origin/main');
  check(git(frontend,'rev-parse','HEAD')===lock.frontendSha &&
    !git(frontend,'status','--porcelain','--untracked-files=all'),'FRONTEND_CHECKOUT');
  git(backend,'merge-base','--is-ancestor',lock.backendSha,'refs/remotes/origin/main');
  check(git(backend,'rev-parse','HEAD')===lock.backendSha &&
    !git(backend,'status','--porcelain','--untracked-files=all'),'BACKEND_CHECKOUT');
  const scope={excludeSla2027:!sameSource(policy.approvedSlaPair,lock)};
  // Ordinary UI verifies this exact tree against the protected review and
  // both live copies inside attestOrdinaryUi before emitting any receipt.
  const feTree=ordinaryPlan?git(frontend,'rev-parse','HEAD^{tree}'):assertCandidateSourceScope(frontend,lock.frontendSha,'frontend',scope);
  const beTree=ordinaryPlan&&lock.frontendSha==='e30df3503b8ec6d5c80009e3351059d057d12ca9'
    ?assertUnchangedSh92Backend(backend,lock,ordinaryPlan):assertCandidateSourceScope(backend,lock.backendSha,'backend',scope);
  if(invocation.kind==='pull_request') {
    const parents=git(control,'show','-s','--format=%P',invocation.executionSha);
    check(parents===invocation.checkout+' '+invocation.head,'PR_MERGE_PARENTAGE');
  }
  const executionTree=assertCandidateSourceScope(control,invocation.executionSha,'frontend',scope);
  const served=invocation.surface==='release'?readFiles(frontend):stagingFiles(frontend);
  const backendInputs=git(backend,'ls-tree','-r','-z',lock.backendSha,'--','src/transport-application');
  check(backendInputs.length>0 && [...backendInputs.split('\0').filter(Boolean)].every(entry=>/^100(?:644|755) blob /.test(entry)), 'BACKEND_INPUT_TREE');
  const executableInputs={frontendSha:lock.frontendSha,frontendTree:feTree,backendSha:lock.backendSha,backendTree:beTree,executionTree,
    frontendFilesSha256:digest(JSON.stringify([...served].sort(([a],[b])=>a.localeCompare(b)).map(([name,bytes])=>[name,digest(bytes)]))),
    backendInputsSha256:digest(backendInputs)};
  const workflowTree=invocation.executionSha;
  const workflowSha256=digest(JSON.stringify([...dependentFiles,invocation.workflow].map(path=>
    [path,git(control,'rev-parse',workflowTree+':'+path)])));
  return {...executableInputs,workflowSha256};
}

// The private Staging issuer checks out these three reviewed sources independently.
export function ownerSingleStagingSource(sources, lock, executionSha) {
  check(sha40.test(executionSha ?? '') && git(sources.control,'rev-parse','refs/remotes/origin/main')===executionSha,
    'STAGING_ISSUER_CONTROL_SOURCE');
  return gitInventory(sources, lock, {
    surface:'staging', workflow:'.github/workflows/locked-qa-staging.yml',
    checkout:executionSha, executionSha, kind:'workflow_dispatch',
  }, {});
}

export function verifyAdmissionEvidence(evidence, expected, invocation, now, run) {
  check(evidence?.schemaVersion===1 && evidence.surface===invocation.surface &&
    evidence.invocationSha256===invocation.invocationSha256 && sameSource(evidence.source,expected),'EVIDENCE_SOURCE');
  const observed=Date.parse(evidence.observedAt), expires=Date.parse(evidence.expiresAt), started=Date.parse(run.run_started_at);
  check(observed>=started && observed<=Date.parse(run.updated_at) && observed<=now &&
    expires>now && expires-observed<=24*60*60*1000,'EVIDENCE_EXPIRED');
  check(!invocation.writes || evidence.consumerRunId===invocation.runId,'WRITE_WINDOW_RUN');
  for(const name of ['baseline','graph','entryPoints','archivalScope','localChecks']) {
    check(sha64.test(evidence.observations?.[name]??''),'EVIDENCE_INCOMPLETE');
  }
  if(invocation.live) {
    for(const name of ['providerIdentity','compatibility','access']) {
      check(sha64.test(evidence.observations?.[name]??''),'LIVE_EVIDENCE_INCOMPLETE');
    }
  }
  const meters=['github-hosted-minutes','github-artifact-bytes',...(invocation.live?qaMeters:[])];
  check(evidence.quota?.spendCapMicros===0 && Array.isArray(evidence.quota.meters),'BUDGET');
  const budget=new Map(evidence.quota.meters.map(row=>[row?.name,row]));
  check(budget.size===meters.length && budget.size===evidence.quota.meters.length,'BUDGET_SCOPE');
  for(const name of meters) {
    const meter=budget.get(name);
    check(meter && sha64.test(meter.observationSha256??'') && natural(meter.includedRemaining) &&
      natural(meter.plannedUpperBound) && (name!=='github-hosted-minutes'||positive(meter.plannedUpperBound)) &&
      meter.plannedUpperBound<=meter.includedRemaining &&
      Date.parse(meter.periodEndsAt)>now && Date.parse(meter.observedAt)<=observed && Date.parse(meter.observedAt)>=started,
    'BUDGET_UNVERIFIED');
    check(now-Date.parse(meter.observedAt)<quotaMaxAgeMs,'BUDGET_STALE');
  }
  if(invocation.writes) {
    const window=evidence.writeWindow;
    check(invocation.surface!=='staging' || (window?.project===qaProject&&window.qaRun===qaRun),'STAGING_WRITE_SCOPE');
    check(sha64.test(window?.cutoffEvidenceSha256??'') && sha64.test(window.rollbackPackageSha256??'') &&
      sha64.test(window.rollbackRestoreEvidenceSha256??'') && Array.isArray(window.writers),'WRITE_WINDOW_UNVERIFIED');
    const writers=new Map(window.writers.map(writer=>[writer?.channel,writer]));
    check(writers.size===channels.length && writers.size===window.writers.length,'WRITER_SCOPE');
    for(const name of channels) {
      const state=writers.get(name);
      check(state?.closed===true && state.drained===true && state.pending===0 && state.unknown===0 &&
        sha64.test(state.evidenceSha256??''),'WRITER_UNVERIFIED');
    }
  }
}

export function issuerRunName(invocation) {
  const consumer=invocation.writes ? ' / '+invocation.runId : '';
  return 'Mac admission evidence / '+invocation.surface+' / '+invocation.invocationSha256+consumer;
}

async function loadNativeEvidence(policy, invocation, token, control, selectedRun) {
  check(positive(policy?.workflowId) && sha40.test(policy.workflowBlob??'') &&
    typeof policy.jobName==='string' && policy.jobName.length>0 &&
    /^\.github\/workflows\/[a-z0-9_-]+\.yml$/.test(policy.workflowPath??'') &&
    Array.isArray(policy.sourceFiles) && policy.sourceFiles.length>0 &&
    policy.sourceFiles.every(file=>/^[a-zA-Z0-9_][a-zA-Z0-9_./-]*$/.test(file?.path??'') &&
      !file.path.split('/').includes('..') && sha40.test(file.blob??'')), 'ISSUER_POLICY');
  const base='https://api.github.com/repos/'+web;
  const read=path=>readOwner467AuthenticatedJson(base+path,token,fetch);
  let runId=selectedRun;
  if(!runId) {
    const filter='?branch=main&event=workflow_dispatch&status=success&per_page=20';
    const {workflow_runs:runs}=await read('/actions/workflows/'+policy.workflowId+'/runs'+filter);
    check(Array.isArray(runs) && runs.length<=20,'ISSUER_INVENTORY');
    runId=runs.find(run=>run?.display_title===issuerRunName(invocation))?.id;
  }
  check(positive(runId) && runId!==invocation.runId,'EVIDENCE_NOT_ISSUED');
  const runPath='/actions/runs/'+runId;
  const run=await read(runPath);
  check(run.id===runId && run.workflow_id===policy.workflowId && run.path===policy.workflowPath &&
    sha40.test(run.head_sha??'') && run.head_branch==='main' && run.event==='workflow_dispatch' &&
    run.display_title===issuerRunName(invocation) &&
    run.run_attempt===1 && run.conclusion==='success' && run.repository?.id===repositoryId &&
    run.head_repository?.id===repositoryId && realOwner(run.actor) && realOwner(run.triggering_actor),'ISSUER_RUN');
  git(control,'merge-base','--is-ancestor',run.head_sha,'refs/remotes/origin/main');
  for(const entry of [{path:policy.workflowPath,blob:policy.workflowBlob},...policy.sourceFiles]) {
    check(git(control,'rev-parse',run.head_sha+':'+entry.path)===entry.blob,'ISSUER_SOURCE');
  }
  const [{jobs,total_count:jobCount},{artifacts,total_count:artifactCount}]=await Promise.all([
    read(runPath+'/attempts/1/jobs?per_page=2'),read(runPath+'/artifacts?per_page=2'),
  ]);
  check(Array.isArray(jobs) && jobs.length===1 && jobCount===1 &&
    Array.isArray(artifacts) && artifacts.length===1 && artifactCount===1,'ISSUER_INVENTORY');
  const [job]=jobs,[artifact]=artifacts;
  check(positive(job.id) && job.run_id===run.id && job.run_attempt===1 && job.head_sha===run.head_sha &&
    job.name===policy.jobName && job.conclusion==='success' && matchesIssuerMac(job,policy.runner),'ISSUER_MAC_JOB');
  check(positive(artifact.id) && artifact.name==='mac-prehost-evidence' && artifact.expired===false &&
    artifact.workflow_run?.id===run.id && artifact.workflow_run.head_sha===run.head_sha &&
    artifact.workflow_run.head_repository_id===repositoryId && /^sha256:[a-f0-9]{64}$/.test(artifact.digest??'') &&
    artifact.workflow_run.repository_id===repositoryId && Date.parse(artifact.expires_at)>Date.now() &&
    Date.parse(artifact.created_at)>=Date.parse(run.run_started_at) && Date.parse(artifact.created_at)<=Date.parse(run.updated_at) &&
    positive(artifact.size_in_bytes) && artifact.size_in_bytes<=65536,'ISSUER_ARTIFACT');
  const bytes=await downloadOwner467VerifiedArchive(artifact,token,fetch);
  const archiveSha256=digest(bytes);
  check('sha256:'+archiveSha256===artifact.digest,'EVIDENCE_DIGEST');
  return {run,archiveSha256,evidence:decodeOwner467Archive(bytes,archiveMember)};
}

// The no-upload path is limited to regular public UI assets. Changes to
// workflow, executable test, release or credential inputs require review.
function verifyOrdinarySource(control,invocation,controller) {
  const {checkout,executionSha,workflow}=invocation;
  const raw=git(control,'diff','--raw','--no-renames','--no-abbrev','-z',checkout,executionSha);
  const entries=raw.split('\0');
  check(entries.pop()===''&&entries.length>0&&entries.length%2===0,'SOURCE_ONLY_SCOPE');
  for(let i=0;i<entries.length;i+=2){
    const path=entries[i+1];
    check(/^:(?:000000|100644) 100644 [a-f0-9]{40} [a-f0-9]{40} [AM]$/.test(entries[i])&&
      /^(?:test\/)?(?:index\.html|[a-zA-Z0-9_-]+\.(?:css|png|jpe?g|webp)|lw-premium-landing-20261108\.js)$/.test(path),
      'SOURCE_ONLY_SCOPE');
  }
  const path='.github/workflows/mac-prehost-admission.yml';
  const pin=web+'/'+path+'@'+controller;
  const caller=git(control,'show',checkout+':'+workflow);
  const lock=JSON.parse(git(control,'show',checkout+':.github/actions-runtime-lock.json'));
  const bytes=execFileSync('git',['--no-replace-objects','-C',control,'show',controller+':'+path],
    {stdio:['ignore','pipe','pipe'],timeout:30000,maxBuffer:1024*1024});
  check(caller.split('\n').filter(line=>line==='    uses: '+pin).length===1&&
    lock[pin]?.path===path&&lock[pin].sha256===digest(bytes),'SOURCE_ONLY_BINDING');
}

// The existing Mac is the issuer for read-only checks. GitHub supplies its
// identity, attempt and exact workflow revision. No PR code or secret is used.
export async function verifyNativeSource({control, invocation, policy, event, token, fetcher=fetch, direct=false, verifyDigest}) {
  const sourceOnly = ['quick-pr','locked-release-readiness'].includes(invocation.surface);
  check(invocation.attempt === 1 && (sourceOnly ? !invocation.writes && !invocation.live :
    ['staging','release','release-stabilization','backend-regression','isolated-e2e'].includes(invocation.surface) &&
    invocation.kind === 'workflow_dispatch'), 'NATIVE_SCOPE');
  const read = path => readOwner467AuthenticatedJson('https://api.github.com/repos/'+web+path,token,fetcher);
  const runPath = '/actions/runs/'+invocation.runId;
  const [branch,run,inventory,repo] = await Promise.all([read('/branches/main'),read(runPath),read(runPath+'/attempts/1/jobs?per_page=100'),read('')]);
  check(repo.id===repositoryId && repo.private===false && repo.visibility==='public', 'NATIVE_REPOSITORY');
  const refs = run.referenced_workflows?.filter(ref => ref.path === web+'/.github/workflows/mac-prehost-admission.yml@'+ref.sha);
  const interfaceOnly=direct||verifyDigest!==undefined;
  const headMatches = run.head_sha === invocation.executionSha ||
    (invocation.kind === 'pull_request' && run.head_sha === invocation.head);
  check(branch.protected && branch.commit?.sha === invocation.checkout && run.id === invocation.runId &&
    run.path === invocation.workflow && headMatches && run.event === invocation.kind &&
    run.run_attempt === 1 && run.repository?.id === repositoryId && run.head_repository?.id === repositoryId &&
    realOwner(run.actor) && realOwner(run.triggering_actor) && (refs?.length === 1 || (direct && !run.referenced_workflows?.length)),
    'NATIVE_RUN');
  let controlSha = refs?.[0]?.sha;
  if(interfaceOnly) {
    check(run.workflow_id===interfaceWorkflows[invocation.surface] && run.head_branch==='main' &&
      run.repository.full_name===web && run.head_repository.full_name===web &&
      event.inputs?.ordinary_ui_mode==='INTERFACE ONLY' && invocation.kind==='workflow_dispatch' &&
      invocation.attempt===1,'INTERFACE_RUN');
    // The caller executes before GitHub necessarily reports the reusable job.
    // Its immutable pin is already present in the protected workflow and lock.
    const caller=git(control,'show',invocation.checkout+':'+invocation.workflow);
    const pins=[...caller.matchAll(/^    uses: hakaru4i-afk\/freight-quotes-web\/\.github\/workflows\/mac-prehost-admission\.yml@([a-f0-9]{40})$/gm)];
    check(pins.length===1 && (!controlSha || controlSha===pins[0][1]),'INTERFACE_CONTROLLER');
    controlSha=pins[0][1];
    git(control,'merge-base','--is-ancestor',controlSha,invocation.checkout);
    const pin=web+'/.github/workflows/mac-prehost-admission.yml@'+controlSha;
    const runtime=JSON.parse(git(control,'show',invocation.checkout+':.github/actions-runtime-lock.json'));
    const bytes=execFileSync('git',['--no-replace-objects','-C',control,'show',controlSha+':.github/workflows/mac-prehost-admission.yml'],{maxBuffer:1024*1024});
    check(runtime[pin]?.sha256===digest(bytes) && runtime[pin]?.path==='.github/workflows/mac-prehost-admission.yml',
      'INTERFACE_RUNTIME_LOCK');
  }
  check(sha40.test(controlSha) && git(control,'rev-parse',controlSha+':.github/workflows/mac-prehost-admission.yml') === policy.workflowBlob &&
    git(control,'rev-parse',controlSha+':scripts/release/mac-prehost-admission.mjs') === policy.sourceBlob,
    'NATIVE_CONTROLLER');
  const jobs = inventory.jobs?.filter(job => interfaceOnly ?
    job.name===(direct?policy.jobName:'mac-prehost-admission / '+policy.jobName) :
    job.name === policy.jobName || job.name.endsWith(' / '+policy.jobName));
  check(inventory.total_count === inventory.jobs?.length && jobs?.length === 1 &&
    jobs[0].run_id === invocation.runId && jobs[0].run_attempt === 1 && jobs[0].status === 'in_progress' && matchesIssuerMac(jobs[0],policy.runner),
    'NATIVE_MAC_JOB');
  if (invocation.kind === 'pull_request') {
    const number = event.pull_request.number;
    check(positive(number) && !event.pull_request.draft, 'NATIVE_PR');
    const pr = await read('/pulls/'+number);
    check(pr.number===number && pr.state === 'open' && pr.draft===false && realOwner(pr.user) && pr.merge_commit_sha === invocation.executionSha &&
      pr.base?.repo?.id === repositoryId && pr.base?.sha === invocation.checkout && pr.base.ref === 'main' &&
      pr.head?.repo?.id === repositoryId && pr.head?.sha === invocation.head && pr.head.ref===event.pull_request.head.ref &&
      typeof pr.head.ref==='string' && pr.head.ref.length>0 &&
      git(control,'show','-s','--format=%P',invocation.executionSha) === invocation.checkout+' '+invocation.head,
      'NATIVE_PR_CHANGED');
  } else {
    check(invocation.surface !== 'quick-pr', 'NATIVE_SCOPE');
  }
  const tree = assertCandidateSourceScope(control,invocation.executionSha,'frontend');
  // Source-only workflows run on the existing Mac. The runtime audit must
  // independently reverify the earlier provider round-trip, with no upload.
  if (invocation.kind === 'pull_request') {
    if (policy.quotaIssuer) {
      const issued = await loadNativeEvidence(policy.quotaIssuer,invocation,token,control);
      const source = {executionTree:tree,frontendSha:invocation.head,baseSha:invocation.checkout};
      verifyAdmissionEvidence(issued.evidence,source,invocation,Date.now(),issued.run);
    } else {
      check(invocation.surface==='quick-pr'&&policy.type==='native-read-only'&&
        event.pull_request.number!==624&&event.pull_request.head.ref!=='draft/owner-intake-existing-broker-v2',
        'BUDGET_UNVERIFIED');
      verifyOrdinarySource(control,invocation,controlSha);
    }
  }
  // The protected source controller, not an unreviewed PR revision, must be
  // the code executing on the Mac. A changed issuer needs a fresh review.
  check(git(control,'rev-parse',invocation.checkout+':scripts/release/mac-prehost-admission.mjs')===policy.sourceBlob,
    'NATIVE_CONTROLLER_CHANGED');
  const lock = readQaStagingLock({},control);
  git(control,'merge-base','--is-ancestor',lock.frontendSha,invocation.checkout);
  if(verifyDigest!==undefined) {
    const issuer=verifyInterfaceJobs(run,inventory,true);
    const {plan}=resolveOrdinaryUi({control,lock,invocation,policy,inputs:event.inputs});
    const artifacts=await read(runPath+'/artifacts?per_page=100');
    check(artifacts.total_count===1 && artifacts.artifacts?.length===1,'INTERFACE_ARTIFACT_COUNT');
    const artifact=artifacts.artifacts[0],origin=artifact.workflow_run;
    const created=Date.parse(artifact.created_at);
    check(artifact.name==='ordinary-ui-native-admission-attempt-1' && positive(artifact.id) &&
      artifact.expired===false && Date.parse(artifact.expires_at)>Date.now() &&
      positive(artifact.size_in_bytes) && artifact.size_in_bytes<=65536 &&
      /^sha256:[a-f0-9]{64}$/.test(artifact.digest??'') && origin?.id===run.id &&
      origin.head_sha===run.head_sha && origin.head_branch==='main' &&
      origin.repository_id===repositoryId && origin.head_repository_id===repositoryId &&
      created>=Date.parse(issuer.started_at) && created<=Date.parse(issuer.completed_at),
      'INTERFACE_ARTIFACT');
    const archive=await downloadOwner467VerifiedArchive(artifact,token,fetcher);
    check('sha256:'+digest(archive)===artifact.digest,'INTERFACE_ARCHIVE');
    const receipt=decodeOwner467Archive(archive,interfaceReceipt);
    check(sha64.test(verifyDigest) && digest(JSON.stringify(receipt)+'\n')===verifyDigest &&
      receipt.scope==='ordinary-interface-only-native' && receipt.consumerRunId===run.id &&
      receipt.issuerJobId===issuer.id && receipt.controllerSha===controlSha &&
      receipt.invocationSha256===invocation.invocationSha256 && receipt.productionAuthorized===false &&
      receipt.providerMutationsAuthorized===false && receipt.dataMutationAuthorized===false &&
      receipt.stagingAnonymousDenied===true && receipt.prod?.anonymousDenied===true &&
      receipt.prod.apiDeploymentId===plan.api.apiDeploymentId &&
      receipt.qa?.project===plan.qa.project && receipt.qa.function===plan.qa.function &&
      receipt.qa.id===plan.qa.id && receipt.qa.version===plan.qa.version && receipt.qa.bundle===plan.qa.bundle &&
      receipt.baselineSha256===plan.baseline.manifestSha256 && sha64.test(receipt.stagingPairSha256) &&
      receipt.source?.frontendSha===lock.frontendSha && receipt.source.backendSha===lock.backendSha &&
      receipt.source.frontendTree===receipt.reviewedScope?.frontendTree &&
      receipt.source.backendTree===receipt.reviewedScope?.backendTree &&
      receipt.source.executionTree===tree && (!invocation.writes || receipt.pages?.ordinaryRunId===run.id),
      'INTERFACE_RECEIPT');
    checkScope(receipt.reviewedScope,lock,plan,invocation.checkout);
  }
  const [current,active] = await Promise.all([read('/branches/main'),read(runPath)]);
  if (invocation.kind === 'pull_request') {
    const currentPr = await read('/pulls/'+event.pull_request.number);
    check(currentPr.state==='open' && currentPr.draft===false && currentPr.merge_commit_sha===invocation.executionSha &&
      currentPr.head?.sha===invocation.head && currentPr.base?.sha===invocation.checkout &&
      currentPr.head.ref===event.pull_request.head.ref, 'NATIVE_PR_CHANGED');
  }
  check(current.protected && current.commit?.sha === invocation.checkout && active.head_sha === run.head_sha &&
    active.run_attempt === 1 && active.status === 'in_progress','NATIVE_RUN_CHANGED');
  if(direct)return {controllerSha:controlSha,issuerJobId:jobs[0].id};
  return digest(JSON.stringify({invocation,tree,lock,controlSha,jobId:jobs[0].id,runner:policy.runner}));
}

export async function runMacAdmission({phase,surface,profile,control,frontend,backend},env=process.env) {
  check(profile===surface && env.RUNNER_ENVIRONMENT==='self-hosted' && env.RUNNER_OS==='macOS' &&
    env.RUNNER_ARCH==='ARM64' && process.platform==='darwin' && process.arch==='arm64' &&
    process.env.HOME==='/Users/freight-qa','RUNNER');
  const event=JSON.parse(readFileSync(env.GITHUB_EVENT_PATH,'utf8'));
  const invocation=admissionInvocation(surface,env,event);
  check(git(control,'rev-parse','HEAD')===invocation.checkout,'CONTROL_CHECKOUT');
  git(control,'merge-base','--is-ancestor',invocation.checkout,'refs/remotes/origin/main');
  if (invocation.owner472) {
    check(env.QA_BROKER_WINDOW==='', 'OWNER_472_CONTEXT');
    const scopedEnv={...env,FREIGHT_OWNER_SINGLE_TASK_STAGING_LOCK:'true',FREIGHT_OWNER_TASK_STAGING_LOCK:'true',
      FREIGHT_ISOLATED_CANDIDATE_LOCK:'false',OWNER_TASK_CONFIRMATION:'ONE NEW OWNER TASK'};
    const lock=readOwnerSingleIntakeLock(scopedEnv,control);
    const budget=parseOwner472Budget(invocation.owner472.budgetEvidence,lock,invocation.owner472);
    if (phase==='resolve') {
      appendFileSync(env.GITHUB_OUTPUT,`frontend=${lock.frontendSha}\nbackend=${lock.backendSha}\nowner472=true\n`);
      return;
    }
    check(phase==='verify' && env.RUNNER_TEMP && env.GITHUB_TOKEN, 'OWNER_472_CONTEXT');
    const source=gitInventory({control,frontend,backend},lock,invocation,{});
    const receipt=await issueOwner472MacEvidence({invocation,source,lock,budget,frontend,backend,env:scopedEnv});
    const bytes=Buffer.from(JSON.stringify(receipt)+'\n');
    writeFileSync(join(env.RUNNER_TEMP,'owner-472-mac-admission.json'),bytes,{flag:'wx',mode:0o600});
    appendFileSync(env.GITHUB_OUTPUT,`admission-digest=${digest(bytes)}\n`);
    return;
  }
  let approval;
  try { approval=JSON.parse(git(control,'show',invocation.checkout+':'+approvalPath)); }
  catch { check(false,'EVIDENCE_NOT_REGISTERED'); }
  if (invocation.ownerSingleStaging) {
    check(approval?.schemaVersion===1,'EVIDENCE_NOT_REGISTERED');
    return admitOwnerSingleStaging({phase,env,control,frontend,backend,invocation,approval});
  }
  check(approval?.schemaVersion===1 && own(approval.surfaces,surface) && env.GITHUB_TOKEN,'EVIDENCE_NOT_REGISTERED');
  let policy=approval.surfaces[surface];
  if (policy.type === 'native-live') {
    check(!invocation.ownerSingleStaging && !enabled(event.inputs?.isolated_candidate) &&
      !enabled(event.inputs?.owner_task_staging), 'NATIVE_SCOPE');
    const interfaceOnly=own(interfaceWorkflows,surface)&&event.inputs?.ordinary_ui_mode==='INTERFACE ONLY';
    const direct=env.GITHUB_JOB==='mac-interface-admission';
    if(phase==='verify-interface'){
      check(interfaceOnly && !direct && env.GITHUB_JOB==='admit' && sha64.test(env.INTERFACE_DIGEST??''),'INTERFACE_GATE');
      await verifyNativeSource({control,invocation,policy,event,token:env.GITHUB_TOKEN,verifyDigest:env.INTERFACE_DIGEST});
      appendFileSync(env.GITHUB_OUTPUT,'admission-digest='+env.INTERFACE_DIGEST+'\n');
      return;
    }
    check(direct===interfaceOnly && !env.INTERFACE_DIGEST,'INTERFACE_ROUTE');
    const verifySource=()=>verifyNativeSource({control,invocation,policy,event,token:env.GITHUB_TOKEN,direct});
    const native=direct?await ordinaryPhase('NATIVE_SOURCE',verifySource):await verifySource();
    if(policy.ordinaryUi&&event.inputs?.ordinary_ui_mode) {
      const lock=readQaStagingLock({},control);
      const {plan}=await ordinaryPhase('REVIEW',()=>resolveOrdinaryUi({control,lock,invocation,policy,inputs:event.inputs}));
      if(phase==='resolve'){
        appendFileSync(env.GITHUB_OUTPUT,`frontend=${lock.frontendSha}\nbackend=${lock.backendSha}\nordinaryUi=true\n`);
        return;
      }
      check(phase==='verify'&&env.RUNNER_TEMP,'PHASE');
      const source=await ordinaryPhase('GIT_INVENTORY',()=>gitInventory({control,frontend,backend},lock,invocation,policy,plan));
      const evidence=await ordinaryPhase('ATTESTATION',()=>attestOrdinaryUi({control,frontend,backend,lock,invocation,policy,inputs:event.inputs,source,env}));
      // The same protected Mac is the live issuer, not the PR or an arbitrary
      // detached artifact. Revalidate current run and protected source after readback.
      const verified=await ordinaryPhase('NATIVE_RECHECK',verifySource);
      if(direct)check(sameSource(native,verified),'INTERFACE_JOB_DRIFT');
      const bytes=Buffer.from(JSON.stringify(direct?{...evidence,...verified}:evidence)+'\n');
      check(bytes.length<=65536,'ORDINARY_RECEIPT_BOUND');
      writeFileSync(join(env.RUNNER_TEMP,interfaceReceipt),bytes,{flag:'wx',mode:0o600});
      appendFileSync(env.GITHUB_OUTPUT,`admission-digest=${digest(bytes)}\n`);
      return;
    }
    // Native source inspection cannot authorize effects. The separate issuer
    // must supply actual quota, access and recovery evidence for this run.
    check(policy.issuer, 'EVIDENCE_NOT_REGISTERED');
    policy = policy.issuer;
  }
  if (policy.type === 'native-read-only') {
    check(phase === 'source', 'PHASE');
    const result = await verifyNativeSource({control,invocation,policy,event,token:env.GITHUB_TOKEN});
    appendFileSync(env.GITHUB_OUTPUT,'admission-digest='+result+'\nmerge-sha='+invocation.executionSha+'\n');
    if(invocation.kind==='pull_request'&&!policy.quotaIssuer)
      appendFileSync(env.GITHUB_OUTPUT,'ordinary-source-only=true\n');
    return;
  }
  const selectedRun=phase==='verify' ? Number(env.ADMISSION_ISSUER_RUN_ID) : undefined;
  check(phase!=='verify' || positive(selectedRun),'ISSUER_RUN_CHANGED');
  const {evidence,run,archiveSha256}=await loadNativeEvidence(policy,invocation,env.GITHUB_TOKEN,control,selectedRun);
  const lock=validateLock({frontendSha:evidence.source?.frontendSha,backendSha:evidence.source?.backendSha});
  verifySelectedLock(control,lock,invocation,env,event.inputs??{});
  if(phase==='resolve') {
    appendFileSync(env.GITHUB_OUTPUT,`frontend=${lock.frontendSha}\nbackend=${lock.backendSha}\nissuer-run-id=${run.id}\n`);
    return;
  }
  check(phase==='verify','PHASE');
  const actual=gitInventory({control,frontend,backend},lock,invocation,policy);
  verifyAdmissionEvidence(evidence,actual,invocation,Date.now(),run);
  appendFileSync(env.GITHUB_OUTPUT,`admission-digest=${digest(JSON.stringify({invocation,actual,archiveSha256}))}\n`);
}

if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  const [phase,surface,profile,control,frontend,backend]=process.argv.slice(2);
  runMacAdmission({phase,surface,profile,control,frontend,backend}).catch(error=>{
    console.error(/^MAC_PREHOST_[A-Z0-9_]+$/.test(error?.message??'')?error.message:'MAC_PREHOST_EVIDENCE_UNAVAILABLE');
    process.exitCode=1;
  });
}
