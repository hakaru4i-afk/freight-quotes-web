import {test} from 'node:test';
import assert from 'node:assert/strict';
import {provisionTask25Route} from '../scripts/release/locked-qa-task25-route.mjs';
import {task25} from '../scripts/release/locked-qa-task25.mjs';
import {digest} from '../scripts/release/locked-release.mjs';
const lock={frontendSha:task25.frontendSha,backendSha:task25.backendSha};
const files=new Map([['index.ts',Buffer.from('fixture')],['deno.json',Buffer.from('{}')]]);
const proof={sourceCommit:lock.backendSha,entrySha256:digest(files.get('index.ts')),configSha256:digest(files.get('deno.json')),fqR01SchemaRequired:false,rfqSchemaRequired:false};
test('creates only the dedicated endpoint, reads back package and denies anonymous access',async()=>{
 const id='00000000-0000-0000-0000-000000000001';let deployed=false;
 const fetcher=async (input,options)=>{
  const url=new URL(input);
  assert.ok(url.href.includes(task25.project));
  assert.ok(!url.pathname.includes('rc20261110'));
  if(url.pathname.endsWith('/deploy')){
   assert.equal(url.searchParams.get('slug'),task25.api);
   assert.equal(JSON.parse(options.body.get('metadata')).name,task25.api);
   deployed=true;return Response.json({slug:task25.api,id,version:1,verify_jwt:false,status:'ACTIVE',ezbr_sha256:'a'.repeat(64)},{status:201});
  }
  assert.ok(url.pathname.includes(task25.api));
  if(url.pathname.endsWith('/health'))return Response.json({ok:true,projectRef:task25.project,environment:'staging',qaRun:task25.runtimeRun,qaGatewayRun:task25.gatewayRun,backendSha:lock.backendSha,qaDataSchema:task25.schema,qaStorageBucket:task25.bucket,legacyQaSchemaReady:true,deploymentId:task25.project+'_'+id+'_1'});
  if(url.pathname.endsWith('owner-register-execution'))return new Response(null,{status:401});
  if(url.pathname.endsWith('/body')){
   const form=new FormData();
   for(const [name,bytes] of files)form.append('file',new Blob([bytes]),name);
   return new Response(form);
  }
  return deployed?Response.json({slug:task25.api,id,version:1,verify_jwt:false,status:'ACTIVE',ezbr_sha256:'a'.repeat(64)}):new Response(null,{status:404});
 };
 assert.equal((await provisionTask25Route(lock,proof,files,'fixture',{fetcher})).function,task25.api);
 assert.equal((await provisionTask25Route(lock,proof,files,'fixture',{fetcher})).function,task25.api);
});
test('rejects a foreign pair and changed package before provider requests',async()=>{
 const fetcher=()=>assert.fail('provider request');
 await assert.rejects(provisionTask25Route({...lock,frontendSha:'e'.repeat(40)},proof,files,'fixture',{fetcher}),/NOT_AUTHORIZED/);
 await assert.rejects(provisionTask25Route(lock,{...proof,entrySha256:'e'.repeat(64)},files,'fixture',{fetcher}),/PACKAGE_MISMATCH/);
});
test('full-run attestation refuses an absent dedicated API without creating it',async()=>{
 const {attestTask25Route}=await import('../scripts/release/locked-qa-task25-route.mjs');
 let reads=0;
 const fetcher=async (input,options)=>{
  assert.equal(options.method,undefined);
  assert.equal(new URL(input).pathname.split('/').at(-1),task25.api);
  reads++;
  return new Response(null,{status:404});
 };
 await assert.rejects(attestTask25Route(lock,proof,'fixture',fetcher),/DEDICATED_API_NOT_DEPLOYED/);
 assert.equal(reads,1);
});

test('matching SHA never selects the dedicated FULL route without a protected standalone dispatch', async ()=>{
 const {task25FullRequested}=await import('../scripts/release/locked-qa-task25-mode.mjs');
 const repository='hakaru4i-afk/freight-quotes-web';
 const context={QA_TASK25_FULL_REQUESTED:'true',FREIGHT_QA_BROKER_WINDOW:'task25-full',GITHUB_ACTIONS:'true',GITHUB_REPOSITORY:repository,
  GITHUB_WORKFLOW_REF:repository+'/.github/workflows/isolated-qa-oidc-browser.yml@refs/heads/main',
  GITHUB_JOB:'real-qa',GITHUB_REF:'refs/heads/main',GITHUB_EVENT_NAME:'workflow_dispatch',
  GITHUB_ACTOR:'hakaru4i-afk',GITHUB_ACTOR_ID:'349383214',GITHUB_TRIGGERING_ACTOR:'hakaru4i-afk'};
 assert.equal(task25FullRequested(lock,{}),false);
 assert.equal(task25FullRequested(lock,{...context,QA_TASK25_FULL_REQUESTED:'false'}),false);
 assert.equal(task25FullRequested(lock,context),true);
 for(const change of [{GITHUB_EVENT_NAME:'schedule'},{GITHUB_JOB:'maintenance'},{GITHUB_REF:'refs/heads/dev'},
  {GITHUB_TRIGGERING_ACTOR:'other'},{GITHUB_ACTOR_ID:'0'},{GITHUB_WORKFLOW_REF:'other'},
  {FREIGHT_QA_BROKER_WINDOW:''},{FREIGHT_QA_BROKER_WINDOW:'task25-prepare'},
  {FREIGHT_QA_BROKER_WINDOW:'task25-probe'},{FREIGHT_QA_BROKER_WINDOW:'TASK25-FULL'}])
  assert.throws(()=>task25FullRequested(lock,{...context,...change}),/TASK25_EXPLICIT_PROTECTED_FULL_REQUIRED/);
 assert.throws(()=>task25FullRequested({...lock,frontendSha:'0'.repeat(40)},context),/TASK25_EXPLICIT_PROTECTED_FULL_REQUIRED/);
});

test('broker preparation is limited to exact API and staging slug, never overwrites observed bytes', async ()=>{
 const {prepareTask25Broker}=await import('../scripts/release/locked-qa-task25-broker-deploy.mjs');
 const {readFileSync}=await import('node:fs');
 const id='00000000-0000-0000-0000-000000000001';
 const api={project:task25.project,function:task25.api,qaDataSchema:task25.schema,qaStorageBucket:task25.bucket,
  package:{sourceCommit:lock.backendSha},id,version:1,bundle:'a'.repeat(64),deploymentId:task25.project+'_'+id+'_1'};
 const oldSlug='freight-qa-credential-broker';
 const baseFiles={'index.ts':'entry','deno.json':'{}','policy.mjs':'policy'};
 const data={...baseFiles,'locked-qa-task25.mjs':readFileSync(new URL('../scripts/release/locked-qa-task25.mjs',import.meta.url))};
 const meta=slug=>({slug,id,version:slug===oldSlug?10:1,verify_jwt:false,status:'ACTIVE',ezbr_sha256:'b'.repeat(64)});
 let exists=false,updated=false,posts=0;
 const fetcher=async (input,opts)=>{
  const url=new URL(input);
  assert.equal(url.pathname.split('/')[3],task25.project);
  if(opts.method==='POST'){
   posts++;
   assert.equal(url.searchParams.get('slug'),task25.broker);
   assert.equal(JSON.parse(opts.body.get('metadata')).name,task25.broker);
   assert.equal(opts.body.getAll('file').length,4);
   exists=true;
   return Response.json(meta(task25.broker),{status:201});
  }
  const [,slug,end]=url.pathname.match(/functions\/([^/]+)(?:\/(body))?$/);
  assert.ok([oldSlug,task25.broker].includes(slug));
  if(slug===task25.broker&&!exists)return new Response(null,{status:404});
  if(!end)return Response.json(meta(slug));
  const form=new FormData();
  for(const [name,bytes] of Object.entries(slug===oldSlug?baseFiles:data))
    form.append('file',new Blob([updated&&slug===task25.broker&&name==='index.ts'?'different':bytes]),name);
  return new Response(form);
 };
 const install=await prepareTask25Broker(lock,'fixture',{fetcher,builder:src=>src.files});
 await assert.rejects(install({...api,function:'freight-api'}),/API_ATTESTATION_REQUIRED/);
 await assert.rejects(install(api,{attestOnly:true}),/BROKER_NOT_DEPLOYED/);
 assert.equal(posts,0);
 assert.equal((await install(api)).slug,task25.broker);
 assert.equal((await install(api,{attestOnly:true})).version,1);
 assert.equal(posts,1);
 updated=true;
 await assert.rejects(install(api),/EXISTING_BYTES_DIFFER/);
 assert.equal(posts,1);
});

test('a concurrent provider mutation cannot substitute a deployment for the create receipt',async()=>{
 const base={slug:task25.api,version:1,verify_jwt:false,status:'ACTIVE',ezbr_sha256:'a'.repeat(64)};
 let post=0;
 const fetcher=async(input,opts)=>{
  if(opts.method==='POST') {post++;return Response.json({...base,id:'00000000-0000-0000-0000-000000000001'},{status:201});}
  if(!post)return new Response(null,{status:404});
  return Response.json({...base,id:'00000000-0000-0000-0000-000000000002'});
 };
 await assert.rejects(provisionTask25Route(lock,proof,files,'fixture',{fetcher}),/CREATED_RECEIPT_MISMATCH/);
 assert.equal(post,1);
});
test('minimal POST receipt requires strict GET and package readback',async()=>{
 const id='00000000-0000-0000-0000-000000000001';let deployed=false;
 const fetcher=async (input,options)=>{
  const url=new URL(input);
  assert.ok(url.href.includes(task25.project));
  assert.ok(!url.pathname.includes('rc20261110'));
  if(url.pathname.endsWith('/deploy')){
   assert.equal(url.searchParams.get('slug'),task25.api);
   assert.equal(JSON.parse(options.body.get('metadata')).name,task25.api);
   deployed=true;return Response.json({slug:task25.api,id,version:1,status:'ACTIVE'},{status:201});
  }
  assert.ok(url.pathname.includes(task25.api));
  if(url.pathname.endsWith('/health'))return Response.json({ok:true,projectRef:task25.project,environment:'staging',qaRun:task25.runtimeRun,qaGatewayRun:task25.gatewayRun,backendSha:lock.backendSha,qaDataSchema:task25.schema,qaStorageBucket:task25.bucket,legacyQaSchemaReady:true,deploymentId:task25.project+'_'+id+'_1'});
  if(url.pathname.endsWith('owner-register-execution'))return new Response(null,{status:401});
  if(url.pathname.endsWith('/body')){
   const form=new FormData();
   for(const [name,bytes] of files)form.append('file',new Blob([bytes]),name);
   return new Response(form);
  }
  return deployed?Response.json({slug:task25.api,id,version:1,verify_jwt:false,status:'ACTIVE',ezbr_sha256:'a'.repeat(64)}):new Response(null,{status:404});
 };
 assert.equal((await provisionTask25Route(lock,proof,files,'fixture',{fetcher})).function,task25.api);
 assert.equal((await provisionTask25Route(lock,proof,files,'fixture',{fetcher})).function,task25.api);
});

test('seed settings are isolated and failure never falls back to the shared environment',async()=>{
 const {readTask25SupportSeed}=await import('../scripts/release/task25-support-seed-reader.mjs');
 let reads=0;
 const seed='ab'.repeat(32);
 const db={savepoint:fn=>fn({unsafe:async query=>{
  assert.match(query,/FROM freight_qa_task25dec10\.task25_support_fingerprint_seed WHERE singleton AND current_user/);
  reads++;return [{seed}];
 }})};
 assert.equal(await readTask25SupportSeed(db,task25.schema,'production',task25.api),'');
 assert.equal(await readTask25SupportSeed(db,'freight_qa_rc20261110','staging',task25.api),'');
 assert.equal(await readTask25SupportSeed(db,task25.schema,'staging',task25.broker),'');
 assert.equal(reads,0);
 assert.equal(await readTask25SupportSeed(db,task25.schema,'staging',task25.api),seed);
 for(const rows of [[],[{seed:'wrong'}],[{seed},{seed}]]){
  assert.equal(await readTask25SupportSeed({savepoint:fn=>fn({unsafe:async()=>rows})},task25.schema,'staging',task25.api),'');
 }
 assert.equal(await readTask25SupportSeed({savepoint:async()=>{throw Error('no access');}},task25.schema,'staging',task25.api),'');
});

test('seed carry accepts only the pinned API transition, never changes to broker, assets or source',async()=>{
 const {seedUpgrade,verifySeedUpgradeRuntime}=await import('../scripts/release/task25-support-seed-transition.mjs');
 const make=(ref,bundle)=>({version:ref.version,bundle,qaEntrySha256:ref.entry,qaInputSha256:ref.input,
  deployment:{project:task25.project,function:task25.api,id:seedUpgrade.id,version:ref.version,bundle},
  broker:{version:1},activeRuntimePair:{assets:{'app.js':'a'},apiVersion:ref.version,apiBundleSha256:bundle,
   apiDeploymentId:[task25.project,seedUpgrade.id,ref.version].join('_')},qaDataSchema:task25.schema,
  frontendSha:task25.frontendSha,backendSha:task25.backendSha,observedAt:'2026-12-13T10:00:00Z'});
 const old=make(seedUpgrade.before,seedUpgrade.before.bundle), current=make(seedUpgrade.after,'8'.repeat(64));
 assert.doesNotThrow(()=>verifySeedUpgradeRuntime(old,current));
 for(const patch of [
  {broker:{version:2}},{frontendSha:'9'.repeat(40)},{qaDataSchema:'freight'},
  {qaInputSha256:'0'.repeat(64)},{qaEntrySha256:seedUpgrade.before.entry},
  {activeRuntimePair:{...current.activeRuntimePair,assets:{'app.js':'different'}}},
  {deployment:{...current.deployment,id:'different'}},{version:3},
 ]){
  assert.throws(()=>verifySeedUpgradeRuntime(old,{...current,...patch}));
 }
});

test('followup binds v2 history and v3 reviewed bytes without changing the broker',async()=>{
 const {seedUpgrade,followupUpgrade,task25UpgradeForProof,upgradeBaseline,reconstructSeedV2Runtime,verifySeedUpgradeRuntime}=await import('../scripts/release/task25-support-seed-transition.mjs');
 const proof={sourceCommit:task25.backendSha,qaInputSha256:followupUpgrade.after.input,entrySha256:followupUpgrade.after.entry,configSha256:followupUpgrade.config};
 assert.equal(task25UpgradeForProof(proof),followupUpgrade);
 assert.equal(task25UpgradeForProof({...proof,entrySha256:seedUpgrade.after.entry}),undefined);
 const metadata={slug:task25.api,id:followupUpgrade.id,version:2,status:'ACTIVE',verify_jwt:false,ezbr_sha256:followupUpgrade.before.bundle};
 assert.ok(upgradeBaseline(metadata,followupUpgrade));
 for(const change of [{version:1},{id:'other'},{ezbr_sha256:'1'.repeat(64)},{verify_jwt:true}])
  assert.equal(upgradeBaseline({...metadata,...change},followupUpgrade),false);
 const make=(ref,bundle)=>({version:ref.version,bundle,qaEntrySha256:ref.entry,qaInputSha256:ref.input,
  deployment:{project:task25.project,function:task25.api,id:seedUpgrade.id,version:ref.version,bundle},
  broker:{version:1},activeRuntimePair:{assets:{'app.js':'a'},apiVersion:ref.version,apiBundleSha256:bundle,
   apiDeploymentId:[task25.project,seedUpgrade.id,ref.version].join('_')},qaDataSchema:task25.schema,
  frontendSha:task25.frontendSha,backendSha:task25.backendSha,observedAt:'2026-12-13T10:00:00Z'});
 const old=make(seedUpgrade.before,seedUpgrade.before.bundle);
 assert.deepEqual(reconstructSeedV2Runtime(old),make(followupUpgrade.before,followupUpgrade.before.bundle));
 const next=make(followupUpgrade.after,'8'.repeat(64));
 verifySeedUpgradeRuntime(old,next);
 for(const change of [{broker:{version:2}},{qaDataSchema:'freight'},{qaEntrySha256:seedUpgrade.after.entry},
  {qaInputSha256:'2'.repeat(64)},{bundle:followupUpgrade.before.bundle}])
  assert.throws(()=>verifySeedUpgradeRuntime(old,{...next,...change}));
});
