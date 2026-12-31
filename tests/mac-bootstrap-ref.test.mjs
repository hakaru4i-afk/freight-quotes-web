import assert from 'node:assert/strict';
import test from 'node:test';
import { macBootstrapRulesDigest, verifyMacBootstrapRef } from '../scripts/release/mac-bootstrap-ref.mjs';

const repo = 'hakaru4i-afk/freight-quotes-web';
const repoIdentity = { id: 1437417858, full_name: repo };
const api = '/repos/' + repo;
const branch = 'draft/owner-intake-existing-broker-v2';
const encoded = encodeURIComponent(branch);
const ref = 'refs/heads/' + branch;
const headSha = 'a'.repeat(40);
const baseSha = 'b'.repeat(40);
const rulesetId = 8091;

function fixture() {
  const policy = {
    id: rulesetId, source: repo, source_type: 'Repository', target: 'branch',
    enforcement: 'active', bypass_actors: [], conditions: {
      ref_name: { include: [ref], exclude: [] },
    },
    rules: [
      { type: 'update', parameters: { update_allows_fetch_and_merge: false } },
      { type: 'non_fast_forward' },
      { type: 'deletion' },
    ],
  };
  const active = policy.rules.map(rule => ({
    ...structuredClone(rule), ruleset_id: rulesetId, ruleset_source: repo,
    ruleset_source_type: 'Repository',
  }));
  const pr = {
    number: 624, state: 'open', merged: false, user: { login: 'hakaru4i-afk', id: 349383214 },
    head: { ref: branch, sha: headSha, repo: repoIdentity },
    base: { ref: 'main', sha: baseSha, repo: repoIdentity },
  };
  const read = async path => {
    switch (path) {
      case api + '/rulesets/' + rulesetId: return policy;
      case api + '/rules/branches/' + encoded: return active;
      case api + '/pulls/624': return pr;
      case api + '/git/ref/heads/' + encoded: return { ref, object: { type: 'commit', sha: headSha } };
      case api + '/git/ref/heads/main': return { ref: 'refs/heads/main', object: { type: 'commit', sha: baseSha } };
      default: assert.fail('Unexpected GitHub path ' + path);
    }
  };
  return { read, policy, active, pr };
}

const request = { ref, headSha, baseSha, pullRequest: 624, rulesetId };

test('binds the exact Owner pull request and effective immutable branch rules', async () => {
  const { read, active } = fixture();
  delete active[0].parameters;
  const receipt = await verifyMacBootstrapRef({ ...request, rulesetId: String(rulesetId), read });
  assert.deepEqual(Object.keys(receipt), [
    'repositoryId', 'ref', 'headSha', 'baseSha', 'pullRequest', 'rulesetId', 'rulesSha256',
  ]);
  assert.equal(receipt.repositoryId, repoIdentity.id);
  assert.equal(receipt.ref, ref);
  assert.equal(receipt.headSha, headSha);
  assert.equal(receipt.baseSha, baseSha);
  assert.equal(receipt.rulesetId, rulesetId);
  assert.match(receipt.rulesSha256, /^[a-f0-9]{64}$/);
  assert.ok(Object.isFrozen(receipt));
  assert.deepEqual(receipt, await verifyMacBootstrapRef({ ...request, read }));
});

test('computes the same independent rules digest with canonical selection fields', async () => {
  const { read } = fixture();
  const receipt = await verifyMacBootstrapRef({ ...request, read });
  const witness = { ...request, repositoryId: repoIdentity.id, rulesetId: String(rulesetId) };
  assert.equal(macBootstrapRulesDigest(witness), receipt.rulesSha256);
  assert.notEqual(macBootstrapRulesDigest({ ...witness, baseSha: 'c'.repeat(40) }), receipt.rulesSha256);
  assert.throws(() => macBootstrapRulesDigest({ ...witness, rulesetId: ['8091'] }), /INPUT/);
  assert.throws(() => macBootstrapRulesDigest({ ...witness, repositoryId: 1 }), /INPUT/);
});

test('rejects a hidden or nonempty bypass list even when the caller cannot bypass', async () => {
  for (const bypassActors of [undefined, [{ actor_id: 5, actor_type: 'RepositoryRole' }]]) {
    const { read, policy } = fixture();
    policy.current_user_can_bypass = 'never';
    if (bypassActors === undefined) delete policy.bypass_actors;
    else policy.bypass_actors = bypassActors;
    await assert.rejects(verifyMacBootstrapRef({ ...request, read }), /RULESET_BYPASS/);
  }
});

test('rejects a wildcard, sibling branch, exclusion, or additional condition', async () => {
  const alteredMatches = [
    { include: ['refs/heads/draft/*'], exclude: [] },
    { include: [ref, 'refs/heads/another'], exclude: [] },
    { include: [ref], exclude: [ref] },
  ];
  for (const match of alteredMatches) {
    const { read, policy } = fixture();
    policy.conditions.ref_name = match;
    await assert.rejects(verifyMacBootstrapRef({ ...request, read }), /RULESET_SCOPE/);
  }
  const { read, policy } = fixture();
  policy.conditions.repository_name = { include: ['*'], exclude: [] };
  await assert.rejects(verifyMacBootstrapRef({ ...request, read }), /RULESET_SCOPE/);
});

test('accepts disabled upstream sync by default and rejects enabled sync or ineffective restrictions', async () => {
  const defaults=fixture();
  delete defaults.policy.rules[0].parameters;
  await verifyMacBootstrapRef({...request,read:defaults.read});
  for (const parameters of [{ update_allows_fetch_and_merge: true },{ unexpected_permission: false }]) {
    const { read, policy } = fixture();
    policy.rules[0].parameters = parameters;
    await assert.rejects(verifyMacBootstrapRef({ ...request, read }), /RULESET_RULES/);
  }
  const { read, policy, active } = fixture();
  policy.enforcement = 'evaluate';
  await assert.rejects(verifyMacBootstrapRef({ ...request, read }), /RULESET_IDENTITY/);
  policy.enforcement = 'active';
  active[1].ruleset_id++;
  await assert.rejects(verifyMacBootstrapRef({ ...request, read }), /EFFECTIVE_RULES/);
});

test('rejects a wrong Owner, PR source, base commit, or ref readback', async () => {
  const { read, pr } = fixture();
  pr.user.id++;
  await assert.rejects(verifyMacBootstrapRef({ ...request, read }), /PR_IDENTITY/);
  pr.user.id--;
  pr.head.repo = { ...repoIdentity, id: repoIdentity.id + 1 };
  await assert.rejects(verifyMacBootstrapRef({ ...request, read }), /PR_IDENTITY/);
  pr.head.repo = repoIdentity;
  pr.base.sha = 'c'.repeat(40);
  await assert.rejects(verifyMacBootstrapRef({ ...request, read }), /PR_IDENTITY/);
  pr.base.sha = baseSha;
  const readWrongRef = async path => path === api + '/git/ref/heads/' + encoded
    ? { ref, object: { type: 'commit', sha: 'c'.repeat(40) } }
    : read(path);
  await assert.rejects(verifyMacBootstrapRef({ ...request, read: readWrongRef }), /REF_IDENTITY/);
});

test('fails closed if the ruleset drifts while the branch and PR are read', async () => {
  const { read, policy } = fixture();
  let policies = 0;
  const readDriftingPolicy = async path => {
    if (path === api + '/rulesets/' + rulesetId && ++policies === 2) {
      return { ...policy, bypass_actors: [{ actor_id: 5, actor_type: 'RepositoryRole' }] };
    }
    return read(path);
  };
  await assert.rejects(verifyMacBootstrapRef({ ...request, read: readDriftingPolicy }), /RULESET_BYPASS/);
});

test('refuses arbitrary refs or pull requests before contacting GitHub', async () => {
  const read = () => assert.fail('Untrusted selection must not be read');
  await assert.rejects(verifyMacBootstrapRef({ ...request, ref: 'refs/heads/main', read }), /INPUT/);
  await assert.rejects(verifyMacBootstrapRef({ ...request, pullRequest: 623, read }), /INPUT/);
});
