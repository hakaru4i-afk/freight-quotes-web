import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import test from 'node:test';
import {compileOwnerDispatchFixture,installOwnerDispatchFixture} from './maintenance-provider-owner-dispatch-fixture.mjs';

const directory=process.env.OWNER_RECEIVER_FIXTURE_PACKAGE_DIR;
const catalogueProofFile=process.env.OWNER_RECEIVER_FIXTURE_CATALOGUE_PROOF;
const slug='freight-owner-dispatch-receiver-fixture-qa';
const project='ibclzdkxiozbzmniiygv';
const existing={slug:'freight-api-qa-rc20261110',id:'existing',version:98,status:'ACTIVE'};
const bundle='e1c19d4485329f1ef137424df2fc56faa3020e106954e7213902e4b36afe7f26';
const catalogueProofSourceCommit='0d9edb44a83b2b18838f48675320ff4685601497';
const catalogueProofSha256='3f4f32647db41167c4d732d7f1aa981ac87df4c3b47fc57236f7f26843095bd5';
const env={GITHUB_ACTIONS:'true',GITHUB_REPOSITORY:'hakaru4i-afk/freight-quotes-web',GITHUB_REPOSITORY_ID:'1437417858',
  GITHUB_WORKFLOW_REF:'hakaru4i-afk/freight-quotes-web/.github/workflows/isolated-owner-receiver-fixture.yml@refs/heads/main',
  GITHUB_JOB:'provider-owner-receiver-fixture-install',GITHUB_REF:'refs/heads/main',GITHUB_REF_PROTECTED:'true',
  GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_ACTOR:'hakaru4i-afk',GITHUB_ACTOR_ID:'349383214',
  GITHUB_TRIGGERING_ACTOR:'hakaru4i-afk',RUNNER_ENVIRONMENT:'github-hosted',GITHUB_RUN_ATTEMPT:'1',
  GITHUB_SHA:'a'.repeat(40),GITHUB_RUN_ID:'52583265795',SUPABASE_ACCESS_TOKEN:'synthetic-management-token',
  FQ_TASK25_DB_READ_TOKEN:'synthetic-catalogue-token'};
const event={ref:'main',inputs:{mode:'install'}};
const schemaRow={owner:true,isolated_policies:true,restricted_runner:true,restricted_seed:true,narrow_grants:true,
  private_schema:true,single_table:true,plain_table:true,initial_markers:true,database_oid:'5',
  schema_oid:'123',table_oid:'124',runner_oid:'125',seed_oid:'126'};
const schema='freight_qa_ownerdispatch20261229';
const provisioningReceipt={status:'OWNER_DISPATCH_FIXTURE_PROVISION_CONFIRMED',edgeInstalled:false,productionAuthorized:false,
  project,schema,initialMarkers:true,migrationName:'qa_owner_dispatch_receiver_fixture_20261229',migrationVersion:'20261229192205',
  databaseOid:'5',plan:{databaseOid:'5'},oids:{schema_oid:'123',table_oid:'124',runner_oid:'125',seed_oid:'126'}};
const created={slug,name:slug,id:'aa08ed8d-4c12-4aa3-8db9-4c613aad359e',version:7,status:'ACTIVE',
  verify_jwt:false,import_map:false,entrypoint_path:'index.ts',import_map_path:null};

async function installInputs() {
  return {proof:JSON.parse(await readFile(join(directory,'package-proof.json'),'utf8')),
    entry:await readFile(join(directory,'index.ts')),
    catalogueProofSql:await readFile(catalogueProofFile),provisioningReceipt,env,event};
}

test('invalid packages never reach the provider',async()=>{
  const unexpected=async()=>assert.fail('provider request before package verification');
  await assert.rejects(compileOwnerDispatchFixture({proof:null,entry:Buffer.alloc(0),token:'fixture',fetcher:unexpected}),/PACKAGE_MISMATCH/);
  await assert.rejects(compileOwnerDispatchFixture({proof:null,entry:Buffer.alloc(0),token:'',fetcher:unexpected}),/TOKEN_MISSING/);
});

test('the exact private fixture package uses only the QA bundle-only endpoint and preserves the catalogue',
  {skip:!directory},async()=>{
    const proof=JSON.parse(await readFile(join(directory,'package-proof.json'),'utf8'));
    const entry=await readFile(join(directory,'index.ts'));
    for (const drift of [false,true]) {
      const calls=[];
      const compile=compileOwnerDispatchFixture({proof,entry,token:'fixture',fetcher:async(url,request)=>{
        calls.push(request.method);
        assert.equal(request.redirect,'error');
        const requested=new URL(url);
        assert.equal(requested.host,'api.supabase.com');
        assert.ok(requested.pathname.startsWith('/v1/projects/'+project+'/functions'));
        if(request.method==='GET'){
          assert.equal(request.body,undefined);
          return Response.json([drift&&calls.length===3?{...existing,version:99}:existing]);
        }
        assert.equal(request.method,'POST');
        assert.equal(requested.pathname,'/v1/projects/'+project+'/functions/deploy');
        assert.deepEqual([...requested.searchParams],[['slug',slug],['bundleOnly','1']]);
        assert.deepEqual(JSON.parse(request.body.get('metadata')),{name:slug,entrypoint_path:'index.ts',verify_jwt:false});
        assert.deepEqual(Buffer.from(await request.body.get('file').arrayBuffer()),entry);
        return Response.json({slug,name:slug,id:'fixture-bundle',version:1,verify_jwt:false,import_map:false,ezbr_sha256:'b'.repeat(64)});
      }});
      if(drift) await assert.rejects(compile,/CATALOGUE_CHANGED/);
      else {
        const result=await compile;
        assert.equal(result.status,'OWNER_RECEIVER_FIXTURE_COMPILE_ONLY');
        assert.equal(result.productionAuthorized,false);
        assert.equal(result.existingFunctions,1);
      }
      assert.deepEqual(calls,['GET','POST','GET']);
    }
    let reads=0;
    await assert.rejects(compileOwnerDispatchFixture({proof,entry,token:'fixture',fetcher:async(_url,request)=>{
      reads++;
      assert.equal(request.method,'GET');
      return Response.json([{slug,id:'unexpected-existing-function'}]);
    }}),/SLUG_ALREADY_EXISTS/);
    assert.equal(reads,1);
  });

test('fixture installation refuses other jobs, reruns, callers, refs and modes before provider operations',async()=>{
  const unexpected=async()=>assert.fail('provider request before protected install context');
  for(const override of [{GITHUB_JOB:'provider-owner-receiver-fixture-bundle'},{GITHUB_RUN_ATTEMPT:'2'},
    {GITHUB_REF_PROTECTED:'false'},{GITHUB_ACTOR_ID:'1'},{GITHUB_TRIGGERING_ACTOR:'someone-else'},
    {RUNNER_ENVIRONMENT:'self-hosted'},{GITHUB_EVENT_NAME:'pull_request'}]){
    await assert.rejects(installOwnerDispatchFixture({env:{...env,...override},event,fetcher:unexpected}),/INSTALL_CONTEXT_REQUIRED/);
  }
  await assert.rejects(installOwnerDispatchFixture({env,event:{...event,inputs:{mode:'install',project}},fetcher:unexpected}),
    /INSTALL_CONTEXT_REQUIRED/);
});

function installationProvider(entry,{scenario='success'}={}) {
  const calls=[];
  const writes=[];
  let written=false,sourceRead=false;
  const live=scenario==='legacy-version-zero'?{slug,name:slug,id:created.id,version:0,status:'ACTIVE'}:created;
  const fetcher=async (url,request)=>{
    const target=new URL(url),root='/v1/projects/'+project;
    calls.push(target.pathname.replace(root,''));
    assert.ok(target.pathname.startsWith(root));
    assert.equal(target.host,'api.supabase.com');
    assert.equal(request.redirect,'error');
    assert.equal(request.cache,'no-store');
    if(target.pathname===root+'/database/query/read-only'){
      assert.equal(request.headers.Authorization,'Bearer synthetic-catalogue-token');
      assert.equal(request.method,'POST');
      const body=JSON.parse(request.body);
      assert.deepEqual(Object.keys(body),['query','disable_statement_timeout']);
      assert.equal(body.disable_statement_timeout,false);
      assert.match(body.query,/^WITH reviewed AS \(/);
      assert.match(body.query,/pg_catalog\.pg_trigger/);
      assert.match(body.query,/FROM pg_catalog\.pg_roles/);
      assert.match(body.query,/AS restricted_seed/);
      assert.match(body.query,/s\.oid::text AS seed_oid/);
      assert.match(body.query,/owner-dispatch-receiver-epoch:v1.*value='1'/);
      assert.match(body.query,/AS initial_markers/);
      assert.match(body.query,/WHERE n.nspname = 'freight_qa_ownerdispatch20261229'/);
      return Response.json([{...schemaRow,...(scenario==='schema-not-proven'?{restricted_runner:false}:{}),
        ...(scenario==='seed-not-proven'?{restricted_seed:false}:{}),
        ...(scenario==='markers-not-proven'?{initial_markers:false}:{}),
        ...(scenario==='wrong-provisioned-schema'?{schema_oid:'221'}:{}),
        ...(written&&scenario==='runner-replaced'?{runner_oid:'127'}:{}),
        ...(written&&scenario==='seed-replaced'?{seed_oid:'127'}:{})}]);
    }
    assert.equal(request.headers.Authorization,'Bearer synthetic-management-token');
    if(target.pathname===root+'/functions'&&request.method==='POST'){
      assert.equal(target.search,'');
      assert.equal(request.headers['Content-Type'],'application/json');
      assert.deepEqual(JSON.parse(request.body),{slug,name:slug,body:entry.toString('utf8'),verify_jwt:false});
      assert.equal(written,false);
      writes.push(url);
      written=true;
      if(scenario==='ambiguous')throw Error('response lost');
      if(scenario==='concurrent-target')return new Response('Function slug already exists',{status:400});
      // The create acknowledgement need not include status or legacy hashes.
      return Response.json({slug,name:slug,id:scenario==='unknown-return'?'bad-id':live.id,version:live.version},{status:201});
    }
    assert.equal(request.method,'GET');
    if(target.pathname===root+'/functions/'+slug){
      if(scenario==='reserved-target')return Response.json(created);
      if(!written)return new Response(null,{status:404});
      return Response.json({...live,...(scenario==='target-drift'?{id:'40001998-c9bb-4a05-8d86-b9b84ec7cb22'}:{}),
        ...(scenario==='target-drift-after-source'&&sourceRead?{version:live.version+1}:{}),
        ...(scenario==='jwt-enabled'?{verify_jwt:true}:{})});
    }
    if(target.pathname===root+'/functions/'+slug+'/body'){
      sourceRead=true;
      assert.equal(request.headers.Accept,'multipart/form-data');
      assert.equal(request.body,undefined);
      if(scenario==='missing-source')return new Response(null,{status:404});
      if(scenario==='unproved-source-format')return new Response(entry);
      const body=new FormData();
      body.append('metadata','{}');
      const filename='/tmp/user_fn_'+[project,live.id,live.version].join('_')+'/source/index.ts';
      body.append('file',new Blob([scenario==='wrong-source'?Buffer.alloc(entry.length):entry]),filename);
      if(scenario==='extra-source')body.append('file',new Blob(['unexpected']),'deno.json');
      return new Response(body);
    }
    assert.equal(target.pathname,root+'/functions');
    if(!written&&scenario==='listed-target')return Response.json([existing,live]);
    return Response.json(written?[scenario==='catalogue-drift'?{...existing,version:99}:existing,live]:[existing]);
  };
  return {calls,fetcher,writes};
}

test('one legacy create and independent source verification attest a single scoped Edge Function',
  {skip:!directory||!catalogueProofFile},async()=>{
    const inputs=await installInputs();
    for (const [scenario,version] of [['success',7],['legacy-version-zero',0]]) {
      const {calls,fetcher,writes}=installationProvider(inputs.entry,{scenario});
      const result=await installOwnerDispatchFixture({...inputs,fetcher});
      assert.equal(result.status,'OWNER_RECEIVER_FIXTURE_INSTALLED');
      assert.equal(result.id,created.id);
      assert.equal(result.version,version);
      assert.equal(result.bundle,bundle);
      assert.equal(result.compileRunId,52583265794);
      assert.equal(result.catalogueProofSha256,catalogueProofSha256);
      assert.equal(result.sourceReadbackSha256,inputs.proof.entrySha256);
      assert.equal(result.provisionedOids,'5/123/124/125/126');
      assert.equal(result.productionAuthorized,false);
      assert.deepEqual(result.createOnlyProof,{status:'OWNER_RECEIVER_CREATE_ONLY_CONFIRMED',project,
        runId:52589425456,workflowSha:'987e01c5cd3824b5432cbed4ca5499bbf5319cc1',jobId:162726746509,attempt:1,
        collisionStatus:400,existingFunctions:19,probeSlug:'fq-owner-create-proof-9abc95f9c1f0c84386e98d9b',
        probeId:'3fcb9a8c-38e2-40f5-a7d7-533f3add33be',probeRemoved:true,productionAuthorized:false});
      assert.deepEqual(writes,['https://api.supabase.com/v1/projects/'+project+'/functions']);
      assert.deepEqual(calls,['/functions','/functions/'+slug,'/database/query/read-only','/functions',
        '/functions/'+slug,'/functions/'+slug+'/body','/functions/'+slug,'/functions','/database/query/read-only']);
    }
  });

test('changed bytes, role drift, collisions or unknown create block installation without retry or cleanup',
  {skip:!directory||!catalogueProofFile},async()=>{
    const inputs=await installInputs();
    const unexpected=async()=>assert.fail('unguarded provider request');
    await assert.rejects(installOwnerDispatchFixture({...inputs,entry:Buffer.alloc(1),fetcher:unexpected}),/PACKAGE_MISMATCH/);
    await assert.rejects(installOwnerDispatchFixture({...inputs,proof:{...inputs.proof,sourceCommit:catalogueProofSourceCommit},
      fetcher:unexpected}),/PACKAGE_MISMATCH/);
    await assert.rejects(installOwnerDispatchFixture({...inputs,catalogueProofSql:Buffer.from('SELECT true'),
      fetcher:unexpected}),/FIXTURE_PROOF_SOURCE_MISMATCH/);
    await assert.rejects(installOwnerDispatchFixture({...inputs,provisioningReceipt:null,
      fetcher:unexpected}),/PROVISIONING_RECEIPT_REQUIRED/);
    await assert.rejects(installOwnerDispatchFixture({...inputs,env:{...env,FQ_TASK25_DB_READ_TOKEN:env.SUPABASE_ACCESS_TOKEN},
      fetcher:unexpected}),/FIXTURE_SCHEMA_READ_TOKEN_REQUIRED/);
    for(const [scenario,error,creates] of [
      ['schema-not-proven',/FIXTURE_SCHEMA_NOT_PROVEN/,0],['seed-not-proven',/FIXTURE_SCHEMA_NOT_PROVEN/,0],
      ['markers-not-proven',/FIXTURE_SCHEMA_NOT_PROVEN/,0],['wrong-provisioned-schema',/INSTALL_SCHEMA_NOT_PROVISIONED/,0],
      ['reserved-target',/SLUG_ALREADY_EXISTS/,0],['listed-target',/SLUG_ALREADY_EXISTS/,0],
      ['ambiguous',/INSTALL_CREATE_OUTCOME_UNKNOWN/,1],['concurrent-target',/INSTALL_CREATE_OUTCOME_UNKNOWN/,1],
      ['unknown-return',/INSTALL_IDENTITY_UNPROVEN/,1],['jwt-enabled',/INSTALL_IDENTITY_UNPROVEN/,1],
      ['missing-source',/INSTALL_SOURCE_HTTP_404/,1],['unproved-source-format',/INSTALL_SOURCE_FORMAT_INVALID/,1],
      ['wrong-source',/INSTALL_SOURCE_MISMATCH/,1],['extra-source',/INSTALL_SOURCE_PART_INVALID/,1],
      ['target-drift',/INSTALL_READBACK_MISMATCH/,1],['target-drift-after-source',/INSTALL_READBACK_MISMATCH/,1],
      ['catalogue-drift',/INSTALL_CATALOGUE_CHANGED/,1],
      ['runner-replaced',/INSTALL_SCHEMA_CHANGED/,1],['seed-replaced',/INSTALL_SCHEMA_CHANGED/,1]
    ]){
      const mock=installationProvider(inputs.entry,{scenario});
      await assert.rejects(installOwnerDispatchFixture({...inputs,fetcher:mock.fetcher}),error);
      assert.equal(mock.writes.length,creates);
    }
  });
