import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {readLock, requireCheck, sha64, validateLock, web} from './locked-release.mjs';

const stagingWorkflows = ['locked-qa-staging.yml', 'isolated-qa-oidc-browser.yml'];
const candidateWorkflows = [...stagingWorkflows, 'release-stabilization.yml', 'locked-backend-regression.yml'];

function protectedWorkflow(env, workflows) {
  return env.GITHUB_ACTIONS === 'true' && env.GITHUB_EVENT_NAME === 'workflow_dispatch' &&
    env.GITHUB_REPOSITORY === web && env.GITHUB_REF === 'refs/heads/main' && env.GITHUB_REF_PROTECTED === 'true' &&
    env.GITHUB_ACTOR === 'hakaru4i-afk' && env.GITHUB_ACTOR_ID === '349383214' &&
    env.GITHUB_TRIGGERING_ACTOR === env.GITHUB_ACTOR &&
    workflows.some(name => env.GITHUB_WORKFLOW_REF === `${web}/.github/workflows/${name}@refs/heads/main`);
}

export function readIsolatedCandidate(env = process.env, directory = '.') {
  if (env.FREIGHT_ISOLATED_CANDIDATE_LOCK !== 'true') return null;
  requireCheck(env.FREIGHT_OWNER_TASK_STAGING_LOCK !== 'true' && protectedWorkflow(env, candidateWorkflows),
    'ISOLATED_CANDIDATE_LOCK_REQUIRES_PROTECTED_WORKFLOW');
  const {taskIdentity, dispatchDigest, ...lock} = JSON.parse(
    readFileSync(join(directory, 'release', 'isolated-candidate-lock.json'), 'utf8'));
  requireCheck(typeof taskIdentity === 'string' && /^GH-FE-[1-9][0-9]*$/.test(taskIdentity),
    'ISOLATED_CANDIDATE_TASK_IDENTITY_INVALID');
  requireCheck(typeof dispatchDigest === 'string' && sha64.test(dispatchDigest),
    'ISOLATED_CANDIDATE_DISPATCH_DIGEST_INVALID');
  return {taskIdentity, dispatchDigest, lock: validateLock(lock)};
}

export function readQaStagingLock(env = process.env, directory = '.') {
  const candidate = readIsolatedCandidate(env, directory);
  if (candidate) return candidate.lock;
  if (env.FREIGHT_OWNER_TASK_STAGING_LOCK !== 'true') return readLock(join(directory, 'release-lock.json'));
  requireCheck(protectedWorkflow(env, stagingWorkflows), 'OWNER_TASK_STAGING_LOCK_REQUIRES_PROTECTED_WORKFLOW');
  return readLock(join(directory, 'owner-task-staging-lock.json'));
}
