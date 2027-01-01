import assert from 'node:assert/strict';
import test from 'node:test';
import {bindQaPatControl, qaPatEnvironmentId, qaPatEnvironmentPath, readQaPatConsumers, readQaPatControl,
  verifyQaPatBinding} from '../scripts/release/staging-qa-pat-window.mjs';

const root = '/repos/hakaru4i-afk/freight-quotes-web';
const repo = {id:1437417858, full_name:'hakaru4i-afk/freight-quotes-web'};
const owner = {id:349383214, login:'hakaru4i-afk'};
const mainSha = 'a'.repeat(40);
const main = {name:'main', protected:true, commit:{sha:mainSha}};
const branchPolicy = {id:66736291, type:'branch', name:'main'};
const branchRule = {id:72527744, type:'branch_policy'};
const reviewRule = {id:8012, type:'required_reviewers', prevent_self_review:false,
  reviewers:[{type:'User', reviewer:owner}]};
const environment = {id:qaPatEnvironmentId, name:'isolated-qa', can_admins_bypass:false,
  protection_rules:[branchRule,reviewRule], deployment_branch_policy:{protected_branches:false,custom_branch_policies:true}};
const args = {mainSha, cutoffId:'cutoff-123', epoch:6};
const cutoff = {stageWorkflowSha:mainSha, id:args.cutoffId, epoch:args.epoch};

function nativeControl(override = {}, policies = [branchPolicy]) {
  return async path => {
    if (path === qaPatEnvironmentPath) return {...environment, ...override};
    assert.equal(path, `${qaPatEnvironmentPath}/deployment-branch-policies?per_page=100`);
    return {total_count:policies.length, branch_policies:policies};
  };
}

test('requires native main-only QA policy and sole Owner reviewer before binding the cutoff', async () => {
  const control = await readQaPatControl(nativeControl());
  assert.deepEqual(control,{repositoryId:repo.id,environmentId:qaPatEnvironmentId,branchRuleId:branchRule.id,
    mainPolicyId:branchPolicy.id,adminBypass:false,reviewRuleId:reviewRule.id});
  const binding = bindQaPatControl(control,args);
  assert.equal(binding.mode,'staging-qa-pat-native-review-v1');
  assert.equal(verifyQaPatBinding(binding,cutoff),binding);
  assert.notEqual(bindQaPatControl({...control,reviewRuleId:8013},args).controlSha256,binding.controlSha256);
  assert.throws(() => verifyQaPatBinding(binding,{...cutoff,epoch:7}),/INVALID_CUTOFF_BINDING/);
  assert.throws(() => verifyQaPatBinding({...binding,controlSha256:'0'.repeat(64)},cutoff),/INVALID_CUTOFF_BINDING/);
  assert.throws(() => verifyQaPatBinding({...binding,extra:true},cutoff),/INVALID_CUTOFF_BINDING/);

  const original = await readQaPatControl(nativeControl({protection_rules:[branchRule]}));
  assert.equal(original.reviewRuleId,null);
  assert.throws(() => bindQaPatControl(original,args),/NOT_ARMED/);
  assert.throws(() => bindQaPatControl({...control,adminBypass:true},args),/NOT_ARMED/);
  await assert.rejects(readQaPatControl(nativeControl({protection_rules:[branchRule,
    {...reviewRule, prevent_self_review:true}]})),/OWNER_REVIEW/);
  await assert.rejects(readQaPatControl(nativeControl({protection_rules:[branchRule,
    {...reviewRule, reviewers:[{type:'User',reviewer:{...owner,id:111}}]}]})),/OWNER_REVIEW/);
  await assert.rejects(readQaPatControl(nativeControl({},[{...branchPolicy,type:'tag'}])),/MAIN_POLICY/);
});

const selected = {id:90, workflow_id:430050506, path:'.github/workflows/locked-qa-staging.yml', status:'in_progress',
  conclusion:null, repository:repo, head_repository:repo, head_branch:'main', head_sha:mainSha,
  event:'workflow_dispatch', run_attempt:1, actor:owner, triggering_actor:owner};

function otherRun(id, status, workflowId = 12, workflow = 'ordinary-check') {
  return {id, status, workflow_id:workflowId, path:`.github/workflows/${workflow}.yml`, conclusion:null, repository:repo};
}

function nativeRuns({statuses = {}, direct = selected, after = main, overridePage} = {}) {
  let reads = 0;
  const observed = [];
  const github = async path => {
    if (path === `${root}/branches/main`) return reads++ === 0 ? main : after;
    if (path === `${root}/actions/runs/${selected.id}`) return direct;
    const match = new RegExp(`^${root}/actions/runs\\?status=([a-z_]+)&per_page=100&page=(\\d+)$`).exec(path);
    assert.ok(match,path);
    const [, status, page] = match;
    observed.push([status, Number(page)]);
    const items = statuses[status] ?? [];
    const first = (Number(page) - 1) * 100;
    return overridePage?.(status, Number(page)) ?? {total_count:items.length, workflow_runs:items.slice(first, first + 100)};
  };
  return {github,observed};
}

test('paginates each live status and admits only the exact protected Owner run', async () => {
  const {github, observed} = nativeRuns({statuses:{in_progress:[selected],
    pending:Array.from({length:101}, (_, i) => otherRun(i + 100,'pending'))}});
  assert.deepEqual(await readQaPatConsumers(github,{mainSha,expectedRunId:selected.id}),
    {repositoryId:repo.id,mainSha,expectedRunId:selected.id,liveConsumerIds:[selected.id]});
  assert.deepEqual(observed.map(([status,page]) => `${status}:${page}`).sort(),
    ['in_progress:1','pending:1','pending:2','queued:1','requested:1','waiting:1']);

  const terminal = nativeRuns({direct:{...selected,status:'completed',conclusion:'success'}});
  assert.deepEqual((await readQaPatConsumers(terminal.github,{mainSha,expectedRunId:selected.id})).liveConsumerIds,[]);
});

test('rejects competing runs, workflow aliases, lost main protection and truncated pages', async () => {
  const remote = nativeRuns({statuses:{waiting:[otherRun(91,'waiting',412534993,'release-stabilization')]}});
  await assert.rejects(readQaPatConsumers(remote.github,{mainSha}),/COMPETING_RUN_91/);
  const alias = nativeRuns({statuses:{queued:[otherRun(92,'queued',12,'locked-qa-staging')]}});
  await assert.rejects(readQaPatConsumers(alias.github,{mainSha}),/WORKFLOW_IDENTITY/);
  const unexpected = nativeRuns({direct:{...selected,run_attempt:2}});
  await assert.rejects(readQaPatConsumers(unexpected.github,{mainSha,expectedRunId:selected.id}),/SELECTED_RUN/);
  const drift = nativeRuns({after:{...main,protected:false}});
  await assert.rejects(readQaPatConsumers(drift.github,{mainSha}),/MAIN_CHANGED/);
  const truncated = nativeRuns({overridePage:status => status === 'requested' && {total_count:1000,workflow_runs:[]}});
  await assert.rejects(readQaPatConsumers(truncated.github,{mainSha}),/RUN_PAGINATION/);
});
