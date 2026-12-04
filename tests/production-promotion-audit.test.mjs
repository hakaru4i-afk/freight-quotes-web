import test from 'node:test';
import assert from 'node:assert/strict';
import {auditPromotion} from '../scripts/release/production-promotion-audit.mjs';
const map=obj=>new Map(Object.entries(obj));
test('SH88-type regression: stale root and new missing modules fail the preflight',()=>{
  const before=map({'example-app.js':'old-root','test/example-app.js':'old-stage','owner-command-center-20261108.js':'old','test/owner-command-center-20261108.js':'old'});
  const after=map({'example-app.js':'old-root','test/example-app.js':'new-stage','owner-command-center-20261108.js':'old','test/owner-command-center-20261108.js':'fixed','test/procurement-rfq-view.mjs':'new','test/purchasing-execution-view.mjs':'new','test/tests/helper.mjs':'test-only'});
  const r=auditPromotion(before,after);
  assert.equal(r.status,'FAIL');
  assert.equal(r.failures.filter(f=>f.reason==='STALE_PRODUCTION_RUNTIME').length,2);
  assert.equal(r.failures.filter(f=>f.reason==='MISSING_PRODUCTION_RUNTIME').length,2);
  assert.equal(r.changed,4);
});
test('identical promotion passes; unverified divergent runtime blocks promotion',()=>{
  const r=auditPromotion(map({'example-app.js':'prod-v1','test/example-app.js':'stage-v1','global-view/map.mjs':'v1','test/global-view/map.mjs':'v1'}),map({'example-app.js':'prod-v2','test/example-app.js':'stage-v2','global-view/map.mjs':'v2','test/global-view/map.mjs':'v2'}));
  assert.equal(r.status,'BLOCKED_DIVERGENT_RUNTIME');
  assert.deepEqual(r.review.map(x=>x.root),['example-app.js']);
  assert.deepEqual(r.promoted.map(x=>x.root),['global-view/map.mjs']);
});
test('feedback packaging cannot conceal a stale production source or missing module',()=>{
  const r=auditPromotion(map({'portal-feedback-center-20261107.js':'old','test/portal-feedback-center-20261107.js':'old'}),map({'portal-feedback-center-20261107.js':'old','test/portal-feedback-center-20261107.js':'new','test/new.js':'new'}));
  assert.deepEqual(r.failures.map(x=>x.root),['new.js','portal-feedback-center-20261107.js']);
});
test('deleted staging runtime must not silently remain in the root',()=>{
  const r=auditPromotion(map({'global-view/map.mjs':'old','test/global-view/map.mjs':'old'}),map({'global-view/map.mjs':'old'}));
  assert.equal(r.failures[0].reason,'REMOVED_STAGING_RUNTIME_STILL_IN_PRODUCTION');
});
test('inherited divergent runtime cannot pass a later unrelated release',()=>{
  const same=map({'example-app.js':'old-root','test/example-app.js':'old-stage'});
  const r=auditPromotion(same,same);
  assert.equal(r.status,'BLOCKED_DIVERGENT_RUNTIME');
  assert.deepEqual(r.review.map(x=>[x.root,x.reason]),[['example-app.js','INHERITED_DIVERGENT_RUNTIME_REQUIRES_FUNCTIONAL_REVIEW']]);
});
test('identical unchanged assets do not create spurious blockers; feedback must also match',()=>{
  const same=map({'example-app.js':'same','test/example-app.js':'same','portal-feedback-center-20261107.js':'same','test/portal-feedback-center-20261107.js':'same'});
  assert.equal(auditPromotion(same,same).changed,0);
});

test('business process JSON, SVG, maps and other public data assets cannot silently remain stale',()=>{
  const before=map({'test/business-process-model.json':'old','business-process-model.json':'old','test/processes/cabinet-owner.svg':'old','processes/cabinet-owner.svg':'old','test/global-view/countries.json':'old','global-view/countries.json':'old'});
  const after=new Map(before);
  for(const path of ['test/business-process-model.json','test/processes/cabinet-owner.svg','test/global-view/countries.json','test/process-history/20261202/processes/P11.svg','test/global-view/route.wasm','test/global-view/pin.png'])after.set(path,'new');
  const r=auditPromotion(before,after);
  assert.equal(r.status,'FAIL');
  assert.equal(r.failures.filter(f=>f.reason==='STALE_PRODUCTION_RUNTIME').length,3);
  assert.equal(r.failures.filter(f=>f.reason==='MISSING_PRODUCTION_RUNTIME').length,3);
  assert.equal(r.changed,6);
});
test('only explicit root environment metadata and non-public directories are excluded',()=>{
  const after=map({'test/build-info.json':'new','test/site-status.json':'new','test/release-status.json':'new','test/staging-manifest.json':'new','test/release-lock.json':'new','test/tests/helper.json':'new','test/processes/manifest.json':'new'});
  const r=auditPromotion(new Map(),after);
  assert.deepEqual(r.failures.map(f=>f.root),['processes/manifest.json']);
});
test('shared non-code assets can be promoted or removed with the same checks as JavaScript',()=>{
  const before=map({'test/processes/P08.svg':'old','processes/P08.svg':'old','test/business-process-model.json':'old','business-process-model.json':'old'});
  const after=map({'test/business-process-model.json':'new','business-process-model.json':'new'});
  const r=auditPromotion(before,after);
  assert.equal(r.status,'PASS_STALE_OR_MISSING_GUARD_ONLY');
  assert.equal(r.promoted.length,2);
});


test('changing both copies to unrelated bytes is not a successful promotion',()=>{
  const r=auditPromotion(map({'test/module.js':'old','module.js':'old'}),map({'test/module.js':'new-feature','module.js':'unrelated-change'}));
  assert.equal(r.status,'BLOCKED_DIVERGENT_RUNTIME');
  assert.equal(r.failures.length,0);
  assert.equal(r.review[0].reason,'DIVERGENT_ENVIRONMENT_RUNTIME_REQUIRES_FUNCTIONAL_REVIEW');
});
test('an identical shared runtime change remains eligible for the narrow guard',()=>{
  const r=auditPromotion(map({'test/module.js':'old','module.js':'old'}),map({'test/module.js':'new','module.js':'new'}));
  assert.equal(r.status,'PASS_STALE_OR_MISSING_GUARD_ONLY');
  assert.equal(r.review.length,0);
});


test('root-only changes or deletion cannot silently break an identical shared runtime pair',()=>{
 const before=map({'test/module.js':'same','module.js':'same','test/global-view/pin.svg':'old','global-view/pin.svg':'old'});
 const after=new Map(before);after.set('module.js','new');after.delete('global-view/pin.svg');
 const r=auditPromotion(before,after);assert.equal(r.status,'FAIL');
 assert.deepEqual(r.failures.map(x=>[x.root,x.reason]),[['global-view/pin.svg','MISSING_PRODUCTION_RUNTIME']]);
 assert.deepEqual(r.review.map(x=>[x.root,x.reason]),[['module.js','ROOT_ONLY_CHANGE_BREAKS_SHARED_RUNTIME_PARITY']]);
});
test('previously divergent pairs cannot silently change only the root; feedback is no exception',()=>{
 const before=map({'test/example-app.js':'stage','example-app.js':'prod','test/portal-feedback-center-20261107.js':'same','portal-feedback-center-20261107.js':'same'});
 const after=new Map(before);after.set('example-app.js','new-prod');after.set('portal-feedback-center-20261107.js','new-root');
 const r=auditPromotion(before,after);
 assert.equal(r.status,'BLOCKED_DIVERGENT_RUNTIME');
 assert.deepEqual(r.review.map(x=>x.root),['example-app.js','portal-feedback-center-20261107.js']);
});
test('inherited missing root cannot pass a later unrelated release',()=>{
 const same=map({'test/new-feature.mjs':'new','test/example-app.js':'stage','example-app.js':'prod'});
 const r=auditPromotion(same,same);
 assert.equal(r.status,'FAIL');
 assert.deepEqual(r.failures.map(x=>[x.root,x.reason]),[['new-feature.mjs','MISSING_PRODUCTION_RUNTIME']]);
});
test('deleting previously divergent root or the required feedback target is blocked',()=>{
 const before=map({'test/example-app.js':'stage','example-app.js':'prod','test/portal-feedback-center-20261107.js':'stage','portal-feedback-center-20261107.js':'prod'});
 const after=new Map(before);after.delete('example-app.js');after.delete('portal-feedback-center-20261107.js');
 const r=auditPromotion(before,after);
 assert.equal(r.status,'FAIL');
 assert.equal(r.failures.length,2);
});
test('root-only repair to identical bytes is accepted, not misclassified as divergence',()=>{
 const before=map({'test/module.js':'stage','module.js':'prod','test/new.js':'new'});
 const after=new Map(before);after.set('module.js','stage');after.set('new.js','new');
 const r=auditPromotion(before,after);
 assert.equal(r.status,'PASS_STALE_OR_MISSING_GUARD_ONLY');
 assert.equal(r.promoted.length,2);
});


// Candidate source check only: does not constitute protected browser acceptance.
import {readFileSync as readCandidateSource} from 'node:fs';
test('prepared production app preserves the approved environment wiring and score explanation',()=>{
 const read=name=>readCandidateSource(new URL('../'+name,import.meta.url),'utf8');
 const root=read('app.js'),stage=read('test/app.js'),info=JSON.parse(read('build-info.json'));
 assert.ok(read('index.html').includes('./app.js?v='+info.build));
 assert.ok(root.includes('https://'+info.projectRef+'.supabase.co/functions/v1/freight-api'));
 assert.ok(!root.includes('ibclzdkxiozbzmniiygv')&&!root.includes('freight-staging-'));
 for(const name of ['procurement-rfq-view.mjs','purchasing-execution-view.mjs'])assert.equal(read(name),read('test/'+name));
 // The production maintenance poll must follow the installed immutable API router.
 const stageBackup=read('test/backup-maintenance-client.js');
 const expectedBackup=stageBackup.replace('candidate only. No draft payloads stored, no automatic replay.','production candidate. Poll through the current app API router, which binds the immutable release endpoint. No automatic replay.').replace('const r=await original(', 'const r=await w.fetch(');
 assert.notEqual(expectedBackup,stageBackup);
 assert.equal(read('backup-maintenance-client.js'),expectedBackup);
 const rootHtml=read('index.html');
 assert.ok(rootHtml.includes('backup-maintenance-client.js?v='));
 assert.ok(rootHtml.indexOf('staging-transport-20261111.js')<rootHtml.indexOf('backup-maintenance-client.js'));
 assert.ok(rootHtml.indexOf('backup-maintenance-client.js')<rootHtml.indexOf('app.js?v='));
 for(const name of ['procurement-rfq-view.mjs','purchasing-execution-view.mjs'])assert.ok(root.includes('./'+name+'?v='));
 assert.ok(root.includes('c.statusExplanation&&r("p",{className:"offer-scoring-note",children:c.statusExplanation})'));
 const normalize=s=>s.replace(/import \{stagingRegionalUrl\} from "[^"]+";/,'REGION_IMPORT').replace(/var ey="https:\/\/[^"]+",Un="[^"]+",ad="[^"]+";window\.freightPreviewKey=ad;var id="[^"]+"/,'ENVIRONMENT_WIRING').replace(/currentVersion:"[a-f0-9]{20}"/,'BUILD_MARKER').replace(/environment:"(?:staging|production)"/g,'ENVIRONMENT_MARKER');
 assert.ok(stage.includes('c.statusExplanation&&r("p",{className:"offer-scoring-note",children:c.statusExplanation})'));
 assert.equal(normalize(root),normalize(stage));
 const exact=map({'test/app.js':'100644:'+hashEnvironmentBlob('sha1').update('blob '+Buffer.byteLength(stage)+'\0').update(stage).digest('hex'),'app.js':'100644:'+hashEnvironmentBlob('sha1').update('blob '+Buffer.byteLength(root)+'\0').update(root).digest('hex')});
 assert.equal(auditPromotion(exact,exact).environmentReviewed.length,1);
 const changed=new Map(exact);changed.set('test/app.js','100644:'+'f'.repeat(40));assert.notEqual(auditPromotion(exact,changed).status,'PASS_STALE_OR_MISSING_GUARD_ONLY');
});

test('shared Task2 translations and Minsk deadline formatting are identical in both candidates',()=>{
 const read=name=>readCandidateSource(new URL('../'+name,import.meta.url),'utf8');
 assert.equal(read('task2-i18n.js'),read('test/task2-i18n.js'));
 assert.match(read('task2-i18n.js'),/Europe\/Minsk/);
 assert.match(read('task2-i18n.js'),/time\[data-t2-deadline\]/);
 const key=page=>page.match(/task2-i18n\.js\?v=([a-f0-9]+)/)?.[1];
 assert.ok(key(read('index.html')));
 assert.equal(key(read('index.html')),key(read('test/index.html')));
});


test('production candidate shares reviewed help, chat labels and weekly tracking UI without TEST registration prefix',()=>{
 const read=name=>readCandidateSource(new URL('../'+name,import.meta.url),'utf8');
 for(const name of ['current-workspace-help-20261108.js','lw-ved-shared-chat-20261109.js'])assert.equal(read(name),read('test/'+name));
 const staged=read('test/task2-panel-sidebar-only-20261107.js');
 assert.ok(staged.includes("const stagingReg=n=>n?(String(n).startsWith(\"TEST-\")?String(n):\"TEST-\"+String(n)):\"\";"));
 assert.equal(read('task2-panel-sidebar-only-20261107.js'),staged.replace("const stagingReg=n=>n?(String(n).startsWith(\"TEST-\")?String(n):\"TEST-\"+String(n)):\"\";","const stagingReg=n=>n?String(n):\"\";"));
 assert.match(read('task2-panel-sidebar-only-20261107.js'),/data-t2-weekly-summary/);
 assert.match(read('task2-panel-sidebar-only-20261107.js'),/supplier_order_number/);
});


test('reviewed staging-only diagnostics are identity-pinned and must never leak to Production',()=>{
 const path='test/qa-status.html',root='qa-status.html',identity='100644:4f502fc18350d93d76590bc604fbd06877f161ba';
 const staged=map({[path]:identity});
 const ok=auditPromotion(staged,staged);assert.equal(ok.failures.length,0);assert.equal(ok.isolated.length,1);
 const changed=auditPromotion(staged,map({[path]:'100644:'+'f'.repeat(40)}));assert.equal(changed.status,'BLOCKED_DIVERGENT_RUNTIME');assert.equal(changed.review[0].reason,'ISOLATED_STAGING_ASSET_CHANGED_REVIEW_REQUIRED');
 const leaked=auditPromotion(staged,map({[path]:identity,[root]:identity}));assert.equal(leaked.status,'FAIL');assert.equal(leaked.failures[0].reason,'ISOLATED_STAGING_ASSET_IN_PRODUCTION');
 const rootOnly=auditPromotion(new Map(),map({[root]:identity}));assert.equal(rootOnly.status,'FAIL');
 const unknown=auditPromotion(new Map(),map({'test/qa-other.js':'unknown'}));assert.equal(unknown.status,'FAIL');
});


test('canonical source aliases match the served modules independently in each environment',()=>{
 const read=name=>readCandidateSource(new URL('../'+name,import.meta.url),'utf8');
 const aliases=[["late-bid-staging.js","late-bid-staging-3ff2c9ab03f5.js"],["task2-guidance.js","task2-guidance-42dc6ccc8a20.js"],["task2-panel.js","task2-panel-sidebar-only-20261107.js"],["transport-application-editor.mjs","transport-application-editor-988bd096ea69.mjs"],["transport-application-model.mjs","transport-application-model-caba71ebd9c1.mjs"]];
 for(const prefix of ['', 'test/'])for(const [canonical,served] of aliases)assert.equal(read(prefix+canonical),read(prefix+served),prefix+canonical);
 assert.equal(read('smart-import-v1.mjs'),read('test/smart-import-v1.mjs'));
});


import {createHash as hashEnvironmentBlob} from 'node:crypto';
test('exact source-reviewed environment transformations retain isolation and reject changed bytes',()=>{
 const read=name=>readCandidateSource(new URL('../'+name,import.meta.url),'utf8');
 const id=s=>{const b=Buffer.from(s);return '100644:'+hashEnvironmentBlob('sha1').update('blob '+b.length+'\0').update(b).digest('hex')};
 const cases=[
 ['carrier-cta-hotfix.js',s=>s.replace('  if (!location.pathname.includes("/test/")) return;\n','  \n')],
 ...['late-bid-staging-3ff2c9ab03f5.js','late-bid-staging.js'].map(n=>[n,s=>s.replace('if(!location.pathname.includes("/test/"))return;\n','\n')]),
 ['lw-public-cooperation-20261108.js',s=>s.replaceAll('freight-staging-cooperation-operation','freight-production-cooperation-operation')],
 ['owner-command-center-20261108.js',s=>s.replace('Записи из действующей тестовой базы','Записи из действующей рабочей базы').replace('Открыть переключатель кабинетов в тестовой среде','Открыть переключатель кабинетов').replace('● Тестовая среда','● Рабочая среда').replace('Все действия выполняются в тестовой среде','Все действия выполняются в рабочей среде')],
 ...['task2-panel-sidebar-only-20261107.js','task2-panel.js'].map(n=>[n,s=>s.replace('const stagingReg=n=>n?(String(n).startsWith("TEST-")?String(n):"TEST-"+String(n)):"";','const stagingReg=n=>n?String(n):"";')]),
 ['backup-maintenance-client.js',s=>s.replace('candidate only. No draft payloads stored, no automatic replay.','production candidate. Poll through the current app API router, which binds the immutable release endpoint. No automatic replay.').replace('const r=await original(','const r=await w.fetch(')]
 ];
 for(const [name,transform] of cases){
  const stage=read('test/'+name),root=read(name),expected=transform(stage);
  assert.notEqual(expected,stage,name);
  assert.equal(root,expected,name);
  const exact=map({['test/'+name]:id(stage),[name]:id(root)});
  const ok=auditPromotion(exact,exact);
  assert.equal(ok.status,'PASS_STALE_OR_MISSING_GUARD_ONLY',name);
  assert.equal(ok.environmentReviewed.length,1,name);
  const unexpected=new Map(exact);unexpected.set(name,id(root+'\n// unexpected'));
  assert.equal(auditPromotion(exact,unexpected).status,'BLOCKED_DIVERGENT_RUNTIME',name);
  assert.equal(auditPromotion(unexpected,unexpected).status,'BLOCKED_DIVERGENT_RUNTIME',name);
  const copied=new Map(exact);copied.set(name,id(stage));
  assert.equal(auditPromotion(exact,copied).status,'BLOCKED_DIVERGENT_RUNTIME',name);
  const missing=new Map(exact);missing.delete(name);
  assert.equal(auditPromotion(exact,missing).status,'FAIL',name);
  assert.equal(auditPromotion(exact,new Map()).status,'FAIL',name);
 }
});


import {execFileSync as listHistoricalReferences} from 'node:child_process';
import {fileURLToPath as historicalRepoPath} from 'node:url';
test('superseded Task2 and transport versions stay isolated and unreferenced by current public code',()=>{
 const names=["task2-panel-260ba5a1c29f.js","task2-panel-processes-20261107-3ccb1c05.js","task2-panel-visible-20261107.js","transport-application-editor-8c01c7cdb211.mjs","transport-application-editor-8e72562b2e35.mjs","transport-application-model-751a0dca991a.mjs","transport-application-model-8a5e20e5b23e.mjs"];
 const read=name=>readCandidateSource(new URL('../'+name,import.meta.url),'utf8');
 const repository=historicalRepoPath(new URL('../',import.meta.url));
 const files=listHistoricalReferences('git',['ls-files','-z'],{cwd:repository,encoding:'utf8',maxBuffer:8*1024*1024}).split('\0').filter(Boolean);
 const paths=new Set(files);
 const historical=new Set(names.map(n=>'test/'+n));
 const publicCode=p=>{
  const relative=p.startsWith('test/')?p.slice(5):p;
  const parts=relative.split('/');
  return /\.(?:js|mjs|html|css)$/i.test(relative)&&parts.every(s=>s&&!s.startsWith('.'))&&
   !/(?:^|\/)(?:node_modules|reports|scripts|tests|docs|config|release|verified)(?:\/|$)/i.test(relative)&&
   (parts.length===1||['global-view','processes','process-history'].includes(parts[0]));
 };
 for(const name of names){
  assert.ok(paths.has('test/'+name),'missing historical source '+name);
  assert.ok(!paths.has(name),'historical version exposed in Production '+name);
  const bytes=Buffer.from(read('test/'+name));
  const identity='100644:'+hashEnvironmentBlob('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
  const staged=map({['test/'+name]:identity});
  const result=auditPromotion(staged,staged);
  assert.equal(result.status,'PASS_STALE_OR_MISSING_GUARD_ONLY',name);
  assert.equal(result.isolated.length,1,name);
  assert.equal(auditPromotion(staged,map({['test/'+name]:identity,[name]:identity})).status,'FAIL',name);
 }
 for(const path of files.filter(p=>publicCode(p)&&!historical.has(p))){
  const content=read(path);
  for(const name of names)assert.ok(!content.includes(name),path+' references historical '+name);
 }
 for(const prefix of ['', 'test/']){
  assert.ok(read(prefix+'index.html').includes('task2-panel-sidebar-only-20261107.js'));
  assert.ok(read(prefix+'app.js').includes('transport-application-editor-988bd096ea69.mjs'));
  assert.ok(read(prefix+'transport-application-editor-988bd096ea69.mjs').includes('transport-application-model-caba71ebd9c1.mjs'));
 }
});

test('supplier card rejects delayed responses and stale mutation refreshes in both runtimes',async()=>{
 for(const path of ['app.js','test/app.js']){
  const source=readCandidateSource(new URL('../'+path,import.meta.url),'utf8');
  const scope=source.slice(source.indexOf('function od({role:i,mode:c="supplier"})'));
  const start=scope.indexOf('async function G(f,refresh=false)'),end=scope.indexOf('Ne.useEffect',start);
  assert.ok(start>=0&&end>start,path);
  const state={id:'',card:null,date:'',error:'',recognition:null},supplierSelection={current:{id:'',seq:0}},pending=[];
  const fetcher=url=>new Promise(resolve=>pending.push({url,resolve}));
  const G=new Function('supplierSelection','W','y','R','g','A','fetch',scope.slice(start,end)+';return G;')(supplierSelection,v=>state.recognition=v,v=>state.card=v,v=>state.date=v,v=>state.id=v,v=>state.error=v,fetcher);
  const response=(id,date)=>({ok:true,json:async()=>({order:{id,ready_date:date}})});
  const a=G('a'),b=G('b');
  assert.equal(state.card,null);assert.equal(state.id,'b');
  pending[1].resolve(response('b','2026-12-04'));await b;
  pending[0].resolve(response('a','2026-12-03'));await a;
  assert.equal(state.card.order.id,'b');assert.equal(state.date,'2026-12-04');
  await G('a',true);assert.equal(pending.length,2);assert.equal(state.id,'b');
  const c=G('c');assert.equal(state.card,null);assert.equal(state.date,'');
  pending[2].resolve(response('wrong','2026-12-05'));await c;assert.equal(state.card,null);assert.equal(state.error,'SUPPLIER_ORDER_ID_MISMATCH');
  const d=G('d');supplierSelection.current.seq++;supplierSelection.current.id='';pending[3].resolve(response('d','2026-12-06'));await d;assert.equal(state.card,null);
 }
});


test('removing a pinned historical staging asset requires explicit review',()=>{
 const p='test/qa-status.html',identity='100644:4f502fc18350d93d76590bc604fbd06877f161ba';
 const r=auditPromotion(map({[p]:identity}),new Map());
 assert.equal(r.status,'BLOCKED_DIVERGENT_RUNTIME');
 assert.equal(r.review[0].reason,'ISOLATED_STAGING_ASSET_REMOVED_REVIEW_REQUIRED');
});
test('reviewed environment runtime cannot survive solely in production, including inherited orphan',()=>{
 const p='test/carrier-cta-hotfix.js',root='carrier-cta-hotfix.js';
 const production=map({[root]:'100644:2c33a7068e0393199592ee76d321dc6366d081b3'});
 const full=map({[p]:'100644:947c1769b3606b4e2c81117329f8e4821b4e18b7',[root]:production.get(root)});
 for(const before of [full,production,new Map()]){
  const r=auditPromotion(before,production);
  assert.equal(r.status,'FAIL');
  assert.equal(r.failures[0].reason,'REVIEWED_ENVIRONMENT_STAGING_RUNTIME_MISSING');
 }
});


test('environment API routing remains isolated, preserves writes and rejects unreviewed asset changes',async()=>{
 const read=name=>readCandidateSource(new URL('../'+name,import.meta.url),'utf8');
 const id=s=>{const bytes=Buffer.from(s);return '100644:'+hashEnvironmentBlob('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex')};
 for(const name of ['staging-api-region.mjs','staging-transport-20261111.js']){
  const stage=read('test/'+name),root=read(name),p='test/'+name;
  assert.notEqual(stage,root);
  const exact=map({[p]:id(stage),[name]:id(root)});
  assert.equal(auditPromotion(exact,exact).environmentReviewed.length,1,name);
  for(const changedPath of [p,name]){
   const mutated=new Map(exact);mutated.set(changedPath,id(read(changedPath)+'\n// unreviewed'));
   assert.equal(auditPromotion(exact,mutated).status,changedPath===p?'FAIL':'BLOCKED_DIVERGENT_RUNTIME');
  }
  const copied=new Map(exact);copied.set(name,id(stage));
  assert.equal(auditPromotion(exact,copied).status,'BLOCKED_DIVERGENT_RUNTIME');
 }
 const prod='https://ooclsrndeygojtofuyte.supabase.co',stage='https://ibclzdkxiozbzmniiygv.supabase.co',legacy='/functions/v1/freight-api',isolated=legacy+'-qa-rc20261110',immutable=legacy+'-release-'+'a'.repeat(32);
 const prodRegion=(await import('../staging-api-region.mjs')).stagingRegionalUrl;
 const stageRegion=(await import('../test/staging-api-region.mjs')).stagingRegionalUrl;
 assert.equal(new URL(prodRegion(prod+immutable+'/api/requests')).searchParams.get('forceFunctionRegion'),'eu-central-1');
 assert.equal(new URL(stageRegion(stage+legacy+'/api/requests')).searchParams.get('forceFunctionRegion'),'eu-central-1');
 assert.throws(()=>prodRegion(stage+legacy+'/api/requests'));
 assert.throws(()=>stageRegion(prod+legacy+'/api/requests'));
 const mount=(prefix,path)=>{
  const calls=[],location=new URL('https://example.test'+path),window={fetch:async(input,init)=>{calls.push({input,init});return {ok:true}}};
  new Function('window','location','Request','URL',read(prefix+'staging-transport-20261111.js'))(window,location,Request,URL);
  return {window,calls};
 };
 const qa=mount('test/','/freight-quotes-web/test/');
 const live=mount('','/freight-quotes-web/');
 const body=JSON.stringify({order:'synthetic-fixture'});
 const init={method:'POST',headers:{'Content-Type':'application/json'},body};
 await qa.window.fetch('/api/requests',init);
 assert.equal(qa.calls.length,1);
 assert.equal(new URL(qa.calls[0].input).origin,stage);
 assert.equal(new URL(qa.calls[0].input).pathname,isolated+'/api/requests');
 assert.equal(qa.calls[0].init,init);
 await assert.rejects(qa.window.fetch(prod+immutable+'/api/requests',init),/PRODUCTION_API_BLOCKED/);
 await assert.rejects(qa.window.fetch(stage+'/functions/v1/other/api/requests',init),/SHARED_STAGING_DATA_BLOCKED/);
 assert.equal(qa.calls.length,1,'denied requests must never reach network');
 const request=new Request(prod+immutable+'/api/requests?x=1',init);
 await live.window.fetch(request);
 assert.equal(live.calls.length,1);
 const forwarded=live.calls[0].input;
 assert.equal(new URL(forwarded.url).pathname,immutable+'/api/requests');
 assert.equal(new URL(forwarded.url).searchParams.get('x'),'1');
 assert.equal(new URL(forwarded.url).searchParams.get('forceFunctionRegion'),'eu-central-1');
 assert.equal(forwarded.method,'POST');
 assert.equal(await forwarded.text(),body);
});


test('feedback center source and recognition runtime are identical in both candidates',()=>{
 const read=name=>readCandidateSource(new URL('../'+name,import.meta.url));
 const feedback='portal-feedback-center-20261107.js';
 const runtime='recognition-runtime-v1.mjs';
 const id=bytes=>hashEnvironmentBlob('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
 assert.deepEqual(read(feedback),read('test/'+feedback));
 assert.ok(read('index.html').toString('utf8').includes(feedback+'?v='+id(read(feedback)).slice(0,12)));
 assert.deepEqual(read(runtime),read('test/'+runtime));
 for(const prefix of ['', 'test/']){
  const manifest=JSON.parse(read(prefix+'recognition-manifest.json'));
  const entry=manifest.files.find(x=>x.name===runtime),bytes=read(prefix+runtime);
  assert.equal(bytes.length,entry.bytes);
  assert.equal(hashEnvironmentBlob('sha256').update(bytes).digest('hex'),entry.sha256);
 }
});
test('historical QA receipts retain exact versions and never become current acceptance',()=>{
 const read=name=>readCandidateSource(new URL('../'+name,import.meta.url));
 const id=bytes=>'100644:'+hashEnvironmentBlob('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
 for(const name of ['qa-observer.json','qa-release-readiness.json','qa-robot-latest.json']){
  const stage=read('test/'+name),root=read(name),p='test/'+name;
  const exact=map({[p]:id(stage),[name]:id(root)});
  assert.equal(auditPromotion(exact,exact).environmentReviewed.length,1);
  const copied=new Map(exact);copied.set(name,id(stage));
  assert.equal(auditPromotion(exact,copied).status,'BLOCKED_DIVERGENT_RUNTIME');
 }
 for(const prefix of ['', 'test/']){
  const obs=JSON.parse(read(prefix+'qa-observer.json')),manifest=JSON.parse(read(prefix+'staging-manifest.json'));
  const ready=JSON.parse(read(prefix+'qa-release-readiness.json')),robot=JSON.parse(read(prefix+'qa-robot-latest.json'));
  assert.equal(obs.primaryBusinessVersion,manifest.primaryBusinessVersion);
  assert.equal(obs.versionPair.ref,'staging-manifest.json');
  assert.equal(obs.environment,'staging');
  assert.equal(ready.frontendCandidateSha,robot.commit);
  assert.equal(ready.workflowUrl,robot.workflowUrl);
  assert.equal(ready.canDeployProduction,false);
  assert.equal(ready.authenticatedE2ePassed,0);
  assert.equal(robot.fullAuthorizedE2e,false);
  assert.equal(robot.checks.PASS_E2E,0);
 }
});

test('audit checks Production-only inherited files in the reverse direction',()=>{
 const only=map({'new.js':'old'});
 assert.equal(auditPromotion(only,only).failures[0].reason,'MISSING_STAGING_RUNTIME');
 const mirrored=map({'new.js':'old','test/new.js':'old'});
 assert.equal(auditPromotion(only,mirrored).status,'PASS_STALE_OR_MISSING_GUARD_ONLY');
});
test('both candidate entrypoints load the same scripts in order and preserve CSS cascade',()=>{
 const read=p=>readCandidateSource(new URL('../'+p,import.meta.url),'utf8');
 const stage=read('test/index.html'),root=read('index.html');
 const scripts=s=>[...s.matchAll(/<script[^>]*src="\.\/([^"?]+)/g)].map(x=>x[1]);
 assert.deepEqual(scripts(root),scripts(stage));
 assert.ok(scripts(stage).includes('owner-answer-filters-20261124.js'));
 assert.equal(read('owner-answer-filters-20261124.js'),read('test/owner-answer-filters-20261124.js'));
 assert.equal(read('feedback-recovery.js'),read('test/feedback-recovery.js'));
 assert.ok(!scripts(stage).includes('feedback-recovery.js'));
 const css=[...stage.matchAll(/<link[^>]*href="\.\/([^"?]+\.css)|<style id="qa011-owner-winner-actions">/g)].map(x=>x[1]||'qa011-owner-winner-actions.css');
 const expanded=[...read('scripts/build-css-bundle.mjs').matchAll(/^\s*"([^"]+\.css)"[,]?$/gm)].map(x=>x[1]);
 assert.deepEqual(css,[...expanded,'owner-register-task-actions-20261121.css']);
 assert.equal(stage.match(/<style id="qa011-owner-winner-actions">([\s\S]*?)<\/style>/)[1].trim(),read('qa011-owner-winner-actions.css').trim());
 assert.match(stage,/ibclzdkxiozbzmniiygv\.supabase\.co/);
 assert.doesNotMatch(stage,/ooclsrndeygojtofuyte\.supabase\.co/);
 assert.match(root,/ooclsrndeygojtofuyte\.supabase\.co/);
 assert.doesNotMatch(root,/ibclzdkxiozbzmniiygv\.supabase\.co/);
 for(const name of ['index.html','portal-release-status-20261117.js']){
  const id=s=>'100644:'+hashEnvironmentBlob('sha1').update('blob '+Buffer.byteLength(s)+'\0').update(s).digest('hex');
  const exact=map({[name]:id(read(name)),['test/'+name]:id(read('test/'+name))});
  assert.equal(auditPromotion(exact,exact).environmentReviewed.length,1);
 }
});
test('Owner notices cannot repaint a staff cabinet after a delayed response',async()=>{
 const read=p=>readCandidateSource(new URL('../'+p,import.meta.url),'utf8');
 const section=s=>s.slice(s.indexOf('// Development notices are separate from release-state warnings'),s.indexOf('let tick=false;new MutationObserver'));
 const source=section(read('portal-release-status-20261117.js'));
 assert.equal(source,section(read('test/portal-release-status-20261117.js')));
 assert.equal(read('portal-release-status-20261117.css'),read('test/portal-release-status-20261117.css'));
 let active=true;const pending=[];
 const node={hidden:true,innerHTML:'',setAttribute(){},addEventListener(){},replaceChildren(){this.innerHTML='';}};
 const api=new Function('document','owner','language','html','fetch',source+'\nreturn {reconcileNotices,noticeRoot};')({createElement:()=>node},()=>active,()=> 'ru',String,()=>new Promise(resolve=>pending.push(resolve)));
 api.reconcileNotices();assert.equal(pending.length,1);
 active=false;api.reconcileNotices();
 const response={ok:true,json:async()=>({ok:true,owner:true,items:[{title:'Synthetic private notice',expectedResult:'Test',stage:4,status:'in_progress'}]})};
 pending[0](response);await new Promise(setImmediate);assert.equal(node.hidden,true);assert.equal(node.innerHTML,'');
 active=true;api.reconcileNotices();pending[1](response);await new Promise(setImmediate);assert.equal(node.hidden,false);
 active=false;api.reconcileNotices();assert.equal(node.hidden,true);assert.equal(node.innerHTML,'');
});
