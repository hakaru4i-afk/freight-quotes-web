import assert from 'node:assert/strict';
import {protectedQaEvent} from './protected-qa-event.mjs';
import {task25,task25DeploymentFromReceipt,task25FunctionUrl} from '../../scripts/release/locked-qa-task25.mjs';

export function protectedQaMutationTarget(receipt,env=process.env){
 const repo='hakaru4i-afk/freight-quotes-web';
 assert.equal(env.GITHUB_ACTIONS,'true');
 assert.equal(env.GITHUB_REPOSITORY,repo);
 assert.ok(protectedQaEvent(env),'PROTECTED_QA_WORKFLOW_REQUIRED');
 assert.equal(env.GITHUB_WORKFLOW_REF,repo+'/.github/workflows/isolated-qa-oidc-browser.yml@refs/heads/main');
 if(env.QA_TASK25_ROUTE==='true'){
  assert.equal(env.GITHUB_REF,'refs/heads/main');
  return {deploymentId:task25DeploymentFromReceipt(receipt),base:task25FunctionUrl(task25.api).origin+'/functions/v1/'+task25.api};
 }
 assert.equal(receipt?.function,'freight-api-qa-rc20261110');
 return {base:'https://'+task25.project+'.supabase.co/functions/v1/'+receipt.function};
}
