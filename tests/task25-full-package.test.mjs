import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {lookupTask25PublicFacility} from '../scripts/release/task25-public-geo.mjs';
import {task25LinkedAward} from '../scripts/release/task25-linked-award.mjs';
import {composeTask25Provision,task25ProvisionSql} from '../scripts/release/task25-qa-provision-sql.mjs';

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

test('dedicated NOV14/MAP50 settlement lookup is exact, private-safe and never marks a confirmed stop',()=>{
 for(const [countryCode,city,sourceId] of [
  ['cn','Нинбо','1799397'],['cn','Шеньчжэнь','1795565'],
  ['cn','Шэньчжэнь','1795565'],['cn','Шанхай','1796236'],['by','Брест','629634']
 ]){
  const input={countryCode,city,facility:'',publicPlaceOnly:true};
  const p=lookupTask25PublicFacility(input);
  assert.deepEqual([p.sourceId,p.provider,p.kind,p.precision,p.confirmed,p.confidence,p.attribution],
   [sourceId,'GeoNames','settlement','city',false,'approximate_settlement','https://www.geonames.org/'+sourceId]);
  assert.ok(Number.isFinite(p.lat)&&Number.isFinite(p.lon));
  for(const change of [{city:city+' warehouse'},{countryCode:'pl'},{countryMismatch:true},{facility:'unknown port'},
    {houseNumber:'9'},{street:'Private street'},{publicPlaceOnly:false}]){
   assert.equal(lookupTask25PublicFacility({...input,...change}),null);
  }
 }
});

test('one deterministic dedicated transaction covers guarded award DDL then all synthetic fixtures',()=>{
 assert.throws(()=>task25ProvisionSql(),/TASK25_AWARD_PINNED_SOURCE_REQUIRED/);
 assert.throws(()=>task25LinkedAward('rollback',Buffer.from('different bytes')),/TASK25_AWARD_SOURCE_MISMATCH/);
 const award='BEGIN;\nSELECT 1;\nROLLBACK;\n',data='BEGIN;\nSELECT 2;\nROLLBACK;\n';
 const sql=composeTask25Provision('rollback',award,data);
 assert.equal(sql,'BEGIN;\nSELECT 1;\nSELECT 2;\nROLLBACK;\n');
 assert.equal(composeTask25Provision('apply',award,data),sql.replace(/ROLLBACK;\n$/,'COMMIT;\n'));
 assert.throws(()=>composeTask25Provision('rollback',award.replace('ROLLBACK','COMMIT'),data),/TRANSACTION_SHAPE_MISMATCH/);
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
