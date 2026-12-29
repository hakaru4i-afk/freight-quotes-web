import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {compileOwnerDispatchFixture} from './maintenance-provider-owner-dispatch-fixture.mjs';
import {digest,requireCheck,sha40,web} from './locked-release.mjs';

const project='ibclzdkxiozbzmniiygv';
const schema='freight_qa_ownerdispatch20261229';
const provider='https://api.supabase.com/v1/projects/'+project;
const ownershipSource='5e4c5ab862160aad1576a689dd7e041247f0ecf0';
const ownershipDigest='831e5207de1a5cc11603bc8392928148038938e737ea458c6c2dc5769e5ad90c';
const approvedBundle='e1c19d4485329f1ef137424df2fc56faa3020e106954e7213902e4b36afe7f26';
const mode='owner-receiver-fixture-provision-readback';
const oidFields=['schema_oid','table_oid','runner_oid','seed_oid'];
const proofFields=['owner','isolated_policies','restricted_runner','restricted_seed','narrow_grants','private_schema','single_table'];
const check=(value,code)=>requireCheck(value,'OWNER_RECEIVER_FIXTURE_READBACK_'+code);
const oid=value=>typeof value==='string'&&/^[1-9][0-9]{0,9}$/.test(value)&&Number(value)<=4294967295;

function authorize(env,event){
  const runId=Number(env?.GITHUB_RUN_ID);
  check(env?.GITHUB_ACTIONS==='true'&&env.GITHUB_REPOSITORY===web&&env.GITHUB_REPOSITORY_ID==='1437417858'&&
    env.GITHUB_WORKFLOW_REF===web+'/.github/workflows/maintenance-provider-bundle-only.yml@refs/heads/main'&&
    env.GITHUB_JOB==='provider-owner-receiver-fixture-bundle'&&env.GITHUB_REF==='refs/heads/main'&&
    env.GITHUB_REF_PROTECTED==='true'&&env.GITHUB_EVENT_NAME==='workflow_dispatch'&&env.GITHUB_ACTOR==='hakaru4i-afk'&&
    env.GITHUB_ACTOR_ID==='349383214'&&env.GITHUB_TRIGGERING_ACTOR===env.GITHUB_ACTOR&&
    env.RUNNER_ENVIRONMENT==='github-hosted'&&env.GITHUB_RUN_ATTEMPT==='1'&&/^[1-9][0-9]{0,15}$/.test(env.GITHUB_RUN_ID)&&
    Number.isSafeInteger(runId)&&sha40.test(env.GITHUB_SHA??'')&&['main','refs/heads/main'].includes(event?.ref)&&
    event.inputs?.mode===mode&&Object.keys(event.inputs).length===1,'CONTEXT_DENIED');
  check(typeof env.SUPABASE_ACCESS_TOKEN==='string'&&env.SUPABASE_ACCESS_TOKEN.length>0,'TOKEN_DENIED');
  check(typeof env.FQ_TASK25_DB_READ_TOKEN==='string'&&env.FQ_TASK25_DB_READ_TOKEN.length>0,'DATABASE_READ_TOKEN_DENIED');
  return {runId,attempt:1,workflowSha:env.GITHUB_SHA};
}

function readQuery(ownershipSql){
  check(Buffer.isBuffer(ownershipSql)&&digest(ownershipSql)===ownershipDigest,'SOURCE_MISMATCH');
  // The read-only endpoint requires schema-qualified references to database objects.
  const proof=ownershipSql.toString('utf8').trimEnd().slice(0,-1)
    .replace(/\b(FROM|JOIN) (pg_roles|pg_auth_members|pg_policy|pg_class|pg_proc|pg_namespace)\b/g,'$1 pg_catalog.$2')
    .replace(/\b(aclexplode|pg_get_userbyid|pg_get_expr|has_schema_privilege|has_table_privilege|has_column_privilege|has_any_column_privilege)\(/g,'pg_catalog.$1(')
    .replace(/::regrole\b/g,'::pg_catalog.regrole');
  return `WITH ownership AS (${proof})
SELECT (extract(epoch FROM pg_catalog.clock_timestamp()) * 1000)::bigint::text AS observed_ms,
 (SELECT oid::text FROM pg_catalog.pg_database WHERE datname=pg_catalog.current_database()) AS database_oid,
 pg_catalog.current_database() AS database_name,
 pg_catalog.to_regnamespace('${schema}')::pg_catalog.oid::text AS schema_oid,
 pg_catalog.to_regclass('${schema}.settings')::pg_catalog.oid::text AS table_oid,
 pg_catalog.to_regrole('${schema}_runner')::pg_catalog.oid::text AS runner_oid,
 pg_catalog.to_regrole('${schema}_seed')::pg_catalog.oid::text AS seed_oid,
 (SELECT pg_catalog.to_jsonb(ownership) FROM ownership) AS ownership_proof`;
}

function summarize(rows,now){
  const row=rows?.[0];
  check(Array.isArray(rows)&&rows.length===1&&row?.database_name==='postgres'&&oid(row.database_oid)&&
    typeof row.observed_ms==='string'&&/^[1-9][0-9]{12}$/.test(row.observed_ms),'CATALOGUE_INVALID');
  const observedMs=Number(row.observed_ms);
  check(Number.isSafeInteger(now)&&observedMs<=now+5000&&now-observedMs<=60000,'CATALOGUE_STALE');
  const identity=Object.fromEntries(oidFields.map(key=>[key,row[key]]));
  if(oidFields.every(key=>identity[key]===null)&&row.ownership_proof===null){
    return {state:'absent',databaseOid:row.database_oid,observedMs};
  }
  check(oidFields.every(key=>oid(identity[key]))&&row.ownership_proof&&
    Object.keys(row.ownership_proof).length===proofFields.length&&proofFields.every(key=>row.ownership_proof[key]===true),
  'OWNERSHIP_CONFLICT');
  return {state:'owned_schema',databaseOid:row.database_oid,observedMs,identity};
}

export async function collectOwnerReceiverFixtureProvisionReadback({env,event,ownershipSql,proof,entry,fetcher=fetch,now=Date.now}){
  const run=authorize(env,event);
  const query=readQuery(ownershipSql);
  const compile=await compileOwnerDispatchFixture({proof,entry,token:env.SUPABASE_ACCESS_TOKEN,fetcher});
  check(compile.status==='OWNER_RECEIVER_FIXTURE_COMPILE_ONLY'&&compile.bundle===approvedBundle,'COMPILE_DRIFT');
  const response=await fetcher(provider+'/database/query/read-only',{
    method:'POST',headers:{Authorization:'Bearer '+env.FQ_TASK25_DB_READ_TOKEN,'Content-Type':'application/json'},
    body:JSON.stringify({query,disable_statement_timeout:false}),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)
  });
  // Supabase documents 201 for a completed Management query. Accept the
  // conventional 200 as well, but never accept an asynchronous response.
  check([200,201].includes(response.status),'CATALOGUE_HTTP_'+response.status);
  const rows=await response.json();
  return {status:'OWNER_RECEIVER_FIXTURE_PROVISION_READBACK',project,schema,ownershipSource,ownershipDigest,...run,
    compile,catalogue:summarize(rows,now()),provisionAuthorized:false,productionAuthorized:false};
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{
    const [directory,sql,out]=process.argv.slice(2);
    check(directory&&sql&&out,'FILES_REQUIRED');
    const env=process.env;
    const [proof,entry,ownershipSql,event]=await Promise.all([
      readFile(join(directory,'package-proof.json'),'utf8').then(JSON.parse),readFile(join(directory,'index.ts')),
      readFile(sql),readFile(env.GITHUB_EVENT_PATH,'utf8').then(JSON.parse)
    ]);
    const receipt=await collectOwnerReceiverFixtureProvisionReadback({env,event,ownershipSql,proof,entry});
    await writeFile(out,JSON.stringify(receipt)+'\n',{flag:'wx',mode:0o600});
    console.log(`OWNER_RECEIVER_FIXTURE_PROVISION_READBACK ${receipt.catalogue.state}`);
  }catch(error){
    console.error(/^OWNER_RECEIVER_FIXTURE_[A-Z0-9_]+$/.test(error?.message)?error.message:'OWNER_RECEIVER_FIXTURE_READBACK_FAILED');
    process.exitCode=1;
  }
}
