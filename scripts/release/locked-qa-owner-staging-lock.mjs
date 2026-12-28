import {readLock, requireCheck, web} from './locked-release.mjs';

export function readQaStagingLock(env = process.env) {
  if (env.FREIGHT_OWNER_TASK_STAGING_LOCK !== 'true') return readLock();

  const workflows = ['locked-qa-staging.yml', 'isolated-qa-oidc-browser.yml'];
  requireCheck(env.GITHUB_ACTIONS === 'true' && env.GITHUB_EVENT_NAME === 'workflow_dispatch' &&
    env.GITHUB_REPOSITORY === web && env.GITHUB_REF === 'refs/heads/main' && env.GITHUB_REF_PROTECTED === 'true' &&
    env.GITHUB_ACTOR === 'hakaru4i-afk' && env.GITHUB_ACTOR_ID === '349383214' &&
    env.GITHUB_TRIGGERING_ACTOR === env.GITHUB_ACTOR &&
    workflows.some(name => env.GITHUB_WORKFLOW_REF === `${web}/.github/workflows/${name}@refs/heads/main`),
  'OWNER_TASK_STAGING_LOCK_REQUIRES_PROTECTED_WORKFLOW');
  return readLock('owner-task-staging-lock.json');
}
