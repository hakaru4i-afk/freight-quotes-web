// SH90 #443: exact source transformation plus preservation of published process assets.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {patchStartup,patchStartupHtml} from '../../release/p0-443-startup-fix.mjs';
import {readLock,readCurrentSite} from './locked-release.mjs';
import {live,readFiles} from './locked-pages-assets.mjs';
const baselineSha='87ce8d30a635abd31fb03101f8496a7a141c11a8',frontendSha='f04b50b74b158707753e28d4e94c23cb560ed943',backendSha='959a4e2878671add4c914c5838e5fc6f9c78cacc';
const digest=b=>createHash('sha256').update(b).digest('hex');
const blob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
const modelPath='business-process-model.json',mapPath='process-map.html',manifestPath='processes/manifest.json';
const preserved=[modelPath,mapPath,manifestPath];
export const isSh90Startup=lock=>lock?.frontendSha===frontendSha&&lock?.backendSha===backendSha;
function baselineCheck(lock,manifest){
 assert.ok(isSh90Startup(lock),'SH90_EXACT_LOCK_REQUIRED');
 assert.equal(manifest?.frontendSourceCommit,baselineSha,'SH90_BASELINE_FRONTEND_CHANGED');
 assert.equal(manifest.backendSourceCommit,backendSha,'SH90_BASELINE_BACKEND_CHANGED');
 assert.equal(manifest.businessVersion,'SH-01.30.89 v','SH90_BASELINE_VERSION_CHANGED');
 assert.equal(manifest.environment,'production');assert.equal(manifest.publicationState,'PUBLISHED');
}
const changed={
 'app.js':['a3a2cb6315aca0215933529ed505d6d454ee9121','2201fe3e618f71a8a2e0dbb31008d0d824945708'],
 'index.html':['3862ecdad1fc208f0e8708a1c2572921fdaba6c3','8e1ca9d06169dafbf9b429bd7dc08d1b03bc5e8d'],
 'test/app.js':['8a9cc281d99c175792d411c896b432a43119211b','cebf72c6f2a14f2d43d3482f3d94e608d7f8c7d6'],
 'test/index.html':['c8c1615508fa77ecf52c8785e1ed493e58622065','c8009340ecad1aeb0ac398133826e39f3dbd0b8e'],
 'test/build-info.json':['55a862db3fb0a8f9304ea8a8c7a9cac33c2a7b30','e11ca1233f7f433f87695480b5f519c18beebb2e'],
 'test/site-status.json':['12360a3a689a1e0e0eac9668ddfff3c68b656d6a','db4648e870f4bbdb117ddaea5d20227fcc2a7391'],
 ['test/'+modelPath]:['482fc3356d23f7d0d2d79bbe788377c80d503d8c','39f4389028395aa0f36c062e1e4719328f14a676'],
 ['test/'+mapPath]:['93dead87817651e1e9a79165bfca3fad01be9ece','108eace147fd792b9cbe9327ce529393db19ecf1'],
 ['test/'+manifestPath]:['75067638e301c82e4d50b0caf4da448204826bb7','1a24877c86fc7f5b26e177f6618fdb92f6e1619c']
};
const ids=Object.fromEntries(Object.entries(changed).map(([p,v])=>[p,v.map(id=>'100644:'+id)]));
const oldRoot={'business-process-model.json':'6e48939e982ac0fdfdbe092981c20fdc6f493b25','process-map.html':'2694158500c1ee66bdc97206f0c82d934ca6b6f1'};
function checkedBlob(readBlob,id){const b=readBlob(id.slice(7));assert.ok(Buffer.isBuffer(b)&&'100644:'+blob(b)===id,'SH90_BLOB_MISMATCH');return b;}
const only=(s,pattern,replacement)=>{assert.equal([...s.matchAll(pattern)].length,1,'SH90_GENERATED_MARKER_COUNT');return s.replace(pattern,replacement);};
export function verifySh90Source(before,after,readBlob,lock,manifest){
 baselineCheck(lock,manifest);
 for(const [p,v] of Object.entries(ids)){assert.equal(before.get(p),v[0],'SH90_OLD_SOURCE:'+p);assert.equal(after.get(p),v[1],'SH90_NEW_SOURCE:'+p);}
 for(const [p,id] of Object.entries(oldRoot)){assert.equal(before.get(p),'100644:'+id);assert.equal(after.get(p),before.get(p));}
 assert.ok(!before.has(manifestPath)&&!after.has(manifestPath),'SH90_GENERATED_MANIFEST_IN_SOURCE');
 const read=(p,i)=>checkedBlob(readBlob,ids[p][i]).toString('utf8');
 for(const prefix of ['', 'test/']){
  const app=prefix+'app.js',html=prefix+'index.html';
  const newApp=read(app,1),newHtml=read(html,1);
  const normalize=s=>only(s,/currentVersion:"[a-f0-9]{20}"/g,'currentVersion:"BUILD_ID"');
  assert.equal(normalize(patchStartup(read(app,0)))===normalize(newApp),true,'SH90_APP_TRANSFORMATION:'+app);
  const cache=changed[app][1].slice(0,12);
  assert.equal(only(patchStartupHtml(read(html,0)),/app\.js\?v=[a-f0-9]{12,40}/g,'app.js?v='+cache)===newHtml,true,'SH90_HTML_TRANSFORMATION:'+html);
 }
 const oldModel=JSON.parse(read('test/'+modelPath,0)),newModel=JSON.parse(read('test/'+modelPath,1));
 const expectedModel=structuredClone(oldModel);
 for(const p of ['test/app.js','test/index.html'])expectedModel.reviewedSourceSignatures[p]=newModel.reviewedSourceSignatures[p];
 assert.deepEqual(newModel,expectedModel,'SH90_PROCESS_LOGIC_CHANGED');
 const previous=JSON.parse(read('test/'+manifestPath,0)),updated=JSON.parse(read('test/'+manifestPath,1));
 assert.deepEqual(previous.modelSnapshot,oldModel);
 assert.equal(previous.modelSha256,digest(JSON.stringify(oldModel)));
 assert.deepEqual(updated,{...previous,modelSnapshot:newModel,modelSha256:digest(JSON.stringify(newModel))});
 assert.equal(only(read('test/'+mapPath,0),new RegExp(previous.modelSha256.slice(0,16),'g'),updated.modelSha256.slice(0,16))===read('test/'+mapPath,1),true,'SH90_PROCESS_MAP_DELTA');
 const oldInfo=JSON.parse(read('test/build-info.json',0)),newInfo=JSON.parse(read('test/build-info.json',1));
 const expectedInfo=structuredClone(oldInfo),newBuild=newInfo.version,newHash=digest(checkedBlob(readBlob,ids['test/app.js'][1]));
 assert.match(newBuild,/^[a-f0-9]{20}$/);assert.match(newInfo.assetBuildRecordedAt,/^2026-12-06T[0-9:.]+Z$/);
 Object.assign(expectedInfo,{version:newBuild,servedAppBlobSha:changed['test/app.js'][1],stagingAssetBuildId:newBuild,assetBuildRecordedAt:newInfo.assetBuildRecordedAt,indexStructureSha256:newInfo.indexStructureSha256});
 expectedInfo.task2.frontendCandidateComponents['app.js']={...expectedInfo.task2.frontendCandidateComponents['app.js'],gitBlob:changed['test/app.js'][1],sha256:newHash};
 expectedInfo.currentAssetSha256['app.js']=newHash;
 assert.deepEqual(newInfo,expectedInfo,'SH90_BUILD_METADATA_DELTA');
 assert.deepEqual(JSON.parse(read('test/site-status.json',1)),{...JSON.parse(read('test/site-status.json',0)),version:newBuild},'SH90_STATUS_METADATA_DELTA');
 return {status:'SH90_EXACT_SOURCE_PASS',files:Object.keys(ids).length};
}
export function carrySh90ProcessRoot(files,lock,manifest,readSnapshot){
 baselineCheck(lock,manifest);assert.equal(typeof readSnapshot,'function','SH90_SNAPSHOT_REQUIRED');
 for(const [p,id] of Object.entries(oldRoot))assert.equal(blob(files.get(p)),id,'SH90_ROOT_SOURCE_CHANGED:'+p);
 assert.ok(!files.has(manifestPath),'SH90_UNEXPECTED_SOURCE_MANIFEST');
 const snapshot=new Map(preserved.map(p=>{const b=readSnapshot(p);assert.ok(Buffer.isBuffer(b)&&digest(b)===manifest.assets[p],'SH90_SNAPSHOT_DIGEST:'+p);return [p,b];}));
 const rootModel=JSON.parse(snapshot.get(modelPath)),rootManifest=JSON.parse(snapshot.get(manifestPath));
 assert.deepEqual(rootManifest.modelSnapshot,rootModel,'SH90_PUBLISHED_MODEL_MISMATCH');
 assert.equal(rootManifest.modelSha256,digest(JSON.stringify(rootModel)));
 assert.equal(rootManifest.version,rootModel.version);
 assert.ok(snapshot.get(mapPath).toString('utf8').includes(rootManifest.modelSha256.slice(0,16)),'SH90_PUBLISHED_MAP_MISMATCH');
 assert.ok(Array.isArray(rootManifest.files)&&new Set(rootManifest.files).size===rootManifest.files.length,'SH90_PUBLISHED_PROCESS_FILES_INVALID');
 for(const p of rootManifest.files){if(preserved.includes(p))continue;assert.ok(files.has(p)&&digest(files.get(p))===manifest.assets[p],'SH90_PUBLISHED_PROCESS_ASSET_CHANGED:'+p);}
 for(const [p,b] of snapshot)files.set(p,b);
 return files;
}
export function reviewSh90Startup(before,after,readBlob,report,lock,manifest){
 verifySh90Source(before,after,readBlob,lock,manifest);
 const allowed=new Map([['test/app.js','DIVERGENT_ENVIRONMENT_RUNTIME_REQUIRES_FUNCTIONAL_REVIEW'],['test/index.html','DIVERGENT_ENVIRONMENT_RUNTIME_REQUIRES_FUNCTIONAL_REVIEW'],['test/'+modelPath,'STALE_PRODUCTION_RUNTIME'],['test/'+mapPath,'STALE_PRODUCTION_RUNTIME'],['test/'+manifestPath,'MISSING_PRODUCTION_RUNTIME']]);
 for(const [p,reason] of allowed)assert.equal([...report.failures,...report.review].filter(x=>x.path===p&&x.reason===reason).length,1,'SH90_FINDING_CHANGED:'+p);
 const failures=report.failures.filter(x=>!allowed.has(x.path)),review=report.review.filter(x=>!allowed.has(x.path));
 return {...report,failures,review,status:failures.length?'FAIL':review.length?'BLOCKED_DIVERGENT_RUNTIME':'PASS_STALE_OR_MISSING_GUARD_ONLY',promoted:[...report.promoted,...[...allowed.keys()].map(path=>({path,root:path.slice(5),mode:'exact-sh90-startup-and-published-process-preservation'}))]};
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===resolve(process.argv[1])){
 const lock=readLock();
 if(!isSh90Startup(lock)){console.log('SH90_PROOF_NOT_APPLICABLE');}
 else {
  const {tree,auditPromotion}=await import('./production-promotion-audit.mjs');
  const source=process.argv[2],manifest=await readCurrentSite(),before=tree(source,baselineSha),after=tree(source,frontendSha);
  const readBlob=id=>execFileSync('git',['-C',source,'cat-file','blob',id],{maxBuffer:32*1024*1024});
  const report=reviewSh90Startup(before,after,readBlob,auditPromotion(before,after,{readBlob}),lock,manifest);
  assert.equal(report.failures.length,0,JSON.stringify(report.failures));assert.equal(report.review.length,0,JSON.stringify(report.review));
  const snapshots=new Map(await Promise.all(preserved.map(async p=>[p,await live(p)])));
  const files=readFiles(source);carrySh90ProcessRoot(files,lock,manifest,p=>snapshots.get(p));
  for(const p of preserved)assert.throws(()=>carrySh90ProcessRoot(readFiles(source),lock,manifest,q=>q===p?Buffer.from('invalid'):snapshots.get(q)),/SH90_SNAPSHOT_DIGEST/);
  console.log('SH90_SOURCE_AND_PROCESS_PRESERVATION_PASS',JSON.stringify({candidate:lock.frontendSha,sourceChanges:Object.keys(ids).length,preserved,negativeChecks:preserved.length}));
 }
}
