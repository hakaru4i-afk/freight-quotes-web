import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {hostedSqlProvider,runHostedSchemaProvision} from '../scripts/release/task-hosted-provision.mjs';
const frontend='hakaru4i-afk/freight-quotes-web',backend='hakaru4i-afk/freight-quotes',workflow='.github/workflows/isolated-qa-oidc-browser.yml';
const sh=c=>c.repeat(40);
const env={GITHUB_ACTIONS:'true',GITHUB_REPOSITORY:frontend,GITHUB_REF:'refs/heads/main',GITHUB_WORKFLOW_REF:frontend+'/'+workflow+'@refs/heads/main',GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_ACTOR:'hakaru4i-afk',GITHUB_ACTOR_ID:'349383214',GITHUB_TRIGGERING_ACTOR:'hakaru4i-afk',GITHUB_JOB:'individual-task-provision',GITHUB_SHA:sh('a'),GITHUB_RUN_ID:'123',GITHUB_RUN_ATTEMPT:'1'};
const scope={kind:'protected-individual-provision-scope-v1',id:'P0-430',revision:'r1',frontendSha:sh('b'),backendSha:sh('c'),backendBaseSha:sh('d'),workflowSha:env.GITHUB_SHA,runId:123,attempt:1,sourceDigest:'f'.repeat(64),scopeVerified:true,qaAccepted:false,mergeAuthorized:false,releaseAuthorized:false};
test('management SQL adapter uses only the existing staging endpoint and never retries a write',async()=>{
 let calls=0;
 const provider=hostedSqlProvider('fixture-credential',async(url,options)=>{
  calls++;assert.equal(url,'https://api.supabase.com/v1/projects/ibclzdkxiozbzmniiygv/database/query');
  assert.equal(options.method,'POST');assert.equal(options.redirect,'error');
  const body=JSON.parse(options.body);assert.equal(body.query,'BEGIN; ROLLBACK;');assert.equal(body.read_only,false);
  throw Error('uncertain');
 });
 await assert.rejects(()=>provider({project:'ooclsrndeygojtofuyte',query:'BEGIN; ROLLBACK;',readOnly:false}),/TASK_PROVISION_PROVIDER_TARGET_INVALID/);assert.equal(calls,0);
 await assert.rejects(()=>provider({project:'ibclzdkxiozbzmniiygv',query:'BEGIN; ROLLBACK;',readOnly:false}),/TASK_PROVISION_PROVIDER_REQUEST_UNCERTAIN/);assert.equal(calls,1);
});
test('provision adapter refuses candidate checkout, untrusted origin, missing helper and false evidence',async()=>{
 const cases=[
 ['valid',()=>{},null,1],
 ['wrong branch',x=>x.env.GITHUB_REF='refs/heads/feature','TASK_PROVISION_PROTECTED_JOB_REQUIRED',0],
 ['wrong job',x=>x.env.GITHUB_JOB='other','TASK_PROVISION_PROTECTED_JOB_REQUIRED',0],
 ['wrong scope attempt',x=>x.scope.attempt=2,'TASK_PROVISION_SCOPE_INVALID',0],
 ['unprotected backend',x=>x.unprotected=true,'TASK_PROVISION_TRUSTED_BACKEND_CHECKOUT_REQUIRED',0],
 ['candidate checkout',x=>x.head=x.scope.backendSha,'TASK_PROVISION_TRUSTED_BACKEND_CHECKOUT_REQUIRED',0],
 ['dirty checkout',x=>x.dirty=true,'TASK_PROVISION_TRUSTED_BACKEND_CHECKOUT_REQUIRED',0],
 ['missing installed helper',x=>x.missing=true,'TASK_PROVISION_TRUSTED_IMPLEMENTATION_NOT_INSTALLED',1],
 ['fake runtime acceptance',x=>x.fake=true,'TASK_PROVISION_RECEIPT_INVALID',1]
 ];
 for(const [name,mutate,error,loads] of cases){
  const x={env:{...env},scope:{...scope},head:scope.backendBaseSha};mutate(x);let actual=null,result,loaded=0;
  try{result=await runHostedSchemaProvision({...x,event:{},gitHead:()=>x.head,gitClean:()=>!x.dirty,readGitHub:async(repo,path)=>{assert.equal(repo,backend);assert.equal(path,'branches/main');return {protected:!x.unprotected,protection:{enabled:!x.unprotected},commit:{sha:scope.backendBaseSha}}},queryProvider:async()=>[],loadProvisioner:async()=>{loaded++;if(x.missing)return undefined;return async ({trustedBackendSha})=>{assert.equal(trustedBackendSha,scope.backendBaseSha);return {...scope,kind:'hosted-individual-schema-v1',runId:'123',schemaProvisioned:true,storageProvisioned:false,runtimeAccepted:!!x.fake};};}});}catch(e){actual=e.message;}
  assert.equal(actual,error,name);assert.equal(loaded,loads,name);
  if(!error)assert.equal(result.runtimeAccepted,false);
 }
});
test('protected provisioning workflow uses trusted base, no write or OIDC permissions and no release path',()=>{
 const source=readFileSync(new URL('../.github/workflows/isolated-qa-oidc-browser.yml',import.meta.url),'utf8');
 const job=source.split('  individual-task-provision:\n')[1].split('  real-qa:\n')[0];
 assert.ok(job.includes("github.ref == 'refs/heads/main'")&&job.includes('ref: ${{ steps.scope.outputs.backend_base }}')&&job.includes('path: trusted-backend'));
 assert.ok(!/id-token:\s*write|contents:\s*write|pull-requests:\s*write|release-lock|candidate-web/.test(job));
 assert.ok(source.includes("!(inputs.diagnostic_mode == 'individual_qa')"));
});

test('individual acceptance cannot occupy or cancel the existing shared release lease',()=>{
 const source=readFileSync(new URL('../.github/workflows/isolated-qa-oidc-browser.yml',import.meta.url),'utf8');
 const block=source.match(/^concurrency:\n((?:  [^\n]*\n)+)/m)?.[1]||'';
 const expression=block.match(/^  group: \$\{\{ (.*?) \}\}$/m)?.[1];
 assert.equal(expression,"github.event_name == 'workflow_dispatch' && (inputs.diagnostic_mode == 'individual_scope' || inputs.diagnostic_mode == 'individual_gate' || inputs.diagnostic_mode == 'individual_qa') && format('owner-individual-task-{0}', github.run_id) || 'owner-portal-production-release'");
 assert.match(block,/^  cancel-in-progress: false$/m);
 const shared=source.split('  real-qa:\n')[1].split('\n    environment:')[0];
 for(const mode of ['individual_scope','individual_gate','individual_qa'])assert.ok(shared.includes("!(inputs.diagnostic_mode == '"+mode+"')"));
});
