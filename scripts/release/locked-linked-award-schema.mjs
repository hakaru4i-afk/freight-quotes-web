// Fail closed when the locked API requires the linked-auction schema.
// Read-only catalog preflight; applying the reviewed migration requires the protected Owner release job.
import {existsSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {approval,validId} from './locked-release.mjs';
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
async function readCatalog(token,fetcher){
 if(!token)throw Error('SUPABASE_RELEASE_CREDENTIAL_UNAVAILABLE');
 const response=await fetcher('https://api.supabase.com/v1/projects/'+project+'/database/query/read-only',{
  method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
  body:JSON.stringify({query:schemaQuery}),redirect:'error',signal:AbortSignal.timeout(15000)
 });
 if(!response.ok)throw Error('PRODUCTION_LINKED_AWARD_SCHEMA_READBACK_HTTP_'+response.status);
 return response.json();
}
export async function assertProductionLinkedAwardSchema(source,token,fetcher=fetch){
 if(!requiresLinkedAwardSchema(source))return {required:false};
 return {required:true,...requireReadySchema(await readCatalog(token,fetcher))};
}

const reviewedBackend='911bea7866b738e3515139dd9cde11b352c97849';
const reviewedBlob='554a1841c130234a36b0dfce8e3eb3b3d7ae7d01';
const ready=row=>row?.linked_column===true&&row.expected_indexes===3&&row.expected_triggers===5&&row.linked_fk===true;
const old=row=>row?.linked_column===false&&row.expected_indexes===0&&row.expected_triggers===2&&row.linked_fk===false;
export function validateMigrationContext(lock,env){
 const fail=()=>{throw Error('LINKED_AWARD_PROTECTED_RELEASE_REQUIRED');};
 if(env.GITHUB_ACTIONS!=='true'||env.GITHUB_REPOSITORY!=='hakaru4i-afk/freight-quotes-web'||
    env.GITHUB_REF!=='refs/heads/main'||env.GITHUB_EVENT_NAME!=='workflow_dispatch'||
    env.GITHUB_WORKFLOW_REF!=='hakaru4i-afk/freight-quotes-web/.github/workflows/owner-portal-release.yml@refs/heads/main'||
    env.GITHUB_JOB!=='deploy-pages'||env.GITHUB_ACTOR!=='hakaru4i-afk'||env.GITHUB_TRIGGERING_ACTOR!=='hakaru4i-afk'||
    env.RELEASE_PUBLISH!=='true'||env.RELEASE_APPROVAL!==approval(lock)||!validId(env.GITHUB_RUN_ID))fail();
 let backup,evidence;
 try{backup=JSON.parse(env.RELEASE_BACKUP);evidence=JSON.parse(env.RELEASE_EVIDENCE);}catch{fail();}
 if(!validId(backup?.runId)||!validId(backup?.attempt)||!/^[a-f0-9]{64}$/.test(backup?.ciphertextSha256||'')||
    !['frontend','backend','e2e'].every(k=>validId(evidence?.[k]?.runId)&&validId(evidence[k].attempt)&&/^[a-f0-9]{40}$/.test(evidence[k].workflowSha||'')))fail();
 return {backupRunId:backup.runId,e2eRunId:evidence.e2e.runId};
}
export function reviewedMigrationSql(source,lock){
 if(lock.backendSha!==reviewedBackend)throw Error('LINKED_AWARD_MIGRATION_PAIR_NOT_REVIEWED');
 const bytes=readFileSync(join(source,migrationPath));
 const blob=createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
 if(blob!==reviewedBlob)throw Error('LINKED_AWARD_MIGRATION_SOURCE_MISMATCH');
 // The documented Management API migration endpoint runs atomically. Hold the selection table
 // lock, prove the exact legacy layout, and compare every historical row inside that transaction.
 return `
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
LOCK TABLE freight.offer_selections IN ACCESS EXCLUSIVE MODE;
DO $issue94_pre$
DECLARE s record;
BEGIN
 SELECT * INTO s FROM (${schemaQuery}) AS catalog;
 IF s.linked_column OR s.expected_indexes<>0 OR s.expected_triggers<>2 OR s.linked_fk
 OR NOT EXISTS(SELECT 1 FROM pg_indexes WHERE schemaname='freight' AND tablename='offer_selections'
  AND indexname='shipment_single_winner_per_round' AND indexdef='CREATE UNIQUE INDEX shipment_single_winner_per_round ON freight.offer_selections USING btree (round_id)')
 THEN RAISE EXCEPTION 'ISSUE94_UNEXPECTED_LEGACY_SCHEMA'; END IF;
END $issue94_pre$;
CREATE TEMP TABLE issue94_before ON COMMIT DROP AS SELECT id,to_jsonb(s) AS payload FROM freight.offer_selections s;
${bytes.toString('utf8')}
DO $issue94_post$
DECLARE s record;
BEGIN
 SELECT * INTO s FROM (${schemaQuery}) AS catalog;
 IF NOT s.linked_column OR s.expected_indexes<>3 OR s.expected_triggers<>5 OR NOT s.linked_fk
 THEN RAISE EXCEPTION 'ISSUE94_SCHEMA_READBACK_FAILED'; END IF;
 IF EXISTS(SELECT 1 FROM freight.offer_selections WHERE linked_tender_id IS NOT NULL)
 OR EXISTS(SELECT 1 FROM (
  (SELECT id,payload FROM pg_temp.issue94_before EXCEPT ALL SELECT id,to_jsonb(a)-'linked_tender_id' FROM freight.offer_selections a)
  UNION ALL
  (SELECT id,to_jsonb(a)-'linked_tender_id' FROM freight.offer_selections a EXCEPT ALL SELECT id,payload FROM pg_temp.issue94_before)
 ) changed)
 THEN RAISE EXCEPTION 'ISSUE94_HISTORICAL_ROWS_CHANGED'; END IF;
END $issue94_post$;
`;
}
export async function migrateProductionLinkedAwardSchema(source,lock,token,env=process.env,fetcher=fetch){
 if(!requiresLinkedAwardSchema(source))return {required:false};
 const context=validateMigrationContext(lock,env);
 const rows=await readCatalog(token,fetcher);
 const state=Array.isArray(rows)&&rows.length===1?rows[0]:null;
 if(ready(state))return {required:true,applied:false,...requireReadySchema(rows)};
 if(!old(state))throw Error('LINKED_AWARD_PARTIAL_SCHEMA_MANUAL_REVIEW_REQUIRED');
 const query=reviewedMigrationSql(source,lock);
 const response=await fetcher('https://api.supabase.com/v1/projects/'+project+'/database/migrations',{
  method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json','Idempotency-Key':'issue94-linked-award-'+reviewedBlob},
  body:JSON.stringify({name:'issue94_linked_auction_award',query}),redirect:'error',signal:AbortSignal.timeout(90000)
 });
 if(!response.ok)throw Error('LINKED_AWARD_MIGRATION_HTTP_'+response.status);
 return {required:true,applied:true,...context,...requireReadySchema(await readCatalog(token,fetcher))};
}
