import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {digest,requireCheck,sha40,sha64,web} from './locked-release.mjs';

const project='ibclzdkxiozbzmniiygv';
const slug='freight-owner-dispatch-receiver-fixture-qa';
const schema='freight_qa_ownerdispatch20261229';
const sourceCommit='1e35220558013c1ce7da702bdf89033aaa4cc850';
const claimWorkflowSha='4c7512690ca14c9d992a12a60a8c2afb6890f86b';
const entrySha256='3344920d86a424addc3262edd666b0427d2d65e5d9fdabb865c803dccb5486ff';
// Installation reads the newer two-role schema contract independently of
// the runtime package already compiled and reviewed by the QA provider.
const catalogueProofSourceCommit='5e4c5ab862160aad1576a689dd7e041247f0ecf0';
const catalogueProofSha256='831e5207de1a5cc11603bc8392928148038938e737ea458c6c2dc5769e5ad90c';
const reviewedBundle='e1c19d4485329f1ef137424df2fc56faa3020e106954e7213902e4b36afe7f26';
const compileRunId=52583265794;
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
  return [row.slug,row.name,row.id,row.version,row.status,row.ezbr_sha256,row.verify_jwt,row.import_map,
    row.entrypoint_path,row.import_map_path];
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
  return async (url,method,phase,body,allowAbsent=false) => {
    const headers={Authorization:'Bearer '+token,Accept:'application/json'};
    if(typeof body==='string')headers['Content-Type']='application/json';
    let response;
    try {
      response=await fetcher(url,{method,headers,body,cache:'no-store',redirect:'error',
        signal:AbortSignal.timeout(body instanceof FormData?90000:15000)});
    } catch { throw Error('OWNER_RECEIVER_FIXTURE_'+phase+'_TRANSPORT'); }
    if(allowAbsent&&response.status===404)return null;
    check(response.ok,phase+'_HTTP_'+response.status);
    const raw=await response.text();
    check(raw.length<=1024*1024,phase+'_RESPONSE_TOO_LARGE');
    try { return JSON.parse(raw); } catch { throw Error('OWNER_RECEIVER_FIXTURE_'+phase+'_INVALID_JSON'); }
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

function authorizeInstall(env,event) {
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
    catalogueProofSourceCommit,catalogueProofSha256,runId,workflowSha:env.GITHUB_SHA,attempt:1});
}

function fixtureCatalogueQuery(sql) {
  check(Buffer.isBuffer(sql)&&digest(sql)===catalogueProofSha256,'FIXTURE_PROOF_SOURCE_MISMATCH');
  const reviewed=sql.toString('utf8').trimEnd().slice(0,-1);
  // The Backend proof covers both restricted roles and their RLS policies.
  // Also exclude trigger effects and table redirection through rules or inheritance.
  return `WITH reviewed AS (${reviewed})
SELECT reviewed.*, n.oid::text AS schema_oid, t.oid::text AS table_oid, r.oid::text AS runner_oid, s.oid::text AS seed_oid,
 t.relpersistence='p'
 AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_trigger x WHERE x.tgrelid=t.oid)
 AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_rewrite x WHERE x.ev_class=t.oid)
 AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_inherits x WHERE t.oid IN (x.inhparent,x.inhrelid)) AS plain_table
FROM reviewed CROSS JOIN pg_catalog.pg_namespace n
JOIN pg_catalog.pg_class t ON t.relnamespace=n.oid AND t.relname='settings' AND t.relkind='r'
JOIN pg_catalog.pg_roles r ON r.rolname='${schema}_runner'
JOIN pg_catalog.pg_roles s ON s.rolname='${schema}_seed'
WHERE n.nspname='${schema}'`;
}

function schemaIdentity(rows) {
  const flags=['owner','isolated_policies','restricted_runner','restricted_seed','narrow_grants','private_schema','single_table','plain_table'];
  const oids=['schema_oid','table_oid','runner_oid','seed_oid'];
  const row=rows?.[0];
  check(Array.isArray(rows)&&rows.length===1&&row&&Object.keys(row).length===flags.length+oids.length&&
    flags.every(field=>row[field]===true)&&oids.every(field=>typeof row[field]==='string'&&/^[1-9][0-9]{0,9}$/.test(row[field])),
    'FIXTURE_SCHEMA_NOT_PROVEN');
  return oids.map(field=>row[field]).join('/');
}

function verifyCreated(row) {
  check(row?.slug===slug&&row.name===slug&&typeof row.id==='string'&&uuid.test(row.id)&&row.version===1&&
    row.status==='ACTIVE'&&row.ezbr_sha256===reviewedBundle&&row.verify_jwt===false&&row.import_map===false&&
    typeof row.entrypoint_path==='string'&&/(?:^|\/)index\.ts$/.test(row.entrypoint_path)&&
    (row.import_map_path==null||row.import_map_path===''),'INSTALL_IDENTITY_UNPROVEN');
  return row;
}

// Draft runner only. The protected isolated QA job and provider-wide exclusion
// adapter are intentionally unwired. GitHub concurrency does not fence manual
// provider changes, and /functions/deploy is an upsert. A reviewed adapter must
// prevent concurrent deployment of this slug and changes to its schema or roles
// for the entire callback.
export async function installOwnerDispatchFixture({proof,entry,catalogueProofSql,env,event,withProviderExclusion,fetcher=fetch}) {
  const scope=authorizeInstall(env,event);
  verifyPackage(proof,entry);
  const packageEntry=Buffer.from(entry);
  const query=fixtureCatalogueQuery(catalogueProofSql);
  check(typeof withProviderExclusion==='function','INSTALL_EXCLUSION_UNAVAILABLE');
  const request=providerRequest(env.SUPABASE_ACCESS_TOKEN,fetcher);
  const list=async phase=>functionRows(await request(management,'GET',phase));
  const readTarget=async phase=>request(management+'/'+slug,'GET',phase,undefined,true);
  const readSchema=async phase=>schemaIdentity(await request(provider+'/database/query','POST',phase,
    JSON.stringify({query,read_only:true})));
  let entered=false,receipt;
  await withProviderExclusion(scope,async assertExclusive=>{
    check(!entered&&typeof assertExclusive==='function','INSTALL_EXCLUSION_INVALID');
    entered=true;
    check(await assertExclusive()===true,'INSTALL_EXCLUSION_LOST');
    const before=await list('INSTALL_BEFORE');
    check(!before.some(row=>row.slug===slug)&&await readTarget('INSTALL_TARGET_BEFORE')===null,'SLUG_ALREADY_EXISTS');
    const schemaBefore=await readSchema('INSTALL_SCHEMA_BEFORE');
    check(await assertExclusive()===true,'INSTALL_EXCLUSION_LOST');
    let created;
    try { created=await request(management+'/deploy?slug='+slug,'POST','INSTALL_CREATE',packageForm(packageEntry)); }
    catch { throw Error('OWNER_RECEIVER_FIXTURE_INSTALL_CREATE_OUTCOME_UNKNOWN'); }
    const after=await list('INSTALL_AFTER');
    const current=await readTarget('INSTALL_TARGET_AFTER');
    check(catalogue(after.filter(row=>row.slug!==slug))===catalogue(before),'INSTALL_CATALOGUE_CHANGED');
    const expected=JSON.stringify(identity(verifyCreated(created)));
    check(JSON.stringify(identity(verifyCreated(current)))===expected&&
      JSON.stringify(identity(verifyCreated(after.find(row=>row.slug===slug))))===expected,'INSTALL_READBACK_MISMATCH');
    check(await readSchema('INSTALL_SCHEMA_AFTER')===schemaBefore,'INSTALL_SCHEMA_CHANGED');
    check(await assertExclusive()===true,'INSTALL_EXCLUSION_LOST');
    receipt={status:'OWNER_RECEIVER_FIXTURE_INSTALLED',...scope,id:current.id,version:current.version,
      existingFunctions:before.length,productionAuthorized:false};
  });
  check(receipt,'INSTALL_EXCLUSION_UNUSED');
  return receipt;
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
