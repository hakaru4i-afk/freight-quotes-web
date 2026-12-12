import {matchesTask25Pair} from './locked-qa-task25.mjs';

export function task25FullRequested(lock, env=process.env) {
  if(env.QA_TASK25_FULL_REQUESTED!=='true')return false;
  const repo='hakaru4i-afk/freight-quotes-web';
  if(!matchesTask25Pair(lock)||env.FREIGHT_QA_BROKER_WINDOW!=='task25-full'||
     env.GITHUB_ACTIONS!=='true'||env.GITHUB_REPOSITORY!==repo||
     env.GITHUB_WORKFLOW_REF!==repo+'/.github/workflows/isolated-qa-oidc-browser.yml@refs/heads/main'||
     env.GITHUB_JOB!=='real-qa'||env.GITHUB_REF!=='refs/heads/main'||
     env.GITHUB_EVENT_NAME!=='workflow_dispatch'||env.GITHUB_ACTOR!=='hakaru4i-afk'||
     env.GITHUB_ACTOR_ID!=='349383214'||env.GITHUB_TRIGGERING_ACTOR!=='hakaru4i-afk')
    throw Error('TASK25_EXPLICIT_PROTECTED_FULL_REQUIRED');
  return true;
}
