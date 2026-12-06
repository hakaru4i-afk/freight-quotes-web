import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {createHash} from 'node:crypto';
import {tree,auditRootOnlyChanges} from '../scripts/release/production-promotion-audit.mjs';
import {readFiles} from '../scripts/release/locked-pages-assets.mjs';
import {auditFullSource,auditPackage,sourceInventory} from '../scripts/release/a04-inventory.mjs';
import {bindPages} from '../scripts/release/locked-release-pages.mjs';
import {verifyBuilderInput} from '../scripts/release/a04-release-contract.mjs';
import {project,targetFunction} from '../scripts/release/locked-release.mjs';
const digest=b=>createHash('sha256').update(b).digest('hex');
const identity=(b)=>'100644:'+createHash('sha1').update('blob '+Buffer.byteLength(b)+'\0').update(b).digest('hex');
const clone=files=>new Map([...files].map(([p,b])=>[p,Buffer.from(b)]));
const fixture=()=>new Map(Object.entries({
  '.nojekyll':'',
  'app.js':'import {stagingRegionalUrl} from "./staging-api-region.mjs?v='+'0'.repeat(20)+'"; const x="https://'+project+'.supabase.co/functions/v1/freight-api"; const info={currentVersion:"'+'0'.repeat(20)+'"};',
  'staging-api-region.mjs':'reviewed region module',
  'staging-transport-20261111.js':'reviewed wrapper',
  'index.html':'<script src="./app.js?v='+'0'.repeat(20)+'"></script><script src="./portal-feedback-center-20261107.js?v='+'0'.repeat(12)+'"></script><script src="./staging-transport-20261111.js?v='+'0'.repeat(20)+'"></script>',
  'portal-feedback-center-20261107.js':'previous Owner center',
  'test/portal-feedback-center-20261107.js':'attested Owner center',
  'build-info.json':'{}','site-status.json':'{}','release-status.json':'{}','style.css':'shared',
  'test/style.css':'shared','test/app.js':'staging script','test/index.html':'<script src="./app.js"></script>',
  'test/staging-manifest.json':'{}','global-view/map.mjs':'shared map',
  'test/global-view/map.mjs':'shared map','test/process-history/old/P01.svg':'history',
  'docs/private.md':'not published','test/tests/helper.mjs':'not published'
}).map(([p,b])=>[p,Buffer.from(b)]));
function checkout(t,files){
  const dir=mkdtempSync(join(tmpdir(),'a04-integration-')); t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const git=(...args)=>execFileSync('git',['-C',dir,...args],{encoding:'utf8'}).trim();
  git('init','-q');git('config','user.name','A04 fixture');git('config','user.email','a04@example.invalid');
  for(const [p,b] of files){mkdirSync(dirname(join(dir,p)),{recursive:true});writeFileSync(join(dir,p),b);}
  git('add','.');git('commit','-qm','fixture');
  return {dir,sha:git('rev-parse','HEAD')};
}
function reviewedFixtureContract(files){
  // Synthetic independent fixture: explicitly reviewed environment-specific paths.
  // No blanket approval of all differences; no production authority is conveyed.
  const paths=['.nojekyll','app.js','staging-api-region.mjs','staging-transport-20261111.js','index.html','portal-feedback-center-20261107.js','build-info.json','site-status.json','release-status.json','staging-manifest.json','process-history/old/P01.svg'];
  const id=p=>files.has(p)?identity(files.get(p)):null;
  return {changes:new Map(),pairs:new Map(paths.map(p=>[p,{root:id(p),stage:id('test/'+p),evidence:'fixture explicit technical difference'}]))};
}
const hashes=files=>new Map([...files].filter(([p])=>p!=='.nojekyll'&&p!=='production-release-manifest.json').map(([p,b])=>[p,digest(b)]));
function build(files){
  const lock={frontendSha:'a'.repeat(40),backendSha:'b'.repeat(40)};
  const current='SH-01.30.88 v',version='SH-01.30.89 v';
  const proof={frontendSha:lock.frontendSha,backendSha:lock.backendSha,releaseVersion:version,apiFunction:targetFunction(lock),apiVersion:1,apiBundleSha256:'c'.repeat(64),apiDeploymentId:'fixture',schemaVersion:'20261203192408'};
  const history={release:{version:current},releases:[{version:current,title:'Previous'}]};
  const notes={schemaVersion:1,restore:[],next:{version,frontendSha:lock.frontendSha,backendSha:lock.backendSha,title:'Reviewed fixture',changes:['Fixture']}};
  return bindPages(files,lock,proof,{businessVersion:current},history,{},new Date('2026-12-05T00:00:00Z'),notes);
}
test('A04 builder integration: exact Git tree inventory matches real readFiles for fixture',t=>{
  const f=fixture(),{dir,sha}=checkout(t,f),source=sourceInventory(tree(dir,sha)),built=readFiles(dir);
  assert.deepEqual([...source.keys()].sort(),[...built.keys()].sort());
  for(const [p,b] of built)assert.equal(source.get(p),identity(b));
});
test('A04 builder integration: independent exact fixture contract accepts only reviewed pairs',t=>{
  const f=fixture(),{dir,sha}=checkout(t,f),source=tree(dir,sha),contract=reviewedFixtureContract(f);
  assert.equal(auditFullSource(source,source,contract).status,'PASS_INVENTORY_ONLY');
  assert.equal(auditFullSource(source,source).status,'BLOCKED');
  const changed=new Map(source);changed.set('app.js',identity('unreviewed root change'));
  assert.equal(auditFullSource(source,changed,contract).status,'BLOCKED');
  assert.equal(auditRootOnlyChanges(source,changed)[0].reason,'ROOT_ONLY_MODIFICATION');
});
test('A04 builder integration: self-consistent generated manifest is not independent package evidence',t=>{
  const {dir}=checkout(t,fixture()),clean=readFiles(dir);build(clean);
  // Expected package prepared separately from the later adversarial build.
  const expected=hashes(clean),actual=readFiles(dir);
  actual.set('unexpected.js',Buffer.from('unreviewed addition'));
  const ownManifest=build(actual);
  assert.equal(ownManifest.assets['unexpected.js'],digest(actual.get('unexpected.js')));
  assert.equal(auditPackage(new Map(Object.entries(ownManifest.assets)),hashes(actual)).status,'PASS_INVENTORY_ONLY');
  const rejected=auditPackage(expected,hashes(actual));
  assert.equal(rejected.status,'BLOCKED');
  assert.ok(rejected.failures.some(f=>f.path==='unexpected.js'&&f.reason==='UNEXPECTED_PACKAGE_FILE'));
});
test('A04 builder integration: package with omitted unlinked root asset is blocked by independent inventory',t=>{
  const {dir}=checkout(t,fixture()),clean=readFiles(dir);build(clean);
  const actual=readFiles(dir);actual.delete('global-view/map.mjs');const ownManifest=build(actual);
  assert.equal(Object.hasOwn(ownManifest.assets,'global-view/map.mjs'),false);
  const rejected=auditPackage(hashes(clean),hashes(actual));
  assert.equal(rejected.status,'BLOCKED');
  assert.ok(rejected.failures.some(f=>f.path==='global-view/map.mjs'&&f.reason==='MISSING_PACKAGE_FILE'));
});
test('A04 builder integration: two identical fixture builds match independently prepared expected bytes',t=>{
  const {dir}=checkout(t,fixture()),one=readFiles(dir),two=readFiles(dir);build(one);build(two);
  assert.equal(auditPackage(hashes(one),hashes(two)).status,'PASS_INVENTORY_ONLY');
  two.set('global-view/map.mjs',Buffer.from('changed after build'));
  assert.equal(auditPackage(hashes(one),hashes(two)).status,'BLOCKED');
});

import {verifyPackageReference} from '../scripts/release/a04-package-gate.mjs';
test('A04 final gate: real builder output with separately supplied stage receipt matches locked source reference',t=>{
  const {dir}=checkout(t,fixture()),source=readFiles(dir),expected=readFiles(dir),actual=readFiles(dir);
  for(const f of [expected,actual]){f.set('test/active-runtime-pair.json',Buffer.from('fixture attested stage receipt'));build(f);}
  assert.equal(verifyPackageReference(source,expected,actual).status,'PASS_FINAL_PACKAGE');
  actual.set('global-view/map.mjs',Buffer.from('changed after browser'));
  assert.throws(()=>verifyPackageReference(source,expected,actual),/A04_FINAL_PACKAGE_MISMATCH/);
});

test('A04 recognition runtime: exact environment parity, manifest identity and XLSX header/value extraction',()=>{
  const root=readFileSync(new URL('../recognition-runtime-v1.mjs',import.meta.url));
  const stage=readFileSync(new URL('../test/recognition-runtime-v1.mjs',import.meta.url));
  assert.deepEqual(stage,root,'A04_RECOGNITION_RUNTIME_DIVERGENCE');
  for(const path of ['../recognition-manifest.json','../test/recognition-manifest.json']){
    const entry=JSON.parse(readFileSync(new URL(path,import.meta.url),'utf8')).files.find(x=>x.name==='recognition-runtime-v1.mjs');
    assert.equal(entry.bytes,root.length);assert.equal(entry.sha256,digest(root));
  }
  for(const path of ['../recognition-runtime-v1.mjs','../test/recognition-runtime-v1.mjs'])
    execFileSync(process.execPath,['--check',new URL(path,import.meta.url).pathname]);
  const source=root.toString('utf8');
  const start=source.indexOf('function Ho('),end=source.indexOf('async function qo(',start);
  assert.ok(start>=0&&end>start,'A04_RECOGNITION_EXTRACTION_ANCHOR');
  const el=(children={},attrs={},textContent='')=>({getElementsByTagName:n=>children[n]||[],getAttribute:n=>attrs[n]??null,textContent});
  const cell=(r,v,t='n')=>el({v:[el({}, {},v)],t:[el({}, {},v)]},{r,t});
  const row=(...c)=>el({c});
  const sheets={
    sheet:el({row:[
      row(cell('A1','Weight','inlineStr'),cell('B1','Объём','inlineStr'),cell('C1','Text','inlineStr'),cell('D1','重量','inlineStr')),
      row(cell('A2','12 kg'),cell('B2','2.5 cbm'),cell('C2','not numeric','inlineStr'),cell('D2','25')),
      row(cell('A3','77'),cell('B3','8'),cell('C3','text','inlineStr'),cell('D3','26'))
    ]}),
    word:el({'w:p':[el({'w:t':[el({}, {},'Hello'),el({}, {},' world')]})]})
  };
  const unzip=(l,o)=>Object.fromEntries(Object.entries(l==='docx'?{'word/document.xml':'word'}:{'xl/worksheets/sheet1.xml':'sheet'}).filter(([name])=>o.filter({name,originalSize:100})));
  const parse=new Function('xa','wr','Si','ie',source.slice(start,end)+';return Ho;')(unzip,k=>sheets[k],k=>k,m=>{throw Error(m)});
  const x=parse('xlsx','xlsx');
  assert.match(x.text,/Weight: 12 kg/);assert.match(x.text,/Объём: 2\.5 cbm/);assert.match(x.text,/重量: 25/);
  assert.doesNotMatch(x.text,/Text: not numeric|12 kg: 77|2\.5 cbm: 8|25: 26/);
  assert.equal(x.limited,false);assert.deepEqual(parse('docx','docx'),{text:'Hello world',limited:false});
});

test('A04 tree inventory rejects a public gitlink even if its name looks like a runtime file',t=>{
 const {dir,sha}=checkout(t,new Map([['app.js',Buffer.from('same')],['test/app.js',Buffer.from('same')]]));
 const git=(...args)=>execFileSync('git',['-C',dir,...args],{encoding:'utf8'}).trim();
 git('update-index','--add','--cacheinfo','160000',sha,'test/linked.js');git('commit','-qm','gitlink');
 const before=tree(dir,sha),after=tree(dir,git('rev-parse','HEAD'));
 assert.equal(after.get('test/linked.js'),'160000:'+sha);
 assert.ok(auditFullSource(before,after).failures.some(f=>f.path==='test/linked.js'&&f.reason==='UNSAFE_SOURCE_MODE_OR_IDENTITY'));
});
test('A04 current and archived production map cabinet links resolve to the matching historical model',()=>{
 const read=p=>readFileSync(new URL('../'+p,import.meta.url));
 const versions=['20261110-logic-1','20261110-logic-2','20261110-logic-3','20261111-logic-8','20261113-logic-10','20261113-logic-11'];
 let checked=0;
 for(const version of versions){
  const root=version===versions.at(-1)?'':'process-history/'+version+'/',archive='test/process-history/'+version+'/';
  const model=JSON.parse(read(root+'business-process-model.json')),historical=JSON.parse(read(archive+'business-process-model.json'));
  assert.equal(model.version,version);assert.equal(historical.version,version);
  delete model.reviewedSourceSignatures;delete historical.reviewedSourceSignatures;assert.deepEqual(model,historical);
  assert.deepEqual(read(root+'business-process-current.svg'),read(archive+'business-process-current.svg'));
  const html=read(root+'process-map.html').toString('utf8');
  assert.ok(html.includes('processes/cabinet-'));
  const roles=[...html.matchAll(/<option value="([^"]+)"/g)].map(m=>m[1]).filter(x=>x!=='all');
  assert.ok(roles.length>0&&roles.every(role=>Object.hasOwn(model.roles,role)));
  for(const role of roles){
   const relative='processes/cabinet-'+role+'.svg';
   const expected=read(archive+relative),actual=read(root+relative);
   assert.ok(expected.toString('utf8').includes('<svg'));
   assert.deepEqual(actual,expected,'A04_CABINET_MAP_SOURCE_MISMATCH:'+root+relative);checked++;
  }
 }
 assert.equal(checked,48);
});


test('A04 published process maps do not advertise unpublished engineering source formats',()=>{
 const tracked=execFileSync('git',['ls-files','-z'],{encoding:'utf8'}).split('\0').filter(Boolean);
 const maps=tracked.filter(p=>/(^|\/)process-map\.html$/.test(p));
 assert.ok(maps.includes('process-map.html')&&maps.includes('test/process-map.html'));
 for(const path of maps){
  const html=readFileSync(path,'utf8');
  assert.doesNotMatch(html,/<a\b[^>]*href="[^"]*\.(?:drawio|mmd)(?:[?#][^"]*)?"/i,path);
  assert.match(html,/href="business-process-current\.svg"/,path);
  assert.ok(tracked.includes(path.replace(/process-map\.html$/,'business-process-current.svg')),path);
 }
 const generator=readFileSync('scripts/build-process-maps.mjs','utf8');
 assert.doesNotMatch(generator,/<a\b[^>]*href="[^"]*\.(?:drawio|mmd)(?:[?#][^"]*)?"/i);
});


test('A04 exact independent source candidate: immutable scope, asset inventory and existing source checks',()=>{
 const review=JSON.parse(readFileSync(new URL('../release/a04-source-candidate.json',import.meta.url),'utf8'));
 assert.equal(review.schemaVersion,1);assert.equal(review.kind,'A04_SOURCE_ENGINEERING_REVIEW');assert.equal(review.status,'REVIEW_ONLY');
 assert.equal(review.releaseAuthorized,false);assert.equal(review.productionAuthorized,false);
 for(const key of ['baselineFrontend','candidateFrontend','candidateTree','backendSha'])assert.match(review[key],/^[a-f0-9]{40}$/);
 const root=execFileSync('git',['rev-parse','--show-toplevel'],{encoding:'utf8'}).trim();
 const git=(...args)=>execFileSync('git',['-C',root,...args],{encoding:'utf8',timeout:30000,maxBuffer:16*1024*1024});
 git('merge-base','--is-ancestor',review.baselineFrontend,review.candidateFrontend);
 git('merge-base','--is-ancestor',review.candidateFrontend,'HEAD');
 assert.equal(git('rev-parse',review.candidateFrontend+'^{tree}').trim(),review.candidateTree);
 const before=tree(root,review.baselineFrontend),after=tree(root,review.candidateFrontend);
 const changed=[...new Set([...before.keys(),...after.keys()])].sort().filter(p=>before.get(p)!==after.get(p)).map(path=>({path,before:before.get(path)??null,after:after.get(path)??null}));
 assert.deepEqual(changed,review.changes,'A04_SOURCE_REVIEW_SCOPE_DRIFT');
 assert.ok(changed.length>0&&changed.every(row=>row.path!=='release-lock.json'),'A04_SOURCE_REVIEW_CHANGED_LOCK');
 const tmp=mkdtempSync(join(tmpdir(),'a04-exact-source-')),checkout=join(tmp,'candidate');
 let created=false;
 try{
  git('worktree','add','--detach',checkout,review.candidateFrontend);created=true;
  const sourceGit=(...args)=>execFileSync('git',['-C',checkout,...args],{encoding:'utf8',timeout:30000});
  assert.equal(sourceGit('rev-parse','HEAD').trim(),review.candidateFrontend);
  assert.equal(sourceGit('status','--porcelain').trim(),'');
  const files=readFiles(checkout);
  assert.equal(verifyBuilderInput(after,files),sourceInventory(after).size);
  for(const prefix of ['', 'test/']){
   const manifest=JSON.parse(files.get(prefix+'recognition-manifest.json').toString('utf8'));
   for(const asset of manifest.files){
    assert.match(asset.name,/^[A-Za-z0-9_.-]+$/);
    const bytes=files.get(prefix+asset.name);
    assert.ok(bytes,'A04_RECOGNITION_ASSET_MISSING:'+prefix+asset.name);
    assert.equal(bytes.length,asset.bytes,'A04_RECOGNITION_SIZE:'+prefix+asset.name);
    assert.equal(digest(bytes),asset.sha256,'A04_RECOGNITION_DIGEST:'+prefix+asset.name);
   }
  }
  for(const [path,bytes] of files)if(/(^|\/)process-map\.html$/.test(path)){
   const html=bytes.toString('utf8');
   assert.doesNotMatch(html,/<a\b[^>]*href="[^"]*\.(?:drawio|mmd)(?:[?#][^"]*)?"/i,path);
   assert.match(html,/href="business-process-current\.svg"/,path);
   assert.ok(files.has(path.replace(/process-map\.html$/,'business-process-current.svg')),path);
  }
  const env={PATH:process.env.PATH,HOME:process.env.HOME,CI:'true',LANG:'C.UTF-8'};
  for(const args of [['scripts/stamp-staging-rc.mjs','--check'],['scripts/build-process-maps.mjs','--check'],['--test','tests/owner-answer-filters.test.mjs']]){
   const output=execFileSync(process.execPath,args,{cwd:checkout,env,encoding:'utf8',timeout:60000,maxBuffer:4*1024*1024});
   console.log(output.trim());
  }
  assert.equal(sourceGit('status','--porcelain').trim(),'','A04_SOURCE_REVIEW_MUTATED');
  console.log('A04_EXACT_SOURCE_REVIEW_PASS',JSON.stringify({frontendSha:review.candidateFrontend,backendSha:review.backendSha,sourceAssets:files.size,sourceChanges:changed.length,releaseAuthorized:false,protectedQaAccepted:false}));
 }finally{
  if(created)git('worktree','remove',checkout);
  rmSync(tmp,{recursive:true,force:true});
 }
},{timeout:180000});
