import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {protectedContext, readinessReceipt} from './backup-maintenance-authenticated.e2e.mjs';

const env = {GITHUB_ACTIONS:'true',GITHUB_EVENT_NAME:'workflow_dispatch',
 GITHUB_REPOSITORY:'hakaru4i-afk/freight-quotes-web',GITHUB_REF:'refs/heads/main',
 GITHUB_WORKFLOW_REF:'hakaru4i-afk/freight-quotes-web/.github/workflows/isolated-qa-oidc-browser.yml@refs/heads/main',
 GITHUB_ACTOR:'hakaru4i-afk',GITHUB_TRIGGERING_ACTOR:'hakaru4i-afk',GITHUB_ACTOR_ID:'349383214',GITHUB_RUN_ID:'123'};

test('accepts only a manual owner run of the protected main workflow',()=>{
 assert.doesNotThrow(()=>protectedContext(env));
 for (const [k,v] of [['GITHUB_EVENT_NAME','pull_request'],['GITHUB_REF','refs/heads/topic'],
  ['GITHUB_TRIGGERING_ACTOR','bot'],['GITHUB_REPOSITORY','fork/example'],['GITHUB_WORKFLOW_REF','alternate'],
  ['GITHUB_RUN_ID','not-an-id']]) assert.throws(()=>protectedContext({...env,[k]:v}));
});
test('readiness cannot name a different project, a production pair or invalid source',()=>{
 const pair={environment:'staging',productionAuthorized:false,apiProject:'ibclzdkxiozbzmniiygv',
   apiFunction:'freight-api-qa-rc20261110',frontendSha:'a'.repeat(40),backendSha:'b'.repeat(40)};
 const receipt=readinessReceipt(env,pair);
 assert.deepEqual(Object.keys(receipt).sort(),['backendSha','frontendSha','project','purpose','readyAt','runId']);
 assert.equal(receipt.project,pair.apiProject);
 for(const [k,v] of [['environment','production'],['productionAuthorized',true],['apiProject','another'],['frontendSha','main']])
   assert.throws(()=>readinessReceipt(env,{...pair,[k]:v}));
});

test('GitHub wrapper writes an exact numeric exit status, preserving failures', () => {
 const workflow=readFileSync(new URL('../.github/workflows/isolated-qa-oidc-browser.yml',import.meta.url),'utf8');
 const writer=workflow.split('\n').find(line=>line.includes('> "$d/exit.tmp"'));
 assert.ok(writer);
 const format=writer.match(/printf '([^']+)' "\$rc" > "\$d\/exit\.tmp"/)?.[1];
 assert.equal(format,'%s');
 for(const code of [0,1,124]){
   const r=spawnSync('bash',['-c','printf "$1" "$2"','_',format,String(code)],{encoding:'utf8'});
   assert.equal(r.status,0);
   assert.equal(r.stdout,String(code));
 }
});
