import assert from 'node:assert/strict';
import test from 'node:test';
import {execFileSync} from 'node:child_process';
import {readFileSync,mkdirSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {deployQa} from '../scripts/release/locked-staging.mjs';
import {digest,qaFunction,qaProject,qaRun} from '../scripts/release/locked-release.mjs';
import {assertQaBeforeDeploy,captureQaRollback,openRollback,requiresHistoricalQaRegion,requiresQaStagingRollback,restoreQaApi,sealRollback} from '../scripts/release/locked-qa-rollback.mjs';
import {matchesTask25Pair,task25} from '../scripts/release/locked-qa-task25.mjs';
import {ownerSingleIntakeScope} from '../scripts/release/locked-qa-owner-staging-lock.mjs';
import {requireGuardedStorageRollback} from '../scripts/release/locked-qa-protected-storage-rollback.mjs';

test('the exact Backend-only SLA fix keeps shared Staging rollback and stays out of the dedicated lane',()=>{
 const pair={frontendSha:task25.frontendSha,backendSha:'e0d4292a9a530631e4686fc0b168601935a7ab2c'};
 assert.equal(requiresQaStagingRollback(pair),true);
 assert.equal(matchesTask25Pair(pair),false);
 assert.equal(requiresQaStagingRollback(task25),true);
 assert.equal(requiresHistoricalQaRegion({...pair,frontendSha:'a'.repeat(40)}),false);
 assert.equal(requiresHistoricalQaRegion({...pair,backendSha:'a'.repeat(40)}),false);
 assert.equal(requiresHistoricalQaRegion(pair),true);
 assert.equal(requiresHistoricalQaRegion(task25),true);
});

test('every validated shared staging pair must retain rollback; invalid inputs cannot qualify',()=>{
 const next={frontendSha:'f4a52bcc9e7f77f60701f7446be67f300b7b91b9',backendSha:'f6988c26bd4440d67fad281379c1426783cea611'};
 assert.equal(requiresQaStagingRollback(next),true);
 assert.equal(requiresQaStagingRollback({...next,frontendSha:'a'.repeat(40)}),true);
 assert.equal(requiresQaStagingRollback({...next,backendSha:'not-a-commit'}),false);
 assert.equal(requiresQaStagingRollback(null),false);
 assert.equal(matchesTask25Pair(next),false);
 assert.equal(requiresHistoricalQaRegion(next),false);
});

test('new exact pair cannot POST a changed QA package without a sealed matching rollback',async()=>{
 const lock={frontendSha:'f4a52bcc9e7f77f60701f7446be67f300b7b91b9',backendSha:'f6988c26bd4440d67fad281379c1426783cea611'};
 const dir=mkdtempSync(join(tmpdir(),'qa-rollback-test-'));
 const original=globalThis.fetch;let writes=0;
 try{
  writeFileSync(join(dir,'index.ts'),'new');writeFileSync(join(dir,'deno.json'),'{}');
  globalThis.fetch=async (url,opts={})=>{
   if(opts.method==='POST'){writes++;throw Error('POST_MUST_NOT_OCCUR');}
   if(String(url).endsWith('/body')){
    const f=new FormData();f.append('file',new Blob(['old']),'index.ts');f.append('file',new Blob(['{}']),'deno.json');return new Response(f);
   }
   return Response.json({slug:qaFunction,status:'ACTIVE',verify_jwt:false});
  };
  await assert.rejects(deployQa(dir,lock,{sourceCommit:lock.backendSha,entrySha256:digest('new'),configSha256:digest('{}')},'test-only'),/QA_ROLLBACK_SNAPSHOT_REQUIRED/);
  await assert.rejects(deployQa(dir,lock,{sourceCommit:lock.backendSha,entrySha256:digest('new'),configSha256:digest('{}')},'test-only',{planned:{sourceCommit:'c'.repeat(40)}}),/QA_ROLLBACK_SNAPSHOT_REQUIRED/);
  assert.equal(writes,0);
 }finally{globalThis.fetch=original;rmSync(dir,{recursive:true,force:true});}
});

const id='0d4cedaf-3bcd-487b-b820-7b6a0b8d5a82';
const settings={slug:qaFunction,name:qaFunction,status:'ACTIVE',id,verify_jwt:false};
const entry='previous-source',candidate='candidate-source',config='{}';
function fixture(){
 let name=entry,version=81,oldSchema=true,writes=0;
 const metadata=async()=>({...settings,version,ezbr_sha256:digest(name),
  entrypoint_path:'/tmp/user_fn_'+qaProject+'_'+id+'_80/source/index.ts',import_map_path:'source/deno.json'});
 const client={metadata,files:async()=>new Map([['index.ts',Buffer.from(name)],['deno.json',Buffer.from(config)]]),
  health:async()=>({ok:true,projectRef:qaProject,qaRun,environment:'staging',deploymentId:[qaProject,id,version].join('_'),
   backendSha:(oldSchema?'a':'b').repeat(40),legacyQaSchemaReady:oldSchema,qaDataSchema:oldSchema?undefined:'another-schema'}),
  deploy:async files=>{writes++;name=files.get('index.ts').toString();version++;oldSchema=true;}};
 return {client,replace:(value,allow=false)=>{name=value;version++;oldSchema=allow;},writes:()=>writes};
}
const planned={entrySha256:digest(candidate),configSha256:digest(config)};
const pause=async()=>{};

test('seals private source and binds it to the same run and credential',async()=>{
 const {client}=fixture();
 const snapshot=await captureQaRollback(client,planned);
 const run={runId:'12',attempt:'1'},token='only-for-test';
 const bytes=sealRollback(snapshot,run,token);
 assert.ok(!bytes.includes(Buffer.from(entry)));
 assert.deepEqual(openRollback(bytes,run,token),snapshot);
 assert.throws(()=>openRollback(bytes,{...run,attempt:'2'},token));
 assert.throws(()=>openRollback(bytes,run,'other'));
});

test('failed staging restores exact previous bytes and health, OK before mutation does not write',async()=>{
 const f=fixture(),snapshot=await captureQaRollback(f.client,planned);
 await assertQaBeforeDeploy(f.client,snapshot);
 assert.equal((await restoreQaApi(f.client,snapshot,{pause})).version,81);
 assert.equal(f.writes(),0);
 f.replace(candidate);
 await assert.rejects(assertQaBeforeDeploy(f.client,snapshot),/CHANGED_SINCE_BACKUP/);
 assert.equal((await restoreQaApi(f.client,snapshot,{pause})).version,83);
 assert.equal(f.writes(),1);
});

test('rejects unknown concurrent deployments and rejects write success with wrong prior schema',async()=>{
 const f=fixture(),snapshot=await captureQaRollback(f.client,planned);
 f.replace('outside');
 await assert.rejects(restoreQaApi(f.client,snapshot,{pause}),/REFUSES_UNKNOWN_PACKAGE/);
 assert.equal(f.writes(),0);
 f.replace(candidate);
 const original=f.client.deploy;
 f.client.deploy=async files=>{await original(files);f.replace(entry);};
 await assert.rejects(restoreQaApi(f.client,snapshot,{pause}),/PREVIOUS_SCHEMA_MISMATCH/);
});

test('a provider 402 stops rollback readback immediately instead of retrying',async()=>{
 const f=fixture(),snapshot=await captureQaRollback(f.client,planned);let reads=0;
 f.client.health=async()=>{reads++;throw Error('QA_ROLLBACK_HEALTH_HTTP_402');};
 await assert.rejects(restoreQaApi(f.client,snapshot,{pause:()=>assert.fail('402 must not be retried')}),/HTTP_402/);
 assert.equal(reads,1);assert.equal(f.writes(),0);
});

test('protected workflow saves encrypted rollback before mutation and covers downstream verification failure',()=>{
 const workflow=readFileSync('.github/workflows/locked-qa-staging.yml','utf8');
 assert.ok(workflow.indexOf('id: rollback_backup')<workflow.indexOf('Require retained rollback artifact')&&workflow.indexOf('Require retained rollback artifact')<workflow.indexOf('prepare-api candidate-backend'));
 assert.match(workflow,/test -s "\$LOCKED_STAGE_DIR\/rollback\.enc"/);
 assert.match(workflow,/ROLLBACK_ARTIFACT: \$\{\{ steps\.rollback_backup\.outputs\.artifact-id \}\}/);
 assert.match(workflow,/^  rollback-api:\n    needs: \[mac-prehost-admission, prepare, deploy, verify\]\n    if: .*needs\.mac-prehost-admission\.result == 'success' && needs\.mac-prehost-admission\.outputs\.admission-digest != ''.*needs\.verify\.result != 'success'/m);
 assert.match(workflow,/path: \|\s*\$\{\{ env.LOCKED_STAGE_DIR \}\}\/rollback.enc/);
});

test('provider file URI accepts exact v81 metadata and preserves rollback bytes',async()=>{
 const f=fixture(),original=f.client.metadata;
 const prefix='file:///tmp/user_fn_'+qaProject+'_'+id+'_80/source/';
 f.client.metadata=async()=>({...await original(),entrypoint_path:prefix+'index.ts',import_map_path:prefix+'deno.json'});
 const snapshot=await captureQaRollback(f.client,planned);
 assert.equal(snapshot.previous.version,81);
 assert.deepEqual(snapshot.files,{'index.ts':Buffer.from(entry).toString('base64'),'deno.json':Buffer.from(config).toString('base64')});
 assert.equal((await restoreQaApi(f.client,snapshot,{pause})).version,81);
 assert.equal(f.writes(),0);
});

test('ordinary staging verifies a successful deploy when the checkpoint is skipped',()=>{
 const workflow=readFileSync('.github/workflows/locked-qa-staging.yml','utf8');
 assert.match(workflow,/^  deploy:\n    needs: \[mac-prehost-admission, prepare, checkpoint-before-pages\]\n    if: .*needs\.mac-prehost-admission\.result == 'success' && needs\.mac-prehost-admission\.outputs\.admission-digest != ''.*inputs\.confirmation == 'STAGING ONLY' && needs\.checkpoint-before-pages\.result == 'skipped'/m);
 assert.match(workflow,/^  verify:\n    needs: \[mac-prehost-admission, deploy\]\n    # [^\n]+\n    if: always\(\) && !cancelled\(\) && needs\.mac-prehost-admission\.result == 'success' && needs\.mac-prehost-admission\.outputs\.admission-digest != '' && needs\.deploy\.result == 'success'$/m);
 const rollback=workflow.slice(workflow.indexOf('  rollback-pages:'),workflow.indexOf('  qa-lock-session-probe:'));
 assert.match(rollback,/verify-rollback-pages recovery-proof\.json\n      - name: Report unsuccessful staging deployment after verified rollback\n        if: inputs.confirmation == 'STAGING ONLY'\n        run: \|\n          echo '::error::STAGING_DEPLOYMENT_REVERTED'\n          exit 1/);
});

test('provider file URI rejects foreign identity, authority, traversal and suffixes before reading files',async()=>{
 const valid='file:///tmp/user_fn_'+qaProject+'_'+id+'_80/source/index.ts';
 for(const entrypoint_path of [
  valid.replace(qaProject,'ooclsrndeygojtofuyte'),valid.replace(id,'1d4cedaf-3bcd-487b-b820-7b6a0b8d5a82'),
  valid.replace('file:///','file://localhost/'),valid.replace('/source/','/source/../source/'),
  valid.replace('index.ts','%69ndex.ts'),valid+'?v=81',valid+'#fragment',valid+'\n',
  valid.replace('_80/','_0/'),valid.replace('index.ts','deno.json')
 ]){
  const f=fixture(),original=f.client.metadata;
  f.client.metadata=async()=>({...await original(),entrypoint_path});
  f.client.files=async()=>assert.fail('provider body must not be read for unreviewed metadata');
  await assert.rejects(captureQaRollback(f.client,planned),/QA_ROLLBACK_UNREVIEWED_PACKAGE_PATH|QA_ROLLBACK_UNSUPPORTED_PACKAGE/);
  assert.equal(f.writes(),0);
 }
});

test('guarded Storage rollback only accepts the reviewed active baseline and its exact archived bytes',()=>{
 const root=mkdtempSync(join(tmpdir(),'qa-guarded-storage-'));
 const git=args=>execFileSync('git',['-C',root,...args],{stdio:'ignore'});
 const origin={scope:ownerSingleIntakeScope};
 const planned={ownerIntakeWorkflowPinsSha256:digest('owner workflow pins'),fqR01SchemaRequired:false};
 const oldApi='reviewed guarded API bytes',oldConfig='{}';
 const review={
  schemaVersion:1,scope:'isolated-storage-all-application-write-rollback',project:qaProject,
  apiFunction:qaFunction,qaRun,frontendSha:'1'.repeat(40),backendSha:'2'.repeat(40),
  apiDeploymentId:[qaProject,id,100].join('_'),apiBundleSha256:digest('guarded provider bundle'),
  entrySha256:digest(oldApi),configSha256:digest(oldConfig),
 };
 const snapshot={
  previous:{...settings,version:100,ezbr_sha256:review.apiBundleSha256},
  health:{backendSha:review.backendSha,legacyQaSchemaReady:true,fqR01SchemaReady:null},
  files:{'index.ts':Buffer.from(oldApi).toString('base64'),'deno.json':Buffer.from(oldConfig).toString('base64')},
  pages:{pair:{environment:'staging',productionAuthorized:false,apiProject:qaProject,apiFunction:qaFunction,
   frontendSha:review.frontendSha,backendSha:review.backendSha,
   apiDeploymentId:review.apiDeploymentId,apiBundleSha256:review.apiBundleSha256}},
 };
 const options={origin,root};
 try{
  git(['init']);
  git(['-c','user.name=Fixture','-c','user.email=fixture@invalid.test','commit','--allow-empty','-m','Unreviewed']);
  assert.throws(()=>requireGuardedStorageRollback(planned,snapshot,options),/REVIEW_REQUIRED/);
  assert.doesNotThrow(()=>requireGuardedStorageRollback({},snapshot,{root}));
  assert.throws(()=>requireGuardedStorageRollback({},snapshot,options),/SCOPE_MISMATCH/);
  assert.throws(()=>requireGuardedStorageRollback(planned,snapshot,{root,origin:{}}),/SCOPE_MISMATCH/);
  mkdirSync(join(root,'release'));
  writeFileSync(join(root,'release','isolated-storage-rollback-review.v1.json'),JSON.stringify(review));
  git(['add','.']);
  git(['-c','user.name=Fixture','-c','user.email=fixture@invalid.test','commit','-m','Review']);
  assert.throws(()=>requireGuardedStorageRollback(planned,snapshot,options),/PROTECTED_MAIN_REQUIRED/);
  git(['update-ref','refs/remotes/origin/main','HEAD']);
  assert.doesNotThrow(()=>requireGuardedStorageRollback(planned,snapshot,options));
  assert.throws(()=>requireGuardedStorageRollback({...planned,fqR01SchemaRequired:true},snapshot,options),
   /LEGACY_SCHEMA_REQUIRED/);
  assert.throws(()=>requireGuardedStorageRollback(planned,{...snapshot,health:{...snapshot.health,
   fqR01SchemaReady:true}},options),/ACTIVE_BASELINE_REQUIRED/);
  assert.throws(()=>requireGuardedStorageRollback(planned,{...snapshot,files:{...snapshot.files,
   'index.ts':Buffer.from('unguarded previous bytes').toString('base64')}},options),/ACTIVE_BASELINE_REQUIRED/);
  assert.throws(()=>requireGuardedStorageRollback(planned,{...snapshot,pages:{pair:{...snapshot.pages.pair,
   backendSha:'c'.repeat(40)}}},options),/ACTIVE_BASELINE_REQUIRED/);
 }finally{rmSync(root,{recursive:true,force:true});}
});

test('guarded Storage rollback cannot deploy an unreviewed archive',async()=>{
 const {client}=fixture();
 const snapshot=await captureQaRollback(client,{...planned,ownerIntakeWorkflowPinsSha256:digest('owner workflow pins'),fqR01SchemaRequired:false});
 const forbidden={metadata:()=>assert.fail('must stop before provider access')};
 await assert.rejects(restoreQaApi(forbidden,snapshot),/QA_GUARDED_STORAGE_ROLLBACK_/);
});
