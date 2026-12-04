import assert from 'node:assert/strict';
import test from 'node:test';
import {inventory,rehearse} from './maintenance-provider-fq-r01.mjs';
const row=(slug,i)=>({slug,id:'id-'+i,version:1,ezbr_sha256:'a'.repeat(64),status:'ACTIVE',verify_jwt:false,import_map:false,entrypoint_path:'index.ts'});
const rows=[row('freight-api',0),row('freight-api-release-'+'b'.repeat(32),1),row('freight-geo-import',2)];
function fixture(overrides={}){
 let lists=0,compiles=0,downloads=0;
 const options={list:async()=>{lists++;return structuredClone(rows);},download:async()=>{downloads++;return [{name:'index.ts',content:'synthetic'}];},plan:({active},snapshots)=>({manifest:{productionAuthorized:false,geoImportRequiresSeparateBackupProof:true},packages:snapshots.map(x=>({slug:x.slug,candidate:{name:x.slug},rollback:{name:x.slug}}))}),compile:async()=>{compiles++;return 'c'.repeat(64);},portalFunction:rows[1].slug,maintenanceSource:'fixture',fenceSource:'fixture',...overrides};
 return {options,counts:()=>({lists,compiles,downloads})};
}
test('compile all active APIs and rollback copies, leave importer for separate proof',async()=>{
 const f=fixture(),r=await rehearse(f.options);
 assert.equal(r.status,'FQ_R01_COMPILE_ONLY_PASS');assert.equal(r.productionAuthorized,false);
 assert.equal(r.geoImportRequiresSeparateBackupProof,true);assert.equal(r.liveWrites,0);
 assert.equal(r.apiFunctions,2);assert.equal(r.compiledBundles.length,4);assert.deepEqual(f.counts(),{lists:3,compiles:4,downloads:2});
});
test('unknown writer, duplicate ID or partial inventory fails closed',()=>{
 assert.throws(()=>inventory([...rows,row('unknown',3)]),/FQ_R01_PROVIDER_SCOPE_UNVERIFIED/);
 assert.throws(()=>inventory([...rows,row('freight-api-release-'+'c'.repeat(32),1)]),/FQ_R01_PROVIDER_SCOPE_UNVERIFIED/);
 assert.throws(()=>inventory(rows.slice(0,2)),/FQ_R01_PROVIDER_SCOPE_UNVERIFIED/);
});
test('detect drift before compilation',async()=>{
 let count=0;const f=fixture({list:async()=>{const r=structuredClone(rows);if(++count>1)r[0].version++;return r;}});
 await assert.rejects(rehearse(f.options),/FQ_R01_PROVIDER_POSTCHECK_CHANGED/);assert.equal(f.counts().compiles,0);
});
test('post-compilation provider drift cannot yield a receipt',async()=>{
 let count=0;const f=fixture({list:async()=>{const r=structuredClone(rows);if(++count===3)r[0].version++;return r;}});
 await assert.rejects(rehearse(f.options),/FQ_R01_PROVIDER_POSTCHECK_CHANGED/);
});
test('compile failure still checks unchanged live inventory',async()=>{
 const f=fixture({compile:async()=>{throw Error('FQ_R01_BUNDLE_FAIL');}});
 await assert.rejects(rehearse(f.options),/FQ_R01_BUNDLE_FAIL/);assert.equal(f.counts().lists,3);
});
