// The exact legacy pair uses a private schema and bucket behind the existing QA URL.
import {matchesTask25Pair,task25} from './locked-qa-task25.mjs';
export function legacyQaTarget(lock,{dedicated=false}={}){
 if(dedicated&&!matchesTask25Pair(lock))throw Error('TASK25_QA_PAIR_REQUIRED');
 if(dedicated)return {run:'task25dec10',schema:task25.schema,role:task25.role,bucket:task25.bucket};
 return {run:task25.gatewayRun,schema:'freight_qa_rc20261110',role:'freight_qa_rc20261110_runner',bucket:'freight-documents-qa-rc20261110'};
}
const fields=['keys_ready','legacy_columns','container_ready','no_fq_r01_indexes','legacy_guard','legacy_booking_guard','legacy_booking_index','private_ready'];
export const legacyQaSchemaQuery=legacyQaQuery();
export function legacyQaQuery(lock,options){
 const {schema,role}=legacyQaTarget(lock,options);
 return `SELECT
 (SELECT count(*)::int FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid WHERE c.relnamespace=n.oid AND c.relname IN ('shipment_task2_state','shipment_task2_route') AND k.contype='p' AND k.convalidated AND pg_get_constraintdef(k.oid)='PRIMARY KEY (order_code)')=2 AS keys_ready,
 NOT EXISTS(SELECT 1 FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid WHERE c.relnamespace=n.oid AND c.relname IN ('shipment_task2_route','shipment_task2_events','shipment_task2_acts') AND a.attname='award_id' AND a.attnum>0 AND NOT a.attisdropped) AS legacy_columns,
 EXISTS(SELECT 1 FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid WHERE c.relnamespace=n.oid AND c.relname='shipment_container_numbers' AND k.contype='u' AND k.convalidated AND pg_get_constraintdef(k.oid)='UNIQUE (order_code, container_no)') AS container_ready,
 NOT EXISTS(SELECT 1 FROM pg_class c WHERE c.relnamespace=n.oid AND c.relname IN ('shipment_container_award_number_unique','shipment_task2_event_award','shipment_task2_act_award','shipment_bookings_legacy_number_uidx','shipment_bookings_registration_round_uidx')) AS no_fq_r01_indexes,
 COALESCE(position('n.round_id=NEW.round_id AND n.id=k.award_id' in pg_get_functiondef(to_regprocedure(n.nspname||'.guard_offer_selection_against_late_drafts()')))=0,false) AS legacy_guard,
 NOT EXISTS(SELECT 1 FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid WHERE c.relnamespace=n.oid AND c.relname='shipment_bookings' AND t.tgname='guard_booking_registration_scope' AND NOT t.tgisinternal) AS legacy_booking_guard,
 (SELECT count(*) FROM pg_index i JOIN pg_class x ON x.oid=i.indexrelid WHERE i.indrelid=to_regclass(n.nspname||'.shipment_bookings') AND i.indisvalid AND i.indisready AND i.indisunique AND i.indpred IS NOT NULL AND x.relname IN ('shipment_booking_number_unique','shipment_bookings_request_number_idx') AND pg_get_indexdef(i.indexrelid) LIKE '%(request_number) WHERE (request_number <> %')=1 AS legacy_booking_index,
 (SELECT count(*) FROM pg_class c WHERE c.relnamespace=n.oid AND c.relname IN ('shipment_task2_state','shipment_task2_route','shipment_task2_events','shipment_task2_acts','shipment_container_numbers','shipment_bookings') AND c.relrowsecurity AND NOT c.relforcerowsecurity AND c.relowner=current_user::regrole AND NOT EXISTS(SELECT 1 FROM unnest(ARRAY['anon','authenticated']) r CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) p WHERE has_table_privilege(r,c.oid,p)))=6 AND current_user='${role}' AS private_ready
 FROM pg_namespace n WHERE n.nspname='${schema}'`;
}
export function isolatedLegacyQaHealthSource(lock,options){
 const {role}=legacyQaTarget(lock,options);
 return `async function qaLegacySchemaReady(){
  try{return await sql.begin('read only',async tx=>{
   await tx.unsafe("SET LOCAL ROLE ${role}");
   await tx.unsafe("SET LOCAL search_path = pg_catalog");
   await tx.unsafe("SET LOCAL statement_timeout = '3000ms'");
   const rows=await tx.unsafe(${JSON.stringify(legacyQaQuery(lock,options))});
   return rows.length===1 && ${fields.map(key=>'rows[0].'+key+'===true').join(' && ')};
  });}catch{return false;}
 }`;
}
export function attachIsolatedLegacyQaHealth(code,lock,options){
 const entry='Deno.serve(async (incoming) => {',health='service: "freight-quotes", release: SOURCE_BUILD,';
 if(code.split(entry).length!==2||code.split(health).length!==2||code.includes('qaLegacySchemaReady')||code.includes('qaFqR01SchemaReady'))throw Error('QA_LEGACY_UNREVIEWED_HEALTH_TRANSFORMATION');
 const {schema}=legacyQaTarget(lock,options);
 const identity=schema===task25.schema?' qaDataSchema: '+JSON.stringify(schema)+', qaStorageBucket: '+JSON.stringify(task25.bucket)+',':'';
 return code.replace(entry,isolatedLegacyQaHealthSource(lock,options)+'\n'+entry).replace(health,health+identity+' legacyQaSchemaReady: await qaLegacySchemaReady(),');
}
