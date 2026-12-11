import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {lookupTask25PublicFacility} from '../scripts/release/task25-public-geo.mjs';
import {task25LinkedAward} from '../scripts/release/task25-linked-award.mjs';
import {task25ProvisionSql} from '../scripts/release/task25-qa-provision-sql.mjs';

test('geo catalogue uses reviewed source objects, parent city and country without promoting approximate data',()=>{
 for(const [countryCode,city,facility,object,geometry] of [
  ['cn','Пекин','станция Beijing Railway Station','node/269996666','point'],
  ['ru','Забайкальск','станция Забайкальск','way/110625723','approximate_bbox_center'],
  ['by','Минск','Колядичи','node/288115364','point'],
  ['cn','Шэньчжэнь','порт Yantian','way/261283912','approximate_bbox_center']
 ]){
  const input={countryCode,city,facility,publicPlaceOnly:true};
  const p=lookupTask25PublicFacility(input);
  assert.deepEqual([p.sourceId,p.geometry,p.confirmed,p.sourceLicense,p.precision],[object,geometry,false,'ODbL-1.0','facility']);
  for(const change of [{city:'Wrong city'},{countryCode:'de'},{countryMismatch:true},{houseNumber:'1'},{street:'Private address'},{publicPlaceOnly:false}]){
   assert.equal(lookupTask25PublicFacility({...input,...change}),null);
  }
 }
});

test('one deterministic dedicated transaction covers guarded award DDL then all synthetic fixtures',()=>{
 const sql=task25ProvisionSql();
 assert.match(sql,/^BEGIN;\n[\s\S]*ROLLBACK;\n$/);
 assert.equal((sql.match(/^BEGIN;$/gm)||[]).length,1);
 assert.doesNotMatch(sql,/^COMMIT;|\bfreight\.|freight_qa_rc20261110/m);
 assert.match(sql,/TASK25_AWARD_ORIGINAL_INDEX_MISMATCH/);
 assert.match(sql,/DROP INDEX freight_qa_task25dec10.offer_selections_round_id_idx;/);
 assert.match(sql,/FOREIGN KEY|linked_tender_id text REFERENCES/);
 assert.match(sql,/shipment_single_linked_award_per_round[\s\S]+shipment_single_award_per_linked_tender/);
 assert.match(sql,/REVOKE ALL ON FUNCTION .*guard_linked_auction_source_mutation\(\) FROM PUBLIC,anon,authenticated/);
 assert.ok(sql.indexOf('TASK25_AWARD_GUARD_MISMATCH')<sql.indexOf('TASK25_FIXTURE_COLLISION'));
 assert.equal(task25ProvisionSql('apply'),sql.replace(/ROLLBACK;\n$/,'COMMIT;\n'));
 assert.throws(()=>task25LinkedAward('rollback',Buffer.from('different bytes')),/TASK25_AWARD_SOURCE_MISMATCH/);
});

test('MAP50 verifies attestation before browser writes; SECURITY explicitly consumes the same-run unassigned shipment readback',()=>{
 const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
 const map=read('./map50-published-chain.e2e.mjs');
 assert.ok(map.indexOf('=protectedQaMutationTarget(proof)')<map.indexOf("run('owner','QA_BROWSER_CREATE')"));
 const security=read('./security-gate-real.e2e.mjs');
 assert.match(security,/linkedMarket\('UNASSIGNED_SHIPMENT',1100\)/);
 assert.match(security,/TASK25_SECURITY_UNASSIGNED_SHIPMENT_FIXTURE_FAILED/);
 assert.match(security,/!dedicatedShipment\|\|i\.order_code===dedicatedShipment/);

});
