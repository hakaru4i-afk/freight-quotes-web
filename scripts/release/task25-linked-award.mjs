import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {legacyQaSchemaQuery} from './locked-qa-legacy-schema.mjs';
import {task25} from './locked-qa-task25.mjs';

const {schema,role}=task25;
const sourceSha256='4cbf3c1a6e030531fdad59fee12d0b96697523291039fc0700fb9733e12be4da';
const legacy=legacyQaSchemaQuery.replaceAll('freight_qa_rc20261110',schema);
const ready="SELECT to_jsonb(legacy) INTO x FROM ("+legacy+") legacy;\n IF x IS NULL OR EXISTS(SELECT 1 FROM jsonb_each(x) j WHERE j.value IS DISTINCT FROM 'true'::jsonb) THEN RAISE EXCEPTION 'TASK25_LEGACY_SCHEMA_NOT_READY'; END IF;";
export function task25LinkedAward(mode='rollback',source){
 if(!['rollback','apply'].includes(mode))throw Error('TASK25_AWARD_MODE_INVALID');
 if(typeof source!=='string'&&!Buffer.isBuffer(source))throw Error('TASK25_AWARD_PINNED_SOURCE_REQUIRED');
 if(createHash('sha256').update(source).digest('hex')!==sourceSha256)throw Error('TASK25_AWARD_SOURCE_MISMATCH');
 const body=String(source).replaceAll('freight.',schema+'.').replaceAll("'freight'","'"+schema+"'")
   .replace('DROP INDEX '+schema+'.shipment_single_winner_per_round;',
            'DROP INDEX '+schema+'.offer_selections_round_id_idx;');
 return `BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='15s';
SET LOCAL ROLE ${role};
SET LOCAL search_path=pg_catalog;
LOCK TABLE ${schema}.offer_selections, ${schema}.tenders, ${schema}.tender_events,
 ${schema}.requests, ${schema}.bids, ${schema}.declines, ${schema}.sessions,
 ${schema}.ci_credential_leases IN SHARE ROW EXCLUSIVE MODE;
DO $pre$
DECLARE x jsonb;
BEGIN
 IF current_user <> '${role}' OR EXISTS(SELECT 1 FROM ${schema}.sessions)
  OR EXISTS(SELECT 1 FROM ${schema}.ci_credential_leases WHERE NOT closed AND expires_at>clock_timestamp())
 THEN RAISE EXCEPTION 'TASK25_AWARD_CONTOUR_BUSY_OR_WRONG_ROLE'; END IF;
 ${ready}
 IF NOT EXISTS(SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid
  JOIN pg_am am ON am.oid=c.relam
  WHERE i.indexrelid=to_regclass('${schema}.offer_selections_round_id_idx')
   AND i.indrelid=to_regclass('${schema}.offer_selections') AND i.indisunique AND i.indisvalid AND i.indisready
   AND NOT i.indisprimary AND NOT i.indisexclusion AND i.indimmediate AND NOT i.indnullsnotdistinct AND am.amname='btree'
   AND i.indnkeyatts=1 AND i.indnatts=1 AND i.indpred IS NULL AND i.indexprs IS NULL
   AND pg_get_indexdef(i.indexrelid,1,false)='round_id'
   AND NOT EXISTS(SELECT 1 FROM pg_constraint k WHERE k.conindid=i.indexrelid))
 THEN RAISE EXCEPTION 'TASK25_AWARD_ORIGINAL_INDEX_MISMATCH'; END IF;
 IF (SELECT count(*) FROM pg_trigger t WHERE t.tgrelid=to_regclass('${schema}.offer_selections')
   AND NOT t.tgisinternal AND t.tgenabled IN ('O','A')
   AND t.tgfoid=to_regprocedure('${schema}.guard_offer_selection_against_late_drafts()'))<>1
 THEN RAISE EXCEPTION 'TASK25_AWARD_ORIGINAL_GUARD_MISMATCH'; END IF;
END
$pre$;
RESET ROLE;
${body}
SET LOCAL ROLE ${role};
DO $post$
DECLARE x jsonb;
BEGIN
 ${ready}
 IF EXISTS(SELECT 1 FROM unnest(ARRAY['anon','authenticated']) r CROSS JOIN
  unnest(ARRAY['guard_offer_selection_against_late_drafts','guard_linked_auction_source_mutation']) f
  WHERE has_function_privilege(r,'${schema}.'||f||'()','EXECUTE'))
 THEN RAISE EXCEPTION 'TASK25_AWARD_FUNCTION_ACCESS_MISMATCH'; END IF;
 IF (SELECT count(*) FROM pg_trigger t JOIN (VALUES
  ('linked_auction_bid_guard','bids'),('linked_auction_request_guard','requests'),('linked_auction_decline_guard','declines')
 ) v(trigger_name,table_name) ON t.tgname=v.trigger_name
  WHERE t.tgrelid=to_regclass('${schema}.'||v.table_name) AND t.tgenabled='O'
   AND t.tgfoid=to_regprocedure('${schema}.guard_linked_auction_source_mutation()'))<>3
 THEN RAISE EXCEPTION 'TASK25_AWARD_GUARD_MISMATCH'; END IF;
END
$post$;
${mode==='apply'?'COMMIT':'ROLLBACK'};
`;
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 if(process.argv.length!==3)throw Error('Pass the exact pinned Backend SQL path; this CLI is rollback-only');
 process.stdout.write(task25LinkedAward('rollback',readFileSync(process.argv[2])));
}
