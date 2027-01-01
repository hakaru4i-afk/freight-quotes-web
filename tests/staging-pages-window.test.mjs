import assert from 'node:assert/strict';
import test from 'node:test';
import {
  allowCompetingPagesPublisher, bindPagesControl, readGuardedPagesArtifact, readPagesControl, readQaSecretNames,
  verifyPagesWindowBinding, verifyTerminalPagesReceipt,
} from '../scripts/release/staging-pages-window.mjs';

const owner = {id:349383214,login:'hakaru4i-afk'};
const reviewers = {id:5,type:'required_reviewers',prevent_self_review:false,
  reviewers:[{type:'User',reviewer:owner}]};
const mainSha = 'a'.repeat(40);
const cutoffId = 'staging-cutoff-82';
const epoch = 82;

function environment({adminBypass=false, rule=reviewers, branch='main'}={}) {
  return async path => {
    if (path.includes('deployment-branch-policies')) {
      return {total_count:1,branch_policies:[{id:4,type:'branch',name:branch}]};
    }
    return {id:25601666917,name:'github-pages',can_admins_bypass:adminBypass,
      deployment_branch_policy:{custom_branch_policies:true,protected_branches:false},
      protection_rules:[{id:3,type:'branch_policy'},...(rule?[rule]:[])]};
  };
}

test('armed native reviewer rule fences existing Pages jobs and pins its observed rule ID', async () => {
  const first = await readPagesControl(environment());
  const binding = bindPagesControl(first,{mainSha,cutoffId,epoch});
  assert.deepEqual(verifyPagesWindowBinding(binding,{stageWorkflowSha:mainSha,id:cutoffId,epoch}),binding);
  await assert.rejects(allowCompetingPagesPublisher(environment()),/EXCLUSIVE_WINDOW_ACTIVE/);
  await allowCompetingPagesPublisher(environment({rule:null,adminBypass:true}));
  const replaced = await readPagesControl(environment({rule:{...reviewers,id:6}}));
  assert.notEqual(bindPagesControl(replaced,{mainSha,cutoffId,epoch}).controlSha256,binding.controlSha256);
  const bypass = await readPagesControl(environment({adminBypass:true}));
  assert.throws(()=>bindPagesControl(bypass,{mainSha,cutoffId,epoch}),/NOT_ARMED/);
  await assert.rejects(readPagesControl(environment({branch:'*'})),/UNRECOGNIZED_ENVIRONMENT/);
  await assert.rejects(readPagesControl(environment({rule:{...reviewers,reviewers:[{type:'User',reviewer:{...owner,id:12}}]}})),/UNRECOGNIZED_ENVIRONMENT/);
});

test('artifact read demands one unexpired same-run native name, ID and digest', async () => {
  const digest = 'sha256:' + 'b'.repeat(64);
  const info = {id:12,digest,size_in_bytes:1024,expired:false,name:'guarded-baseline-staging-pages-attempt-1'};
  const read = (...artifacts) => async path => {
    assert.match(path,/\/actions\/runs\/90\/artifacts\?/);
    return {total_count:artifacts.length,artifacts};
  };
  assert.deepEqual(await readGuardedPagesArtifact(read(info),90,12),{id:12,digest,size:1024});
  await assert.rejects(readGuardedPagesArtifact(read(info,{...info,id:13}),90,12),/PAGES_ARTIFACT_SCOPE/);
  await assert.rejects(readGuardedPagesArtifact(read({...info,expired:true}),90,12),/PAGES_ARTIFACT_SCOPE/);
  await assert.rejects(readGuardedPagesArtifact(read(info),90,13),/PAGES_ARTIFACT_SCOPE/);
});

test('restoration receipt fails closed on unknown or different Pages outcomes', async () => {
  const binding = bindPagesControl(await readPagesControl(environment()),{mainSha,cutoffId,epoch});
  const run = {id:90};
  const record = {mainSha,cutoffId,epoch,binding,qaBinding:{controlSha256:'f'.repeat(64)}};
  const receipt = {scope:'guarded-staging-baseline-install',runId:90,workflowSha:mainSha,cutoffId,closedEpoch:epoch,
    productionAuthorized:false,writeReopenAuthorized:false,pagesControlSha256:binding.controlSha256,
    qaPatControlSha256:record.qaBinding.controlSha256,
    pagesDeployment:{state:'SUCCESS',id:42,statusId:'native-status-42'},
    cutoffEvidenceSha256:'c'.repeat(64),pagesBytesSha256:'d'.repeat(64),
    pagesArtifact:{id:84,digest:'sha256:'+'e'.repeat(64)},activeRuntimePair:{environment:'staging',productionAuthorized:false}};
  assert.deepEqual(verifyTerminalPagesReceipt(receipt,record,run),receipt);
  for (const change of [{runId:91},{closedEpoch:epoch-1},{pagesDeployment:{state:'UNKNOWN',id:42}},
    {pagesControlSha256:'c'.repeat(64)},{qaPatControlSha256:'e'.repeat(64)},{writeReopenAuthorized:true}]) {
    assert.throws(()=>verifyTerminalPagesReceipt({...receipt,...change},record,run),/TERMINAL_RECEIPT_REQUIRED/);
  }
});

test('native QA secret metadata rejects a repository-level alias and records separate environment locations', async () => {
  const make = (repoAlias = false, qaUpdated = '2026-12-31T19:00:00Z') => async path => {
    if (path.endsWith('freight-quotes-web')) return {
      id:1437417858,full_name:'hakaru4i-afk/freight-quotes-web',owner:{type:'User'},
    };
    if (path.endsWith('/environments?per_page=100')) return {total_count:2,environments:[
      {id:25601666917,name:'github-pages'},{id:26931716941,name:'isolated-qa'},
    ]};
    const entry = {name:'SUPABASE_ACCESS_TOKEN',updated_at:path.includes('isolated-qa') ?
      qaUpdated : '2026-11-23T12:00:00Z'};
    const secrets = path.includes('/actions/secrets') && !repoAlias ? [] : [entry];
    return {total_count:secrets.length,secrets};
  };
  const observed = await readQaSecretNames(make());
  assert.match(observed,/^[a-f0-9]{64}$/);
  assert.notEqual(await readQaSecretNames(make(false,'2027-01-01T14:00:00Z')),observed);
  await assert.rejects(readQaSecretNames(make(true)),/QA_SECRET_ALIAS_PLACEMENT/);
});
