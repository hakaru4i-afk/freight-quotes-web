// FQ-R01: exact reviewed migration, isolated QA only; no credential expansion.
import {existsSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {qaRun,requireCheck} from './locked-release.mjs';
import {validateRfqStagingContext} from './locked-rfq-schema.mjs';
export const fqR01MigrationPath='staging/fq-r01/migration.sql';
export const fqR01BookingPath='staging/fq-r01/booking-registration-scope.sql';
const bookingBlob='9c05f1dd4baa263cc714c54c39047d395bbb78ef';
const reviewedBlob='ce9790cfbf35fe943048deb030ad303345799730';
const schema='freight_qa_'+qaRun,role=schema+'_runner';
export function requiresFqR01Schema(source){
 const file=join(source,'src/transport-application/task2-snapshot-read.mjs');
 const required=existsSync(file)&&readFileSync(file,'utf8').includes('assignmentArchive');
 if(required)requireCheck(existsSync(join(source,fqR01MigrationPath)),'FQ_R01_MIGRATION_MISSING');
 return required;
}
export function reviewedFqR01Sql(source){
 const bytes=readFileSync(join(source,fqR01MigrationPath));
 const blob=createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
 requireCheck(blob===reviewedBlob,'FQ_R01_MIGRATION_NOT_REVIEWED');
 requireCheck(existsSync(join(source,fqR01BookingPath)),'FQ_R01_BOOKING_MIGRATION_MISSING');
 const booking=readFileSync(join(source,fqR01BookingPath));
 const bookingHash=createHash('sha1').update('blob '+booking.length+'\0').update(booking).digest('hex');
 requireCheck(bookingHash===bookingBlob,'FQ_R01_BOOKING_MIGRATION_NOT_REVIEWED');
 const sql=Buffer.concat([bytes,Buffer.from('\n'),booking]).toString('utf8').replaceAll('freight.',schema+'.');
 requireCheck(!sql.includes('freight.')&&sql.includes(schema+'.guard_offer_selection_against_late_drafts()'),'FQ_R01_UNSAFE_SCHEMA_TRANSFORM');
 return sql;
}
export function validateFqR01Staging(source,lock,env){
 validateRfqStagingContext(lock,env);
 return reviewedFqR01Sql(source);
}
export function fqR01Catalog(){
 const tables="'shipment_task2_state','shipment_task2_route','shipment_task2_events','shipment_task2_acts','shipment_container_numbers'";
 return `SELECT
 (SELECT count(*)::int FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='${schema}' AND c.relname IN ('shipment_task2_state','shipment_task2_route') AND k.contype='p' AND k.convalidated AND pg_get_constraintdef(k.oid)='PRIMARY KEY (order_code, award_id)')=2 AS keys_ready,
 (SELECT count(*)::int FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='${schema}' AND c.relname IN ('shipment_task2_state','shipment_task2_route','shipment_task2_events','shipment_task2_acts','shipment_container_numbers') AND a.attname='award_id' AND a.attnum>0 AND NOT a.attisdropped AND a.atttypid='text'::regtype AND (c.relname NOT IN ('shipment_task2_state','shipment_task2_route') OR a.attnotnull))=5 AS columns_ready,
 (SELECT count(*)::int FROM pg_index i JOIN pg_class x ON x.oid=i.indexrelid JOIN pg_class c ON c.oid=i.indrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='${schema}' AND i.indisvalid AND i.indisready AND ((c.relname='shipment_container_numbers' AND x.relname='shipment_container_award_number_unique' AND i.indisunique AND pg_get_indexdef(i.indexrelid) LIKE '%(order_code, COALESCE(award_id, %), container_no)') OR (c.relname='shipment_task2_events' AND x.relname='shipment_task2_event_award' AND pg_get_indexdef(i.indexrelid) LIKE '%(order_code, award_id, created_at DESC)') OR (c.relname='shipment_task2_acts' AND x.relname='shipment_task2_act_award' AND pg_get_indexdef(i.indexrelid) LIKE '%(order_code, award_id, created_at DESC)')))=3 AS indexes_ready,
 NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid=to_regclass('${schema}.shipment_container_numbers') AND conname='shipment_container_numbers_order_code_container_no_key') AS old_key_absent,
 COALESCE(position('n.round_id=NEW.round_id AND n.id=k.award_id' in pg_get_functiondef(to_regprocedure('${schema}.guard_offer_selection_against_late_drafts()')))>0,false) AS guard_ready,
 (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='${schema}' AND c.relname IN (${tables}) AND c.relrowsecurity AND NOT c.relforcerowsecurity AND c.relowner=to_regrole('${role}') AND NOT EXISTS(SELECT 1 FROM unnest(ARRAY['anon','authenticated']) r CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) p WHERE has_table_privilege(r,c.oid,p)))=5 AS private_ready,
 (SELECT count(*)::int FROM pg_index i JOIN pg_class x ON x.oid=i.indexrelid WHERE i.indrelid=to_regclass('${schema}.shipment_bookings') AND i.indisvalid AND i.indisready AND i.indisunique AND i.indpred IS NOT NULL AND ((x.relname='shipment_bookings_legacy_number_uidx' AND pg_get_indexdef(i.indexrelid) LIKE '%(request_number) WHERE%') OR (x.relname='shipment_bookings_registration_round_uidx' AND pg_get_indexdef(i.indexrelid) LIKE '%(request_number, source_kind, source_id) WHERE%')))=2
 AND NOT EXISTS(SELECT 1 FROM pg_index i JOIN pg_class x ON x.oid=i.indexrelid WHERE i.indrelid=to_regclass('${schema}.shipment_bookings') AND x.relname IN ('shipment_bookings_request_number_idx','shipment_booking_number_unique'))
 AND EXISTS(SELECT 1 FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid JOIN pg_class c ON c.oid=t.tgrelid WHERE t.tgrelid=to_regclass('${schema}.shipment_bookings') AND t.tgname='guard_booking_registration_scope' AND NOT t.tgisinternal AND t.tgenabled='O' AND p.oid=to_regprocedure('${schema}.guard_booking_registration_scope()') AND NOT p.prosecdef AND p.proowner=c.relowner AND c.relrowsecurity AND NOT EXISTS(SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE')) AS booking_ready`;
}
export function attachIsolatedFqR01Health(code){
 const entry='Deno.serve(async (incoming) => {',health='service: "freight-quotes", release: SOURCE_BUILD,';
 requireCheck(code.split(entry).length===2&&code.split(health).length===2&&!code.includes('qaFqR01SchemaReady'),'FQ_R01_UNREVIEWED_HEALTH_TRANSFORM');
 const fn=`async function qaFqR01SchemaReady(){
 try{return await sql.begin('read only',async tx=>{
  await tx.unsafe("SET LOCAL ROLE ${role}");
  await tx.unsafe("SET LOCAL search_path = pg_catalog");
  await tx.unsafe("SET LOCAL statement_timeout = '3000ms'");
  const rows=await tx.unsafe(${JSON.stringify(fqR01Catalog())});
  const r=rows[0];
  return rows.length===1 && r.keys_ready===true && r.columns_ready===true && r.indexes_ready===true && r.old_key_absent===true && r.guard_ready===true && r.private_ready===true && r.booking_ready===true;
 });}catch{return false;}
}`;
 return code.replace(entry,fn+'\n'+entry).replace(health,health+' fqR01SchemaReady: await qaFqR01SchemaReady(),');
}
