import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {readLock, requireCheck, sha64, validateLock, web} from './locked-release.mjs';
import {readReviewedOwnerIntakeLock} from './locked-qa-owner-intake-build.mjs';
import {readReviewedOwner467CustodyLock} from './locked-qa-owner467-build.mjs';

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

export const ownerSingleIntakeScope = 'isolated-owner-intake-v2';
export const owner467CustodyScope = 'isolated-owner-467-custody';

export function readOwner467CustodyStagingLock(env=process.env,directory='.') {
  if(env.FREIGHT_OWNER_467_CUSTODY_STAGING_LOCK!=='true')return null;
  requireCheck(env.FREIGHT_OWNER_SINGLE_TASK_STAGING_LOCK==='true' &&
    env.FREIGHT_OWNER_TASK_STAGING_LOCK==='true' && env.FREIGHT_ISOLATED_CANDIDATE_LOCK!=='true' &&
    protectedWorkflow(env,['locked-qa-staging.yml']) && env.GITHUB_RUN_ATTEMPT==='1',
  'OWNER_467_CUSTODY_STAGING_CONTEXT');
  return readReviewedOwner467CustodyLock(directory);
}
export function readOwnerSingleIntakeLock(env=process.env,directory='.') {
  if(env.FREIGHT_OWNER_SINGLE_TASK_STAGING_LOCK!=='true'||env.FREIGHT_OWNER_467_CUSTODY_STAGING_LOCK==='true')return null;
  requireCheck(env.FREIGHT_OWNER_TASK_STAGING_LOCK==='true'&&env.FREIGHT_ISOLATED_CANDIDATE_LOCK!=='true'&&
    protectedWorkflow(env,stagingWorkflows)&&env.GITHUB_RUN_ATTEMPT==='1','OWNER_INTAKE_STAGING_CONTEXT_REQUIRED');
  if(env.GITHUB_WORKFLOW_REF.includes('/isolated-qa-oidc-browser.yml@')) {
    requireCheck(env.OWNER_TASK_CONFIRMATION==='ONE NEW OWNER TASK','OWNER_INTAKE_STAGING_CONFIRMATION_REQUIRED');
  }
  return readReviewedOwnerIntakeLock(directory);
}

export function readQaStagingLock(env = process.env, directory = '.') {
  const single=readOwner467CustodyStagingLock(env,directory) || readOwnerSingleIntakeLock(env,directory);
  if(single)return single;
  const candidate = readIsolatedCandidate(env, directory);
  if (candidate) return candidate.lock;
  if (env.FREIGHT_OWNER_TASK_STAGING_LOCK !== 'true') return readLock(join(directory, 'release-lock.json'));
  requireCheck(protectedWorkflow(env, stagingWorkflows), 'OWNER_TASK_STAGING_LOCK_REQUIRES_PROTECTED_WORKFLOW');
  return readLock(join(directory, 'owner-task-staging-lock.json'));
}
