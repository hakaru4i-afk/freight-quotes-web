// Fail closed when the locked API requires the linked-auction schema.
// Catalog inspection is read-only. This module never executes migrations.
import {existsSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
const project='ooclsrndeygojtofuyte';
export const migrationPath='staging/linked-auction-award/award-history-candidate.sql';
export const schemaQuery=`
SELECT
  EXISTS(SELECT 1 FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='freight' AND c.relname='offer_selections' AND a.attname='linked_tender_id' AND a.attnum>0 AND NOT a.attisdropped AND NOT a.attnotnull AND a.atttypid='text'::regtype) AS linked_column,
  (SELECT count(*)::int FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid JOIN pg_class t ON t.oid=i.indrelid JOIN pg_namespace n ON n.oid=t.relnamespace WHERE n.nspname='freight' AND t.relname='offer_selections' AND c.relname IN ('shipment_single_winner_per_round','shipment_single_linked_award_per_round','shipment_single_award_per_linked_tender') AND i.indisunique AND i.indisvalid AND i.indisready AND i.indpred IS NOT NULL) AS expected_indexes,
  (SELECT count(*)::int FROM pg_trigger g JOIN pg_class c ON c.oid=g.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='freight' AND NOT g.tgisinternal AND g.tgenabled IN ('O','A') AND ((c.relname='bids' AND g.tgname='linked_auction_bid_guard') OR (c.relname='requests' AND g.tgname='linked_auction_request_guard') OR (c.relname='declines' AND g.tgname='linked_auction_decline_guard') OR (c.relname='offer_selections' AND g.tgname IN ('immutable_offer_selection','shipment_offer_selection_late_draft_guard')))) AS expected_triggers,
  EXISTS(SELECT 1 FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_class t ON t.oid=k.confrelid JOIN pg_namespace tn ON tn.oid=t.relnamespace WHERE n.nspname='freight' AND c.relname='offer_selections' AND tn.nspname='freight' AND t.relname='tenders' AND k.contype='f' AND k.convalidated AND pg_get_constraintdef(k.oid) LIKE 'FOREIGN KEY (linked_tender_id)%') AS linked_fk
`;
export function requiresLinkedAwardSchema(source){
 const file=join(source,'src','transport-application','existing-round-auction.mjs');
 if(!existsSync(file))return false;
 const required=readFileSync(file,'utf8').includes('linkedAwardSchemaReady');
 if(required&&!existsSync(join(source,migrationPath)))throw Error('LOCKED_LINKED_AWARD_MIGRATION_SOURCE_MISSING');
 return required;
}
export function requireReadySchema(rows){
 const row=Array.isArray(rows)&&rows.length===1?rows[0]:null;
 if(!row||row.linked_column!==true||row.expected_indexes!==3||row.expected_triggers!==5||row.linked_fk!==true)throw Error('PRODUCTION_LINKED_AWARD_SCHEMA_NOT_READY');
 return {linkedColumn:true,indexes:3,triggers:5,foreignKey:true};
}
export async function assertProductionLinkedAwardSchema(source,token,fetcher=fetch){
 if(!requiresLinkedAwardSchema(source))return {required:false};
 if(!token)throw Error('SUPABASE_RELEASE_CREDENTIAL_UNAVAILABLE');
 const response=await fetcher('https://api.supabase.com/v1/projects/'+project+'/database/query/read-only',{
  method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
  body:JSON.stringify({query:schemaQuery}),redirect:'error',signal:AbortSignal.timeout(15000)
 });
 if(!response.ok)throw Error('PRODUCTION_LINKED_AWARD_SCHEMA_READBACK_HTTP_'+response.status);
 return {required:true,...requireReadySchema(await response.json())};
}
