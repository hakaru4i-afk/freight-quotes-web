import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import test from 'node:test';
import {collectOwnerReceiverFixtureProvisionReadback as collect} from './maintenance-provider-owner-dispatch-fixture-readback.mjs';

const directory=process.env.OWNER_RECEIVER_FIXTURE_PACKAGE_DIR;
const catalogueProof=process.env.OWNER_RECEIVER_FIXTURE_CATALOGUE_PROOF;
const repo='hakaru4i-afk/freight-quotes-web';
const project='ibclzdkxiozbzmniiygv';
const slug='freight-owner-dispatch-receiver-fixture-qa';
const bundle='e1c19d4485329f1ef137424df2fc56faa3020e106954e7213902e4b36afe7f26';
const databasePath='/database/query/read-only';
const now=Date.parse('2026-12-29T16:00:00Z');
const env={GITHUB_ACTIONS:'true',GITHUB_REPOSITORY:repo,GITHUB_REPOSITORY_ID:'1437417858',
  GITHUB_WORKFLOW_REF:repo+'/.github/workflows/maintenance-provider-bundle-only.yml@refs/heads/main',
  GITHUB_JOB:'provider-owner-receiver-fixture-bundle',GITHUB_REF:'refs/heads/main',GITHUB_REF_PROTECTED:'true',
  GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_ACTOR:'hakaru4i-afk',GITHUB_ACTOR_ID:'349383214',
  GITHUB_TRIGGERING_ACTOR:'hakaru4i-afk',RUNNER_ENVIRONMENT:'github-hosted',GITHUB_RUN_ATTEMPT:'1',
  GITHUB_SHA:'a'.repeat(40),GITHUB_RUN_ID:'52583265795',SUPABASE_ACCESS_TOKEN:'synthetic-management-token',
  FQ_TASK25_DB_READ_TOKEN:'synthetic-database-read-token'};
const event={ref:'main',inputs:{mode:'owner-receiver-fixture-provision-readback'}};
const absent={observed_ms:String(now),database_name:'postgres',database_oid:'12',schema_oid:null,table_oid:null,
  runner_oid:null,seed_oid:null,ownership_proof:null};
const owned={...absent,schema_oid:'12',table_oid:'13',runner_oid:'14',seed_oid:'15',ownership_proof:{owner:true,
  isolated_policies:true,restricted_runner:true,restricted_seed:true,narrow_grants:true,private_schema:true,single_table:true}};

test('rejects unprotected contexts and unreviewed SQL before a provider request',async()=>{
  const unexpected=async()=>assert.fail('provider request before authority');
  for(const override of [{GITHUB_RUN_ATTEMPT:'2'},{GITHUB_JOB:'provider-owner-receiver-create-proof'},
    {GITHUB_REF_PROTECTED:'false'},{GITHUB_TRIGGERING_ACTOR:'another-owner'},{RUNNER_ENVIRONMENT:'self-hosted'}]){
    await assert.rejects(collect({env:{...env,...override},event,fetcher:unexpected}),/CONTEXT_DENIED/);
  }
  for(const [key,error] of [['SUPABASE_ACCESS_TOKEN',/READBACK_TOKEN_DENIED/],['FQ_TASK25_DB_READ_TOKEN',/DATABASE_READ_TOKEN_DENIED/]]){
    await assert.rejects(collect({env:{...env,[key]:''},event,fetcher:unexpected}),error);
  }
  await assert.rejects(collect({env,event,ownershipSql:Buffer.from('SELECT true'),fetcher:unexpected}),/SOURCE_MISMATCH/);
});

async function inputs(){
  return {env,event,now:()=>now,proof:JSON.parse(await readFile(join(directory,'package-proof.json'),'utf8')),
    entry:await readFile(join(directory,'index.ts')),ownershipSql:await readFile(catalogueProof)};
}

function provider({rows,compiledBundle=bundle,catalogueStatus=200}){
  const paths=[];
  const fetcher=async(url,request)=>{
    const target=new URL(url),root='/v1/projects/'+project;
    assert.ok(target.pathname.startsWith(root));
    assert.equal(target.host,'api.supabase.com');
    assert.equal(request.redirect,'error');
    const path=target.pathname.slice(root.length);
    const token=path===databasePath?env.FQ_TASK25_DB_READ_TOKEN:env.SUPABASE_ACCESS_TOKEN;
    assert.equal(new Headers(request.headers).get('authorization'),'Bearer '+token);
    paths.push(path);
    if(path==='/functions'){
      assert.equal(request.method,'GET');
      return Response.json([]);
    }
    assert.equal(request.method,'POST');
    if(path==='/functions/deploy'){
      assert.deepEqual([...target.searchParams],[['slug',slug],['bundleOnly','1']]);
      return Response.json({slug,name:slug,id:'fixture-compile',version:1,verify_jwt:false,import_map:false,ezbr_sha256:compiledBundle});
    }
    assert.equal(path,databasePath);
    assert.equal(request.cache,'no-store');
    const body=JSON.parse(request.body);
    assert.deepEqual(Object.keys(body),['query','disable_statement_timeout']);
    assert.equal(body.disable_statement_timeout,false);
    assert.match(body.query,/^WITH ownership AS \(/);
    assert.match(body.query,/to_regrole\('freight_qa_ownerdispatch20261229_seed'\)/);
    for(const relation of ['pg_roles','pg_auth_members','pg_policy','pg_class','pg_proc','pg_namespace','pg_database']){
      assert.match(body.query,new RegExp('(?:FROM|JOIN) pg_catalog\\.'+relation+'\\b'));
    }
    assert.doesNotMatch(body.query,/\b(FROM|JOIN) pg_(?!catalog\.)/);
    assert.doesNotMatch(body.query,/CREATE (SCHEMA|ROLE|TABLE)|INSERT INTO|DROP |COMMIT;/);
    return Response.json(rows,{status:catalogueStatus});
  };
  return {fetcher,paths};
}

test('protected preflight compiles only the reviewed bundle, reads both fixture roles and grants no authorization',
  {skip:!directory||!catalogueProof},async()=>{
    const options=await inputs();
    for(const [row,state,catalogueStatus] of [[absent,'absent',201],[owned,'owned_schema',200]]){
      const {fetcher,paths}=provider({rows:[row],catalogueStatus});
      const receipt=await collect({...options,fetcher});
      assert.equal(receipt.catalogue.state,state);
      assert.equal(receipt.catalogue.databaseOid,'12');
      assert.equal(receipt.catalogue.observedMs,now);
      assert.equal(receipt.compile.bundle,bundle);
      assert.equal(receipt.compile.sourceCommit,'1e35220558013c1ce7da702bdf89033aaa4cc850');
      assert.equal(receipt.ownershipSource,'5e4c5ab862160aad1576a689dd7e041247f0ecf0');
      assert.equal(receipt.provisionAuthorized,false);
      assert.equal(receipt.productionAuthorized,false);
      assert.deepEqual(paths,['/functions','/functions/deploy','/functions',databasePath]);
    }
  });

test('fails closed on a different compile, partial or drifted ownership and stale catalogue',
  {skip:!directory||!catalogueProof},async()=>{
    const options=await inputs();
    const drift=provider({rows:[absent],compiledBundle:'b'.repeat(64)});
    await assert.rejects(collect({...options,fetcher:drift.fetcher}),/COMPILE_DRIFT/);
    assert.ok(!drift.paths.includes(databasePath));
    for(const [rows,error] of [
      [[{...absent,seed_oid:'15'}],/OWNERSHIP_CONFLICT/],
      [[{...owned,ownership_proof:{...owned.ownership_proof,restricted_seed:false}}],/OWNERSHIP_CONFLICT/],
      [[{...owned,observed_ms:String(now-60001)}],/CATALOGUE_STALE/],
      [[owned,owned],/CATALOGUE_INVALID/]
    ]){
      await assert.rejects(collect({...options,fetcher:provider({rows}).fetcher}),error);
    }
    for(const catalogueStatus of [202,403]){
      await assert.rejects(collect({...options,fetcher:provider({rows:[absent],catalogueStatus}).fetcher}),
        new RegExp('CATALOGUE_HTTP_'+catalogueStatus));
    }
  });
