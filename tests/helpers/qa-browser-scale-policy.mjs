import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const actors=['owner','carrierA','carrierB','ved','logistic','supplier','supplierB','designer','content','purchasing','certification'];
export function verifyScaleIdentity(env,event){
 assert.equal(env.BROWSER_SCALE_ONLY,'true');
 assert.equal(env.GITHUB_ACTIONS,'true');
 assert.equal(env.GITHUB_EVENT_NAME,'workflow_dispatch');
 assert.equal(env.GITHUB_REF,'refs/heads/main');
 assert.equal(env.GITHUB_REPOSITORY,'hakaru4i-afk/freight-quotes-web');
 assert.equal(env.GITHUB_WORKFLOW_REF,'hakaru4i-afk/freight-quotes-web/.github/workflows/isolated-qa-oidc-browser.yml@refs/heads/main');
 assert.equal(env.GITHUB_ACTOR,'hakaru4i-afk');
 assert.equal(env.GITHUB_TRIGGERING_ACTOR,'hakaru4i-afk');
 assert.equal(env.RUNNER_ENVIRONMENT,'github-hosted');
 assert.equal(event?.inputs?.diagnostic_mode,'browser_scale');
 assert.ok(Object.entries(event.inputs).every(([key,value])=>key==='diagnostic_mode'||['',false,'false',null].includes(value)),'MIXED_BROWSER_SCALE_INPUTS');
}
export function browserScaleConcurrency(env,phase,selected,readEvent=()=>JSON.parse(readFileSync(env.GITHUB_EVENT_PATH,'utf8'))){
 const raw=env.QA_BROWSER_MATRIX_EXPERIMENT;
 if(!raw)return 0;
 verifyScaleIdentity(env,readEvent());
 assert.ok(['1','2','4'].includes(raw),'INVALID_SCALE');
 assert.equal(phase,'cabinet-read');
 assert.equal(env.QA_BROWSER_MATRIX,'true');
 assert.equal(env.QA_BROWSER_PUBLISHED,'true');
 assert.equal(env.QA_SESSIONS_FILE,'/tmp/freight-ci-qa/sessions.json');
 assert.ok(env.QA_LOCKED_FRONTEND_DIR&&env.QA_BROWSER_BACKEND_PROOF_FILE);
 assert.equal(env.QA_BROWSER_EVIDENCE_DIR,'reports/browser-scale/'+raw);
 assert.deepEqual(selected,actors);
 const permitted=new Set(['QA_BROWSER_MATRIX_EXPERIMENT','QA_BROWSER_MATRIX','QA_BROWSER_PUBLISHED','QA_BROWSER_BACKEND_PROOF_FILE','QA_BROWSER_EVIDENCE_DIR','QA_LOCKED_FRONTEND_DIR','QA_SESSIONS_FILE','QA_SCENARIO_STATE_DIR']);
 for(const [key,value] of Object.entries(env)){
  if(!value||!key.startsWith('QA_')||permitted.has(key)||/^QA_(OWNER|CARRIER_A|CARRIER_B|VED|LOGISTIC|SUPPLIER|SUPPLIER_B|DESIGNER|CONTENT|PURCHASING|CERTIFICATION)_(LOGIN|PASSWORD)$/.test(key))continue;
  throw Error('BROWSER_SCALE_UNREVIEWED_FLAG:'+key);
 }
 return Number(raw);
}
