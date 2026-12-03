// SH88: additive RFQ schema, exact reviewed SQL and isolated/production release gates.
import {existsSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {project,qaProject,qaRun,requireCheck,validateLock} from './locked-release.mjs';
import {validateMigrationContext} from './locked-linked-award-schema.mjs';

export const rfqMigrationPath='staging/supplier-rfq-20261202.sql';
const reviewedBlob='8731c310ad96b9f282e65d1379e1506f6d242836';
const columns='id:uuid:true,request_key:uuid:true,created_by:text:true,supplier_login:text:true,title:text:true,requirements:text:true,state:text:true,proposal:text:false,created_at:timestamp with time zone:true,answered_at:timestamp with time zone:false';
const target=mode=>{
 if(mode==='production')return {ref:project,schema:'freight'};
 if(mode==='staging')return {ref:qaProject,schema:'freight_qa_'+qaRun};
 throw Error('RFQ_INVALID_SCHEMA_TARGET');
};
export function rfqCatalog(mode){
 const {schema}=target(mode);
 return `SELECT c.oid IS NOT NULL AS present,
 COALESCE(c.relkind='r' AND c.relrowsecurity,false) AS private_table,
 (SELECT string_agg(a.attname||':'||format_type(a.atttypid,a.atttypmod)||':'||a.attnotnull::text,',' ORDER BY a.attnum) FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped) AS columns,
 (SELECT count(*)::int FROM pg_constraint k WHERE k.conrelid=c.oid AND k.convalidated AND k.contype='c') AS checks,
 (SELECT count(*)::int FROM pg_constraint k WHERE k.conrelid=c.oid AND k.convalidated AND ((k.contype='p' AND pg_get_constraintdef(k.oid)='PRIMARY KEY (id)') OR (k.contype='u' AND pg_get_constraintdef(k.oid)='UNIQUE (created_by, request_key)'))) AS keys,
 (SELECT count(*)::int FROM pg_indexes i WHERE i.schemaname='${schema}' AND i.tablename='supplier_rfq_requests' AND ((i.indexname='supplier_rfq_recipient_idx' AND i.indexdef LIKE '%(supplier_login, created_at DESC, id)') OR (i.indexname='supplier_rfq_creator_idx' AND i.indexdef LIKE '%(created_by, created_at DESC, id)'))) AS indexes,
 COALESCE((SELECT bool_and(NOT has_table_privilege(roles.role_name,c.oid,privs.privilege_name)) FROM unnest(ARRAY['anon','authenticated']) AS roles(role_name) CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) AS privs(privilege_name)),false) AS denied
 FROM (SELECT to_regclass('${schema}.supplier_rfq_requests') AS oid) t LEFT JOIN pg_class c ON c.oid=t.oid`;
}
export function rfqState(rows){
 requireCheck(Array.isArray(rows)&&rows.length===1&&typeof rows[0].present==='boolean','RFQ_SCHEMA_READBACK_INVALID');
 const r=rows[0];
 if(!r.present)return 'absent';
 requireCheck(r.private_table===true&&r.columns===columns&&r.checks===7&&r.keys===2&&r.indexes===2&&r.denied===true,'RFQ_SCHEMA_DRIFT');
 return 'ready';
}
export function requiresRfqSchema(source){return existsSync(join(source,'src','transport-application','supplier-rfq.mjs'));}
export function reviewedRfqSql(source,mode){
 const bytes=readFileSync(join(source,rfqMigrationPath));
 const blob=createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
 requireCheck(blob===reviewedBlob,'RFQ_MIGRATION_SOURCE_NOT_REVIEWED');
 const {schema}=target(mode);
 const sql=bytes.toString('utf8').replaceAll('freight.supplier_rfq_requests',schema+'.supplier_rfq_requests');
 return `SET LOCAL lock_timeout='5s'; SET LOCAL statement_timeout='60s';
 DO $rfq_pre$ BEGIN IF to_regclass('${schema}.supplier_rfq_requests') IS NOT NULL THEN RAISE EXCEPTION 'RFQ_SCHEMA_ALREADY_EXISTS'; END IF; END $rfq_pre$;
 ${sql}
 DO $rfq_post$ DECLARE observed record; BEGIN SELECT * INTO observed FROM (${rfqCatalog(mode)}) q;
 IF NOT observed.present OR NOT observed.private_table OR observed.columns IS DISTINCT FROM '${columns}' OR observed.checks<>7 OR observed.keys<>2 OR observed.indexes<>2 OR NOT observed.denied THEN RAISE EXCEPTION 'RFQ_SCHEMA_READBACK_FAILED'; END IF; END $rfq_post$;`;
}
export function validateRfqStagingContext(lock,env){
 validateLock(lock);
 requireCheck(env.GITHUB_ACTIONS==='true'&&env.GITHUB_REPOSITORY==='hakaru4i-afk/freight-quotes-web'&&env.GITHUB_REF==='refs/heads/main'&&env.GITHUB_EVENT_NAME==='workflow_dispatch'&&env.GITHUB_WORKFLOW_REF==='hakaru4i-afk/freight-quotes-web/.github/workflows/locked-qa-staging.yml@refs/heads/main'&&env.GITHUB_JOB==='prepare'&&env.GITHUB_ACTOR==='hakaru4i-afk'&&env.GITHUB_TRIGGERING_ACTOR==='hakaru4i-afk','RFQ_PROTECTED_STAGING_REQUIRED');
}
export async function ensureRfqSchema(source,lock,mode,token,env=process.env,fetcher=fetch){
 if(!requiresRfqSchema(source))return {required:false};
 validateLock(lock);
 if(mode==='production')validateMigrationContext(lock,env);
 else if(mode==='staging')validateRfqStagingContext(lock,env);
 else throw Error('RFQ_INVALID_SCHEMA_TARGET');
 requireCheck(token,'RFQ_MIGRATION_CREDENTIAL_UNAVAILABLE');
 // Validate bytes even when already applied; an unknown candidate cannot inherit a receipt.
 const query=reviewedRfqSql(source,mode);
 const {ref}=target(mode),base='https://api.supabase.com/v1/projects/'+ref+'/database/';
 const post=async(path,body)=>{
  const response=await fetcher(base+path,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(90000)});
  requireCheck(response.ok,'RFQ_DATABASE_HTTP_'+response.status);
  return response;
 };
 const read=async()=>rfqState(await (await post('query/read-only',{query:rfqCatalog(mode)})).json());
 if(await read()==='ready')return {required:true,applied:false,mode};
 await post('migrations',{name:'sh88_supplier_rfq_'+mode,query});
 requireCheck(await read()==='ready','RFQ_SCHEMA_NOT_APPLIED');
 return {required:true,applied:true,mode};
}

// Fixed, read-only isolated runtime probe: no caller SQL, no credentials or rows exposed.
export function isolatedRfqHealthSource(){
 const schema='freight_qa_'+qaRun,role=schema+'_runner';
 const query=rfqCatalog('staging');
 const ownership="SELECT current_user = '"+role+"' AS isolated, EXISTS(SELECT 1 FROM pg_catalog.pg_class WHERE oid=pg_catalog.to_regclass('"+schema+".supplier_rfq_requests') AND relowner=current_user::regrole AND NOT relforcerowsecurity) AS owner_ready";
 return `async function qaRfqSchemaReady(){
  try {
   return await sql.begin('read only',async tx=>{
    await tx.unsafe("SET LOCAL ROLE ${role}");
    await tx.unsafe("SET LOCAL search_path = pg_catalog");
    await tx.unsafe("SET LOCAL statement_timeout = '3000ms'");
    const rows=await tx.unsafe(${JSON.stringify(query)});
    const scope=await tx.unsafe(${JSON.stringify(ownership)});
    const r=rows[0],s=scope[0];
    return rows.length===1 && r.present===true && r.private_table===true && r.columns===${JSON.stringify(columns)} && r.checks===7 && r.keys===2 && r.indexes===2 && r.denied===true && scope.length===1 && s.isolated===true && s.owner_ready===true;
   });
  }catch{return false;}
 }`;
}
export function attachIsolatedRfqHealth(code){
 const entry='Deno.serve(async (incoming) => {',health='service: "freight-quotes", release: SOURCE_BUILD,';
 requireCheck(code.split(entry).length===2&&code.split(health).length===2&&!code.includes('qaRfqSchemaReady'),'RFQ_UNREVIEWED_QA_HEALTH_TRANSFORMATION');
 return code.replace(entry,isolatedRfqHealthSource()+'\n'+entry).replace(health,health+' rfqSchemaReady: await qaRfqSchemaReady(),');
}
