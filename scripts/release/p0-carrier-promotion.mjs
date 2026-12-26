// Narrow, immutable SH87 -> P0 production promotion. Not a generic exemption.
// The accepted staging bytes remain unchanged; only the separately packaged root
// receives generated metadata. Every unknown source, path or delta fails closed.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {readFiles} from './locked-pages-assets.mjs';
export const p0Frontend='e39e3a0a710bee04a649e06932148426f3cc2a6a';
export const p0Backend='959a4e2878671add4c914c5838e5fc6f9c78cacc';
export const p0Baseline='3ffe5bdb75e74aee62988899a750e483f83fa1ed';
export const isP0=lock=>lock?.frontendSha===p0Frontend&&lock.backendSha===p0Backend;
const hash=(bytes,algorithm='sha256')=>createHash(algorithm).update(bytes).digest('hex');
const blob=bytes=>hash(Buffer.concat([Buffer.from('blob '+bytes.length+'\0'),bytes]),'sha1');
const json=x=>Buffer.from(JSON.stringify(x,null,2)+'\n');
const oldBlobs={
 'app.js':'4e8a00be7d2a9d49060fb8682679f5df6e1db27f',
 'test/app.js':'ce718a15f66256c39ac3fbbab5b273fc8a29be1d',
 'index.html':'3e1dd47ccdaad903eab8465764bad072f0e4cc7a',
 'test/index.html':'f131be332f81335fc40a537f4290c4a5ca8fdc1c',
 'business-process-model.json':'6e48939e982ac0fdfdbe092981c20fdc6f493b25',
 'test/business-process-model.json':'cbd797d166017b2a421e1825d0f68f4482c48fb9',
 'process-map.html':'1396c4aff52d386247c6850825f0852bcb7c0f8f',
 'test/process-map.html':'bf8916eabdea23613d6b26d5a39450bd945602a7',
 'test/processes/manifest.json':'20516e408b570a68078f66684dd430d2a70281d0'};
const newBlobs={...oldBlobs,
 'app.js':'a3a2cb6315aca0215933529ed505d6d454ee9121',
 'test/app.js':'a2dfb541d7823323f192ef4749c7f990e173887c',
 'test/index.html':'0c023aa74fc2e2f09b515d8bc6714a89be6ef6b0',
 'test/business-process-model.json':'8a2d722474deb2f1881130f1e3b67a8381eeee9d',
 'test/process-map.html':'3e77e1460a1273771812ab39fc44466b469e3bdc',
 'test/processes/manifest.json':'fba445ad7a1d6ad70f168ebecf4e9bcde9efd332'};
const rootOutputs=['business-process-model.json','index.html','process-map.html','processes/manifest.json'];
const once=(source,from,to)=>{
 assert.equal(source.split(from).length,2,'P0_PATCH_ANCHOR_NOT_UNIQUE');
 return source.replace(from,()=>to);
};
const normalizeBuild=s=>s.replace(/currentVersion:"[a-f0-9]{20}"/g,'currentVersion:"BUILD_ID"');
const normalizeCache=s=>s.replace(/app\.js\?v=[a-f0-9]+/g,'app.js?v=ID');
function verifyBlobs(files,expected){
 for(const [name,id] of Object.entries(expected)){
  assert.ok(Buffer.isBuffer(files.get(name)),'P0_MISSING_ASSET:'+name);
  assert.equal(blob(files.get(name)),id,'P0_ASSET_IDENTITY_CHANGED:'+name);
 }
}
export function replayCarrierPatch(source,recipe){
 const oldLiteral=recipe.match(/const expectedOld='([^']*)';/);
 const replacement=recipe.match(/const replacement=\x60([\s\S]*?)\x60;/);
 assert.ok(oldLiteral&&replacement,'P0_RECIPE_INVALID');
 assert.ok(!/\\(?!n)/.test(oldLiteral[1]),'P0_RECIPE_ESCAPE_UNEXPECTED');
 const old=oldLiteral[1].split('\\n').join('\n');
 const helper=JSON.parse(recipe.slice(recipe.indexOf('const readHelper=')+17,recipe.indexOf(';\nconst loadChanges')));
 const changes=JSON.parse(recipe.slice(recipe.indexOf('const loadChanges=')+18,recipe.indexOf(';\nconst exactReplace')));
 assert.equal(changes.length,6,'P0_RECIPE_SCOPE_CHANGED');
 let next=once(source,old,replacement[1]);
 for(const [from,to] of changes)next=once(next,from,to);
 return once(next,'function issue124CarrierMatches(',helper+'function issue124CarrierMatches(');
}
export function assertP0Baseline(lock,baseline){
 assert.ok(isP0(lock),'P0_LOCK_MISMATCH');
 assert.equal(baseline?.businessVersion,'SH-01.30.87 v','P0_LIVE_VERSION_CHANGED');
 assert.equal(baseline.frontendSourceCommit,p0Baseline,'P0_LIVE_FRONTEND_CHANGED');
 assert.equal(baseline.backendSourceCommit,p0Backend,'P0_LIVE_BACKEND_CHANGED');
}
// Build actual root artifacts, never copy the different staging business model
// or modify any of the historical process definitions. The root manifest lists
// only current root assets, and the explicit patch record is source-bound.
export function promoteP0Root(files,lock,baseline){
 assertP0Baseline(lock,baseline);
 verifyBlobs(files,newBlobs);
 assert.ok(!files.has('processes/manifest.json'),'P0_ROOT_MANIFEST_ALREADY_EXISTS');
 const stage=JSON.parse(files.get('test/business-process-model.json'));
 const stageManifest=JSON.parse(files.get('test/processes/manifest.json'));
 assert.deepEqual(stageManifest.modelSnapshot,stage,'P0_STAGE_MODEL_SNAPSHOT_DRIFT');
 assert.equal(stageManifest.modelSha256,hash(JSON.stringify(stage)),'P0_STAGE_MODEL_DIGEST_DRIFT');
 const model=JSON.parse(files.get('business-process-model.json'));
 assert.ok(!model.p0CarrierRecovery,'P0_ROOT_MODEL_ALREADY_MODIFIED');
 model.p0CarrierRecovery={
  scope:'carrier-workspace-read-recovery-only',
  frontendSourceCommit:p0Frontend,backendSourceCommit:p0Backend,
  rootSourceAppSha256:hash(files.get('app.js')),
  stagingSourceAppSha256:hash(files.get('test/app.js')),
  stagingProcessModelVersion:stage.version,
  note:'Сохранена действующая бизнес-логика Production SH87; исправлены загрузка, фильтрация и отображение ошибок кабинета перевозчика. Исторические подписи модели сохранены и не являются новой полной приёмкой.'
 };
 const modelDigest=hash(JSON.stringify(model));
 let map=files.get('process-map.html').toString('utf8');
 const foot=map.match(/<footer>Модель ([^·]+) · SHA256 ([a-f0-9]{16})\./);
 assert.ok(foot&&foot[1]===model.version,'P0_ROOT_MAP_FOOTER_INVALID');
 map=once(map,foot[0],'<footer>Модель '+model.version+' · SHA256 '+modelDigest.slice(0,16)+'. Аварийный патч кабинета перевозчика.');
 const html=files.get('index.html').toString('utf8');
 const cache=[...html.matchAll(/app\.js\?v=[a-f0-9]{12,40}/g)];
 assert.equal(cache.length,1,'P0_ROOT_APP_CACHE_AMBIGUOUS');
 const names=stageManifest.files.filter(name=>files.has(name));
 assert.ok(names.includes('business-process-current.svg')&&names.includes('process-map.html'),'P0_ROOT_MAP_ASSETS_MISSING');
 for(let i=1;i<=10;i++)assert.ok(names.includes('processes/P'+String(i).padStart(2,'0')+'.svg'),'P0_ROOT_PROCESS_MISSING');
 const output=new Map(files);
 output.set('business-process-model.json',json(model));
 output.set('process-map.html',Buffer.from(map));
 output.set('processes/manifest.json',json({version:model.version,modelSha256:modelDigest,modelSnapshot:model,files:names}));
 output.set('index.html',Buffer.from(once(html,cache[0][0],'app.js?v='+blob(files.get('app.js')).slice(0,12))));
 const actual=[...output].filter(([name,bytes])=>!files.get(name)?.equals(bytes)).map(([name])=>name).sort();
 assert.deepEqual(actual,[...rootOutputs].sort(),'P0_UNEXPECTED_PACKAGE_CHANGE');
 return output;
}
export function reviewP0Source(source,lock,baseline,report){
 assertP0Baseline(lock,baseline);
 const git=(...args)=>execFileSync('git',['-C',source,...args],{maxBuffer:32*1024*1024});
 assert.equal(git('rev-parse','HEAD').toString().trim(),p0Frontend,'P0_CHECKOUT_MISMATCH');
 assert.equal(git('status','--porcelain','--untracked-files=no').toString().trim(),'','P0_DIRTY_CHECKOUT');
 const changed=git('diff','--name-only',p0Baseline,p0Frontend).toString().trim().split('\n').sort();
 assert.deepEqual(changed,['.github/workflows/p0-carrier-workspace-recovery-20261204.yml','app.js','release/p0-carrier-workspace-recovery-20261204.mjs','test/app.js','test/build-info.json','test/business-process-model.json','test/index.html','test/process-map.html','test/processes/manifest.json','test/site-status.json'].sort(),'P0_CANDIDATE_SCOPE_CHANGED');
 const recipe=git('show',p0Frontend+':release/p0-carrier-workspace-recovery-20261204.mjs').toString();
 const before=new Map(Object.keys(oldBlobs).map(name=>[name,git('show',p0Baseline+':'+name)]));
 const files=readFiles(source);
 verifyBlobs(before,oldBlobs);verifyBlobs(files,newBlobs);
 const root=files.get('app.js').toString(),stage=files.get('test/app.js').toString();
 assert.equal(replayCarrierPatch(before.get('app.js').toString(),recipe),root,'P0_ROOT_DELTA_MISMATCH');
 assert.equal(normalizeBuild(replayCarrierPatch(before.get('test/app.js').toString(),recipe)),normalizeBuild(stage),'P0_STAGE_DELTA_MISMATCH');
 assert.ok(root.includes('ooclsrndeygojtofuyte')&&!root.includes('ibclzdkxiozbzmniiygv'),'P0_ROOT_ENVIRONMENT_MISMATCH');
 assert.ok(stage.includes('ibclzdkxiozbzmniiygv')&&!stage.includes('ooclsrndeygojtofuyte'),'P0_STAGE_ENVIRONMENT_MISMATCH');
 assert.equal(normalizeCache(before.get('test/index.html').toString()),normalizeCache(files.get('test/index.html').toString()),'P0_STAGE_ENTRYPOINT_CHANGED');
 const oldModel=JSON.parse(before.get('test/business-process-model.json'));
 const newModel=JSON.parse(files.get('test/business-process-model.json'));
 assert.equal(newModel.reviewedSourceSignatures['test/app.js'],hash(normalizeBuild(stage)),'P0_STAGE_APP_SIGNATURE_WRONG');
 oldModel.reviewedSourceSignatures['test/app.js']=newModel.reviewedSourceSignatures['test/app.js'];
 assert.deepEqual(oldModel,newModel,'P0_STAGE_BUSINESS_MODEL_CHANGED');
 const oldManifest=JSON.parse(before.get('test/processes/manifest.json'));
 const newManifest=JSON.parse(files.get('test/processes/manifest.json'));
 assert.deepEqual(oldManifest.files,newManifest.files,'P0_STAGE_DIAGRAM_INVENTORY_CHANGED');
 assert.deepEqual(report.failures.map(x=>[x.path,x.reason]).sort(),[
  ['test/business-process-model.json','STALE_PRODUCTION_RUNTIME'],['test/index.html','STALE_PRODUCTION_RUNTIME'],
  ['test/process-map.html','STALE_PRODUCTION_RUNTIME'],['test/processes/manifest.json','MISSING_PRODUCTION_RUNTIME']].sort(),'P0_UNEXPECTED_PROMOTION_FAILURE');
 assert.deepEqual(report.review.map(x=>[x.path,x.reason]),[['test/app.js','DIVERGENT_ENVIRONMENT_RUNTIME_REQUIRES_FUNCTIONAL_REVIEW']],'P0_UNEXPECTED_DIVERGENCE');
 assert.equal(report.changed,5,'P0_PROMOTION_SCOPE_CHANGED');
 const output=promoteP0Root(files,lock,baseline);
 return {status:'PASS_EXACT_P0_PACKAGE_CONTRACT',changed:report.changed,failures:[],review:[],
  promoted:[{root:'app.js',mode:'identical-reviewed-P0-delta-on-each-SH87-environment'},...rootOutputs.map(root=>({root,mode:'deterministic-root-package-generation',sha256:hash(output.get(root))}))],
  historicalParityCertified:false};
}
