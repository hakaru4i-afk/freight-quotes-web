import assert from 'node:assert/strict';
import test from 'node:test';
import {issueMacPrSourceWitness, macPrSourceInvocation} from '../scripts/release/mac-pr-source-witness.mjs';

const web = 'hakaru4i-afk/freight-quotes-web';
const root = '/repos/' + web;
const backend = 'hakaru4i-afk/freight-quotes';
const backendRoot = '/repos/' + backend;
const branch = 'draft/owner-intake-existing-broker-v2';
const ref = 'refs/heads/' + branch;
const backendSha = '844a01df65c6cac37f1410e1a74e492b94cf12ca';
const backendTree = '398dfe0737411a71a521be33cf46376c32231b96';
const mainSha = 'd382aa2c9b2d002cf1ea401a933abc7c1469832e';

function fixture() {
  const input = {baseSha: '1'.repeat(40), headSha: '2'.repeat(40), executionSha: '3'.repeat(40), rulesetId: 17, issuerRunId: 23};
  input.invocationSha256 = macPrSourceInvocation(input);
  const repository = {id: 1437417858, full_name: web};
  const rules = [
    {type: 'deletion'}, {type: 'non_fast_forward'}, {type: 'update', parameters: {update_allows_fetch_and_merge: false}},
  ];
  const front = new Map([
    [root + '/rulesets/17', {id: 17, enforcement: 'active', source: web, source_type: 'Repository', target: 'branch',
      bypass_actors: [], conditions: {ref_name: {include: [ref], exclude: []}}, rules}],
    [root + '/rules/branches/' + encodeURIComponent(branch), rules.map(rule => ({...rule, ruleset_id: 17,
      ruleset_source_type: 'Repository', ruleset_source: web}))],
    [root + '/git/ref/heads/' + encodeURIComponent(branch), {ref, object: {type: 'commit', sha: input.headSha}}],
    [root + '/git/ref/heads/main', {ref: 'refs/heads/main', object: {type: 'commit', sha: input.baseSha}}],
    [root + '/pulls/624', {number: 624, state: 'open', merged: false, merge_commit_sha: input.executionSha,
      user: {login: 'hakaru4i-afk', id: 349383214, type: 'User'},
      head: {ref: branch, sha: input.headSha, repo: repository}, base: {ref: 'main', sha: input.baseSha, repo: repository}}],
  ]);
  const privateApi = new Map([
    [backendRoot, {id: 1437232197, full_name: backend, private: true, permissions: {pull: true, push: false, admin: false}}],
    [backendRoot + '/branches/main', {name: 'main', protected: true, commit: {sha: mainSha}}],
    [backendRoot + '/git/commits/' + backendSha, {sha: backendSha, tree: {sha: backendTree}}],
    [backendRoot + '/compare/' + backendSha + '...' + mainSha + '?per_page=1&page=2',
      {status: 'ahead', behind_by: 0, base_commit: {sha: backendSha}, merge_base_commit: {sha: backendSha}}],
  ]);
  const read = async path => {
    assert.ok(front.has(path), path);
    return front.get(path);
  };
  const readBackend = async path => {
    assert.ok(privateApi.has(path), path);
    return privateApi.get(path);
  };
  return {input, front, privateApi, ports: {read, readBackend, inspect: () => '4'.repeat(40), now: () => Date.UTC(2026, 11, 31)}};
}

test('issues a bounded source-only proof for the exact verified PR, pair and native rules', async () => {
  const {input, ports} = fixture();
  const witness = await issueMacPrSourceWitness(input, ports);
  assert.equal(witness.kind, 'protected-quick-pr-source');
  assert.equal(witness.productionAuthorized, false);
  assert.deepEqual(witness.source, {
    frontendSha: 'aaf0eed352ab0bca87d48015a05daf9e5ac09547', frontendTree: '1870da59b7523a847edddaf034e2b9c6bd61956d',
    backendSha, backendTree, executionSha: input.executionSha, executionTree: '4'.repeat(40), backendProtectedMainSha: mainSha,
  });
  assert.equal(witness.ref.headSha, input.headSha);
  assert.equal(witness.ref.rulesetId, 17);
  assert.equal(witness.issuerRunId, 23);
  assert.equal(witness.expiresAt, '2026-12-31T01:00:00.000Z');
});

test('rejects wrong or drifting GitHub review and rules before issuing a witness', async () => {
  const first = fixture();
  first.input.invocationSha256 = 'a'.repeat(64);
  await assert.rejects(issueMacPrSourceWitness(first.input, first.ports), /INVOCATION_DIGEST/);
  const second = fixture();
  second.front.get(root + '/pulls/624').merge_commit_sha = 'f'.repeat(40);
  await assert.rejects(issueMacPrSourceWitness(second.input, second.ports), /PULL_REQUEST_CHANGED/);
  const third = fixture();
  delete third.front.get(root + '/rulesets/17').bypass_actors;
  await assert.rejects(issueMacPrSourceWitness(third.input, third.ports), /RULESET_BYPASS/);
});

test('rejects unverified Backend privilege, altered tree and unprotected ancestry', async () => {
  const first = fixture();
  first.privateApi.get(backendRoot).permissions.push = true;
  await assert.rejects(issueMacPrSourceWitness(first.input, first.ports), /BACKEND_READ_ONLY/);
  const second = fixture();
  second.privateApi.get(backendRoot + '/git/commits/' + backendSha).tree.sha = 'f'.repeat(40);
  await assert.rejects(issueMacPrSourceWitness(second.input, second.ports), /BACKEND_TREE/);
  const third = fixture();
  delete third.privateApi.get(backendRoot + '/branches/main').protected;
  await assert.rejects(issueMacPrSourceWitness(third.input, third.ports), /BACKEND_MAIN/);
  const fourth = fixture();
  fourth.privateApi.get(backendRoot + '/compare/' + backendSha + '...' + mainSha + '?per_page=1&page=2').behind_by = 1;
  await assert.rejects(issueMacPrSourceWitness(fourth.input, fourth.ports), /BACKEND_ANCESTRY/);
});
