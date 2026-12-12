import test from 'node:test';
import assert from 'node:assert/strict';
import {attachIsolatedLegacyQaHealth,isolatedLegacyQaHealthSource,legacyQaSchemaQuery} from '../scripts/release/locked-qa-legacy-schema.mjs';
const fields=['keys_ready','legacy_columns','container_ready','no_fq_r01_indexes','legacy_guard','legacy_booking_guard','legacy_booking_index','private_ready'];
const ready=Object.fromEntries(fields.map(k=>[k,true]));
function probe(rows,{fail=false}={}){
 const commands=[];
 const sql={begin:async(mode,fn)=>{assert.equal(mode,'read only');return fn({unsafe:async query=>{commands.push(query);if(commands.length===4){if(fail)throw Error('unavailable');return rows;}}});}};
 const check=new Function('sql',isolatedLegacyQaHealthSource()+'\nreturn qaLegacySchemaReady;')(sql);
 return {check,commands};
}
test('exact legacy schema passes using restricted read-only role and fixed catalog query',async()=>{
 const {check,commands}=probe([ready]);assert.equal(await check(),true);
 assert.deepEqual(commands,['SET LOCAL ROLE freight_qa_rc20261110_runner','SET LOCAL search_path = pg_catalog',"SET LOCAL statement_timeout = '3000ms'",legacyQaSchemaQuery]);
 assert.match(legacyQaSchemaQuery,/WHERE n.nspname='freight_qa_rc20261110'/);assert.doesNotMatch(legacyQaSchemaQuery,/\bfreight\./);
});
test('locked ordinary readiness stays on the existing QA schema',()=>{
 const source=attachIsolatedLegacyQaHealth('Deno.serve(async (incoming) => { return {service: "freight-quotes", release: SOURCE_BUILD, other:true}; });');
 assert.match(source,/freight_qa_rc20261110/);
 assert.doesNotMatch(source,/task25dec10/);
});
