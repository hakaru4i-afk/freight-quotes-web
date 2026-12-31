import { createHash } from 'node:crypto';

const repository = 'hakaru4i-afk/freight-quotes-web';
const repositoryId = 1437417858;
const owner = { login: 'hakaru4i-afk', id: 349383214 };
const branch = 'draft/owner-intake-existing-broker-v2';
const bootstrapRef = 'refs/heads/' + branch;
const bootstrapPullRequest = 624;
const requiredRules = ['deletion', 'non_fast_forward', 'update'];

function check(condition, reason) {
  if (!condition) throw new Error('MAC_BOOTSTRAP_' + reason);
}

function numberId(value) {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 && String(number) === String(value)
    ? number
    : null;
}

export function macBootstrapRulesAreExact(rules) {
  if (!Array.isArray(rules) || rules.length !== requiredRules.length) return false;
  return requiredRules.every(type => {
    const matches = rules.filter(rule => rule?.type === type);
    if (matches.length !== 1) return false;
    const { parameters } = matches[0];
    if (type !== 'update') return parameters == null;
    // GitHub disables upstream fetch-and-merge by default.
    if (parameters == null) return true;
    if (typeof parameters !== 'object' || Array.isArray(parameters)) return false;
    const keys = Object.keys(parameters);
    return keys.length === 0 || (keys.length === 1 && parameters.update_allows_fetch_and_merge === false);
  });
}

export function macBootstrapRulesRevision(policy) {
  const updated=Date.parse(policy?.updated_at);
  check(Number.isFinite(updated), 'RULESET_REVISION');
  return new Date(updated).toISOString();
}

function checkRuleset(policy, rulesetId, ownerConfirmedRevision) {
  check(policy?.id === rulesetId && policy.enforcement === 'active' &&
    policy.source === repository && policy.source_type === 'Repository' &&
    policy.target === 'branch', 'RULESET_IDENTITY');
  // GitHub can omit bypass_actors for Actions tokens. The protected Owner run
  // may use only the exact revision independently confirmed before dispatch.
  if (ownerConfirmedRevision !== undefined) {
    check(macBootstrapRulesRevision(policy) === ownerConfirmedRevision, 'RULESET_REVISION');
  }
  check((Array.isArray(policy.bypass_actors) && policy.bypass_actors.length === 0) ||
    (ownerConfirmedRevision !== undefined && !Object.hasOwn(policy, 'bypass_actors')), 'RULESET_BYPASS');
  const match = policy.conditions?.ref_name;
  check(match && Object.keys(policy.conditions).length === 1 &&
    Object.keys(match).length === 2 && Array.isArray(match.include) &&
    match.include.length === 1 && match.include[0] === bootstrapRef &&
    Array.isArray(match.exclude) && match.exclude.length === 0, 'RULESET_SCOPE');
  check(macBootstrapRulesAreExact(policy.rules), 'RULESET_RULES');
}

function exactRef(native, ref, sha) {
  return native?.ref === ref && native.object?.type === 'commit' && native.object.sha === sha;
}

function checkedSelection({ repositoryId: repoId, ref, headSha, baseSha, pullRequest, rulesetId }) {
  const ruleId = numberId(rulesetId);
  const prId = numberId(pullRequest);
  check(repoId === repositoryId && ref === bootstrapRef && prId === bootstrapPullRequest &&
    ruleId !== null && typeof headSha === 'string' && typeof baseSha === 'string' &&
    /^[a-f0-9]{40}$/.test(headSha) && /^[a-f0-9]{40}$/.test(baseSha) &&
    headSha !== baseSha, 'INPUT');
  return { repositoryId, ref, headSha, baseSha, pullRequest: prId, rulesetId: ruleId };
}

export function macBootstrapRulesDigest(selection) {
  const rules = [['deletion'], ['non_fast_forward'], ['update', false]];
  return createHash('sha256')
    .update(JSON.stringify(['freight-mac-bootstrap-ref-v1', checkedSelection(selection), rules]))
    .digest('hex');
}

export async function verifyMacBootstrapRef({ read, ref, headSha, baseSha, pullRequest, rulesetId, ownerConfirmedRevision }) {
  check(typeof read === 'function', 'INPUT');
  const selection = checkedSelection({ repositoryId, ref, headSha, baseSha, pullRequest, rulesetId });
  const { pullRequest: prId, rulesetId: ruleId } = selection;
  const root = '/repos/' + repository;
  const policyPath = root + '/rulesets/' + ruleId;
  checkRuleset(await read(policyPath), ruleId, ownerConfirmedRevision);

  const encodedBranch = encodeURIComponent(branch);
  const [active, pr, head, base] = await Promise.all([
    read(root + '/rules/branches/' + encodedBranch),
    read(root + '/pulls/' + prId),
    read(root + '/git/ref/heads/' + encodedBranch),
    read(root + '/git/ref/heads/main'),
  ]);

  check(Array.isArray(active), 'EFFECTIVE_RULES');
  const effective = active.filter(rule => rule?.ruleset_id === ruleId);
  check(effective.every(rule => rule.ruleset_source_type === 'Repository' &&
    rule.ruleset_source === repository) && macBootstrapRulesAreExact(effective), 'EFFECTIVE_RULES');

  check(pr?.number === prId && pr.state === 'open' && pr.merged === false &&
    pr.user?.login === owner.login && pr.user.id === owner.id &&
    pr.base?.repo?.id === repositoryId && pr.base.repo.full_name === repository &&
    pr.base.ref === 'main' && pr.base.sha === baseSha &&
    pr.head?.repo?.id === repositoryId && pr.head.repo.full_name === repository &&
    pr.head.ref === branch && pr.head.sha === headSha, 'PR_IDENTITY');
  check(exactRef(head, bootstrapRef, headSha) &&
    exactRef(base, 'refs/heads/main', baseSha), 'REF_IDENTITY');

  checkRuleset(await read(policyPath), ruleId, ownerConfirmedRevision);
  return Object.freeze({ ...selection, rulesSha256: macBootstrapRulesDigest(selection) });
}
