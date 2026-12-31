import assert from 'node:assert/strict';
import test from 'node:test';
import {macBootstrapRulesDigest} from '../scripts/release/mac-bootstrap-ref.mjs';
import {quickPrInvocationSha,reviewContext,validateQuickPrWitness} from '../scripts/release/mac-quick-pr-admission.mjs';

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
  const passport={commit:'28effa71fee026eb7d35729de31088dc30e2783b',
    digest:'ed2efa30e57ffedf371f389a762dcd3f6a0797aec1769b6e47938521fe50f51a',backendMainSha:'e'.repeat(40)};
  const ref={repositoryId:repo.id,ref:'refs/heads/'+branch,headSha,baseSha,pullRequest:624,rulesetId};
  const witness={
    schemaVersion:1,kind:'protected-quick-pr-source',surface:'quick-pr',
    invocationSha256:quickPrInvocationSha(ctx,rulesetId,rulesRevision,passport.digest),
    issuerRunId:run.id,observedAt:'2026-12-31T06:01:00Z',expiresAt:'2026-12-31T06:31:00.000Z',
    ref:{...ref,rulesRevision,rulesSha256:macBootstrapRulesDigest(ref)},productionAuthorized:false,
    source:{frontendSha:'aaf0eed352ab0bca87d48015a05daf9e5ac09547',frontendTree:'1870da59b7523a847edddaf034e2b9c6bd61956d',
      backendSha:'844a01df65c6cac37f1410e1a74e492b94cf12ca',backendTree:'398dfe0737411a71a521be33cf46376c32231b96',
      executionSha,executionTree,backendProtectedMainSha:passport.backendMainSha},
    backendSelection:{passportCommit:passport.commit,passportDigest:passport.digest,runId:51,artifactId:52,
      archiveSha256:'e'.repeat(64),completedAt:'2026-12-31T05:55:00.000Z',expiresAt:'2026-12-31T06:31:00.000Z'},
  };
  const verify=artifact=>validateQuickPrWitness(artifact,ctx,{rulesetId,rulesRevision,executionTree,run,now,passport});
  assert.doesNotThrow(()=>verify(witness));
  assert.throws(()=>verify({...witness,ref:{...witness.ref,rulesSha256:'a'.repeat(64)}}),/MAC_QUICK_PR_WITNESS_REF/);
  assert.throws(()=>verify({...witness,source:{...witness.source,executionTree:'f'.repeat(40)}}),/MAC_QUICK_PR_WITNESS_TREE/);
  assert.throws(()=>verify({...witness,backendSelection:{...witness.backendSelection,passportCommit:'f'.repeat(40)}}),/MAC_QUICK_PR_SELECTION_RECEIPT/);
  assert.throws(()=>verify({...witness,expiresAt:'2026-12-31T06:04:00Z'}),/MAC_QUICK_PR_WITNESS_FRESHNESS/);
  assert.throws(()=>verify({...witness,productionAuthorized:true}),/MAC_QUICK_PR_WITNESS/);
});
