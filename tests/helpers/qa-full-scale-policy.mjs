import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
export function verifyFullScaleIdentity(env=process.env,event=JSON.parse(readFileSync(env.GITHUB_EVENT_PATH,'utf8'))){
 assert.equal(env.FULL_SCALE_ONLY,'true');assert.equal(env.GITHUB_ACTIONS,'true');
 assert.equal(env.GITHUB_EVENT_NAME,'workflow_dispatch');assert.equal(env.GITHUB_REPOSITORY,'hakaru4i-afk/freight-quotes-web');
 assert.equal(env.GITHUB_REF,'refs/heads/main');assert.equal(env.GITHUB_WORKFLOW_REF,'hakaru4i-afk/freight-quotes-web/.github/workflows/isolated-qa-oidc-browser.yml@refs/heads/main');
 assert.equal(env.GITHUB_ACTOR,'hakaru4i-afk');assert.equal(env.GITHUB_ACTOR_ID,'349383214');assert.equal(env.GITHUB_TRIGGERING_ACTOR,'hakaru4i-afk');assert.equal(env.RUNNER_ENVIRONMENT,'github-hosted');
 assert.equal(event?.inputs?.diagnostic_mode,'full_scale');
 assert.ok(Object.entries(event.inputs).every(([k,v])=>k==='diagnostic_mode'||['',false,'false',null].includes(v)),'MIXED_FULL_SCALE_INPUTS');
}
export function validateBrowserEndpoint(value){
 const u=new URL(value);assert.equal(u.protocol,'ws:');assert.equal(u.hostname,'127.0.0.1');assert.ok(Number(u.port)>0);assert.match(u.pathname,/^\/[a-zA-Z0-9-]+$/);assert.equal(u.username+u.password+u.search+u.hash,'');return value;
}
