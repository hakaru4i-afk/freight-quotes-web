import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {manifestIdentity,bindReviewedContract,verifyReviewedSource,verifyBuilderInput,productionReviewPaths,readProtectedReview,requireReviewedBuilderInput} from '../scripts/release/a04-release-contract.mjs';
import {tree} from '../scripts/release/production-promotion-audit.mjs';
import {auditFullSource} from '../scripts/release/a04-inventory.mjs';
import {readFiles} from '../scripts/release/locked-pages-assets.mjs';
const blob=x=>'100644:'+x.repeat(40);
const a=blob('a'),b=blob('b');
const lock={frontendSha:'c'.repeat(40),backendSha:'d'.repeat(40)};
const manifest={environment:'production',publicationState:'PUBLISHED',frontendSourceCommit:'a'.repeat(40),backendSourceCommit:'b'.repeat(40),assets:{'app.js':'a'.repeat(64)}};
const base=new Map([['app.js',a],['test/app.js',a]]);
const reviewBytes='Synthetic fixture review, not production authority.\n';
const document=()=>({schemaVersion:1,reviewRef:'fixture-review-only',reviewEvidenceSha256:createHash('sha256').update(reviewBytes).digest('hex'),baseline:{frontendSha:manifest.frontendSourceCommit,backendSha:manifest.backendSourceCommit,manifestSha256:manifestIdentity(manifest)},candidate:{...lock},changes:[],pairs:[]});
const edit=(m,p,v)=>new Map([...m,[p,v]]);
function saveReview(dir,doc,bytes=reviewBytes){
 const paths=productionReviewPaths(doc.candidate);
 mkdirSync(dirname(join(dir,paths.contract)),{recursive:true});
 writeFileSync(join(dir,paths.contract),JSON.stringify(doc));
 writeFileSync(join(dir,paths.evidence),bytes);
 return paths;
}
test('A04 independent source gate binds exact manifest and candidate SHA pair',()=>{
 assert.equal(verifyReviewedSource(base,base,document(),manifest,lock).status,'PASS_INVENTORY_ONLY');
 assert.throws(()=>bindReviewedContract(document(),{...manifest,assets:{'app.js':'b'.repeat(64)}},lock),/A04_REVIEW_BASELINE_CHANGED/);
 assert.throws(()=>bindReviewedContract(document(),manifest,{...lock,backendSha:'e'.repeat(40)}),/A04_REVIEW_CANDIDATE_CHANGED/);
});
test('A04 source gate blocks all unreviewed changes and inherited differences',()=>{
 assert.throws(()=>verifyReviewedSource(base,edit(base,'app.js',b),document(),manifest,lock),/A04_UNREVIEWED_SOURCE/);
 const divergent=edit(base,'app.js',b);
 assert.throws(()=>verifyReviewedSource(divergent,divergent,document(),manifest,lock),/UNREVIEWED_ENVIRONMENT_DIFFERENCE/);
});
test('A04 source gate accepts only exact reviewed path and bytes',()=>{
 const doc=document();doc.changes=[{path:'app.js',before:a,after:b,evidence:'reviewed-fixture-delta'}];doc.pairs=[{path:'app.js',root:b,stage:a,evidence:'reviewed-fixture-pair'}];
 assert.equal(verifyReviewedSource(base,edit(base,'app.js',b),doc,manifest,lock).status,'PASS_INVENTORY_ONLY');
 assert.throws(()=>verifyReviewedSource(base,edit(base,'app.js',blob('f')),doc,manifest,lock),/A04_UNREVIEWED_SOURCE/);
 doc.changes.push(doc.changes[0]);assert.throws(()=>bindReviewedContract(doc,manifest,lock),/DUPLICATE_RULE/);
});
test('A04 builder input independently checks complete tree paths and Git blob identities',()=>{
 const bytes=Buffer.from('source bytes'),id='100644:'+createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
 const source=new Map([['app.js',id]]),files=new Map([['app.js',bytes]]);
 assert.equal(verifyBuilderInput(source,files),1);
 assert.throws(()=>verifyBuilderInput(source,new Map()),/A04_BUILDER_INVENTORY_MISMATCH/);
 assert.throws(()=>verifyBuilderInput(source,new Map([...files,['extra.js',bytes]])),/A04_BUILDER_INVENTORY_MISMATCH/);
 assert.throws(()=>verifyBuilderInput(source,new Map([['app.js',Buffer.from('modified')]])),/A04_BUILDER_SOURCE_MISMATCH/);
});
test('Production review is selected by both locked SHAs from the pinned workflow commit',t=>{
 const dir=mkdtempSync(join(tmpdir(),'a04-contract-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const git=(...args)=>execFileSync('git',['-C',dir,...args],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
 git('init','-q');git('config','user.name','fixture');git('config','user.email','fixture@example.invalid');
 writeFileSync(join(dir,'README.md'),'fixture');git('add','.');git('commit','-qm','base');
 const initial=git('rev-parse','HEAD');
 assert.throws(()=>readProtectedReview(dir,initial,lock),/PRODUCTION_REVIEW_MISSING_OR_INVALID_FOR_PAIR/);
 mkdirSync(join(dir,'release'));
 writeFileSync(join(dir,'release/a04-production-contract.json'),JSON.stringify(document()));
 writeFileSync(join(dir,'release/a04-production-evidence.md'),reviewBytes);
 git('add','.');git('commit','-qm','single historical review');
 assert.throws(()=>readProtectedReview(dir,git('rev-parse','HEAD'),lock),/PRODUCTION_REVIEW_MISSING_OR_INVALID_FOR_PAIR/);
 const paths=saveReview(dir,document());
 assert.throws(()=>readProtectedReview(dir,git('rev-parse','HEAD'),lock),/PRODUCTION_REVIEW_MISSING_OR_INVALID_FOR_PAIR/);
 git('add','.');git('commit','-qm','fixture review');const reviewed=git('rev-parse','HEAD');
 writeFileSync(join(dir,paths.contract),'{}');
 assert.deepEqual(readProtectedReview(dir,reviewed,lock),document());
 for(const candidate of [{...lock,frontendSha:'e'.repeat(40)},{...lock,backendSha:'f'.repeat(40)}]){
  assert.throws(()=>readProtectedReview(dir,reviewed,candidate),/PRODUCTION_REVIEW_MISSING_OR_INVALID_FOR_PAIR/);
 }
 assert.throws(()=>readProtectedReview(dir,reviewed,{...lock,frontendSha:'../fixture'}),/INVALID_TWO_SHA_RELEASE_LOCK/);
 assert.throws(()=>readProtectedReview(dir,initial,lock),/A04_WORKFLOW_CHECKOUT_MISMATCH/);
 saveReview(dir,document(),'different evidence');git('add','.');git('commit','-qm','bad evidence');
 assert.throws(()=>readProtectedReview(dir,git('rev-parse','HEAD'),lock),/A04_REVIEW_EVIDENCE_DIGEST_MISMATCH/);
 git('rm',paths.evidence);git('commit','-qm','missing evidence');
 assert.throws(()=>readProtectedReview(dir,git('rev-parse','HEAD'),lock),/PRODUCTION_REVIEW_MISSING_OR_INVALID_FOR_PAIR/);
});

test('A04 approves a reviewed staging-only path outside production directories',()=>{
 const doc=document(),m=edit(base,'test/staging-only/detail.js',b);
 doc.pairs=[{path:'staging-only/detail.js',root:null,stage:b,evidence:'reviewed-staging-only-fixture'}];
 assert.equal(verifyReviewedSource(m,m,doc,manifest,lock).status,'PASS_INVENTORY_ONLY');
});
test('A04 mandatory gate checks immutable external review and actual builder checkout together',t=>{
 const dir=mkdtempSync(join(tmpdir(),'a04-full-gate-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const git=(root,...args)=>execFileSync('git',['-C',root,...args],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
 const init=root=>{mkdirSync(root);git(root,'init','-q');git(root,'config','user.name','fixture');git(root,'config','user.email','fixture@example.invalid');};
 const candidate=join(dir,'candidate'),workflow=join(dir,'workflow');init(candidate);init(workflow);
 mkdirSync(join(candidate,'test'));
 for(const name of ['app.js','index.html','build-info.json','release-status.json','site-status.json','test/app.js','test/index.html','test/staging-manifest.json'])writeFileSync(join(candidate,name),'fixture '+name);
 git(candidate,'add','.');git(candidate,'commit','-qm','candidate');
 const head=git(candidate,'rev-parse','HEAD'),inventory=tree(candidate,head),files=readFiles(candidate);
 const m={...manifest,frontendSourceCommit:head},l={frontendSha:head,backendSha:lock.backendSha};
 const doc=document();doc.baseline={frontendSha:head,backendSha:m.backendSourceCommit,manifestSha256:manifestIdentity(m)};doc.candidate=l;
 doc.pairs=[...new Set([...files.keys()].map(p=>p.startsWith('test/')?p.slice(5):p))].filter(p=>inventory.get(p)!==inventory.get('test/'+p)).map(p=>({path:p,root:inventory.get(p)??null,stage:inventory.get('test/'+p)??null,evidence:'reviewed fixture pair'}));
 writeFileSync(join(workflow,'README.md'),'workflow');git(workflow,'add','.');git(workflow,'commit','-qm','no review');
 const args=()=>({workflowRoot:workflow,workflowSha:git(workflow,'rev-parse','HEAD'),source:candidate,before:inventory,after:inventory,manifest:m,lock:l});
 assert.throws(()=>requireReviewedBuilderInput(args()),/PRODUCTION_REVIEW_MISSING_OR_INVALID_FOR_PAIR/);
 saveReview(candidate,doc);
 assert.throws(()=>requireReviewedBuilderInput(args()),/PRODUCTION_REVIEW_MISSING_OR_INVALID_FOR_PAIR/);
 saveReview(workflow,doc);git(workflow,'add','.');git(workflow,'commit','-qm','review');
 assert.equal(requireReviewedBuilderInput(args()).builderAssets,files.size);
 const pairedApplication={schemaVersion:1,replacements:[{before:'old',after:'new'}],caches:['app.js']};
 saveReview(candidate,{...doc,pairedApplication});
 assert.equal(requireReviewedBuilderInput(args()).pairedApplication,undefined);
 saveReview(workflow,{...doc,pairedApplication});git(workflow,'add','.');git(workflow,'commit','-qm','review paired edit');
 saveReview(workflow,{...doc,pairedApplication:null});
 assert.deepEqual(requireReviewedBuilderInput(args()).pairedApplication,pairedApplication);
 writeFileSync(join(candidate,'app.js'),'uncommitted altered candidate');assert.throws(()=>requireReviewedBuilderInput(args()),/A04_BUILDER_SOURCE_MISMATCH/);
 assert.throws(()=>requireReviewedBuilderInput({...args(),workflowRoot:candidate,workflowSha:head}),/A04_REVIEW_MUST_BE_OUTSIDE_CANDIDATE/);
});

test('A04 contract: unclassified resource requires exact independent exclusion even if inherited unchanged',()=>{
 const path='test/business-process-current.drawio',old=edit(base,path,a),next=edit(base,path,b);
 const doc=document();
 for(const [before,after] of [[base,old],[old,old],[old,next],[old,base]]){
  assert.throws(()=>verifyReviewedSource(before,after,doc,manifest,lock),/UNCLASSIFIED_PUBLIC_RESOURCE/);
  doc.excluded=[{path,before:before.get(path)??null,after:after.get(path)??null,evidence:'reviewed synthetic exclusion'}];
  assert.equal(verifyReviewedSource(before,after,doc,manifest,lock).status,'PASS_INVENTORY_ONLY');
  delete doc.excluded;
 }
 doc.excluded=[{path,before:a,after:a,evidence:'reviewed synthetic exclusion'}];
 assert.throws(()=>verifyReviewedSource(old,next,doc,manifest,lock),/UNCLASSIFIED_PUBLIC_RESOURCE/);
 assert.throws(()=>verifyReviewedSource(base,base,doc,manifest,lock),/STALE_EXCLUDED_SOURCE_RULE/);
 doc.excluded=[{path:'app.js',before:a,after:a,evidence:'must not hide publishable source'}];
 assert.throws(()=>bindReviewedContract(doc,manifest,lock),/INVALID_OR_DUPLICATE_RULE/);
 doc.excluded=[{path,before:a,after:a,evidence:''}];assert.throws(()=>bindReviewedContract(doc,manifest,lock),/RULE_EVIDENCE_REQUIRED/);
 doc.excluded=[{path,before:null,after:null,evidence:'empty rule must be rejected'}];assert.throws(()=>bindReviewedContract(doc,manifest,lock),/REDUNDANT_RULE/);
 const rule={path,before:a,after:a,evidence:'reviewed synthetic exclusion'};
 doc.excluded=[rule,rule];assert.throws(()=>bindReviewedContract(doc,manifest,lock),/INVALID_OR_DUPLICATE_RULE/);
});
test('A04 contract: new types in public scope block; explicitly named engineering metadata does not',()=>{
 const doc=document();
 for(const p of ['root-new.pdf','test/global-view/shape.unknown','test/thing','test/space name.weird'])
  assert.throws(()=>verifyReviewedSource(base,edit(base,p,a),doc,manifest,lock),/UNCLASSIFIED_PUBLIC_RESOURCE/);
 for(const p of ['README.md','AGENTS.md','test/global-view/ASSETS.md','test/processes/README.md','release-lock.json','production-release-manifest.json','docs/private.md','test/tests/helper.mjs'])
  assert.equal(verifyReviewedSource(base,edit(base,p,a),doc,manifest,lock).status,'PASS_INVENTORY_ONLY');
});

test('A04 v1.18 negative regression: the five original one-sided inventory blind spots cannot pass',()=>{
 const old='100644:'+'a'.repeat(40),next='100644:'+'b'.repeat(40);
 const baseline=new Map([['app.js',old],['test/app.js',old]]);
 const cases=[
  ['root modification',m=>m.set('app.js',next),'app.js','UNREVIEWED_SOURCE_DELTA'],
  ['root removal',m=>m.delete('app.js'),'app.js','UNREVIEWED_SOURCE_DELTA'],
  ['root addition',m=>m.set('extra.js',next),'extra.js','UNREVIEWED_SOURCE_DELTA'],
  ['root mode change',m=>m.set('app.js','100755:'+'a'.repeat(40)),'app.js','UNSAFE_SOURCE_MODE_OR_IDENTITY'],
  ['nested staging addition',m=>m.set('test/new-dir/extra.js',next),'test/new-dir/extra.js','UNREVIEWED_SOURCE_DELTA'],
  ['staging modification',m=>m.set('test/app.js',next),'test/app.js','UNREVIEWED_SOURCE_DELTA'],
  ['matching but unapproved modification',m=>{m.set('app.js',next);m.set('test/app.js',next)},'app.js','UNREVIEWED_SOURCE_DELTA'],
  ['divergent modification',m=>{m.set('app.js',next);m.set('test/app.js','100644:'+'c'.repeat(40))},'app.js','UNREVIEWED_ENVIRONMENT_DIFFERENCE']
 ];
 for(const [name,mutate,path,reason] of cases){
  const candidate=new Map(baseline);mutate(candidate);
  const report=auditFullSource(baseline,candidate,{});
  assert.equal(report.status,'BLOCKED',name);
  assert.ok(report.failures.some(f=>f.path===path&&f.reason===reason),name);
 }
});
test('A04 v1.18 positive regression: only exact reviewed shared change passes; stale review fails',()=>{
 const old='100644:'+'a'.repeat(40),next='100644:'+'b'.repeat(40);
 const baseline=new Map([['app.js',old],['test/app.js',old]]);
 const candidate=new Map([['app.js',next],['test/app.js',next]]);
 const changes=new Map([...candidate].map(([path,after])=>[path,{before:old,after,evidence:'reviewed synthetic regression fixture'}]));
 assert.equal(auditFullSource(baseline,candidate,{changes}).status,'PASS_INVENTORY_ONLY');
 assert.equal(auditFullSource(baseline,baseline,{changes}).status,'BLOCKED');
 assert.equal(auditFullSource(baseline,new Map([['app.js',next],['test/app.js','100644:'+'c'.repeat(40)]]),{changes}).status,'BLOCKED');
});
