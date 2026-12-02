import {protectedQaEvent} from './protected-qa-event.mjs';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';

// Repair synthetic credentials only, never production carriers or sticky blocks.
export async function prepareTenderCarrier({actor,login,runtime,env,call}){
 assert.ok(['carrierA','carrierB'].includes(actor),'INVALID_QA_CARRIER');
 assert.equal(login,'rc20261110-'+actor.toLowerCase(),'INVALID_QA_CARRIER_LOGIN');
 assert.equal(env.GITHUB_ACTIONS,'true');
 assert.equal(env.GITHUB_REPOSITORY,'hakaru4i-afk/freight-quotes-web');
 assert.ok(protectedQaEvent(env),'PROTECTED_QA_WORKFLOW_REQUIRED');
 assert.equal(env.GITHUB_WORKFLOW_REF,'hakaru4i-afk/freight-quotes-web/.github/workflows/isolated-qa-oidc-browser.yml@refs/heads/main');
 assert.equal(runtime?.function,'freight-api-qa-rc20261110');
 const path='/api/service-level?login='+encodeURIComponent(login);
 const read=async()=>{const r=await call('owner',path);assert.equal(r.status,200);assert.equal(r.data.policy.login,login);return r.data;};
 const before=await read();
 assert.equal(before.policy.blocked,false,'QA_FIXTURE_STICKY_BLOCK_REQUIRES_REVIEW');
 if(before.policy.tenderEligible===true)return {score:before.policy.score,tenderEligible:true,adjusted:false};
 assert.ok(Number.isInteger(before.policy.score)&&before.policy.score<76,'QA_FIXTURE_UNEXPECTED_INELIGIBILITY');
 assert.ok(Number.isSafeInteger(before.revision)&&before.revision>=0,'INVALID_QA_LEDGER_REVISION');
 const requestId=randomUUID();
 const result=await call('owner','/api/service-level',{login,action:'set_score',value:85,expectedRevision:before.revision,requestId,reason:'Prepare isolated synthetic carrier for tender acceptance'});
 assert.equal(result.status,200,'QA_FIXTURE_SCORE_UPDATE_FAILED');
 const after=await read();
 assert.equal(after.policy.blocked,false);
 assert.equal(after.policy.tenderEligible,true,'QA_FIXTURE_SCORE_UPDATE_NOT_CONFIRMED');
 assert.ok(after.policy.score>=76);
 assert.ok(after.corrections.some(c=>c.id===requestId&&c.action==='set_score'&&c.login===login&&Number(c.value)===85),'QA_FIXTURE_CORRECTION_RECEIPT_MISSING');
 return {initialScore:before.policy.score,score:after.policy.score,tenderEligible:true,adjusted:true};
}
