// A-04: carry forward the independently captured SH88 Production process model.
// Exact locked pair only. Never copy a Staging model into Production.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const frontend='87ce8d30a635abd31fb03101f8496a7a141c11a8';
const backend='959a4e2878671add4c914c5838e5fc6f9c78cacc';
const prior='e39e3a0a710bee04a649e06932148426f3cc2a6a';
export const isA04ProcessCarry=lock=>lock?.frontendSha===frontend&&lock.backendSha===backend;
const modelPath='business-process-model.json', mapPath='process-map.html', manifestPath='processes/manifest.json';
const roots=[modelPath,mapPath,manifestPath];
const ids={
 [modelPath]:['6e48939e982ac0fdfdbe092981c20fdc6f493b25','6e48939e982ac0fdfdbe092981c20fdc6f493b25'],
 [mapPath]:['1396c4aff52d386247c6850825f0852bcb7c0f8f','2694158500c1ee66bdc97206f0c82d934ca6b6f1'],
 [manifestPath]:[null,null],
 ['test/'+modelPath]:['8a2d722474deb2f1881130f1e3b67a8381eeee9d','482fc3356d23f7d0d2d79bbe788377c80d503d8c'],
 ['test/'+mapPath]:['3e77e1460a1273771812ab39fc44466b469e3bdc','93dead87817651e1e9a79165bfca3fad01be9ece'],
 ['test/'+manifestPath]:['fba445ad7a1d6ad70f168ebecf4e9bcde9efd332','75067638e301c82e4d50b0caf4da448204826bb7']
};
const digest=b=>createHash('sha256').update(b).digest('hex');
const blob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
const json=x=>Buffer.from(JSON.stringify(x,null,2)+'\n');
const drawio=/<a href="business-process-current\.drawio">[^<]*<\/a>/g;
const archive='<span>Редактируемый исходник Draw.io — инженерный архив</span>';
function checkBaseline(lock,baseline){
 assert.ok(isA04ProcessCarry(lock),'A04_PROCESS_LOCK_CHANGED');
 assert.equal(baseline?.frontendSourceCommit,prior,'A04_PROCESS_BASELINE_CHANGED');
 assert.equal(baseline.backendSourceCommit,backend,'A04_PROCESS_BASELINE_BACKEND_CHANGED');
 assert.equal(baseline.businessVersion,'SH-01.30.88 v','A04_PROCESS_BASELINE_VERSION_CHANGED');
 assert.equal(baseline.environment,'production');
 assert.equal(baseline.publicationState,'PUBLISHED');
 for(const p of roots)assert.match(baseline.assets?.[p]??'',/^[a-f0-9]{64}$/,'A04_PROCESS_BASELINE_ASSET_MISSING:'+p);
}
function removeDrawio(s){
 assert.equal([...s.matchAll(drawio)].length,1,'A04_PROCESS_DRAWIO_ANCHOR');
 return s.replace(drawio,archive);
}
export function reviewA04ProcessSource(before,after,readBlob,report,lock,baseline){
 checkBaseline(lock,baseline);
 for(const [p,versions] of Object.entries(ids)){
  for(const [i,t] of [before,after].entries())
   assert.equal(t.get(p)??null,versions[i]?'100644:'+versions[i]:null,'A04_PROCESS_SOURCE_CHANGED:'+p);
 }
 const read=id=>{const b=readBlob(id);assert.ok(Buffer.isBuffer(b)&&blob(b)===id,'A04_PROCESS_BLOB_CHANGED');return b;};
 assert.equal(removeDrawio(read(ids[mapPath][0]).toString('utf8')),read(ids[mapPath][1]).toString('utf8'),'A04_PROCESS_ROOT_MAP_DELTA');
 const stage=JSON.parse(read(ids['test/'+modelPath][1]));
 const sm=JSON.parse(read(ids['test/'+manifestPath][1]));
 assert.deepEqual(sm.modelSnapshot,stage);
 assert.equal(sm.modelSha256,digest(JSON.stringify(stage)));
 assert.ok(read(ids['test/'+mapPath][1]).toString('utf8').includes('SHA256 '+sm.modelSha256.slice(0,16)));
 const resolved=new Map([[ 'test/'+modelPath,'STALE_PRODUCTION_RUNTIME'],['test/'+manifestPath,'MISSING_PRODUCTION_RUNTIME'],['test/'+mapPath,'DIVERGENT_ENVIRONMENT_RUNTIME_REQUIRES_FUNCTIONAL_REVIEW']]);
 for(const [p,reason] of resolved)assert.equal([...report.failures,...report.review].filter(x=>x.path===p&&x.reason===reason).length,1,'A04_PROCESS_FINDING_CHANGED:'+p);
 const failures=report.failures.filter(x=>!resolved.has(x.path)),review=report.review.filter(x=>!resolved.has(x.path));
 return {...report,failures,review,status:failures.length?'FAIL':review.length?'BLOCKED_DIVERGENT_RUNTIME':'PASS_STALE_OR_MISSING_GUARD_ONLY',promoted:[...report.promoted,...[...resolved.keys()].map(path=>({path,root:path.slice(5),mode:'verified-production-process-carry-required-at-package'}))]};
}
export function carryA04ProcessRoot(files,lock,baseline,readSnapshot){
 checkBaseline(lock,baseline);
 assert.equal(typeof readSnapshot,'function','A04_PROCESS_SNAPSHOT_REQUIRED');
 for(const [p,versions] of Object.entries(ids)){
  if(versions[1]===null){assert.ok(!files.has(p),'A04_PROCESS_UNEXPECTED_SOURCE:'+p);continue;}
  const bytes=files.get(p);
  assert.ok(Buffer.isBuffer(bytes)&&blob(bytes)===versions[1],'A04_PROCESS_PACKAGE_SOURCE_CHANGED:'+p);
 }
 const original=new Map(roots.map(p=>{
  const b=readSnapshot(p);
  assert.ok(Buffer.isBuffer(b)&&digest(b)===baseline.assets[p],'A04_PROCESS_SNAPSHOT_DIGEST:'+p);
  return [p,b];
 }));
 const model=JSON.parse(original.get(modelPath)),source=JSON.parse(files.get(modelPath));
 const {p0CarrierRecovery:recovery,...rest}=model;
 assert.deepEqual(rest,source,'A04_PROCESS_ROOT_MODEL_DRIFT');
 assert.equal(recovery?.frontendSourceCommit,prior);
 assert.equal(recovery.backendSourceCommit,backend);
 assert.equal(recovery.scope,'carrier-workspace-read-recovery-only');
 const modelSha=digest(JSON.stringify(model));
 const priorManifest=JSON.parse(original.get(manifestPath));
 assert.deepEqual(priorManifest.modelSnapshot,model);
 assert.equal(priorManifest.modelSha256,modelSha);
 assert.equal(priorManifest.version,model.version);
 const oldMap=original.get(mapPath).toString('utf8');
 const nextMap=removeDrawio(oldMap);
 const candidateMap=files.get(mapPath).toString('utf8');
 const sourceFooter='<footer>Модель '+model.version+' · SHA256 '+digest(JSON.stringify(source)).slice(0,16)+'.';
 assert.equal(candidateMap.split(sourceFooter).length,2,'A04_PROCESS_ROOT_FOOTER');
 assert.equal(nextMap,candidateMap.replace(sourceFooter,'<footer>Модель '+model.version+' · SHA256 '+modelSha.slice(0,16)+'. Аварийный патч кабинета перевозчика.'),'A04_PROCESS_ROOT_MAP_REPLAY');
 const stageManifest=JSON.parse(files.get('test/'+manifestPath));
 const names=stageManifest.files.filter(p=>files.has(p));
 assert.equal(new Set(names).size,names.length);
 assert.ok(names.includes(mapPath)&&names.includes('business-process-current.svg'));
 for(const p of priorManifest.files){
  assert.ok(names.includes(p),'A04_PROCESS_PREVIOUS_ASSET_MISSING:'+p);
  if(p!==mapPath)assert.equal(digest(files.get(p)),baseline.assets[p],'A04_PROCESS_PREVIOUS_ASSET_CHANGED:'+p);
 }
 for(let i=1;i<=10;i++)assert.ok(names.includes('processes/P'+String(i).padStart(2,'0')+'.svg'));
 const roles=[...candidateMap.matchAll(/<option value="([^"]+)"/g)].map(m=>m[1]).filter(x=>x!=='all');
 for(const role of roles)assert.ok(names.includes('processes/cabinet-'+role+'.svg'),'A04_PROCESS_ROLE_ASSET_MISSING:'+role);
 files.set(modelPath,original.get(modelPath));
 files.set(mapPath,Buffer.from(nextMap));
 files.set(manifestPath,json({...priorManifest,files:names}));
 return files;
}

// Retain an already-generated process root for the reviewed API-only successor.
// A different source identity requires a new review, never silent regeneration.
export const isA04InheritedProcessCarry=(lock,baseline)=>lock?.frontendSha==='ca19cf7722f46745754883ba0a08f24e97419c56'&&lock.backendSha===backend&&baseline?.frontendSourceCommit===frontend&&baseline.backendSourceCommit===backend&&baseline.businessVersion==='SH-01.30.89 v';
export function carryA04InheritedProcessRoot(files,lock,baseline,readSnapshot){
 assert.ok(isA04InheritedProcessCarry(lock,baseline),'A04_INHERITED_PROCESS_PAIR_CHANGED');
 assert.equal(baseline.environment,'production');assert.equal(baseline.publicationState,'PUBLISHED');
 assert.equal(typeof readSnapshot,'function','A04_INHERITED_PROCESS_SNAPSHOT_REQUIRED');
 for(const [p,versions] of Object.entries(ids)){
  if(versions[1]===null){assert.ok(!files.has(p),'A04_INHERITED_PROCESS_UNEXPECTED_SOURCE:'+p);continue;}
  const b=files.get(p);assert.ok(Buffer.isBuffer(b)&&blob(b)===versions[1],'A04_INHERITED_PROCESS_SOURCE_CHANGED:'+p);
 }
 const original=new Map(roots.map(p=>{
  const b=readSnapshot(p);assert.ok(Buffer.isBuffer(b)&&digest(b)===baseline.assets?.[p],'A04_INHERITED_PROCESS_SNAPSHOT_DIGEST:'+p);
  return [p,b];
 }));
 const model=JSON.parse(original.get(modelPath)),source=JSON.parse(files.get(modelPath));
 const {p0CarrierRecovery:recovery,...rest}=model;
 assert.deepEqual(rest,source,'A04_INHERITED_PROCESS_MODEL_DRIFT');
 assert.equal(recovery?.frontendSourceCommit,prior);assert.equal(recovery.backendSourceCommit,backend);
 assert.equal(recovery.scope,'carrier-workspace-read-recovery-only');
 const modelSha=digest(JSON.stringify(model)),sourceSha=digest(JSON.stringify(source));
 const marker='<footer>Модель '+model.version+' · SHA256 '+sourceSha.slice(0,16)+'.';
 const candidateMap=files.get(mapPath).toString('utf8');
 assert.equal(candidateMap.split(marker).length,2,'A04_INHERITED_PROCESS_FOOTER');
 assert.equal(original.get(mapPath).toString('utf8'),candidateMap.replace(marker,'<footer>Модель '+model.version+' · SHA256 '+modelSha.slice(0,16)+'. Аварийный патч кабинета перевозчика.'),'A04_INHERITED_PROCESS_MAP_DRIFT');
 const published=JSON.parse(original.get(manifestPath)),stage=JSON.parse(files.get('test/'+manifestPath));
 assert.deepEqual(published.modelSnapshot,model);assert.equal(published.modelSha256,modelSha);assert.equal(published.version,model.version);
 const names=stage.files.filter(p=>files.has(p));
 assert.deepEqual(published.files,names,'A04_INHERITED_PROCESS_INVENTORY_DRIFT');
 assert.equal(new Set(names).size,names.length);
 for(const p of names)if(p!==mapPath)assert.ok(Buffer.isBuffer(files.get(p))&&digest(files.get(p))===baseline.assets?.[p],'A04_INHERITED_PROCESS_ASSET_DRIFT:'+p);
 for(const [p,b] of original)files.set(p,b);
 return files;
}
