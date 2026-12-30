import {qaPackageFilename} from './locked-qa-runtime.mjs';
import {qaProject,requireCheck} from './locked-release.mjs';

const schema='freight_qa_rc20261110';
const runnerRole=schema+'_runner';
const runtime='freight-api-qa-rc20261110';
const adapter='freight-owner-467-runner-dispatch-qa';
const management='https://api.supabase.com/v1/projects/'+qaProject;
const sha256=/^(?!0{64}$)[a-f0-9]{64}$/;
const uuid=/^(?!00000000-0000-0000-0000-000000000000$)[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const decimal=/^[1-9][0-9]{0,15}$/;
const oid=value=>typeof value==='string'&&/^[1-9][0-9]{0,9}$/.test(value)&&Number(value)<=4294967295;
const count=value=>typeof value==='string'&&(value==='0'||decimal.test(value))&&Number.isSafeInteger(Number(value));
const exactFields=(value,keys)=>value&&!Array.isArray(value)&&Object.keys(value).length===keys.length&&
  keys.every(key=>Object.hasOwn(value,key));
const check=(value,code)=>requireCheck(value,'OWNER_467_RUNNER_EPOCH_COLLECT_'+code);
const epochKey='owner-dispatch-receiver-epoch:v1';
const versionKey='task-classification-storage-version';
const journalPrefix='owner-dispatch-journal:v1:';
const externalPrefix='owner-dispatch-external-intent:v1:';
const identityDigest='429f22c30514a0a56e6ed30356102ac6b66a1c92927b6b649d812a3e7ac6bb32';

// Only the already-protected postgres initializer needs SET on the runner role.
// The Management read-only session must have complete visibility of settings.
const catalogueSql=`SELECT pg_catalog.current_database() AS database_name,
 d.oid::text AS database_oid,n.oid::text AS schema_oid,t.oid::text AS settings_oid,r.oid::text AS runner_oid,
 r.rolname::text AS runner_role,(n.nspname::text||'.'||t.relname::text) AS settings_relation,
 NOT (r.rolcanlogin OR r.rolsuper OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication OR r.rolbypassrls)
   AND pg_catalog.pg_has_role('postgres'::name,r.oid,'SET') AS restricted_runner,
 t.relkind='r' AND t.relpersistence='p'
   AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_trigger tr WHERE tr.tgrelid=t.oid AND tr.tgenabled<>'D')
   AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_rewrite rw WHERE rw.ev_class=t.oid) AS plain_settings,
 pg_catalog.has_table_privilege(current_user,t.oid,'SELECT')
   AND NOT pg_catalog.row_security_active(t.oid) AS settings_visible,
 markers.phase,markers.phase_count,markers.epoch,markers.epoch_count,markers.dispatch_entries,markers.external_intents,
 pending.pending_count,pending.identity_digest,
 (extract(epoch FROM pg_catalog.clock_timestamp())*1000)::bigint::text AS observed_ms
 FROM pg_catalog.pg_namespace n
 JOIN pg_catalog.pg_class t ON t.relnamespace=n.oid AND t.relname='settings'
 JOIN pg_catalog.pg_roles r ON r.rolname='${runnerRole}'
 JOIN pg_catalog.pg_database d ON d.datname=pg_catalog.current_database()
 CROSS JOIN (
  SELECT max(value::text) FILTER (WHERE key='${versionKey}') AS phase,
   (count(*) FILTER (WHERE key='${versionKey}'))::text AS phase_count,
   max(value::text) FILTER (WHERE key='${epochKey}') AS epoch,
   (count(*) FILTER (WHERE key='${epochKey}'))::text AS epoch_count,
   (count(*) FILTER (WHERE left(key,length('${journalPrefix}'))='${journalPrefix}'))::text AS dispatch_entries,
   (count(*) FILTER (WHERE left(key,length('${externalPrefix}'))='${externalPrefix}'))::text AS external_intents
  FROM ${schema}.settings
  WHERE key IN ('${versionKey}','${epochKey}') OR left(key,length('${journalPrefix}'))='${journalPrefix}'
    OR left(key,length('${externalPrefix}'))='${externalPrefix}'
 ) markers
 CROSS JOIN (
  SELECT count(*)::text AS pending_count,min(native.identity_digest) AS identity_digest
  FROM (
   SELECT pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.format('[%s,%s,%s,%s]',
    pg_catalog.to_json(e.record_id),pg_catalog.to_json(e.source_key),
    pg_catalog.to_json(e.feedback_id::text),pg_catalog.to_json(e.github_branch)), 'UTF8')),'hex') AS identity_digest
   FROM ${schema}.owner_register_execution e
   JOIN ${schema}.portal_feedback_requests f ON f.id=e.feedback_id
   JOIN ${schema}.settings p ON p.key='task-classification:'||e.source_key
   WHERE e.source_key='github:freight-quotes-web:issue:6864729242' AND e.record_id='GH-FE-467' AND e.register_name='developments'
    AND e.decision='in_progress' AND e.dispatch_status='pending' AND e.deadline='2027-01-04'
    AND e.github_base_sha IS NULL AND e.github_run_id IS NULL AND e.last_error=''
    AND f.sender_role='owner' AND f.status='in_progress'
    AND (CASE WHEN pg_catalog.pg_input_is_valid(p.value,'jsonb') THEN p.value::jsonb END)
      @> '{"category":"F","priority":"P1","technicalMinimum":"full_protected_acceptance"}'::jsonb
    AND e.github_branch='owner-task/'||e.dispatch_key::text
  ) native
 ) pending
 WHERE n.nspname='${schema}'`;

async function boundedBody(response,limit){
  const declared=response.headers.get('content-length');
  check(response.body&&(declared===null||(/^[0-9]{1,8}$/.test(declared)&&Number(declared)<=limit)),'BODY_LIMIT');
  const chunks=[];
  let length=0;
  try{
    for await(const chunk of response.body){
      length+=chunk.byteLength;
      check(length<=limit,'BODY_LIMIT');
      chunks.push(chunk);
    }
  }catch(error){
    if(error?.message==='OWNER_467_RUNNER_EPOCH_COLLECT_BODY_LIMIT')throw error;
    throw Error('OWNER_467_RUNNER_EPOCH_COLLECT_BODY_UNVERIFIED');
  }
  return Buffer.concat(chunks,length);
}

async function json(response){
  check(/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type')??''),'JSON_FORMAT');
  const bytes=await boundedBody(response,16384);
  try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}
  catch{throw Error('OWNER_467_RUNNER_EPOCH_COLLECT_JSON_FORMAT');}
}

function deployment(row,slug){
  const isCore=slug===runtime;
  const hasNoLegacyMap=!isCore&&row?.version===0&&row.import_map==null&&
    (row.import_map_path==null||row.import_map_path==='');
  check(row?.slug===slug&&row.status==='ACTIVE'&&typeof row.id==='string'&&uuid.test(row.id)&&
    Number.isSafeInteger(row.version)&&row.version>=(isCore?1:0)&&typeof row.verify_jwt==='boolean'&&
    (typeof row.import_map==='boolean'||hasNoLegacyMap)&&
    (!isCore||(typeof row.ezbr_sha256==='string'&&sha256.test(row.ezbr_sha256))),'DEPLOYMENT_METADATA');
  return Object.freeze({slug,id:row.id,version:row.version,status:row.status,verifyJwt:row.verify_jwt,importMap:hasNoLegacyMap?false:row.import_map,
    ...(isCore?{providerBundleSha256:row.ezbr_sha256}:{})});
}

async function sourceBytes(response,metadata,isCore){
  const contentType=response.headers.get('content-type');
  check(/^multipart\/form-data\s*;/i.test(contentType??''),'SOURCE_FORMAT');
  const limit=(isCore?16:1)*1024*1024;
  const body=await boundedBody(response,limit+65536);
  let form;
  try{form=await new Response(body,{headers:{'Content-Type':contentType}}).formData();}
  catch{throw Error('OWNER_467_RUNNER_EPOCH_COLLECT_SOURCE_FORMAT');}
  const parts=new Set();
  let source;
  for(const [key,value] of form){
    if(key==='metadata'&&typeof value==='string'){
      check(!parts.has('metadata')&&value.length<=32768,'SOURCE_PART');
      parts.add('metadata');
      continue;
    }
    check(value instanceof File,'SOURCE_PART');
    let name;
    try{name=qaPackageFilename(value.name,metadata,{legacyVersionZero:!isCore});}
    catch{throw Error('OWNER_467_RUNNER_EPOCH_COLLECT_SOURCE_PART');}
    check(!parts.has(name)&&(name==='index.ts'?value.size>0&&value.size<=limit:isCore&&value.size>0&&value.size<=65536),
      'SOURCE_PART');
    parts.add(name);
    if(name==='index.ts')source=new Uint8Array(await value.arrayBuffer());
  }
  check(source,'SOURCE_PART');
  return source;
}

function catalogue(rows){
  const row=rows?.[0];
  const keys=['database_name','database_oid','schema_oid','settings_oid','runner_oid','runner_role','settings_relation',
    'restricted_runner','plain_settings','settings_visible','phase','phase_count','epoch','epoch_count','dispatch_entries',
    'external_intents','pending_count','identity_digest','observed_ms'];
  check(Array.isArray(rows)&&rows.length===1&&exactFields(row,keys)&&row.database_name==='postgres'&&
    row.runner_role===runnerRole&&row.settings_relation===schema+'.settings'&&row.restricted_runner===true&&
    row.plain_settings===true&&row.settings_visible===true&&[row.database_oid,row.schema_oid,row.settings_oid,row.runner_oid].every(oid)&&
    row.phase_count==='1'&&['1','legacy','frozen-standard','frozen-legacy'].includes(row.phase)&&
    ((row.epoch_count==='0'&&row.epoch===null)||(row.epoch_count==='1'&&typeof row.epoch==='string'&&decimal.test(row.epoch)))&&
    count(row.dispatch_entries)&&count(row.external_intents)&&row.pending_count==='1'&&row.identity_digest===identityDigest&&
    typeof row.observed_ms==='string'&&/^[1-9][0-9]{12}$/.test(row.observed_ms),'CATALOGUE_SCOPE');
  return Object.freeze({project:qaProject,schema,databaseName:row.database_name,databaseHost:'db.'+qaProject+'.supabase.co',
    runnerRole:row.runner_role,settingsRelation:row.settings_relation,restrictedRunner:row.restricted_runner,
    plainSettings:row.plain_settings,phase:row.phase,epoch:row.epoch,dispatchEntries:Number(row.dispatch_entries),
    externalIntents:Number(row.external_intents),observedAtMs:Number(row.observed_ms),databaseOid:row.database_oid,
    schemaOid:row.schema_oid,settingsOid:row.settings_oid,runnerOid:row.runner_oid});
}

export function createOwner467RunnerEpochStageReaders({providerToken,readOnlyToken,fetcher=fetch,now=Date.now}={}){
  check([providerToken,readOnlyToken].every(token=>typeof token==='string'&&token.length<=4096&&/^\S+$/.test(token))&&
    providerToken!==readOnlyToken&&typeof fetcher==='function'&&typeof now==='function','CONFIGURATION');

  const read=async (path,method,token,accept,body)=>{
    let response;
    try{
      response=await fetcher(management+path,{method,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000),
        headers:{Authorization:'Bearer '+token,Accept:accept,...(body===undefined?{}:{'Content-Type':'application/json'})},body});
    }catch{throw Error('OWNER_467_RUNNER_EPOCH_COLLECT_HTTP_UNVERIFIED');}
    check(response?.status===200||(method==='POST'&&response?.status===201),'HTTP_UNVERIFIED');
    return response;
  };

  return Object.freeze({
    async readStageDeployment(input){
      check(exactFields(input,['project','slug'])&&input.project===qaProject&&[runtime,adapter].includes(input.slug),'DEPLOYMENT_SCOPE');
      const slug=input.slug,route='/functions/'+slug;
      const metadata=async()=>json(await read(route,'GET',providerToken,'application/json'));
      const beforeRaw=await metadata();
      const before=deployment(beforeRaw,slug);
      const bundleBytes=await sourceBytes(await read(route+'/body','GET',providerToken,'multipart/form-data'),before,slug===runtime);
      const afterRaw=await metadata();
      const after=deployment(afterRaw,slug);
      check(Object.entries(before).every(([key,value])=>after[key]===value)&&
        ['entrypoint_path','import_map','import_map_path','source_sha256','ezbr_sha256'].every(key=>beforeRaw[key]===afterRaw[key]),'DEPLOYMENT_CHANGED');
      const observedAtMs=now();
      check(Number.isSafeInteger(observedAtMs)&&observedAtMs>0,'OBSERVED_TIME');
      return Object.freeze({project:qaProject,observedAtMs,before,after,bundleBytes});
    },

    async readStageCatalogue(input){
      check(exactFields(input,['project','schema'])&&input.project===qaProject&&input.schema===schema,'CATALOGUE_SCOPE');
      const response=await read('/database/query/read-only','POST',readOnlyToken,'application/json',
        JSON.stringify({query:catalogueSql,disable_statement_timeout:false}));
      return catalogue(await json(response));
    }
  });
}
