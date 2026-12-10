import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {digest} from '../scripts/release/locked-release.mjs';
import {makeMaintenance,validateSnapshot,verifyRestore} from '../scripts/release/maintenance-pages.mjs';
const template=readFileSync('scripts/release/maintenance-banner.html');
function fixture(){
 const m={environment:'production',publicationState:'PUBLISHED',businessVersion:'SH-01.30.91 v',frontendBuild:'fixture',frontendSourceCommit:'a'.repeat(40),backendSourceCommit:'b'.repeat(40),apiFunction:'freight-api',apiDeploymentId:'fixture',assets:{}};
 const files=new Map();
 for(const p of ['index.html','app.js','style.css','build-info.json','site-status.json','global-view/index.html','test/index.html','test/app.js','test/style.css','test/staging-manifest.json']){
  const b=Buffer.from(p.endsWith('.json')?'{}':p);files.set(p,b);m.assets[p]=digest(b);
 }
 files.set('production-release-manifest.json',Buffer.from(JSON.stringify(m)));files.set('.nojekyll',Buffer.alloc(0));return files;
}
test('maintenance covers production HTML and deep routes, preserves staging and business assets',()=>{
 const original=fixture(), active=makeMaintenance(original,template,'123');
 for(const p of ['index.html','404.html','global-view/index.html'])assert.deepEqual(active.get(p),template);
 for(const [p,b] of original)if(p.startsWith('test/')||p==='app.js'||p==='build-info.json')assert.deepEqual(active.get(p),b);
 const m=validateSnapshot(active);assert.equal(m.businessVersion,'SH-01.30.91 v');assert.equal(m.maintenance.active,true);
 assert.equal(JSON.parse(active.get('site-status.json')).maintenance,true);
 assert.equal(verifyRestore(active,original,'123').businessVersion,m.businessVersion);
 assert.throws(()=>verifyRestore(active,original,'124'));
 assert.throws(()=>makeMaintenance(active,template,'125'));
});
test('reject drift, unknown files, executable templates and mismatched restore',()=>{
 const original=fixture(), active=makeMaintenance(original,template,'123');
 const changed=new Map(original);changed.set('app.js',Buffer.from('different'));assert.throws(()=>validateSnapshot(changed));
 const extra=new Map(original);extra.set('unreviewed.html',template);assert.throws(()=>validateSnapshot(extra));
 assert.throws(()=>makeMaintenance(original,Buffer.from('<!doctype html><script>1</script>'),'123'));
 const other=fixture();const m=JSON.parse(other.get('production-release-manifest.json'));m.frontendBuild='other';other.set('production-release-manifest.json',Buffer.from(JSON.stringify(m)));assert.throws(()=>verifyRestore(active,other,'123'));
});
