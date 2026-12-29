import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {tree,auditPromotion} from '../scripts/release/production-promotion-audit.mjs';
import {promoteP0Root,p0Frontend,p0Backend,p0Baseline} from '../scripts/release/p0-carrier-promotion.mjs';
import {carryA04ProcessRoot,reviewA04ProcessSource,carryA04InheritedProcessRoot,isA04InheritedProcessCarry,carryReviewedProcessRoot,reviewCarriedStageProcessMetadata} from '../scripts/release/a04-process-carry.mjs';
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


test('version-independent generated-root successor preserves live overlay and rejects tampering',async()=>{
 const {carryReviewedProcessRoot,needsReviewedProcessCarry}=await import('../scripts/release/a04-process-carry.mjs');
 const hash=b=>createHash('sha256').update(b).digest('hex');
 const bytes=o=>Buffer.from(JSON.stringify(o,null,2)+'\n');
 const root={version:'arbitrary-source-revision',processes:[{id:'P10',actual:'old'}]};
 const next={...root,processes:[{id:'P10',actual:'new'}]};
 const overlay={frontendSourceCommit:'a'.repeat(40),backendSourceCommit:'b'.repeat(40),scope:'carrier-workspace-read-recovery-only'};
 const published={...root,p0CarrierRecovery:overlay};
 const map=m=>'<footer>Модель '+m.version+' · SHA256 '+hash(JSON.stringify(m)).slice(0,16)+'. <a>Модель</a></footer>';
 const paths=['process-map.html','business-process-current.svg','processes/P10.svg'];
 const inventory=m=>({version:m.version,modelSnapshot:m,modelSha256:hash(JSON.stringify(m)),files:paths});
 const original=new Map([['business-process-model.json',bytes(published)],['process-map.html',Buffer.from(map(published).replace('. <a>','. Аварийный патч кабинета перевозчика. <a>'))],['processes/manifest.json',bytes(inventory(published))],['business-process-current.svg',Buffer.from('overview')],['processes/P10.svg',Buffer.from('p10')]]);
 const baseline={environment:'production',publicationState:'PUBLISHED',frontendSourceCommit:'c'.repeat(40),businessVersion:'SH-01.30.99 v',assets:Object.fromEntries([...original].map(([p,b])=>[p,hash(b)]))};
 const source=new Map([['business-process-model.json',bytes(root)],['process-map.html',Buffer.from(map(root))]]);
 const candidate=new Map([['business-process-model.json',bytes(next)],['process-map.html',Buffer.from(map(next))],['business-process-current.svg',Buffer.from('overview')],['processes/P10.svg',Buffer.from('p10')],['test/business-process-model.json',bytes(next)],['test/process-map.html',Buffer.from(map(next))],['test/processes/manifest.json',bytes(inventory(next))]]);
 const run=(f=new Map(candidate),read=p=>original.get(p),base=baseline,old=p=>source.get(p))=>carryReviewedProcessRoot(f,base,read,old);
 assert.ok(needsReviewedProcessCarry(candidate,baseline));
 const result=run(),model=JSON.parse(result.get('business-process-model.json'));
 assert.deepEqual(model,{...next,p0CarrierRecovery:overlay});
 assert.deepEqual(JSON.parse(result.get('processes/manifest.json')).modelSnapshot,model);
 assert.ok(result.get('process-map.html').toString().includes(hash(JSON.stringify(model)).slice(0,16)));
 for(const [p,b] of candidate)if(p.startsWith('test/'))assert.deepEqual(result.get(p),b);
 for(const p of ['business-process-model.json','process-map.html','processes/manifest.json','processes/P10.svg'])assert.throws(()=>run(new Map(candidate),q=>q===p?Buffer.from('tampered'):original.get(q)),/A04_PROCESS_SNAPSHOT_DIGEST/);
 const missing=new Map(candidate);missing.delete('processes/P10.svg');assert.throws(()=>run(missing),/A04_PROCESS_PREVIOUS_ASSET_MISSING/);
 const broken=new Map(candidate);broken.set('test/processes/manifest.json',bytes({...inventory(next),modelSha256:'0'.repeat(64)}));assert.throws(()=>run(broken),/A04_PROCESS_STAGE_MODEL_DIGEST/);
 const forged=new Map(candidate);forged.set('business-process-model.json',bytes({...next,p0CarrierRecovery:{...overlay,scope:'forged'}}));assert.throws(()=>run(forged),/A04_PROCESS_OVERLAY_CHANGED/);
 assert.throws(()=>run(new Map(candidate),p=>original.get(p),{...baseline,publicationState:'DRAFT'}));
 assert.throws(()=>run(new Map(candidate),p=>original.get(p),baseline,p=>p==='business-process-model.json'?bytes({...root,version:'wrong'}):source.get(p)),/A04_PROCESS_PUBLISHED_SOURCE_DRIFT/);
});

function stagedFingerprintFixture({businessDrift = false, fingerprintDrift = false, mapDrift = false, inventoryDrift = false, staleWatch = false, invalidAppMarker = false, entrypointDrift = false} = {}) {
  const modelPath = 'business-process-model.json';
  const mapPath = 'process-map.html';
  const manifestPath = 'processes/manifest.json';
  const encode = value => Buffer.from(JSON.stringify(value, null, 2) + '\n');
  const rootModel = {version: 'production-model', processes: [{id: 'P10', actual: 'published'}]};
  const map = model => `<footer>Модель ${model.version} · SHA256 ${sha(JSON.stringify(model)).slice(0, 16)}. Подробнее.</footer>`;
  const inventory = [mapPath, 'business-process-current.svg', 'processes/P10.svg'];
  const manifest = (model, files = inventory) => ({version: model.version, modelSnapshot: model, modelSha256: sha(JSON.stringify(model)), files});
  const root = new Map([
    [modelPath, encode(rootModel)], [mapPath, Buffer.from(map(rootModel))],
    [inventory[1], Buffer.from('overview')], [inventory[2], Buffer.from('process diagram')],
  ]);
  const published = new Map([...root, [manifestPath, encode(manifest(rootModel))]]);
  const baseline = {
    frontendSourceCommit: 'a'.repeat(40), environment: 'production', publicationState: 'PUBLISHED',
    assets: Object.fromEntries([...published].map(([path, bytes]) => [path, sha(bytes)])),
  };
  const sources = next => {
    const style = Buffer.from(next && !fingerprintDrift ? 'body{color:navy}' : 'body{color:black}');
    const extraScript = next && entrypointDrift ? '<script src="./extra.mjs"></script>' : '';
    const html = `<link href="./style.css?v=${next ? 'new' : 'old'}">${extraScript}`;
    const app = next && invalidAppMarker ? 'const build={};' : `const build={currentVersion:"${(next ? 'b' : 'a').repeat(20)}"};`;
    const module = `import "./panel.mjs?v=${next ? 'ba' : 'ab'}";`;
    const watched = 'export const permitted=false;';
    const appFiles = [
      ['app.js', app], ['process-editor-20261111.mjs', module], ['global-view/view.mjs', module],
      ['watched.mjs', next && staleWatch ? 'export const permitted=true;' : watched],
      ...(extraScript ? [['extra.mjs','export const payload=true;']] : []),
    ];
    const model = {
      ...rootModel,
      processes: [{id: 'P10', actual: next && businessDrift ? 'changed business behavior' : 'staged'}],
      reviewedSourceSignatures: {
        'test/style.css': next && fingerprintDrift ? '0'.repeat(64) : sha(style),
        'test/index.html': sha('<link href="./style.css?v=ASSET">' + extraScript),
        'test/app.js': sha('const build={currentVersion:"BUILD_ID"};'),
        'test/process-editor-20261111.mjs': sha('import "./panel.mjs?v=ASSET";'),
        'test/global-view/view.mjs': sha('import "./panel.mjs?v=ASSET";'),
        'test/watched.mjs': sha(watched),
      },
    };
    return new Map([
      ...root, ['style.css', style], ['index.html', Buffer.from(html)],
      ['test/style.css', style], ['test/index.html', Buffer.from(html)],
      ...appFiles.flatMap(([path, value]) => [[path, Buffer.from(value)], ['test/' + path, Buffer.from(value)]]),
      ['test/' + modelPath, encode(model)],
      ['test/' + mapPath, Buffer.from(map(model) + (next && mapDrift ? '<p>Unexpected section</p>' : ''))],
      ['test/' + manifestPath, encode(manifest(model, next && inventoryDrift ? [...inventory, 'processes/extra.svg'] : inventory))],
    ]);
  };
  const previous = sources(false);
  const candidate = sources(true);
  const blobs = new Map();
  const treeFor = files => new Map([...files].map(([path, bytes]) => {
    const id = createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex');
    blobs.set(id, bytes);
    return [path, '100644:' + id];
  }));
  const before = treeFor(previous), after = treeFor(candidate);
  const read = id => blobs.get(id);
  const ordinary = auditPromotion(before, after, {readBlob: read});
  const carried = carryReviewedProcessRoot(new Map(candidate), baseline, path => published.get(path), path => root.get(path));
  const result = () => reviewCarriedStageProcessMetadata(before, after, read, ordinary, baseline, carried);
  return {ordinary, carried, result, baseline, before, after, read};
}

test('only an exact Staging fingerprint refresh with unchanged published process files resolves the three expected failures', () => {
  const {ordinary, carried, result, baseline, before, after, read} = stagedFingerprintFixture();
  assert.equal(ordinary.failures.length, 3);
  const scoped = result();
  assert.equal(scoped.status, 'PASS_STALE_OR_MISSING_GUARD_ONLY');
  assert.deepEqual(scoped.failures, []);
  assert.deepEqual(scoped.promoted.filter(item => item.mode === 'verified-stage-fingerprints-unchanged-production-process-root').map(item => item.path).sort(), [
    'test/business-process-model.json', 'test/process-map.html', 'test/processes/manifest.json',
  ]);
  const manual = {path: 'test/manual-app.js', root: 'manual-app.js', reason: 'MISSING_PRODUCTION_RUNTIME'};
  const blocked = reviewCarriedStageProcessMetadata(before, after, read, {...ordinary, failures: [...ordinary.failures, manual]}, baseline, carried);
  assert.deepEqual(blocked.failures, [manual]);
  assert.equal(blocked.status, 'FAIL');
  const duplicate = {...ordinary, failures: [...ordinary.failures, ordinary.failures[0]]};
  assert.equal(reviewCarriedStageProcessMetadata(before, after, read, duplicate, baseline, carried), duplicate);
});

test('process fingerprint proof rejects business, fingerprint, map and inventory drift', () => {
  for (const [option, diagnostic] of [
    ['businessDrift', 'A04_PROCESS_METADATA_BUSINESS_CHANGED'],
    ['fingerprintDrift', 'A04_PROCESS_METADATA_FINGERPRINT_MISMATCH'],
    ['mapDrift', 'A04_PROCESS_METADATA_MAP_CHANGED'],
    ['inventoryDrift', 'A04_PROCESS_METADATA_MANIFEST_CHANGED'],
  ]) {
    const {ordinary, result} = stagedFingerprintFixture({[option]: true});
    const blocked = result();
    assert.deepEqual(blocked.failures, ordinary.failures, option);
    assert.equal(blocked.stageProcessMetadataDiagnostic, diagnostic, option);
    assert.equal(blocked.status, 'FAIL', option);
  }
});

test('a valid fingerprint refresh cannot mask stale watched bytes or a malformed generated app marker', () => {
  for (const [option, diagnostic] of [
    ['staleWatch', 'A04_PROCESS_METADATA_FINGERPRINT_MISMATCH'],
    ['invalidAppMarker', 'A04_PROCESS_METADATA_APP_BUILD_MARKER'],
    ['entrypointDrift', 'A04_PROCESS_METADATA_ENTRYPOINT_SOURCES_CHANGED'],
  ]) {
    const {ordinary, result} = stagedFingerprintFixture({[option]: true});
    const blocked = result();
    assert.deepEqual(blocked.failures, ordinary.failures, option);
    assert.equal(blocked.status, 'FAIL', option);
    assert.equal(blocked.stageProcessMetadataDiagnostic, diagnostic, option);
  }
});

test('process fingerprint proof rejects output drift and unbound bytes', () => {
  const {ordinary, carried, result, baseline, before, after, read} = stagedFingerprintFixture();
  const bytes = carried.get('processes/P10.svg');
  carried.set('processes/P10.svg', Buffer.from('different diagram'));
  assert.equal(result().stageProcessMetadataDiagnostic, 'A04_PROCESS_METADATA_ROOT_OUTPUT_CHANGED');
  carried.set('processes/P10.svg', bytes);
  const id = after.get('test/style.css').slice(7);
  const forged = reviewCarriedStageProcessMetadata(before, after, ref => ref === id ? Buffer.from('forged') : read(ref), ordinary, baseline, carried);
  assert.equal(forged.stageProcessMetadataDiagnostic, 'A04_PROCESS_METADATA_SOURCE_BLOB');
  carried.set('test/process-map.html', Buffer.from('unreviewed map bytes'));
  const staged = result();
  assert.deepEqual(staged.failures, ordinary.failures);
  assert.equal(staged.stageProcessMetadataDiagnostic, 'A04_PROCESS_METADATA_STAGE_BUILD_INPUT_CHANGED');
});


test('equivalent-source reviewer accepts exact SH91 application and map deltas without a release-number exception',async()=>{
 const {reviewEquivalentPromotion}=await import('../scripts/release/production-promotion-audit.mjs');
 const b=tree('.','ca19cf7722f46745754883ba0a08f24e97419c56'),a=tree('.','d72a1fc828068b02ffc4f900c50a2cc4fad2d862');
 const ordinary=auditPromotion(b,a,{readBlob});
 assert.deepEqual([...ordinary.failures,...ordinary.review].map(x=>x.path).sort(),['test/app.js','test/business-process-model.json','test/index.html','test/process-map.html','test/processes/manifest.json'].sort());
 const result=reviewEquivalentPromotion(b,a,readBlob,ordinary);
 assert.deepEqual(result.equivalentReviewDiagnostics,[]);
 assert.equal(result.failures.length,0);assert.equal(result.review.length,0);
 assert.equal(result.promoted.filter(x=>x.mode==='verified-equivalent-source-delta').length,5);
 const unrelated={path:'test/unrelated.js',root:'unrelated.js',reason:'MISSING_PRODUCTION_RUNTIME'};
 const negative=reviewEquivalentPromotion(b,a,readBlob,{...ordinary,failures:[...ordinary.failures,unrelated]});
 assert.deepEqual(negative.failures,[unrelated]);
 const modified=a.get('test/app.js').slice(7);
 const forged=reviewEquivalentPromotion(b,a,id=>id===modified?Buffer.from('forged'):readBlob(id),ordinary);
 assert.ok([...forged.failures,...forged.review].some(x=>x.path==='test/app.js'));
 assert.ok([...forged.failures,...forged.review].some(x=>x.path==='test/process-map.html'));
});
