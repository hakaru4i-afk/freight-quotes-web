import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {digest,requireCheck,sha40,sha64,web} from './locked-release.mjs';
import {qaPackageFilename} from './locked-qa-runtime.mjs';

const project='ibclzdkxiozbzmniiygv';
const slug='freight-owner-dispatch-receiver-fixture-qa';
const schema='freight_qa_ownerdispatch20261229';
const sourceCommit='1e35220558013c1ce7da702bdf89033aaa4cc850';
const claimWorkflowSha='4c7512690ca14c9d992a12a60a8c2afb6890f86b';
const entrySha256='3344920d86a424addc3262edd666b0427d2d65e5d9fdabb865c803dccb5486ff';
// Installation reads the newer two-role schema contract independently of
// the runtime package already compiled and reviewed by the QA provider.
const catalogueProofSourceCommit='0d9edb44a83b2b18838f48675320ff4685601497';
const catalogueProofSha256='3f4f32647db41167c4d732d7f1aa981ac87df4c3b47fc57236f7f26843095bd5';
const reviewedBundle='e1c19d4485329f1ef137424df2fc56faa3020e106954e7213902e4b36afe7f26';
const compileRunId=52583265794;
// First-attempt protected native probe. The duplicate request left the owned
// runtime unchanged, and the runner removed only its acknowledged temporary ID.
const createOnlyProof=Object.freeze({status:'OWNER_RECEIVER_CREATE_ONLY_CONFIRMED',project,
  runId:52589425456,workflowSha:'987e01c5cd3824b5432cbed4ca5499bbf5319cc1',jobId:162726746509,attempt:1,
  collisionStatus:400,existingFunctions:19,probeSlug:'fq-owner-create-proof-9abc95f9c1f0c84386e98d9b',
  probeId:'3fcb9a8c-38e2-40f5-a7d7-533f3add33be',probeRemoved:true,productionAuthorized:false});
const provider='https://api.supabase.com/v1/projects/'+project;
const management=provider+'/functions';
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;

function check(condition,code) {
  requireCheck(condition,'OWNER_RECEIVER_FIXTURE_'+code);
}

function functionRows(value) {
  const rows=Array.isArray(value)?value:value?.functions;
  check(Array.isArray(rows)&&rows.every(row=>typeof row?.slug==='string'&&typeof row.id==='string')&&
    new Set(rows.map(row=>row.slug)).size===rows.length,'CATALOGUE_INVALID');
  return rows;
}

function catalogue(rows) {
  return JSON.stringify([...rows].sort((a,b)=>a.slug.localeCompare(b.slug)).map(identity));
}

function identity(row) {
  return [row.slug,row.name,row.id,row.version,row.status,row.ezbr_sha256,row.source_sha256,row.verify_jwt,row.import_map,
    row.entrypoint_path,row.import_map_path,row.created_at,row.updated_at];
}

function verifyPackage(proof,entry) {
  check(proof?.environment==='isolated-qa-fixture'&&proof.project===project&&proof.function===slug&&
    proof.qaDataSchema===schema&&proof.sourceCommit===sourceCommit&&proof.claimWorkflowSha===claimWorkflowSha&&
    proof.verifyJwt===false&&proof.roundtrip==='PASS'&&proof.bundleSha256===entrySha256&&
    proof.entrySha256===entrySha256&&Buffer.isBuffer(entry)&&
    proof.uncompressedBytes===entry.length&&digest(entry)===entrySha256,'PACKAGE_MISMATCH');
}

function providerRequest(token,fetcher) {
  check(typeof token==='string'&&token.length>0,'TOKEN_MISSING');
  return async (url,method,phase,body,allowAbsent=false,raw=false) => {
    const headers={Authorization:'Bearer '+token,Accept:raw?'multipart/form-data':'application/json'};
    if(typeof body==='string')headers['Content-Type']='application/json';
    let response;
    try {
      response=await fetcher(url,{method,headers,body,cache:'no-store',redirect:'error',
        signal:AbortSignal.timeout(body instanceof FormData||phase==='INSTALL_CREATE'?90000:15000)});
    } catch { throw Error('OWNER_RECEIVER_FIXTURE_'+phase+'_TRANSPORT'); }
    if(allowAbsent&&response.status===404){await response.body?.cancel();return null;}
    check(response.ok,phase+'_HTTP_'+response.status);
    if(raw)return response;
    const text=await response.text();
    check(text.length<=1024*1024,phase+'_RESPONSE_TOO_LARGE');
    try { return JSON.parse(text); } catch { throw Error('OWNER_RECEIVER_FIXTURE_'+phase+'_INVALID_JSON'); }
  };
}

function packageForm(entry) {
  const form=new FormData();
  form.set('metadata',JSON.stringify({name:slug,entrypoint_path:'index.ts',verify_jwt:false}));
  form.append('file',new Blob([entry]),'index.ts');
  return form;
}

export async function compileOwnerDispatchFixture({proof,entry,token,fetcher=fetch}) {
  const request=providerRequest(token,fetcher);
  verifyPackage(proof,entry);
  const before=functionRows(await request(management,'GET','BEFORE'));
  const original=catalogue(before);
  check(!before.some(row=>row.slug===slug),'SLUG_ALREADY_EXISTS');
  let compiled;
  try {
    compiled=await request(management+'/deploy?slug='+slug+'&bundleOnly=1','POST','COMPILE',packageForm(entry));
    check(compiled.slug===slug&&compiled.name===slug&&typeof compiled.id==='string'&&compiled.id.length>0&&
      Number.isSafeInteger(compiled.version)&&compiled.version>0&&compiled.verify_jwt===false&&
      compiled.import_map===false&&sha64.test(compiled.ezbr_sha256),'UNEXPECTED_COMPILE_RECEIPT');
  } finally {
    const after=functionRows(await request(management,'GET','AFTER'));
    check(catalogue(after)===original,'CATALOGUE_CHANGED');
  }
  return {status:'OWNER_RECEIVER_FIXTURE_COMPILE_ONLY',project,slug,schema,sourceCommit,claimWorkflowSha,
    entrySha256,bundle:compiled.ezbr_sha256,existingFunctions:before.length,productionAuthorized:false};
}

export function authorizeInstall(env,event) {
  const runId=Number(env?.GITHUB_RUN_ID);
  check(env?.GITHUB_ACTIONS==='true'&&env.GITHUB_REPOSITORY===web&&env.GITHUB_REPOSITORY_ID==='1437417858'&&
    env.GITHUB_WORKFLOW_REF===web+'/.github/workflows/isolated-owner-receiver-fixture.yml@refs/heads/main'&&
    env.GITHUB_JOB==='provider-owner-receiver-fixture-install'&&env.GITHUB_REF==='refs/heads/main'&&
    env.GITHUB_REF_PROTECTED==='true'&&env.GITHUB_EVENT_NAME==='workflow_dispatch'&&env.GITHUB_ACTOR==='hakaru4i-afk'&&
    env.GITHUB_ACTOR_ID==='349383214'&&env.GITHUB_TRIGGERING_ACTOR===env.GITHUB_ACTOR&&
    env.RUNNER_ENVIRONMENT==='github-hosted'&&env.GITHUB_RUN_ATTEMPT==='1'&&/^[1-9][0-9]{0,15}$/.test(env.GITHUB_RUN_ID)&&
    Number.isSafeInteger(runId)&&sha40.test(env.GITHUB_SHA??'')&&['main','refs/heads/main'].includes(event?.ref)&&
    event.inputs?.mode==='install'&&Object.keys(event.inputs).length===1,'INSTALL_CONTEXT_REQUIRED');
  return Object.freeze({project,slug,schema,sourceCommit,claimWorkflowSha,compileRunId,entrySha256,bundle:reviewedBundle,
    createOnlyProof,catalogueProofSourceCommit,catalogueProofSha256,runId,workflowSha:env.GITHUB_SHA,attempt:1});
}

function fixtureCatalogueQuery(sql) {
  check(Buffer.isBuffer(sql)&&digest(sql)===catalogueProofSha256,'FIXTURE_PROOF_SOURCE_MISMATCH');
  const reviewed=sql.toString('utf8').trimEnd().slice(0,-1);
  // The Backend proof covers both restricted roles and their RLS policies.
  // Also exclude trigger effects and table redirection through rules or inheritance.
  return `WITH reviewed AS (${reviewed})
SELECT reviewed.*, n.oid::text AS schema_oid, t.oid::text AS table_oid, r.oid::text AS runner_oid, s.oid::text AS seed_oid,
 (SELECT oid::text FROM pg_catalog.pg_database WHERE datname=pg_catalog.current_database()) AS database_oid,
 t.relpersistence='p'
 AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_trigger x WHERE x.tgrelid=t.oid)
 AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_rewrite x WHERE x.ev_class=t.oid)
 AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_inherits x WHERE t.oid IN (x.inhparent,x.inhrelid)) AS plain_table,
 (SELECT pg_catalog.count(*)=2
  AND pg_catalog.count(*) FILTER (WHERE key='task-classification-storage-version' AND value='1')=1
  AND pg_catalog.count(*) FILTER (WHERE key='owner-dispatch-receiver-epoch:v1' AND value='1')=1
  FROM ${schema}.settings) AS initial_markers
FROM reviewed CROSS JOIN pg_catalog.pg_namespace n
JOIN pg_catalog.pg_class t ON t.relnamespace=n.oid AND t.relname='settings' AND t.relkind='r'
JOIN pg_catalog.pg_roles r ON r.rolname='${schema}_runner'
JOIN pg_catalog.pg_roles s ON s.rolname='${schema}_seed'
WHERE n.nspname='${schema}'`;
}

const oidFields=['schema_oid','table_oid','runner_oid','seed_oid'];
const validOid=value=>typeof value==='string'&&/^[1-9][0-9]{0,9}$/.test(value)&&Number(value)<=4294967295;

export function provisioningOids(receipt) {
  check(receipt?.status==='OWNER_DISPATCH_FIXTURE_PROVISION_CONFIRMED'&&receipt.edgeInstalled===false&&receipt.productionAuthorized===false&&
    receipt.project===project&&receipt.schema===schema&&receipt.initialMarkers===true&&
    receipt.migrationName==='qa_owner_dispatch_receiver_fixture_20261229'&&/^\d{14}$/.test(receipt.migrationVersion??'')&&
    validOid(receipt.databaseOid)&&receipt.plan?.databaseOid===receipt.databaseOid&&
    receipt.oids&&Object.keys(receipt.oids).length===oidFields.length&&oidFields.every(field=>validOid(receipt.oids[field])),
    'PROVISIONING_RECEIPT_REQUIRED');
  return [receipt.databaseOid,...oidFields.map(field=>receipt.oids[field])].join('/');
}

function schemaIdentity(rows) {
  const flags=['owner','isolated_policies','restricted_runner','restricted_seed','narrow_grants','private_schema','single_table','plain_table','initial_markers'];
  const row=rows?.[0];
  check(Array.isArray(rows)&&rows.length===1&&row&&Object.keys(row).length===flags.length+oidFields.length+1&&validOid(row.database_oid)&&
    flags.every(field=>row[field]===true)&&oidFields.every(field=>validOid(row[field])),
    'FIXTURE_SCHEMA_NOT_PROVEN');
  return [row.database_oid,...oidFields.map(field=>row[field])].join('/');
}

function verifyCreated(row,{active=false}={}) {
  check(row?.slug===slug&&row.name===slug&&typeof row.id==='string'&&uuid.test(row.id)&&
    Number.isSafeInteger(row.version)&&row.version>=0&&(!active||row.status==='ACTIVE')&&
    (row.verify_jwt==null||row.verify_jwt===false)&&(row.import_map==null||row.import_map===false)&&
    (row.entrypoint_path==null||typeof row.entrypoint_path==='string'&&/(?:^|\/)index\.ts$/.test(row.entrypoint_path))&&
    (row.import_map_path==null||row.import_map_path===''),'INSTALL_IDENTITY_UNPROVEN');
  return row.id+':'+row.version;
}

async function verifyActiveSource(request,current,entry) {
  const response=await request(management+'/'+slug+'/body','GET','INSTALL_SOURCE',undefined,false,true);
  const contentType=response.headers.get('content-type');
  check(response.body&&contentType?.startsWith('multipart/form-data;'),'INSTALL_SOURCE_FORMAT_INVALID');
  let length=0;
  const chunks=[];
  for await(const chunk of response.body){
    length+=chunk.byteLength;
    check(length<=64*1024,'INSTALL_SOURCE_TOO_LARGE');
    chunks.push(chunk);
  }
  let form;
  try { form=await new Response(Buffer.concat(chunks),{headers:{'Content-Type':contentType}}).formData(); }
  catch { throw Error('OWNER_RECEIVER_FIXTURE_INSTALL_SOURCE_FORMAT_INVALID'); }
  let downloaded;
  for(const [key,value] of form){
    if(key==='metadata'&&typeof value==='string')continue;
    check(!downloaded&&value instanceof File,'INSTALL_SOURCE_PART_INVALID');
    let filename;
    try { filename=qaPackageFilename(value.name,current,{legacyVersionZero:true}); }
    catch { throw Error('OWNER_RECEIVER_FIXTURE_INSTALL_SOURCE_PART_INVALID'); }
    check(filename==='index.ts','INSTALL_SOURCE_PART_INVALID');
    downloaded=Buffer.from(await value.arrayBuffer());
  }
  check(downloaded?.equals(entry)&&digest(downloaded)===entrySha256,'INSTALL_SOURCE_MISMATCH');
}

// Draft runner only. A protected job serializes QA operations it controls.
// The provider rejects a duplicate create. Readbacks deny proof on drift.
export async function installOwnerDispatchFixture({proof,entry,catalogueProofSql,provisioningReceipt,env,event,fetcher=fetch}) {
  const scope=authorizeInstall(env,event);
  verifyPackage(proof,entry);
  const packageEntry=Buffer.from(entry);
  const source=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(packageEntry);
  check(Buffer.from(source,'utf8').equals(packageEntry),'INSTALL_SOURCE_ENCODING_INVALID');
  const query=fixtureCatalogueQuery(catalogueProofSql);
  const provisionedOids=provisioningOids(provisioningReceipt);
  const request=providerRequest(env.SUPABASE_ACCESS_TOKEN,fetcher);
  check(typeof env.FQ_TASK25_DB_READ_TOKEN==='string'&&env.FQ_TASK25_DB_READ_TOKEN.length>0&&
    env.FQ_TASK25_DB_READ_TOKEN!==env.SUPABASE_ACCESS_TOKEN,'FIXTURE_SCHEMA_READ_TOKEN_REQUIRED');
  const schemaRequest=providerRequest(env.FQ_TASK25_DB_READ_TOKEN,fetcher);
  const list=async phase=>functionRows(await request(management,'GET',phase));
  const readTarget=async phase=>request(management+'/'+slug,'GET',phase,undefined,true);
  const readSchema=async phase=>schemaIdentity(await schemaRequest(provider+'/database/query/read-only','POST',phase,
    JSON.stringify({query,disable_statement_timeout:false})));

  const before=await list('INSTALL_BEFORE');
  check(!before.some(row=>row.slug===slug)&&await readTarget('INSTALL_TARGET_BEFORE')===null,'SLUG_ALREADY_EXISTS');
  const schemaBefore=await readSchema('INSTALL_SCHEMA_BEFORE');
  check(schemaBefore===provisionedOids,'INSTALL_SCHEMA_NOT_PROVISIONED');
  let created;
  try { created=await request(management,'POST','INSTALL_CREATE',JSON.stringify({slug,name:slug,body:source,verify_jwt:false})); }
  catch { throw Error('OWNER_RECEIVER_FIXTURE_INSTALL_CREATE_OUTCOME_UNKNOWN'); }
  const expected=verifyCreated(created);
  const current=await readTarget('INSTALL_TARGET_AFTER');
  check(verifyCreated(current,{active:true})===expected,'INSTALL_READBACK_MISMATCH');
  await verifyActiveSource(request,current,packageEntry);
  const verified=await readTarget('INSTALL_TARGET_CONFIRM');
  check(verifyCreated(verified,{active:true})===expected,'INSTALL_READBACK_MISMATCH');
  const after=await list('INSTALL_AFTER');
  check(catalogue(after.filter(row=>row.slug!==slug))===catalogue(before),'INSTALL_CATALOGUE_CHANGED');
  check(verifyCreated(after.find(row=>row.slug===slug),{active:true})===expected,'INSTALL_READBACK_MISMATCH');
  check(await readSchema('INSTALL_SCHEMA_AFTER')===schemaBefore,'INSTALL_SCHEMA_CHANGED');
  return {status:'OWNER_RECEIVER_FIXTURE_INSTALLED',...scope,id:current.id,version:current.version,
    sourceReadbackSha256:entrySha256,provisionedOids,existingFunctions:before.length,productionAuthorized:false};
}

if (process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url) {
  try {
    const directory=process.argv[2];
    check(typeof directory==='string'&&directory.length>0,'PACKAGE_DIRECTORY_MISSING');
    const [proof,entry]=await Promise.all([
      readFile(join(directory,'package-proof.json'),'utf8').then(JSON.parse),
      readFile(join(directory,'index.ts'))
    ]);
    console.log(JSON.stringify(await compileOwnerDispatchFixture({proof,entry,token:process.env.SUPABASE_ACCESS_TOKEN})));
  } catch (error) {
    console.error(/^OWNER_RECEIVER_FIXTURE_[A-Z0-9_]+$/.test(error?.message)?error.message:'OWNER_RECEIVER_FIXTURE_UNEXPECTED');
    process.exitCode=1;
  }
}
