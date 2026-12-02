// Scheduled regression uses only the same main-only isolated QA identity.
// Do not extend the release-evidence/production workflow authorization.
export function protectedQaEvent(env=process.env){
 if(env.GITHUB_EVENT_NAME==='workflow_dispatch')return true;
 return env.GITHUB_EVENT_NAME==='schedule'&&env.WEEKLY_REGRESSION==='true'&&
  env.GITHUB_ACTIONS==='true'&&env.GITHUB_REPOSITORY==='hakaru4i-afk/freight-quotes-web'&&
  env.GITHUB_REF==='refs/heads/main'&&
  env.GITHUB_WORKFLOW_REF==='hakaru4i-afk/freight-quotes-web/.github/workflows/isolated-qa-oidc-browser.yml@refs/heads/main'&&
  env.GITHUB_ACTOR==='hakaru4i-afk'&&env.GITHUB_ACTOR_ID==='349383214'&&env.GITHUB_TRIGGERING_ACTOR==='hakaru4i-afk';
}
