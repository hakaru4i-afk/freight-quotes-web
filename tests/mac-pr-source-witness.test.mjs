import assert from 'node:assert/strict';
import test from 'node:test';
import {issueMacPrSourceWitness, macPrSourceInvocation} from '../scripts/release/mac-pr-source-witness.mjs';

const web = 'hakaru4i-afk/freight-quotes-web';
const root = '/repos/' + web;
const branch = 'draft/owner-intake-existing-broker-v2';
const ref = 'refs/heads/' + branch;
const backendSha = '3f0821deea66382a66c763d29e810644e9d5ea9c';
const backendTree = '3843abc54cc17b38696d4c7e295dfe1bb532b965';
const mainSha = 'd'.repeat(40);
const passport = {commit:'b'.repeat(40),digest:'c'.repeat(64)};
const rulesRevision='2026-12-31T05:53:00.000Z';
const clock=Date.parse('2026-12-31T06:00:00Z');

function fixture() {
  const input = {baseSha:'1'.repeat(40),headSha:'2'.repeat(40),executionSha:'3'.repeat(40),rulesetId:17,issuerRunId:23,
    selectionRunId:30,selectionArtifactId:31,selectionBinding:[passport.commit,passport.digest,mainSha].join(':')};
  input.invocationSha256 = macPrSourceInvocation({...input,rulesRevision});
  const repository = {id: 1437417858, full_name: web};
  const rules = [
    {type: 'deletion'}, {type: 'non_fast_forward'}, {type: 'update', parameters: {update_allows_fetch_and_merge: false}},
  ];
  const front = new Map([
    [root + '/rulesets/17', {id:17,updated_at:rulesRevision,enforcement:'active',source:web,source_type:'Repository',target:'branch',
      bypass_actors: [], conditions: {ref_name: {include: [ref], exclude: []}}, rules}],
    [root + '/rules/branches/' + encodeURIComponent(branch), rules.map(rule => ({...rule, ruleset_id: 17,
      ruleset_source_type: 'Repository', ruleset_source: web}))],
    [root + '/git/ref/heads/' + encodeURIComponent(branch), {ref, object: {type: 'commit', sha: input.headSha}}],
    [root + '/git/ref/heads/main', {ref: 'refs/heads/main', object: {type: 'commit', sha: input.baseSha}}],
    [root + '/pulls/624', {number: 624, state: 'open', merged: false, merge_commit_sha: input.executionSha,
      user: {login: 'hakaru4i-afk', id: 349383214, type: 'User'},
      head: {ref: branch, sha: input.headSha, repo: repository}, base: {ref: 'main', sha: input.baseSha, repo: repository}}],
  ]);
  const read = async path => {
    assert.ok(front.has(path), path);
    return front.get(path);
  };
  const receipt={backendProtectedMainSha:mainSha,selectionRunId:30,selectionArtifactId:31,
    selectionArchiveSha256:'e'.repeat(64),selectionCompletedAt:'2026-12-31T05:57:00.000Z',selectionExpiresAt:'2026-12-31T06:53:00.000Z'};
  const readSelection = async selection => {
    assert.equal(selection.runId,30);
    assert.equal(selection.artifactId,31);
    assert.equal(selection.passportCommit,passport.commit);
    assert.equal(selection.passportDigest,passport.digest);
    assert.equal(selection.backendMainSha,mainSha);
    return receipt;
  };
  return {input,front,receipt,ports:{read,readSelection,backendSelection:{backendSha,backendTree},
    inspect:()=> '4'.repeat(40),now:()=>clock}};
}

test('binds the approved main receipt to the Mac source proof and caps its lifetime', async () => {
  const {input, ports} = fixture();
  const witness = await issueMacPrSourceWitness(input, ports);
  assert.equal(witness.kind, 'protected-quick-pr-source');
  assert.equal(witness.productionAuthorized, false);
  assert.deepEqual(witness.source, {
    frontendSha: '8ed499994bbe65f418e6adeafb7d1e67db17efb4', frontendTree: '9ac124b7afd20a92d051da3035583783f1a0250e',
    backendSha, backendTree, executionSha: input.executionSha, executionTree: '4'.repeat(40), backendProtectedMainSha: mainSha,
  });
  assert.equal(witness.ref.headSha, input.headSha);
  assert.equal(witness.ref.rulesetId, 17);
  assert.equal(witness.issuerRunId, 23);
  assert.equal(witness.ref.rulesRevision,rulesRevision);
  assert.deepEqual(witness.backendSelection,{passportCommit:passport.commit,passportDigest:passport.digest,backendMainSha:mainSha,runId:30,
    artifactId:31,archiveSha256:'e'.repeat(64),completedAt:'2026-12-31T05:57:00.000Z',expiresAt:'2026-12-31T06:53:00.000Z'});
  assert.equal(witness.expiresAt,'2026-12-31T06:53:00.000Z');
});

test('new runtime and PREPARE binding are exact and cannot be swapped after dispatch',async()=>{
  const changed=fixture();
  changed.input.selectionBinding=[passport.commit,passport.digest,'e'.repeat(40)].join(':');
  await assert.rejects(issueMacPrSourceWitness(changed.input,changed.ports),/INVOCATION_DIGEST/);
  const unbound=fixture();
  unbound.receipt.selectionArtifactId++;
  await assert.rejects(issueMacPrSourceWitness(unbound.input,unbound.ports),/BACKEND_RECEIPT/);
  const wrongTree=fixture();
  wrongTree.ports.backendSelection.backendTree='398dfe0737411a71a521be33cf46376c32231b96';
  await assert.rejects(issueMacPrSourceWitness(wrongTree.input,wrongTree.ports),/PASSPORT_POLICY/);
});

test('rejects wrong or drifting GitHub review and rules before issuing a witness', async () => {
  const first = fixture();
  first.input.invocationSha256 = 'a'.repeat(64);
  await assert.rejects(issueMacPrSourceWitness(first.input, first.ports), /INVOCATION_DIGEST/);
  const second = fixture();
  second.front.get(root + '/pulls/624').merge_commit_sha = 'f'.repeat(40);
  await assert.rejects(issueMacPrSourceWitness(second.input, second.ports), /PULL_REQUEST_CHANGED/);
  const third = fixture();
  third.front.get(root + '/rulesets/17').bypass_actors=[{actor_id:5}];
  await assert.rejects(issueMacPrSourceWitness(third.input, third.ports), /RULESET_BYPASS/);
});

test('fails on a stale receipt or changed Owner-confirmed rules revision',async()=>{
  const stale=fixture();
  stale.receipt.selectionCompletedAt='2026-12-31T04:57:00.000Z';
  await assert.rejects(issueMacPrSourceWitness(stale.input,stale.ports),/RECEIPT_FRESHNESS/);
  const changed=fixture();
  const rule=changed.front.get(root+'/rulesets/17');
  delete rule.bypass_actors;
  await assert.doesNotReject(issueMacPrSourceWitness(changed.input,changed.ports));
  rule.updated_at='2026-12-31T05:54:00.000Z';
  await assert.rejects(issueMacPrSourceWitness(changed.input,changed.ports),/INVOCATION_DIGEST/);
});
