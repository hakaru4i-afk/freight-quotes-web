import assert from 'node:assert/strict';
import test from 'node:test';
import {macBootstrapRulesDigest} from '../scripts/release/mac-bootstrap-ref.mjs';
import {quickPrInvocationSha,reviewContext,selectQuickPrIssuer,validateQuickPrWitness} from '../scripts/release/mac-quick-pr-admission.mjs';

const repo={id:1437417858};
const user={login:'hakaru4i-afk',id:349383214};
const baseSha='a'.repeat(40),headSha='b'.repeat(40),executionSha='c'.repeat(40),executionTree='d'.repeat(40);
const branch='draft/owner-intake-existing-broker-v2';
const env={
  GITHUB_ACTIONS:'true',GITHUB_REPOSITORY:'hakaru4i-afk/freight-quotes-web',GITHUB_REPOSITORY_ID:'1437417858',
  GITHUB_ACTOR:user.login,GITHUB_ACTOR_ID:String(user.id),GITHUB_TRIGGERING_ACTOR:user.login,
  GITHUB_EVENT_NAME:'pull_request',GITHUB_RUN_ATTEMPT:'1',GITHUB_REF:'refs/pull/624/merge',
  GITHUB_SHA:executionSha,GITHUB_RUN_ID:'101',
};
const acceptedEvent={
  action:'ready_for_review',number:624,pull_request:{number:624,state:'open',draft:false,user,
    head:{repo,ref:branch,sha:headSha},base:{repo,ref:'main',sha:baseSha}},
};

test('the Mac review only admits the actual ready event for the Owner draft',()=>{
  assert.deepEqual(reviewContext(env,acceptedEvent),{headSha,baseSha,executionSha,runId:101});
  assert.throws(()=>reviewContext({...env,GITHUB_EVENT_NAME:'workflow_dispatch'},acceptedEvent),/MAC_QUICK_PR_INVOCATION/);
  assert.throws(()=>reviewContext(env,{...acceptedEvent,action:'synchronize'}),/MAC_QUICK_PR_INVOCATION/);
  const fork=structuredClone(acceptedEvent);
  fork.pull_request.head.repo.id=112;
  assert.throws(()=>reviewContext(env,fork),/MAC_QUICK_PR_INVOCATION/);
});

test('the source-only witness binds the current merge tree, rules, pair and a fresh issuer run',()=>{
  const rulesetId=11,run={id:210,run_started_at:'2026-12-31T06:00:00Z',updated_at:'2026-12-31T06:02:00Z'};
  const ctx=reviewContext(env,acceptedEvent),now=Date.parse('2026-12-31T06:15:00Z');
  const rulesRevision='2026-12-31T05:53:00.000Z';
  const receipt={passportCommit:'6'.repeat(40),passportDigest:'7'.repeat(64),backendMainSha:'e'.repeat(40),runId:51,artifactId:52,
    archiveSha256:'e'.repeat(64),completedAt:'2026-12-31T05:55:00.000Z',expiresAt:'2026-12-31T06:31:00.000Z'};
  const invocationSha256=quickPrInvocationSha(ctx,rulesetId,rulesRevision,receipt);
  run.display_title='Mac admission evidence / quick-pr / '+invocationSha256;
  const ref={repositoryId:repo.id,ref:'refs/heads/'+branch,headSha,baseSha,pullRequest:624,rulesetId};
  const witness={
    schemaVersion:1,kind:'protected-quick-pr-source',surface:'quick-pr',
    invocationSha256,
    issuerRunId:run.id,observedAt:'2026-12-31T06:01:00Z',expiresAt:'2026-12-31T06:31:00.000Z',
    ref:{...ref,rulesRevision,rulesSha256:macBootstrapRulesDigest(ref)},productionAuthorized:false,
    source:{frontendSha:'8ed499994bbe65f418e6adeafb7d1e67db17efb4',frontendTree:'9ac124b7afd20a92d051da3035583783f1a0250e',
      backendSha:'3f0821deea66382a66c763d29e810644e9d5ea9c',backendTree:'3843abc54cc17b38696d4c7e295dfe1bb532b965',
      executionSha,executionTree,backendProtectedMainSha:receipt.backendMainSha},
    backendSelection:receipt,
  };
  const verify=artifact=>validateQuickPrWitness(artifact,ctx,{rulesetId,rulesRevision,executionTree,run,now});
  assert.equal(verify(witness),receipt);
  assert.throws(()=>verify({...witness,ref:{...witness.ref,rulesSha256:'a'.repeat(64)}}),/MAC_QUICK_PR_WITNESS_REF/);
  assert.throws(()=>verify({...witness,source:{...witness.source,executionTree:'f'.repeat(40)}}),/MAC_QUICK_PR_WITNESS_TREE/);
  assert.throws(()=>verify({...witness,backendSelection:{...witness.backendSelection,passportCommit:'f'.repeat(40)}}),/MAC_QUICK_PR_SELECTION_RECEIPT/);
  assert.throws(()=>verify({...witness,backendSelection:{...receipt,artifactId:53}}),/MAC_QUICK_PR_SELECTION_RECEIPT/);
  assert.throws(()=>verify({...witness,backendSelection:{...receipt,backendMainSha:'f'.repeat(40)},
    source:{...witness.source,backendProtectedMainSha:'f'.repeat(40)}}),/MAC_QUICK_PR_SELECTION_RECEIPT/);
  assert.throws(()=>verify({...witness,expiresAt:'2026-12-31T06:04:00Z'}),/MAC_QUICK_PR_WITNESS_FRESHNESS/);
  assert.throws(()=>verify({...witness,productionAuthorized:true}),/MAC_QUICK_PR_WITNESS/);
});

test('issuer selection rejects history, incomplete inventory and ambiguous fresh successes',()=>{
  const context=reviewContext(env,acceptedEvent);
  const policy={workflowId:419092833,workflowPath:'.github/workflows/inspect-qa-evidence.yml'};
  const now=Date.parse('2026-12-31T06:15:00Z');
  const current={id:210,head_sha:headSha,head_branch:branch,workflow_id:policy.workflowId,path:policy.workflowPath,
    status:'completed',conclusion:'success',event:'workflow_dispatch',run_attempt:1,actor:user,triggering_actor:user,
    display_title:'Mac admission evidence / quick-pr / '+'9'.repeat(64),
    run_started_at:'2026-12-31T06:00:00Z',updated_at:'2026-12-31T06:02:00Z'};
  const history=[{...current,id:211,run_started_at:'2026-12-31T05:10:00Z'},
    {...current,id:212,head_sha:'4'.repeat(40)},{...current,id:213,run_attempt:2}];
  const select=runs=>selectQuickPrIssuer({total_count:runs.length,workflow_runs:runs},{context,policy,now});
  assert.equal(select([current,...history]),current);
  assert.throws(()=>select(history),/MAC_QUICK_PR_ISSUER_MISSING_OR_AMBIGUOUS/);
  assert.throws(()=>select([current,{...current,id:214}]),/MAC_QUICK_PR_ISSUER_MISSING_OR_AMBIGUOUS/);
  assert.throws(()=>selectQuickPrIssuer({total_count:21,workflow_runs:[current]},{context,policy,now}),/MAC_QUICK_PR_ISSUER_LIST/);
});
