import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {tree,auditPromotion} from '../scripts/release/production-promotion-audit.mjs';
import {promoteP0Root,p0Frontend,p0Backend,p0Baseline} from '../scripts/release/p0-carrier-promotion.mjs';
import {carryA04ProcessRoot,reviewA04ProcessSource,carryA04InheritedProcessRoot,isA04InheritedProcessCarry} from '../scripts/release/a04-process-carry.mjs';
const lock={frontendSha:'87ce8d30a635abd31fb03101f8496a7a141c11a8',backendSha:p0Backend};
const git=(...args)=>execFileSync('git',args,{maxBuffer:32*1024*1024});
const sha=b=>createHash('sha256').update(b).digest('hex');
const readBlob=id=>git('cat-file','blob',id);
const get=(ref,path)=>git('show',ref+':'+path);
function source(ref){
 const t=tree('.',ref),names=['app.js','test/app.js','index.html','test/index.html','business-process-model.json','test/business-process-model.json','process-map.html','test/process-map.html','test/processes/manifest.json'];
 const manifest=JSON.parse(get(ref,'test/processes/manifest.json'));
 for(const p of manifest.files)if(t.has(p)&&/\.(svg|html)$/.test(p))names.push(p);
 return new Map([...new Set(names)].map(p=>[p,get(ref,p)]));
}
function fixture(){
 const old=source(p0Frontend);
 const promoted=promoteP0Root(old,{frontendSha:p0Frontend,backendSha:p0Backend},{businessVersion:'SH-01.30.87 v',frontendSourceCommit:p0Baseline,backendSourceCommit:p0Backend});
 const baseline={businessVersion:'SH-01.30.88 v',frontendSourceCommit:p0Frontend,backendSourceCommit:p0Backend,environment:'production',publicationState:'PUBLISHED',assets:Object.fromEntries([...promoted].map(([p,b])=>[p,sha(b)]))};
 return {baseline,promoted,files:source(lock.frontendSha)};
}
test('exact A-04 pair preserves generated SH88 model, restores manifest, corrects only root Draw.io link',()=>{
 const {baseline,promoted,files}=fixture();
 const before=tree('.',p0Frontend),after=tree('.',lock.frontendSha);
 const ordinary=auditPromotion(before,after,{readBlob});
 const report=reviewA04ProcessSource(before,after,readBlob,ordinary,lock,baseline);
 assert.equal(report.failures.length,0);assert.equal(report.review.length,0);
 const staging=new Map([...files].filter(([p])=>p.startsWith('test/')));
 carryA04ProcessRoot(files,lock,baseline,p=>promoted.get(p));
 assert.deepEqual(files.get('business-process-model.json'),promoted.get('business-process-model.json'));
 assert.ok(!files.get('process-map.html').toString().includes('href="business-process-current.drawio"'));
 const manifest=JSON.parse(files.get('processes/manifest.json'));
 assert.deepEqual(manifest.modelSnapshot,JSON.parse(files.get('business-process-model.json')));
 assert.equal(manifest.modelSha256,sha(JSON.stringify(manifest.modelSnapshot)));
 assert.ok(manifest.files.includes('processes/cabinet-owner.svg'));
 assert.deepEqual(new Map([...files].filter(([p])=>p.startsWith('test/'))),staging);
});
test('A-04 process carry rejects unverified snapshot, modified source, missing role and wrong lock',()=>{
 const {baseline,promoted,files}=fixture(),read=p=>promoted.get(p);
 for(const p of ['business-process-model.json','process-map.html','processes/manifest.json'])
  assert.throws(()=>carryA04ProcessRoot(new Map(files),lock,baseline,q=>p===q?Buffer.from('tampered'):read(q)),/A04_PROCESS_SNAPSHOT_DIGEST/);
 for(const p of ['business-process-model.json','test/business-process-model.json','process-map.html','test/processes/manifest.json']){
  const altered=new Map(files);altered.set(p,Buffer.from('tampered'));
  assert.throws(()=>carryA04ProcessRoot(altered,lock,baseline,read),/A04_PROCESS_PACKAGE_SOURCE_CHANGED/);
 }
 const absent=new Map(files);absent.delete('processes/cabinet-owner.svg');
 assert.throws(()=>carryA04ProcessRoot(absent,lock,baseline,read),/A04_PROCESS_ROLE_ASSET_MISSING/);
 assert.throws(()=>carryA04ProcessRoot(new Map(files),{...lock,frontendSha:p0Frontend},baseline,read),/A04_PROCESS_LOCK_CHANGED/);
 assert.throws(()=>carryA04ProcessRoot(new Map(files),lock,baseline),/A04_PROCESS_SNAPSHOT_REQUIRED/);
});
test('A-04 process proof does not erase unrelated findings or accept modified Git identity',()=>{
 const {baseline}=fixture(),before=tree('.',p0Frontend),after=tree('.',lock.frontendSha);
 const ordinary=auditPromotion(before,after,{readBlob});
 const extra={path:'test/unrelated.js',root:'unrelated.js',reason:'MISSING_PRODUCTION_RUNTIME'};
 const r=reviewA04ProcessSource(before,after,readBlob,{...ordinary,failures:[...ordinary.failures,extra]},lock,baseline);
 assert.deepEqual(r.failures,[extra]);assert.equal(r.status,'FAIL');
 const changed=new Map(after);changed.set('test/business-process-model.json','100644:'+'0'.repeat(40));
 assert.throws(()=>reviewA04ProcessSource(before,changed,readBlob,ordinary,lock,baseline),/A04_PROCESS_SOURCE_CHANGED/);
});

test('API-only successor preserves exact generated SH89 process files and rejects drift',()=>{
 const {baseline,promoted,files}=fixture();
 carryA04ProcessRoot(files,lock,baseline,p=>promoted.get(p));
 const inherited={frontendSha:'ca19cf7722f46745754883ba0a08f24e97419c56',backendSha:p0Backend};
 const published={...baseline,frontendSourceCommit:lock.frontendSha,businessVersion:'SH-01.30.89 v',assets:Object.fromEntries([...files].map(([p,b])=>[p,sha(b)]))};
 const pristine=source(inherited.frontendSha),read=p=>files.get(p);
 assert.ok(isA04InheritedProcessCarry(inherited,published));
 const result=carryA04InheritedProcessRoot(new Map(pristine),inherited,published,read);
 for(const p of ['business-process-model.json','process-map.html','processes/manifest.json']){
  assert.deepEqual(result.get(p),read(p));
  assert.throws(()=>carryA04InheritedProcessRoot(new Map(pristine),inherited,published,q=>q===p?Buffer.from('tampered'):read(q)),/A04_INHERITED_PROCESS_SNAPSHOT_DIGEST/);
 }
 const wrong=new Map(pristine);wrong.set('test/process-map.html',Buffer.from('tampered'));
 assert.throws(()=>carryA04InheritedProcessRoot(wrong,inherited,published,read),/A04_INHERITED_PROCESS_SOURCE_CHANGED/);
 assert.throws(()=>carryA04InheritedProcessRoot(new Map(pristine),{...inherited,frontendSha:lock.frontendSha},published,read),/A04_INHERITED_PROCESS_PAIR_CHANGED/);
 assert.deepEqual(new Map([...result].filter(([p])=>p.startsWith('test/'))),new Map([...pristine].filter(([p])=>p.startsWith('test/'))));
});
