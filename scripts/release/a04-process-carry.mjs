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

// Normal successors of a generated Production process root: derive the output
// from the independently reviewed ROOT source and digest-bound live snapshot.
// Historic one-time migration handlers above are retained for replay only.
export const needsReviewedProcessCarry=(files,baseline)=>!!baseline?.assets?.[manifestPath]&&!files.has(manifestPath);
const exactReplace=(s,from,to)=>{
 assert.equal(s.split(from).length,2,'A04_PROCESS_MARKER_AMBIGUOUS');
 return s.replace(from,()=>to);
};
const modelMarker=m=>'<footer>Модель '+m.version+' · SHA256 '+digest(JSON.stringify(m)).slice(0,16)+'.';
const safeProcessAsset=p=>typeof p==='string'&&(p===mapPath||p==='business-process-current.svg'||/^processes\/[A-Za-z0-9_.-]+\.svg$/.test(p));
export function carryReviewedProcessRoot(files,baseline,readSnapshot,readBaselineSource){
 assert.ok(needsReviewedProcessCarry(files,baseline),'A04_GENERATED_PROCESS_ROOT_REVIEW_REQUIRED');
 assert.equal(baseline.environment,'production');assert.equal(baseline.publicationState,'PUBLISHED');
 assert.match(baseline.frontendSourceCommit??'',/^[a-f0-9]{40}$/,'A04_PROCESS_BASELINE_SOURCE_REQUIRED');
 assert.equal(typeof readSnapshot,'function','A04_PROCESS_SNAPSHOT_REQUIRED');
 assert.equal(typeof readBaselineSource,'function','A04_PROCESS_BASELINE_SOURCE_REQUIRED');
 const checked=p=>{const b=readSnapshot(p);assert.ok(Buffer.isBuffer(b)&&digest(b)===baseline.assets?.[p],'A04_PROCESS_SNAPSHOT_DIGEST:'+p);return b;};
 const source=p=>{const b=readBaselineSource(p);assert.ok(Buffer.isBuffer(b),'A04_PROCESS_BASELINE_SOURCE_REQUIRED:'+p);return b;};
 const candidate=p=>{const b=files.get(p);assert.ok(Buffer.isBuffer(b),'A04_PROCESS_CANDIDATE_SOURCE_MISSING:'+p);return b;};
 const previous=JSON.parse(source(modelPath)),published=JSON.parse(checked(modelPath)),next=JSON.parse(candidate(modelPath));
 const oldManifest=JSON.parse(checked(manifestPath));
 assert.deepEqual(oldManifest.modelSnapshot,published,'A04_PROCESS_PUBLISHED_SNAPSHOT_DRIFT');
 assert.equal(oldManifest.version,published.version,'A04_PROCESS_PUBLISHED_VERSION_DRIFT');
 assert.equal(oldManifest.modelSha256,digest(JSON.stringify(published)),'A04_PROCESS_PUBLISHED_MODEL_DIGEST');
 // The only supported historic generated addition is the carrier recovery
 // annotation. Do not carry unknown overlays or discard a published field.
 const {p0CarrierRecovery:overlay,...plain}=published;
 const {p0CarrierRecovery:oldOverlay,...oldPlain}=previous;
 assert.deepEqual(plain,oldPlain,'A04_PROCESS_PUBLISHED_SOURCE_DRIFT');
 if(oldOverlay!==undefined)assert.deepEqual(overlay,oldOverlay,'A04_PROCESS_OVERLAY_DRIFT');
 if(overlay!==undefined){
  assert.match(overlay.frontendSourceCommit??'',/^[a-f0-9]{40}$/);
  assert.match(overlay.backendSourceCommit??'',/^[a-f0-9]{40}$/);
  assert.equal(overlay.scope,'carrier-workspace-read-recovery-only','A04_PROCESS_OVERLAY_SCOPE');
  if(next.p0CarrierRecovery!==undefined)assert.deepEqual(next.p0CarrierRecovery,overlay,'A04_PROCESS_OVERLAY_CHANGED');
  next.p0CarrierRecovery=overlay;
 }else assert.equal(next.p0CarrierRecovery,undefined,'A04_PROCESS_UNREVIEWED_OVERLAY');
 const oldSourceMap=source(mapPath).toString('utf8'),oldPublicMap=checked(mapPath).toString('utf8');
 const oldMarker=modelMarker(previous),publicMarker=modelMarker(published);
 const oldParts=oldSourceMap.split(oldMarker);
 assert.equal(oldParts.length,2,'A04_PROCESS_BASELINE_MARKER');
 assert.ok(oldPublicMap.startsWith(oldParts[0]+publicMarker)&&oldPublicMap.endsWith(oldParts[1]),'A04_PROCESS_PUBLISHED_MAP_DRIFT');
 const suffix=oldPublicMap.slice((oldParts[0]+publicMarker).length,oldPublicMap.length-oldParts[1].length);
 assert.ok(suffix===''||(overlay!==undefined&&suffix===' Аварийный патч кабинета перевозчика.'),'A04_PROCESS_UNKNOWN_MAP_OVERLAY');
 assert.equal(oldPublicMap,exactReplace(oldSourceMap,oldMarker,publicMarker+suffix),'A04_PROCESS_PUBLISHED_MAP_DRIFT');
 const candidateModel=JSON.parse(candidate(modelPath));
 const rootMap=exactReplace(candidate(mapPath).toString('utf8'),modelMarker(candidateModel),modelMarker(next)+suffix);
 const stageModel=JSON.parse(candidate('test/'+modelPath)),stageManifest=JSON.parse(candidate('test/'+manifestPath));
 assert.deepEqual(stageManifest.modelSnapshot,stageModel,'A04_PROCESS_STAGE_MODEL_DRIFT');
 assert.equal(stageManifest.version,stageModel.version);
 assert.equal(stageManifest.modelSha256,digest(JSON.stringify(stageModel)),'A04_PROCESS_STAGE_MODEL_DIGEST');
 assert.equal(candidate('test/'+mapPath).toString('utf8').split(modelMarker(stageModel)).length,2,'A04_PROCESS_STAGE_MAP_DIGEST');
 assert.ok(Array.isArray(oldManifest.files)&&oldManifest.files.length&&new Set(oldManifest.files).size===oldManifest.files.length,'A04_PROCESS_PUBLISHED_INVENTORY');
 assert.ok(Array.isArray(stageManifest.files)&&new Set(stageManifest.files).size===stageManifest.files.length,'A04_PROCESS_STAGE_INVENTORY');
 // Retain every previously published diagram; only published ROOT assets are
 // eligible. Never copy a staging diagram or a private engineering format.
 const names=stageManifest.files.filter(p=>safeProcessAsset(p)&&files.has(p));
 for(const p of oldManifest.files){assert.ok(safeProcessAsset(p)&&names.includes(p),'A04_PROCESS_PREVIOUS_ASSET_MISSING:'+p);checked(p);}
 assert.ok(names.includes(mapPath)&&names.includes('business-process-current.svg'),'A04_PROCESS_ROOT_INVENTORY');
 for(const p of names)candidate(p);
 for(const p of next.processes??[])assert.ok(names.includes('processes/'+p.id+'.svg'),'A04_PROCESS_DIAGRAM_MISSING:'+p.id);
 for(const m of rootMap.matchAll(/<option value="([^"]+)"/g))if(m[1]!=='all')assert.ok(names.includes('processes/cabinet-'+m[1]+'.svg'),'A04_PROCESS_ROLE_DIAGRAM_MISSING:'+m[1]);
 files.set(modelPath,json(next));files.set(mapPath,Buffer.from(rootMap));
 files.set(manifestPath,json({...oldManifest,version:next.version,modelSnapshot:next,modelSha256:digest(JSON.stringify(next)),files:names}));
 return files;
}

// Match the normalizations in the process map builder without loading the candidate generator.
function stagedProcessSourceDigest(path, source) {
  if (path === 'test/app.js') {
    const marker = /currentVersion:"[a-f0-9]{20}"/g;
    assert.equal([...source.matchAll(marker)].length, 1, 'A04_PROCESS_METADATA_APP_BUILD_MARKER');
    return digest(source.replace(marker, 'currentVersion:"BUILD_ID"'));
  }
  if (path === 'test/index.html') {
    return digest(source.replace(/(\.(?:js|mjs|css))\?v=[a-zA-Z0-9-]+/g, '$1?v=ASSET'));
  }
  if (path === 'test/process-editor-20261111.mjs' || path === 'test/global-view/view.mjs') {
    return digest(source.replace(/\?v=[a-f0-9]+/g, '?v=ASSET'));
  }
  return digest(source);
}

// Used after exact protected source review and the normal process-root carry.
// A fingerprint refresh is eligible only when the published process root is
// unchanged and each generated Staging document follows the new fingerprints.
export function reviewCarriedStageProcessMetadata(before, after, readBlob, report, baseline, carried) {
  const expected = new Map([
    [modelPath, 'STALE_PRODUCTION_RUNTIME'],
    [mapPath, 'STALE_PRODUCTION_RUNTIME'],
    [manifestPath, 'MISSING_PRODUCTION_RUNTIME'],
  ]);
  const resolved = report.failures.filter(({path, root, reason}) =>
    expected.has(root) && path === 'test/' + root && expected.get(root) === reason);
  if (resolved.length !== expected.size || new Set(resolved.map(({root}) => root)).size !== expected.size) return report;

  try {
    const text = (tree, path) => {
      const id = tree.get(path);
      assert.match(id ?? '', /^100644:[a-f0-9]{40}$/, 'A04_PROCESS_METADATA_SOURCE_IDENTITY');
      const bytes = readBlob(id.slice(7));
      assert.ok(Buffer.isBuffer(bytes) && blob(bytes) === id.slice(7), 'A04_PROCESS_METADATA_SOURCE_BLOB');
      const source = bytes.toString('utf8');
      assert.ok(Buffer.from(source).equals(bytes), 'A04_PROCESS_METADATA_SOURCE_ENCODING');
      return source;
    };
    for (const path of [modelPath, mapPath]) {
      assert.ok(before.has(path) && before.get(path) === after.get(path), 'A04_PROCESS_METADATA_ROOT_SOURCE_CHANGED');
    }
    assert.ok(!before.has(manifestPath) && !after.has(manifestPath), 'A04_PROCESS_METADATA_ROOT_MANIFEST_SOURCE');
    const publicManifest = JSON.parse(carried.get(manifestPath));
    for (const path of [...roots, ...publicManifest.files]) {
      const bytes = carried.get(path);
      assert.ok(Buffer.isBuffer(bytes) && digest(bytes) === baseline.assets[path], 'A04_PROCESS_METADATA_ROOT_OUTPUT_CHANGED');
    }

    const stage = path => 'test/' + path;
    const previousModel = JSON.parse(text(before, stage(modelPath)));
    const nextModel = JSON.parse(text(after, stage(modelPath)));
    const {reviewedSourceSignatures: previousSignatures, ...previousBusiness} = previousModel;
    const {reviewedSourceSignatures: nextSignatures, ...nextBusiness} = nextModel;
    assert.deepEqual(nextBusiness, previousBusiness, 'A04_PROCESS_METADATA_BUSINESS_CHANGED');
    const watched = Object.keys(previousSignatures).sort();
    assert.deepEqual(Object.keys(nextSignatures).sort(), watched, 'A04_PROCESS_METADATA_WATCHED_SOURCES_CHANGED');
    const entrypointSources = tree => [...new Set([...text(tree, 'test/index.html')
      .matchAll(/(?:src|href)="\.\/([^"?]+\.(?:js|mjs|css))(?:\?[^"\s]*)?"/g)].map(([, path]) => 'test/' + path))].sort();
    const previousEntrypointSources = entrypointSources(before);
    assert.deepEqual(entrypointSources(after), previousEntrypointSources, 'A04_PROCESS_METADATA_ENTRYPOINT_SOURCES_CHANGED');
    assert.ok(previousEntrypointSources.every(path => Object.hasOwn(previousSignatures, path)), 'A04_PROCESS_METADATA_ENTRYPOINT_SOURCE_UNWATCHED');
    assert.ok(watched.some(path => previousSignatures[path] !== nextSignatures[path]), 'A04_PROCESS_METADATA_FINGERPRINTS_UNCHANGED');
    for (const path of watched) {
      if (before.get(path) === after.get(path) && previousSignatures[path] === nextSignatures[path]) continue;
      assert.match(path, /^test\/(?:[A-Za-z0-9_.-]+\/)*[A-Za-z0-9_.-]+\.(?:js|mjs|css|html)$/, 'A04_PROCESS_METADATA_WATCHED_PATH');
      assert.ok(path.split('/').every(part => !part.startsWith('.')), 'A04_PROCESS_METADATA_WATCHED_PATH');
      for (const [tree, signature] of [[before, previousSignatures[path]], [after, nextSignatures[path]]]) {
        assert.equal(stagedProcessSourceDigest(path, text(tree, path)), signature, 'A04_PROCESS_METADATA_FINGERPRINT_MISMATCH');
      }
    }

    const previousMap = text(before, stage(mapPath));
    const nextMap = text(after, stage(mapPath));
    assert.equal(nextMap, exactReplace(previousMap, modelMarker(previousModel), modelMarker(nextModel)), 'A04_PROCESS_METADATA_MAP_CHANGED');
    const previousManifest = JSON.parse(text(before, stage(manifestPath)));
    const nextManifest = JSON.parse(text(after, stage(manifestPath)));
    assert.equal(previousManifest.version, previousModel.version, 'A04_PROCESS_METADATA_MANIFEST_VERSION');
    assert.deepEqual(previousManifest.modelSnapshot, previousModel, 'A04_PROCESS_METADATA_MANIFEST_SNAPSHOT');
    assert.equal(previousManifest.modelSha256, digest(JSON.stringify(previousModel)), 'A04_PROCESS_METADATA_MANIFEST_DIGEST');
    assert.deepEqual(nextManifest, {
      ...previousManifest, modelSnapshot: nextModel, modelSha256: digest(JSON.stringify(nextModel)),
    }, 'A04_PROCESS_METADATA_MANIFEST_CHANGED');
    for (const path of roots.map(stage)) {
      assert.ok(carried.get(path)?.equals(Buffer.from(text(after, path))), 'A04_PROCESS_METADATA_STAGE_BUILD_INPUT_CHANGED');
    }
  } catch (error) {
    const message = String(error?.message ?? '').split('\n', 1)[0];
    const diagnostic = /^A04_PROCESS_[A-Z_]+$/.test(message) ? message : 'A04_PROCESS_METADATA_PROOF_FAILED';
    return {...report, stageProcessMetadataDiagnostic: diagnostic};
  }

  const failures = report.failures.filter(finding => !resolved.includes(finding));
  const status = failures.length ? 'FAIL' : report.review.length ? 'BLOCKED_DIVERGENT_RUNTIME' : 'PASS_STALE_OR_MISSING_GUARD_ONLY';
  return {
    ...report, status, failures,
    promoted: [...report.promoted, ...resolved.map(({path, root}) => ({path, root, mode: 'verified-stage-fingerprints-unchanged-production-process-root'}))],
  };
}
