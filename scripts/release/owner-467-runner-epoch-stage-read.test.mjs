import assert from 'node:assert/strict';
import test from 'node:test';
import {createOwner467RunnerEpochStageReaders} from './owner-467-runner-epoch-stage-read.mjs';

const project='ibclzdkxiozbzmniiygv';
const schema='freight_qa_rc20261110';
const runtime='freight-api-qa-rc20261110';
const adapter='freight-owner-467-runner-dispatch-qa';
const id='8a0bbb0d-304d-4caf-b63e-595c60efdf47';
const adapterId='5c6fea23-6f15-4104-82e6-a31260ab4aad';
const providerDigest='a'.repeat(64);
const origin='https://api.supabase.com/v1/projects/'+project;
const providerToken='synthetic-provider-token';
const readOnlyToken='synthetic-catalogue-token';
const now=1798603200000;
const rawEntry=new Uint8Array([68,101,110,111,10]);
const core={slug:runtime,id,version:99,status:'ACTIVE',verify_jwt:false,import_map:true,ezbr_sha256:providerDigest,
  entrypoint_path:'source/index.ts',import_map_path:'source/deno.json'};
const legacy={slug:adapter,id:adapterId,version:0,status:'ACTIVE',verify_jwt:false,import_map:false,
  entrypoint_path:'index.ts',import_map_path:null};
const row={database_name:'postgres',database_oid:'5',schema_oid:'123091',settings_oid:'123092',runner_oid:'123093',
  runner_role:schema+'_runner',settings_relation:schema+'.settings',restricted_runner:true,plain_settings:true,settings_visible:true,
  phase:'1',phase_count:'1',epoch:null,epoch_count:'0',dispatch_entries:'0',external_intents:'0',pending_count:'1',
  identity_digest:'429f22c30514a0a56e6ed30356102ac6b66a1c92927b6b649d812a3e7ac6bb32',observed_ms:String(now-10)};

function packageResponse(slug,variant){
  const form=new FormData();
  const active=slug===runtime?core:legacy;
  if(variant==='broken')return new Response('malformed',{headers:{'content-type':'multipart/form-data; boundary=wrong'}});
  if(variant==='oversized')return new Response('x',{headers:{'content-type':'multipart/form-data; boundary=x','content-length':'20971520'}});
  if(variant==='unbounded')return new Response(new ReadableStream({start(controller){
    controller.enqueue(new Uint8Array(1024*1024+65537));
    controller.close();
  }}),{headers:{'content-type':'multipart/form-data; boundary=x'}});
  form.set('metadata','{"kind":"source"}');
  const base='/tmp/user_fn_'+[project,active.id,active.version].join('_')+'/';
  if(variant!=='missing')form.append('file',new Blob([rawEntry]),base+(variant==='wrong-name'?'wrong.ts':'source/index.ts'));
  if(variant==='duplicate')form.append('file',new Blob([rawEntry]),'index.ts');
  if(slug===runtime||variant==='adapter-config')form.append('file',new Blob(['{}']),'source/deno.json');
  if(variant==='metadata-part')form.append('metadata','extra');
  return new Response(form);
}

function fixture({beforePatch={},afterPatch={},bodyVariant,rowPatch={},catalogueStatus=201,extraRow=false,providerFailure=false}={}){
  const calls=[];
  let reads=0;
  const collectors=createOwner467RunnerEpochStageReaders({providerToken,readOnlyToken,now:()=>now,
    async fetcher(url,request){
      const headers=new Headers(request.headers);
      assert.equal(request.redirect,'error');
      assert.equal(request.cache,'no-store');
      assert.ok(request.signal instanceof AbortSignal);
      const path=url.slice(origin.length);
      assert.equal(url,origin+path);
      calls.push({path,method:request.method,token:headers.get('authorization'),body:request.body});
      if(providerFailure)throw Error(providerToken);
      if(path==='/database/query/read-only'){
        assert.equal(request.method,'POST');
        assert.equal(headers.get('authorization'),'Bearer '+readOnlyToken);
        assert.equal(headers.get('content-type'),'application/json');
        return Response.json([{...row,...rowPatch},...(extraRow?[row]:[])],{status:catalogueStatus});
      }
      assert.equal(request.method,'GET');
      assert.equal(headers.get('authorization'),'Bearer '+providerToken);
      assert.equal(request.body,undefined);
      const slug=path.split('/')[2];
      assert.ok([runtime,adapter].includes(slug));
      if(path.endsWith('/body')){
        assert.equal(headers.get('accept'),'multipart/form-data');
        return packageResponse(slug,bodyVariant);
      }
      assert.equal(path,'/functions/'+slug);
      const data=slug===runtime?core:legacy;
      return Response.json({...data,...(++reads===1?beforePatch:afterPatch)});
    }});
  return {collectors,calls};
}

test('core metadata digest and downloaded index bytes are independent, and the legacy adapter may have version zero',async()=>{
  for(const slug of [runtime,adapter]){
    const {collectors,calls}=fixture();
    const observed=await collectors.readStageDeployment({project,slug});
    assert.equal(observed.project,project);
    assert.equal(observed.observedAtMs,now);
    assert.deepEqual(observed.bundleBytes,rawEntry);
    const metadata=slug===runtime?{slug,id,version:99,status:'ACTIVE',verifyJwt:false,importMap:true,providerBundleSha256:providerDigest}:
      {slug,id:adapterId,version:0,status:'ACTIVE',verifyJwt:false,importMap:false};
    assert.deepEqual(observed.before,metadata);
    assert.deepEqual(observed.after,metadata);
    assert.notEqual(observed.before,observed.after);
    assert.deepEqual(calls.map(call=>call.path),['/functions/'+slug,'/functions/'+slug+'/body','/functions/'+slug]);
    assert.ok(calls.every(call=>call.method==='GET'&&call.token==='Bearer '+providerToken));
  }
});

test('scope injection and shared credentials fail without any Management request',async()=>{
  const {collectors,calls}=fixture();
  for(const input of [{project:'other',slug:runtime},{project,slug:'../../functions'},{project,slug:runtime,host:'alternate'},
    {project,slug:'freight-api-release-abc'}]){
    await assert.rejects(collectors.readStageDeployment(input),/DEPLOYMENT_SCOPE/);
  }
  for(const input of [{project:'other',schema},{project,schema:'public'},{project,schema,query:'SELECT 1'}]){
    await assert.rejects(collectors.readStageCatalogue(input),/CATALOGUE_SCOPE/);
  }
  assert.deepEqual(calls,[]);
  assert.throws(()=>createOwner467RunnerEpochStageReaders({providerToken,readOnlyToken:providerToken,now}),/CONFIGURATION/);
});

test('one stable Management metadata bracketing is mandatory, including JWT and the separate provider hash',async()=>{
  const legacyRead=fixture({beforePatch:{import_map:undefined},afterPatch:{import_map:undefined}});
  const legacyEvidence=await legacyRead.collectors.readStageDeployment({project,slug:adapter});
  assert.equal(legacyEvidence.before.importMap,false);
  for(const [slug,opts,error] of [[runtime,{beforePatch:{ezbr_sha256:undefined}},/DEPLOYMENT_METADATA/],
    [runtime,{beforePatch:{version:0}},/DEPLOYMENT_METADATA/],[adapter,{beforePatch:{verify_jwt:null}},/DEPLOYMENT_METADATA/],
    [adapter,{beforePatch:{import_map:undefined,import_map_path:'source/deno.json'}},/DEPLOYMENT_METADATA/],
    [adapter,{beforePatch:{import_map:undefined,version:1}},/DEPLOYMENT_METADATA/],
    [adapter,{beforePatch:{import_map:undefined}},/DEPLOYMENT_CHANGED/],
    [adapter,{afterPatch:{version:1}},/DEPLOYMENT_CHANGED/],[runtime,{afterPatch:{ezbr_sha256:'b'.repeat(64)}},/DEPLOYMENT_CHANGED/],
    [runtime,{afterPatch:{entrypoint_path:'other/index.ts'}},/DEPLOYMENT_CHANGED/],
    [adapter,{afterPatch:{import_map:true}},/DEPLOYMENT_CHANGED/],
    [runtime,{providerFailure:true},/HTTP_UNVERIFIED/]]){
    const {collectors}=fixture(opts);
    await assert.rejects(collectors.readStageDeployment({project,slug}),error);
  }
});

test('only the bounded multipart source is accepted, with an optional core config and no adapter config',async()=>{
  for(const [slug,variant,error] of [[runtime,'missing',/SOURCE_PART/],[runtime,'duplicate',/SOURCE_PART/],
    [runtime,'wrong-name',/SOURCE_PART/],[runtime,'metadata-part',/SOURCE_PART/],[adapter,'adapter-config',/SOURCE_PART/],
    [runtime,'broken',/SOURCE_FORMAT/],[runtime,'oversized',/BODY_LIMIT/],[adapter,'unbounded',/BODY_LIMIT/]]){
    const {collectors,calls}=fixture({bodyVariant:variant});
    await assert.rejects(collectors.readStageDeployment({project,slug}),error);
    assert.equal(calls.length,2);
  }
});

test('catalogue uses the separate read-only endpoint and one exact SELECT with native task identity, role, OIDs and markers',async()=>{
  const {collectors,calls}=fixture();
  assert.deepEqual(await collectors.readStageCatalogue({project,schema}),{
    project,schema,databaseName:'postgres',databaseHost:'db.'+project+'.supabase.co',
    runnerRole:schema+'_runner',settingsRelation:schema+'.settings',restrictedRunner:true,plainSettings:true,
    phase:'1',epoch:null,dispatchEntries:0,externalIntents:0,observedAtMs:now-10,
    databaseOid:'5',schemaOid:'123091',settingsOid:'123092',runnerOid:'123093'
  });
  const [call]=calls;
  assert.equal(calls.length,1);
  assert.equal(call.path,'/database/query/read-only');
  assert.equal(call.token,'Bearer '+readOnlyToken);
  const {query,disable_statement_timeout}=JSON.parse(call.body);
  assert.equal(disable_statement_timeout,false);
  assert.match(query,/^SELECT /);
  assert.doesNotMatch(query,/;|\b(?:ALTER|DELETE|INSERT|UPDATE|CREATE|GRANT|LOCK)\b|FOR SHARE/);
  assert.match(query,/pg_has_role\('postgres'::name,r\.oid,'SET'\)/);
  assert.match(query,/NOT pg_catalog\.row_security_active\(t\.oid\)/);
  for(const name of ['task-classification-storage-version','owner-dispatch-receiver-epoch:v1',
    'owner-dispatch-journal:v1:','owner-dispatch-external-intent:v1:'])assert.ok(query.includes(name));
  assert.match(query,/e\.source_key='github:freight-quotes-web:issue:6864729242' AND e\.record_id='GH-FE-467'/);
  assert.match(query,/AND e\.decision='in_progress' AND e\.dispatch_status='pending'/);
  assert.match(query,/CASE WHEN pg_catalog\.pg_input_is_valid\(p\.value,'jsonb'\) THEN p\.value::jsonb END/);
  assert.match(query,/"category":"F","priority":"P1","technicalMinimum":"full_protected_acceptance"/);
  assert.match(query,/e\.github_branch='owner-task\/'\|\|e\.dispatch_key::text/);
});

test('catalogue must not conceal RLS, task or OID drift, or an epoch present as a null marker',async()=>{
  for(const options of [{rowPatch:{settings_visible:false}},{rowPatch:{restricted_runner:false}},{rowPatch:{pending_count:'2'}},
    {rowPatch:{identity_digest:'a'.repeat(64)}},{rowPatch:{epoch_count:'1',epoch:null}},{rowPatch:{phase_count:'0'}},
    {rowPatch:{database_oid:'0'}},{rowPatch:{runner_oid:'4294967296'}},{rowPatch:{dispatch_entries:'9007199254740992'}},
    {rowPatch:{database_name:'other'}},{extraRow:true}]){
    const {collectors,calls}=fixture(options);
    await assert.rejects(collectors.readStageCatalogue({project,schema}),/CATALOGUE_SCOPE/);
    assert.equal(calls.length,1);
  }
  const denied=fixture({catalogueStatus:403});
  await assert.rejects(denied.collectors.readStageCatalogue({project,schema}),/HTTP_UNVERIFIED/);
  const observed=fixture({rowPatch:{phase:'frozen-standard',epoch_count:'1',epoch:'2',dispatch_entries:'2',external_intents:'1'}});
  const result=await observed.collectors.readStageCatalogue({project,schema});
  assert.deepEqual([result.phase,result.epoch,result.dispatchEntries,result.externalIntents],['frozen-standard','2',2,1]);
});
