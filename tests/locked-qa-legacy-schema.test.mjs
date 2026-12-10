import test from 'node:test';
import assert from 'node:assert/strict';
import {attachIsolatedLegacyQaHealth,isolatedLegacyQaHealthSource,legacyQaSchemaQuery,legacyQaTarget} from '../scripts/release/locked-qa-legacy-schema.mjs';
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
test('actual FQ-R01 drift fails closed',async()=>{assert.equal(await probe([Object.fromEntries(fields.map(k=>[k,false]))]).check(),false);});
for(const key of fields)test('false or missing field blocks '+key,async()=>{assert.equal(await probe([{...ready,[key]:false}]).check(),false);const row={...ready};delete row[key];assert.equal(await probe([row]).check(),false);});
test('missing or duplicate rows and database error fail closed',async()=>{for(const r of [[],[ready,ready],null])assert.equal(await probe(r).check(),false);assert.equal(await probe([ready],{fail:true}).check(),false);});
test('only the reviewed injection anchors and one schema mode are allowed',()=>{
 const source='Deno.serve(async (incoming) => { return {service: "freight-quotes", release: SOURCE_BUILD, other:true}; });';
 const transformed=attachIsolatedLegacyQaHealth(source);assert.match(transformed,/legacyQaSchemaReady: await qaLegacySchemaReady\(\)/);
 for(const invalid of [transformed,'',source+source,source+'\nqaFqR01SchemaReady'])assert.throws(()=>attachIsolatedLegacyQaHealth(invalid),/QA_LEGACY_UNREVIEWED_HEALTH_TRANSFORMATION/);
});

test('the exact 2.5 pair alone binds health and its runtime role to the new QA schema',()=>{
 const exact={frontendSha:'86de69c26830354251ff26f346e1a02afd93d4f6',backendSha:'8e71a8383503337061f1a11a06aabf74313a0da5'};
 const target=legacyQaTarget(exact);
 assert.equal(target.schema,'freight_qa_task25dec10');
 assert.equal(target.bucket,'freight-documents-qa-task25dec10');
 for(const sha of ['frontendSha','backendSha']){
  assert.equal(legacyQaTarget({...exact,[sha]:'1'.repeat(40)}).schema,'freight_qa_rc20261110');
 }
 const source='Deno.serve(async (incoming) => { return {service: "freight-quotes", release: SOURCE_BUILD, other:true}; });';
 const transformed=attachIsolatedLegacyQaHealth(source,exact);
 assert.match(transformed,/qaDataSchema: "freight_qa_task25dec10"/);
 assert.match(transformed,/SET LOCAL ROLE freight_qa_task25dec10_runner/);
 assert.doesNotMatch(transformed,/freight_qa_rc20261110/);
});
