import {execFileSync} from 'node:child_process';
import {createHash, randomUUID} from 'node:crypto';
import {lstatSync, mkdirSync, readFileSync, renameSync, rmdirSync, unlinkSync, writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {readPagesInventory} from './staging-pages-window-inventory.mjs';
import {bindQaPatControl, qaPatEnvironmentId, qaPatEnvironmentPath, readQaPatConsumers,
  readQaPatControl, verifyQaPatBinding} from './staging-qa-pat-window.mjs';

export const repository = 'hakaru4i-afk/freight-quotes-web';
export const repositoryId = 1437417858;
export const environmentId = 25601666917;
const owner = 'hakaru4i-afk';
const ownerId = 349383214;
const scope = 'staging-pages-native-review-v1';
const environment = '/repos/' + repository + '/environments/github-pages';
const actions = '/repos/' + repository + '/actions';
const sourceWorkflow = repository + '/.github/workflows/locked-qa-staging.yml@refs/heads/main';
const empty = {wait_timer:0,prevent_self_review:false,reviewers:[],
  deployment_branch_policy:{protected_branches:false,custom_branch_policies:true}};
const review = {...empty, reviewers:[{type:'User',id:ownerId}]};
const runTitle = 'Guarded Staging baseline install / ';
const phaseJobs = {gate:{pagesPhase:'approval-gate',env:environmentId},
  api:{pagesPhase:'before-pages',env:qaPatEnvironmentId,job:'Install the first guarded Staging API'},
  pages:{pagesPhase:'approval-pages',env:environmentId},
  verify:{pagesPhase:'after-pages',env:qaPatEnvironmentId,job:'Verify the guarded Staging API and Pages'}};
const qaStateName = 'isolated-qa';
const sha = value => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value);
const sha256 = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const positive = number => Number.isSafeInteger(number) && number > 0;
const key = value => typeof value === 'string' && /^[a-zA-Z0-9_.:-]{1,120}$/.test(value);
const digest = data => createHash('sha256').update(data).digest('hex');
const check = (ok, code) => { if (!ok) throw Error('STAGING_PAGES_WINDOW_' + code); };

export function githubPagesRequest(token, fetcher = fetch) {
  check(typeof token === 'string' && token.length > 0, 'GITHUB_READ_REQUIRED');
  return async (path, {method = 'GET', body} = {}) => {
    const result = await fetcher('https://api.github.com' + path, {
      method, headers:{Authorization:'Bearer ' + token, Accept:'application/vnd.github+json',
        'Content-Type':'application/json', 'X-GitHub-Api-Version':'2022-11-28'},
      ...(body ? {body:JSON.stringify(body)} : {}), redirect:'error', signal:AbortSignal.timeout(20_000),
    });
    check(result.ok, 'NATIVE_REQUEST_FAILED');
    return result.status === 204 ? null : result.json();
  };
}

export async function readPagesControl(github) {
  const [native, policy] = await Promise.all([
    github(environment), github(environment + '/deployment-branch-policies?per_page=100'),
  ]);
  check(native?.id === environmentId && native.name === 'github-pages' &&
    typeof native.can_admins_bypass === 'boolean' &&
    native.deployment_branch_policy?.protected_branches === false &&
    native.deployment_branch_policy?.custom_branch_policies === true &&
    policy?.total_count === 1 && policy.branch_policies?.length === 1 &&
    policy.branch_policies[0].type === 'branch' && policy.branch_policies[0].name === 'main' &&
    positive(policy.branch_policies[0].id) &&
    Array.isArray(native.protection_rules) &&
    native.protection_rules.filter(rule => rule.type === 'branch_policy').length === 1 &&
    native.protection_rules.length <= 2, 'UNRECOGNIZED_ENVIRONMENT');
  const branch = native.protection_rules.find(rule => rule.type === 'branch_policy');
  const rules = native.protection_rules.filter(rule => rule.type !== 'branch_policy');
  check(positive(branch.id), 'UNRECOGNIZED_ENVIRONMENT');
  const nativeReview = rules[0];
  if (nativeReview) {
    const [reviewer] = nativeReview.reviewers ?? [];
    check(Array.isArray(nativeReview.reviewers) && nativeReview.type === 'required_reviewers' && positive(nativeReview.id) &&
      nativeReview.prevent_self_review === false && nativeReview.reviewers.length === 1 &&
      reviewer?.type === 'User' && reviewer.reviewer?.login === owner &&
      reviewer.reviewer?.id === ownerId, 'UNRECOGNIZED_ENVIRONMENT');
  }
  return {repositoryId, environmentId, branchRuleId:branch.id,
    mainPolicyId:policy.branch_policies[0].id, adminBypass:native.can_admins_bypass,
    reviewRuleId:nativeReview?.id ?? null};
}

export function bindPagesControl(control, {mainSha, cutoffId, epoch}) {
  check(sha(mainSha) && key(cutoffId) && positive(epoch) &&
    control.repositoryId === repositoryId && control.environmentId === environmentId &&
    positive(control.branchRuleId) && positive(control.mainPolicyId) &&
    positive(control.reviewRuleId) && control.adminBypass === false, 'NOT_ARMED');
  return {mode:scope, repositoryId, environmentId,
    stageWorkflowSha:mainSha, cutoffId, epoch,
    controlSha256:digest(JSON.stringify([scope, repositoryId, environmentId, mainSha, cutoffId, epoch,
      control.branchRuleId, control.mainPolicyId, control.reviewRuleId, ownerId])),
  };
}

export function verifyPagesWindowBinding(binding, cutoff) {
  check(binding?.mode === scope && binding.repositoryId === repositoryId && binding.environmentId === environmentId &&
    binding.stageWorkflowSha === cutoff.stageWorkflowSha && binding.cutoffId === cutoff.id && binding.epoch === cutoff.epoch &&
    sha256(binding.controlSha256) && /[1-9a-f]/.test(binding.controlSha256),'INVALID_CUTOFF_BINDING');
  return binding;
}

export async function allowCompetingPagesPublisher(github) {
  const control = await readPagesControl(github);
  check(control.reviewRuleId === null, 'EXCLUSIVE_WINDOW_ACTIVE');
}

async function requireNativeOwnerApproval(github, runId, id = environmentId, name = 'github-pages') {
  const reviews = await github(actions + '/runs/' + runId + '/approvals');
  check(Array.isArray(reviews) && reviews.some(item => item.state === 'approved' &&
    item.user?.login === owner && item.user?.id === ownerId &&
    item.environments?.some(item => item.id === id && item.name === name)),
  'NATIVE_OWNER_APPROVAL_REQUIRED');
}

export async function verifyGuardedQaPatWindow({github,binding,expectedRun,requireApproval = true}) {
  const args = {mainSha:binding?.stageWorkflowSha,cutoffId:binding?.cutoffId,epoch:binding?.epoch};
  verifyQaPatBinding(binding,{stageWorkflowSha:args.mainSha,id:args.cutoffId,epoch:args.epoch});
  const read = async () => {
    const actual = bindQaPatControl(await readQaPatControl(github),args);
    check(actual.controlSha256 === binding.controlSha256,'QA_PAT_CONTROL_CHANGED');
  };
  await read();
  await readQaPatConsumers(github,{mainSha:args.mainSha,expectedRunId:expectedRun?.id});
  if (requireApproval) await requireNativeOwnerApproval(github,expectedRun.id,qaPatEnvironmentId,qaStateName);
  await read();
}

async function requirePendingQaJob(github, runId, name, mainSha) {
  const native = await github(actions+'/runs/'+runId+'/attempts/1/jobs?per_page=100');
  const jobs = native.jobs?.filter(job => job.name === name);
  check(Array.isArray(native.jobs) && native.total_count === native.jobs.length && jobs.length === 1 &&
    jobs[0].run_id === runId && jobs[0].run_attempt === 1 && jobs[0].head_sha === mainSha &&
    ['queued','pending','requested','waiting'].includes(jobs[0].status) && jobs[0].conclusion == null,
  'EXACT_PENDING_QA_JOB_REQUIRED');
}

export async function reservePagesWindow(env) {
  check(env.GITHUB_REPOSITORY === repository && env.GITHUB_REPOSITORY_ID === String(repositoryId) &&
    env.GITHUB_EVENT_NAME === 'workflow_dispatch' && env.GITHUB_REF === 'refs/heads/main' &&
    env.GITHUB_REF_PROTECTED === 'true' && env.GITHUB_WORKFLOW_REF === sourceWorkflow &&
    env.GITHUB_SHA === env.GITHUB_WORKFLOW_SHA && sha(env.GITHUB_SHA) &&
    env.GITHUB_ACTOR === owner && env.GITHUB_ACTOR_ID === String(ownerId) &&
    env.GITHUB_TRIGGERING_ACTOR === owner && env.GITHUB_RUN_ATTEMPT === '1' &&
    env.GITHUB_JOB === 'reserve-guarded-baseline-pages', 'RESERVATION_CONTEXT');
  const {inputs} = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH,'utf8'));
  check(inputs?.confirmation === 'STAGING ONLY' &&
    (inputs?.guarded_baseline_apply === 'true' || inputs?.guarded_baseline_apply === true), 'RESERVATION_CONTEXT');
  const run = selectRun(env.GITHUB_RUN_ID,inputs.guarded_baseline_receipt);
  const github = githubPagesRequest(env.GH_TOKEN);
  await readPagesInventory(github,{repository,mainSha:env.GITHUB_SHA,
    expectedRun:{...run,phase:'reserve'}});
  await requireNativeOwnerApproval(github,run.id);
  const qa = await readQaPatControl(github);
  check(qa.adminBypass === false && positive(qa.reviewRuleId),'QA_PAT_CONTROL_NOT_ARMED');
  await readQaPatConsumers(github,{mainSha:env.GITHUB_SHA,expectedRunId:run.id});
  const after = await readQaPatControl(github);
  check(sameBranch(qa,after) && after.reviewRuleId === qa.reviewRuleId &&
    after.adminBypass === false,'QA_PAT_CONTROL_CHANGED');
}

export async function readGuardedPagesArtifact(github, runId, requestedId) {
  check(positive(runId) && positive(requestedId),'PAGES_ARTIFACT_SCOPE');
  const native = await github(actions + '/runs/' + runId + '/artifacts?per_page=100');
  const matches = native?.artifacts?.filter(item => item.name === 'guarded-baseline-staging-pages-attempt-1');
  const item = matches?.[0];
  check(Array.isArray(native?.artifacts) && native.total_count === native.artifacts.length &&
    matches.length === 1 && item.id === requestedId && item.expired === false &&
    positive(item.size_in_bytes) && /^sha256:[a-f0-9]{64}$/.test(item.digest ?? ''), 'PAGES_ARTIFACT_SCOPE');
  return {id:item.id,digest:item.digest,size:item.size_in_bytes};
}

export async function verifyGuardedPagesWindow({github, binding, expectedRun, phase, requireApproval = true}) {
  const args = {mainSha:binding?.stageWorkflowSha,cutoffId:binding?.cutoffId,epoch:binding?.epoch};
  const first = bindPagesControl(await readPagesControl(github), args);
  check(Object.keys(first).length === Object.keys(binding).length &&
    Object.entries(first).every(([name,value]) => binding[name] === value), 'CONTROL_CHANGED');
  const inventory = await readPagesInventory(github, {repository,mainSha:args.mainSha,
    expectedRun:{...expectedRun,phase}});
  if (requireApproval) await requireNativeOwnerApproval(github,expectedRun.id);
  const after = bindPagesControl(await readPagesControl(github), args);
  check(after.controlSha256 === first.controlSha256, 'CONTROL_CHANGED');
  return inventory;
}

function sameBranch(left, right) {
  return left.repositoryId === right.repositoryId && left.environmentId === right.environmentId &&
    left.branchRuleId === right.branchRuleId && left.mainPolicyId === right.mainPolicyId;
}

function sameActivePages(actual, original) {
  return actual?.id === original?.id && actual?.latestStatusId === original?.latestStatusId &&
    actual?.status === 'SUCCESS' && original?.status === 'SUCCESS';
}

function readJournal(path) {
  check(lstatSync(path).isFile() && (lstatSync(path).mode & 0o077) === 0,'PRIVATE_JOURNAL_REQUIRED');
  const record = JSON.parse(readFileSync(path,'utf8'));
  check(record.scope === scope && sha(record.mainSha) && key(record.cutoffId) &&
    positive(record.epoch) && record.original?.reviewRuleId === null && record.originalQa?.reviewRuleId === null &&
    sha256(record.secretNamesSha256),'BAD_JOURNAL');
  return record;
}

function persist(path,state,create=false) {
  if (create) {
    writeFileSync(path,JSON.stringify(state)+'\n',{mode:0o600,flag:'wx',flush:true});
    return;
  }
  const next = path+'.'+randomUUID();
  writeFileSync(next,JSON.stringify(state)+'\n',{mode:0o600,flag:'wx',flush:true});
  renameSync(next,path);
}

function macRequest(path, {method = 'GET', body} = {}) {
  const bytes = execFileSync('gh',['api','--hostname','github.com','--method',method,path,
    '--header','X-GitHub-Api-Version: 2022-11-28', ...(body ? ['--input','-'] : [])], {
    input:body ? JSON.stringify(body) : undefined, stdio:['pipe','pipe','pipe'],
    maxBuffer:3_000_000,timeout:25_000,
  });
  return bytes.length ? JSON.parse(bytes) : null;
}

export async function readQaSecretNames(github) {
  const root = '/repos/'+repository;
  const [repo, envs, repoSecrets, qaSecrets, pagesSecrets] = await Promise.all([
    github(root), github(root+'/environments?per_page=100'),
    github(root+'/actions/secrets?per_page=100'),
    github(qaPatEnvironmentPath+'/secrets?per_page=100'),
    github(environment+'/secrets?per_page=100'),
  ]);
  check(repo?.id === repositoryId && repo.full_name === repository && repo.owner?.type === 'User' &&
    envs?.total_count === 2 && envs.environments?.length === 2 &&
    envs.environments.some(env => env.id === qaPatEnvironmentId && env.name === qaStateName) &&
    envs.environments.some(env => env.id === environmentId && env.name === 'github-pages'),
  'QA_SECRET_ENVIRONMENT_INVENTORY');
  const alias = 'SUPABASE_ACCESS_TOKEN';
  const entry = list => {
    check(Array.isArray(list?.secrets) && list.total_count === list.secrets.length &&
      list.secrets.length < 100 && list.secrets.every(item => typeof item?.name === 'string') &&
      new Set(list.secrets.map(item => item.name)).size === list.secrets.length,'QA_SECRET_NAMES_UNAVAILABLE');
    return list.secrets.find(item => item.name === alias);
  };
  const qa = entry(qaSecrets), production = entry(pagesSecrets);
  check(!entry(repoSecrets) && Number.isFinite(Date.parse(qa?.updated_at)) &&
    Number.isFinite(Date.parse(production?.updated_at)), 'QA_SECRET_ALIAS_PLACEMENT');
  // This is GitHub name/location metadata, not proof of the encrypted values or provider authority.
  return digest(JSON.stringify([repositoryId,qaPatEnvironmentId,environmentId,alias,qa.updated_at,production.updated_at]));
}

function selectRun(runId, selector) {
  const id = Number(runId);
  check(positive(id) && String(id) === runId &&
    /^\d{1,16}:\d{1,16}:[a-f0-9]{64}$/.test(selector ?? ''), 'BAD_RUN');
  return {id,title:runTitle + selector};
}

async function requireProtectedIssuerDuringApproval(mainSha) {
  const content = execFileSync('git',['show',mainSha+':release/guarded-baseline-bootstrap-review.v1.json'],{
    encoding:'utf8',stdio:['ignore','pipe','pipe'],maxBuffer:65536,
  });
  const review = JSON.parse(content);
  const native = await macRequest('/repos/hakaru4i-afk/freight-quotes/branches/main');
  check(sha(review.issuerCommit) && native?.name === 'main' && native.protected === true &&
    native.commit?.sha === review.issuerCommit,'PROTECTED_ISSUER_CHANGED');
}

async function readInstallArtifact(record, run) {
  const path = actions + '/runs/' + run.id + '/artifacts?per_page=100';
  const list = await macRequest(path);
  const artifacts = list?.artifacts?.filter(item => item.name === 'guarded-staging-baseline-installed-attempt-1');
  check(list?.total_count === list?.artifacts?.length && artifacts?.length === 1 &&
    artifacts[0].expired === false && positive(artifacts[0].id) &&
    positive(artifacts[0].size_in_bytes) && artifacts[0].size_in_bytes <= 131072 &&
    /^sha256:[a-f0-9]{64}$/.test(artifacts[0].digest ?? ''), 'TERMINAL_ARTIFACT_REQUIRED');
  const bytes = execFileSync('gh',['api','--hostname','github.com',actions + '/artifacts/' + artifacts[0].id + '/zip'],{
    stdio:['ignore','pipe','pipe'],maxBuffer:131072,timeout:25_000,
  });
  check('sha256:'+digest(bytes) === artifacts[0].digest,'TERMINAL_ARTIFACT_HASH');
  const entry = execFileSync('/usr/bin/tar',['-xOf','-','guarded-baseline-installed.json'],{
    input:bytes,stdio:['pipe','pipe','pipe'],maxBuffer:131072,timeout:5000,
  });
  const receipt = JSON.parse(entry);
  return verifyTerminalPagesReceipt(receipt, record, run);
}

export function verifyTerminalPagesReceipt(receipt, record, run) {
  check(receipt?.scope === 'guarded-staging-baseline-install' && receipt.runId === run.id &&
    receipt.workflowSha === record.mainSha && receipt.cutoffId === record.cutoffId &&
    receipt.closedEpoch === record.epoch && receipt.productionAuthorized === false &&
    receipt.writeReopenAuthorized === false && receipt.pagesControlSha256 === record.binding.controlSha256 &&
    receipt.qaPatControlSha256 === record.qaBinding.controlSha256 &&
    receipt.pagesDeployment?.state === 'SUCCESS' && positive(receipt.pagesDeployment.id) &&
    typeof receipt.pagesDeployment.statusId === 'string' && receipt.pagesDeployment.statusId.length > 0 &&
    sha256(receipt.cutoffEvidenceSha256) && sha256(receipt.pagesBytesSha256) &&
    positive(receipt.pagesArtifact?.id) && /^sha256:[a-f0-9]{64}$/.test(receipt.pagesArtifact.digest ?? '') &&
    receipt.activeRuntimePair?.environment === 'staging' && receipt.activeRuntimePair.productionAuthorized === false,
  'TERMINAL_RECEIPT_REQUIRED');
  return receipt;
}

async function operator([command,file,...args]) {
  check(file && ['prepare','arm','inspect','approve','release','verify-restored'].includes(command),'USAGE');
  const actor = await macRequest('/user');
  check(actor?.id === ownerId && actor.login === owner,'OWNER_NATIVE_AUTH_REQUIRED');
  const path = resolve(file);
  const lock = path+'.lock';
  mkdirSync(lock,{mode:0o700});
  writeFileSync(lock+'/pid',String(process.pid)+'\n',{mode:0o600,flag:'wx'});
  try {
    if (command === 'prepare') {
      const [mainSha,cutoffId,epochText] = args;
      const epoch = Number(epochText);
      check(args.length === 3 && sha(mainSha) && key(cutoffId) && positive(epoch),'USAGE');
      const localSha = execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
      check(localSha === mainSha,'REVIEWED_LOCAL_MAIN_REQUIRED');
      const [original,originalQa,inventory,secretNamesSha256] = await Promise.all([
        readPagesControl(macRequest),readQaPatControl(macRequest),
        readPagesInventory(macRequest,{repository,mainSha,requireOwnerReview:false}),
        readQaSecretNames(macRequest),readQaPatConsumers(macRequest,{mainSha}),
      ]);
      check(original.reviewRuleId === null && originalQa.reviewRuleId === null && originalQa.adminBypass === false,'ALREADY_ARMED');
      persist(path,{scope,mainSha,cutoffId,epoch,original,originalQa,secretNamesSha256,baselineDeployment:inventory.activeDeployment,
        phase:'prepared'},true);
      console.log('STAGING_PAGES_WINDOW_BASELINE_SAVED');
      return;
    }
    const record = readJournal(path);
    const [current,currentQa] = await Promise.all([readPagesControl(macRequest),readQaPatControl(macRequest)]);
    check(sameBranch(current,record.original) && sameBranch(currentQa,record.originalQa),'BRANCH_POLICY_CHANGED');
    check(await readQaSecretNames(macRequest) === record.secretNamesSha256,'QA_SECRET_METADATA_CHANGED');
    if (command === 'arm') {
      check(args.length === 0 && ['prepared','arming'].includes(record.phase),'BAD_PHASE');
      const [before] = await Promise.all([
        readPagesInventory(macRequest,{repository,mainSha:record.mainSha,requireOwnerReview:false}),
        readQaPatConsumers(macRequest,{mainSha:record.mainSha}),
      ]);
      check(sameActivePages(before.activeDeployment,record.baselineDeployment),'BASELINE_DEPLOYMENT_CHANGED');
      let armedRecord = {...record,phase:'arming'};
      for (const [where,read,keyName] of [
        [environment,readPagesControl,'pagesReviewRequested'],
        [qaPatEnvironmentPath,readQaPatControl,'qaReviewRequested'],
      ]) {
        const original = where === environment ? record.original : record.originalQa;
        const actual = await read(macRequest);
        check(sameBranch(actual,original),'BRANCH_POLICY_CHANGED');
        if (actual.reviewRuleId !== null) {
          check(armedRecord[keyName] === true,'UNEXPECTED_EXISTING_REVIEW_RULE');
          continue;
        }
        check(armedRecord[keyName] !== true,'ARMING_OUTCOME_UNCONFIRMED');
        armedRecord = {...armedRecord,[keyName]:true};
        persist(path,armedRecord);
        await macRequest(where,{method:'PUT',body:review});
      }
      const [armed,armedQa] = await Promise.all([readPagesControl(macRequest),readQaPatControl(macRequest)]);
      check(sameBranch(armed,record.original) && sameBranch(armedQa,record.originalQa),'BRANCH_POLICY_CHANGED');
      check(armed.adminBypass === false,'DISABLE_ADMIN_BYPASS_REQUIRED');
      const binding = bindPagesControl(armed,record);
      const qaBinding = bindQaPatControl(armedQa,record);
      const [after] = await Promise.all([
        readPagesInventory(macRequest,{repository,mainSha:record.mainSha}),
        verifyGuardedQaPatWindow({github:macRequest,binding:qaBinding,requireApproval:false}),
      ]);
      check(sameActivePages(after.activeDeployment,record.baselineDeployment),'BASELINE_DEPLOYMENT_CHANGED');
      persist(path,{...armedRecord,phase:'armed',binding,qaBinding});
      console.log(JSON.stringify({pagesWindow:binding,qaPatWindow:qaBinding}));
      return;
    }
    if (command === 'verify-restored') {
      check(args.length === 0 && record.phase === 'policy-restored' && current.reviewRuleId === null &&
        current.adminBypass === record.original.adminBypass && currentQa.reviewRuleId === null &&
        currentQa.adminBypass === record.originalQa.adminBypass,'ORIGINAL_SETTINGS_NOT_RESTORED');
      persist(path,{...record,phase:'restored'});
      console.log('STAGING_PAGES_WINDOW_ORIGINAL_SETTINGS_VERIFIED');
      return;
    }
    check(['armed','releasing'].includes(record.phase),'NOT_ARMED');
    if (command === 'inspect') {
      check(args.length === 0 && record.phase === 'armed','USAGE');
      const binding = bindPagesControl(current,record);
      const qaBinding = bindQaPatControl(currentQa,record);
      check(binding.controlSha256 === record.binding.controlSha256 &&
        qaBinding.controlSha256 === record.qaBinding.controlSha256,'CONTROL_CHANGED');
      console.log(JSON.stringify({pagesWindow:binding,qaPatWindow:qaBinding}));
      return;
    }
    const selected = selectRun(args[0],args[1]);
    if (command === 'approve') {
      const phase = args[2];
      check(args.length === 3 && record.phase === 'armed' && Object.hasOwn(phaseJobs,phase) &&
        (!record.run || record.run.id === selected.id && record.run.title === selected.title) &&
        (phase === 'gate' || record.run?.id === selected.id),'BAD_PHASE');
      const chosen = phaseJobs[phase];
      const [inventory] = await Promise.all([
        verifyGuardedPagesWindow({github:macRequest,binding:record.binding,
          expectedRun:selected,phase:chosen.pagesPhase,requireApproval:phase !== 'gate'}),
        verifyGuardedQaPatWindow({github:macRequest,binding:record.qaBinding,
          expectedRun:selected,requireApproval:['pages','verify'].includes(phase)}),
      ]);
      check(phase === 'verify' || sameActivePages(inventory.activeDeployment,record.baselineDeployment),
        'BASELINE_DEPLOYMENT_CHANGED');
      if (chosen.job) await requirePendingQaJob(macRequest,selected.id,chosen.job,record.mainSha);
      await requireProtectedIssuerDuringApproval(record.mainSha);
      const pending = await macRequest(actions+'/runs/'+selected.id+'/pending_deployments');
      check(Array.isArray(pending) && pending.length === 1 &&
        pending[0].environment?.id === chosen.env && pending[0].current_user_can_approve === true,
      'EXACT_PENDING_REVIEW_REQUIRED');
      persist(path,{...record,run:selected});
      await macRequest(actions+'/runs/'+selected.id+'/pending_deployments',{method:'POST',
        body:{environment_ids:[chosen.env],state:'approved',comment:'Guarded Staging '+phase+' / '+record.cutoffId}});
      await requireNativeOwnerApproval(macRequest,selected.id,chosen.env,
        chosen.env === qaPatEnvironmentId ? qaStateName : 'github-pages');
      console.log('STAGING_PAGES_WINDOW_EXACT_RUN_APPROVED');
      return;
    }
    check(args.length === 2 && record.run?.id === selected.id && record.run.title === selected.title,'BAD_RUN');
    if (record.phase === 'armed') {
      const terminal = await macRequest(actions+'/runs/'+selected.id);
      check(terminal.status === 'completed','OUTCOME_UNKNOWN');
      const succeeded = terminal.conclusion === 'success';
      const [inventory] = await Promise.all([
        verifyGuardedPagesWindow({github:macRequest,binding:record.binding,
          expectedRun:selected,phase:succeeded?'after-pages':'terminal-no-apply',requireApproval:succeeded}),
        verifyGuardedQaPatWindow({github:macRequest,binding:record.qaBinding,requireApproval:false}),
      ]);
      let receipt;
      if (succeeded) {
        receipt = await readInstallArtifact(record,selected);
        check(inventory.terminalDeployment?.id === receipt.pagesDeployment.id &&
          inventory.terminalDeployment.statusId === receipt.pagesDeployment.statusId,'OUTCOME_UNKNOWN');
      } else {
        check(inventory.terminalNoApply === true &&
          sameActivePages(inventory.activeDeployment,record.baselineDeployment),'OUTCOME_UNKNOWN');
        receipt = {runId:selected.id,nativeConclusion:terminal.conclusion,applySkipped:true,writeReopenAuthorized:false};
      }
      persist(path,{...record,phase:'releasing',receipt});
    }
    check(await readQaSecretNames(macRequest) === record.secretNamesSha256,'QA_SECRET_METADATA_CHANGED');
    for (const [where,read,bind,original,expected] of [
      [environment,readPagesControl,bindPagesControl,record.original,record.binding],
      [qaPatEnvironmentPath,readQaPatControl,bindQaPatControl,record.originalQa,record.qaBinding],
    ]) {
      const live = await read(macRequest);
      check(sameBranch(live,original) && live.adminBypass === false,'CONTROL_CHANGED');
      if (live.reviewRuleId !== null) {
        check(bind(live,record).controlSha256 === expected.controlSha256,'CONTROL_CHANGED');
        await macRequest(where,{method:'PUT',body:empty});
      }
      const restored = await read(macRequest);
      check(restored.reviewRuleId === null && sameBranch(restored,original) &&
        restored.adminBypass === false,'ORIGINAL_POLICY_NOT_RESTORED');
    }
    persist(path,{...readJournal(path),phase:'policy-restored'});
    console.log('STAGING_PAGES_WINDOW_REVIEW_POLICY_RESTORED');
  } finally {
    unlinkSync(lock+'/pid');
    rmdirSync(lock);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [command,...args] = process.argv.slice(2);
  async function run() {
    if (command === 'competitor') return allowCompetingPagesPublisher(githubPagesRequest(process.env.GH_TOKEN));
    if (command === 'reserve') return reservePagesWindow(process.env);
    return operator([command,...args]);
  }
  run().catch(error => {
    console.error(/^(?:STAGING_PAGES_WINDOW|STAGING_QA_PAT|STAGING_PAGES_INVENTORY)_[A-Z0-9_]+$/.test(error.message) ?
      error.message : 'STAGING_PAGES_WINDOW_OUTCOME_UNAVAILABLE');
    process.exitCode = 1;
  });
}
