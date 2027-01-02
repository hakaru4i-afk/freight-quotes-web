import test from 'node:test';
import assert from 'node:assert/strict';
import {auditPromotion,tree} from '../scripts/release/production-promotion-audit.mjs';
const map=obj=>new Map(Object.entries(obj));
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {reviewPairedSourcePromotion} from '../scripts/release/production-paired-source-promotion.mjs';
import {reviewProtectedPairedApplication} from '../scripts/release/production-paired-application.mjs';

const promotedContrastMarkup = `

<style id="staging-input-contrast">
#root .cycle-login .auth-card input:not([type="hidden"]) {
  border-color:#8997ad!important;
}
#root .cabinet-app[data-cabinet-role="owner"] .cabinet-panel[data-section="team"]
  article.notice form.section input[type="password"],
#root .cabinet-app[data-cabinet-role="logistic"] #lw-ved-chat-page
  form.lw-ved-chat-composer textarea[name="body"]:not(:disabled) {
  border-color:#526e89!important;
}
body dialog.public-support :is(input,textarea):not([type="checkbox"]):not([type="radio"]):not(.support-trap) {
  color-scheme:light;
  color:#13283e!important;
  -webkit-text-fill-color:#13283e!important;
  caret-color:#13283e!important;
}
</style>`;

function contrastPromotionFixture(change) {
  const blobs = new Map();
  const file = (text) => {
    const bytes = Buffer.from(text);
    const id = createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
    blobs.set(id, bytes);
    return '100644:' + id;
  };
  const css = (prefix, color) => `/* ${prefix} environment */\n.scope {\n  display:block;\n  padding:0;\n  color:${color};\n  font-size:1rem;\n  line-height:1.5;\n}\n`;
  const makeTree = (candidate, before) => {
    const tree = new Map();
    for (const prefix of ['', 'test/']) {
      const path = prefix ? 'app.js' : 'bundle.css';
      const keyLength = prefix ? 12 : 16;
      const asset = file(`${candidate ? 'updated' : 'previous'} ${prefix} ${path}`);
      tree.set(prefix + path, asset);
      const cachedAsset = candidate && prefix && change === 'unchanged-cache-key' ? before.get(prefix + path) : asset;
      const key = candidate && prefix && change === 'stale-cache-key' ? 'f'.repeat(keyLength) : cachedAsset.slice(7, 7 + keyLength);
      const tag = prefix ? `<script src="./${path}?v=${key}"></script>` : `<link href="./${path}?v=${key}">`;
      const markup = prefix && change === 'markup' ? promotedContrastMarkup.replace('#526e89', '#aabbcc') : promotedContrastMarkup;
      const route = prefix && candidate && change === 'route' ? '/other' : `/${prefix}`;
      const index = `<!doctype html><html><head>${tag}${candidate ? markup : ''}\n\n<style id="qa011-owner-winner-actions"></style></head><body><a href="${route}">Route</a></body></html>`;
      tree.set(prefix + 'index.html', file(index));
      const color = candidate ? prefix && change === 'css' ? 'red' : 'navy' : 'black';
      for (const filename of ['style.css', 'owner-command-center-20261108.css']) {
        tree.set(prefix + filename, file(css(prefix, color)));
      }
    }
    return tree;
  };
  const before = makeTree(false);
  const after = makeTree(true, before);
  return {before, after, readBlob: id => blobs.get(id)};
}

test('paired contrast proof preserves inherited entrypoints and CSS while leaving other promotion findings open', () => {
  const {before, after, readBlob} = contrastPromotionFixture();
  const ordinary = auditPromotion(before, after, {readBlob});
  const ved = {path:'test/lw-ved-shared-chat-20261109.js', root:'lw-ved-shared-chat-20261109.js', reason:'DIVERGENT_ENVIRONMENT_RUNTIME_REQUIRES_FUNCTIONAL_REVIEW'};
  const report = reviewPairedSourcePromotion(before, after, readBlob, {...ordinary, review:[...ordinary.review, ved]});
  assert.deepEqual(report.promoted.filter(row => row.mode === 'verified-paired-contrast-source-delta').map(row => row.path).sort(), [
    'test/index.html', 'test/owner-command-center-20261108.css', 'test/style.css',
  ]);
  assert.ok(report.review.includes(ved));
  assert.deepEqual(report.failures, ordinary.failures);
});

test('paired contrast proof retains the finding on route, markup, stylesheet, or stale cache-key drift', () => {
  const cases = [
    ['route', 'test/index.html'], ['markup', 'test/index.html'], ['stale-cache-key', 'test/index.html'],
    ['unchanged-cache-key', 'test/index.html'], ['css', 'test/style.css'], ['css', 'test/owner-command-center-20261108.css'],
  ];
  for (const [change, path] of cases) {
    const {before, after, readBlob} = contrastPromotionFixture(change);
    const ordinary = auditPromotion(before, after, {readBlob});
    assert.ok(ordinary.review.some(row => row.path === path), change);
    const report = reviewPairedSourcePromotion(before, after, readBlob, ordinary);
    assert.ok(report.review.some(row => row.path === path), change);
  }
});

test('one drifted VED blob, a different source revision, or a corrupt blob read retains the finding', () => {
  const root = 'lw-ved-shared-chat-20261109.js';
  const stage = 'test/' + root;
  const baseline = new Map([
    [root, '100644:578827cdb6bc106921375fac8cb174e8fbfcdd2b'],
    [stage, '100644:81451ff9ec5e9cf8229041d946145461134d41c0'],
  ]);
  const candidate = new Map([
    [root, '100644:034dee864a6b0797c775fb5b9f626c959cea6354'],
    [stage, '100644:c556d5ce5efd020426a63ab215991ace8cc365f5'],
  ]);
  const sourceRevisions = {
    baselineFrontendSha: 'd72a1fc828068b02ffc4f900c50a2cc4fad2d862',
    candidateFrontendSha: '1f1e84b959ddef51684f522e80f081692888a70b',
  };
  const ordinary = auditPromotion(baseline, candidate);
  const reads = [];
  const readCorruptBlob = id => {
    reads.push(id);
    return Buffer.from('different source bytes');
  };
  const drifted = new Map(candidate).set(stage, '100644:' + 'a'.repeat(40));
  const wrongRevision = {...sourceRevisions, candidateFrontendSha: 'a'.repeat(40)};

  for (const [tree, revisions] of [[drifted, sourceRevisions], [candidate, wrongRevision]]) {
    const report = reviewPairedSourcePromotion(baseline, tree, readCorruptBlob, ordinary, revisions);
    assert.deepEqual(report.review, ordinary.review);
  }
  assert.deepEqual(reads, []);
  const corrupt = reviewPairedSourcePromotion(baseline, candidate, readCorruptBlob, ordinary, sourceRevisions);
  assert.deepEqual(corrupt.review, ordinary.review);
  assert.deepEqual(reads, [baseline.get(root).slice(7)]);
});
const blobs=new Map();
const blob=s=>{const b=Buffer.isBuffer(s)?s:Buffer.from(s);const h=createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');blobs.set(h,b);return '100644:'+h;};
const readBlob=h=>blobs.get(h);

test('reviewed login entrypoints require exact environment-specific cache keys and no other HTML edits',()=>{
 const script='lw-premium-landing-20261108.js',style='p001-entry.css',image='p001-workspace.jpg';
 const before=map({'app.js':blob('production'),'test/app.js':blob('currentVersion:"'+'a'.repeat(20)+'"')});
 const after=map({'app.js':before.get('app.js'),'test/app.js':blob('currentVersion:"'+'b'.repeat(20)+'"')});
 const hash=id=>createHash('sha256').update(readBlob(id.slice(7))).digest('hex');
 const frontend={root:{},stage:{}};
 for(const [name,value] of [[script,'landing'],[style,'css'],[image,'image']]){
  const id=blob(value);
  after.set(name,id).set('test/'+name,id);
  frontend.root[name]=frontend.stage[name]=hash(id);
 }
 before.set(script,blob('previous')).set('test/'+script,before.get(script));
 for(const prefix of ['', 'test/']){
  const projection=prefix?frontend.stage:frontend.root;
  const key=(source,name)=>source.get(prefix+name).slice(7,19);
  const page=(source,landing,css)=>'<head><link rel="stylesheet" href="./owner-register-task-actions-20261121.css?v=123456789abc">'+css+
   '</head><body><script type="module" src="./app.js?v='+key(source,'app.js')+'"></script>'+
   '<script src="./'+script+'?v='+landing+'" defer></script></body>';
  const cache=name=>prefix?key(after,name):projection[name].slice(0,16);
  before.set(prefix+'index.html',blob(page(before,key(before,script),'')));
  after.set(prefix+'index.html',blob(page(after,cache(script),'<link rel="stylesheet" href="./'+style+'?v='+cache(style)+'">')));
  projection['index.html']=hash(after.get(prefix+'index.html'));
 }
 assert.equal(auditPromotion(before,after,{readBlob}).status,'BLOCKED_DIVERGENT_RUNTIME');
 assert.equal(auditPromotion(before,after,{readBlob,frontend}).status,'PASS_STALE_OR_MISSING_GUARD_ONLY');
 for(const [path,from,to] of [
  ['index.html',frontend.root[script].slice(0,16),'0'.repeat(16)],
  ['test/index.html',after.get('test/'+style).slice(7,19),'0'.repeat(12)],
  ['test/index.html',after.get('test/app.js').slice(7,19),before.get('test/app.js').slice(7,19)],
  ['index.html','</head>','<script src="./other.js"></script></head>'],
  ['test/index.html',' defer',' async'],
 ]){
  const html=readBlob(after.get(path).slice(7)).toString('utf8');
  const changed=new Map(after).set(path,blob(html.replace(from,to)));
  const plan=structuredClone(frontend);
  // Even a refreshed digest cannot attest unrelated markup or stale references.
  plan[path.startsWith('test/')?'stage':'root']['index.html']=hash(changed.get(path));
  assert.equal(auditPromotion(before,changed,{readBlob,frontend:plan}).status,'BLOCKED_DIVERGENT_RUNTIME');
 }
 const drifted=structuredClone(frontend);
 drifted.stage['index.html']='0'.repeat(64);
 assert.equal(auditPromotion(before,after,{readBlob,frontend:drifted}).status,'BLOCKED_DIVERGENT_RUNTIME');
});

const sharedScript = 'owner-refresh.js';
const feedbackScript = 'portal-feedback-center-20261107.js';
const pairedDeclaration = {
 schemaVersion:1,
 replacements:[{before:'load("active")',after:'refresh("active")'},{before:'schedule("inbox")',after:'render("inbox")'}],
 caches:['app.js',sharedScript],
};
function pairedAppFixture(change) {
 const makeTree = candidate => {
  const source = new Map();
  for (const prefix of ['', 'test/']) {
   const environment = prefix ? 'qa' : 'production';
   const stageChange = candidate && prefix && change;
   const version = (candidate ? 'b' : 'a').repeat(20);
   let app = `const info={currentVersion:"${version}"}; load("active"); endpoint("${environment}"); schedule("inbox");`;
   if(candidate){
    for (const edit of pairedDeclaration.replacements) app = app.replace(edit.before, edit.after);
   }
   if(stageChange==='source') app += ' schedule("hidden");';
   if(stageChange==='duplicate-marker') app += ' const another={currentVersion:"c1234567890123456789"};';
   source.set(prefix+'app.js',blob(app));
   source.set(prefix+sharedScript,blob(candidate ? stageChange==='sidecar' ? 'different refresh' : 'refresh only' : 'old Owner script'));
  const rootCacheCandidate = candidate && change?.startsWith('root-cache') && !prefix;
  source.set(prefix+'extra.js',blob(rootCacheCandidate || stageChange==='root-cache-stage-source' ? 'changed extra' : 'old extra'));
   const assetKey = name => source.get(prefix+name).slice(7,19);
   const appKey = stageChange==='cache' ? 'f'.repeat(12) : assetKey('app.js');
  let extraKey = stageChange==='extra-asset' || stageChange==='root-cache-stage-html' ? 'b'.repeat(12) : assetKey('extra.js');
  let extraTag = `<script src="./extra.js?v=${extraKey}"></script>`;
  if(!prefix && change?.startsWith('root-cache-legacy')){
   if(!candidate) extraKey = 'SH-01.30.71%20v';
   const suffix = candidate && change==='root-cache-legacy-suffix' ? 'different' : 'unified';
   extraTag = `<script defer src="./extra.js?v=${extraKey}&rev=${suffix}"></script>`;
  }
   const appTag = `<script type="module" src="./app.js?v=${appKey}"></script>`;
  let feedbackTag = '';
  if(change?.startsWith('feedback-cache')){
   const feedbackChanged = candidate && (prefix || change==='feedback-cache-root-source');
   const previousFeedback = blob(`original feedback ${environment}`);
   source.set(prefix+feedbackScript,feedbackChanged ? blob(`updated feedback ${environment}`) : previousFeedback);
   const feedbackKey = stageChange==='feedback-cache-bad-key' ? previousFeedback.slice(7,19) : assetKey(feedbackScript);
   feedbackTag = `<script src="./${feedbackScript}?v=${feedbackKey}" defer></script>`;
  }
  let html = `<body data-env="${environment}">${appTag}<script src="./${sharedScript}?v=${assetKey(sharedScript)}" defer></script>${extraTag}${feedbackTag}</body>`;
   if(stageChange==='markup') html = html.replace('data-env','data-site');
   if(stageChange==='comment-cache') html = html.replace(appTag,`<!-- ${appTag} -->`);
   if(stageChange==='template-cache') html = html.replace(appTag,`<template>${appTag}</template>`);
   if(stageChange==='raw-cache') html = html.replace(appTag,
    `<script>const markup='${appTag.split('</script>')[0]}';</script 	 data-example="quoted > literal">`);
   if(change==='after-raw-end') html = html.replace(appTag,
    `<script>let flag = true;</script 	 data-example="quoted > literal">${appTag}`);
   source.set(prefix+'index.html',blob(html));
  }
  return source;
 };
 const before = makeTree(false);
 const after = makeTree(true);
 return {before,after,report:auditPromotion(before,after,{readBlob})};
}

test('protected paired app proof reconstructs both apps and entrypoints, preserving unrelated findings',()=>{
 const {before,after,report} = pairedAppFixture();
 assert.deepEqual(report.review.map(row=>row.path),['test/app.js','test/index.html']);
 assert.equal(reviewProtectedPairedApplication(before,after,readBlob,report),report);
 const other = {path:'test/other.js',root:'other.js',reason:'DIVERGENT_ENVIRONMENT_RUNTIME_REQUIRES_FUNCTIONAL_REVIEW'};
 const unattributed = {path:'test/unattributed.js',reason:other.reason};
 const failure = {path:'test/app.js',root:'app.js',reason:'STALE_PRODUCTION_RUNTIME'};
 const result = reviewProtectedPairedApplication(before,after,readBlob,
  {...report,failures:[failure],review:[...report.review,other,unattributed]},pairedDeclaration);
 assert.deepEqual(result.review,[other,unattributed]);
 assert.deepEqual(result.failures,[failure]);
 assert.equal(result.status,'FAIL');
 assert.deepEqual(result.promoted.filter(row=>row.mode==='verified-paired-application-replacements').map(row=>row.path),
  ['test/app.js','test/index.html']);
});

test('protected paired app proof resumes after a browser-recognized raw-text end tag',()=>{
 const {before,after,report} = pairedAppFixture('after-raw-end');
 assert.equal(reviewProtectedPairedApplication(before,after,readBlob,report,pairedDeclaration).review.length,0);
});

test('protected paired app proof fails closed on unlisted bytes, unlisted cache, bad cache or unshared source',()=>{
 const cases = [
  ['source','UNDECLARED_SOURCE_DELTA'], ['extra-asset','UNDECLARED_HTML_DELTA'],
  ['cache','CACHE_BLOB_MISMATCH'], ['markup','UNDECLARED_HTML_DELTA'],
  ['sidecar','SIDECAR_NOT_IDENTICAL'], ['comment-cache','CACHE_REFERENCE_MISSING'],
  ['template-cache','CACHE_REFERENCE_MISSING'], ['raw-cache','CACHE_REFERENCE_MISSING'],
  ['duplicate-marker','INVALID_BUILD_MARKER'],
 ];
 for(const [change,code] of cases){
  const {before,after,report} = pairedAppFixture(change);
  assert.throws(()=>reviewProtectedPairedApplication(before,after,readBlob,report,pairedDeclaration),
   new RegExp('PAIRED_APP_'+code),change);
 }
 const {before,after,report} = pairedAppFixture();
 const originalSidecar = before.get(sharedScript).slice(7);
 assert.throws(()=>reviewProtectedPairedApplication(before,after,
  id=>id===originalSidecar?Buffer.from('forged bytes'):readBlob(id),report,pairedDeclaration),/PAIRED_APP_BLOB_MISMATCH/);
 assert.throws(()=>reviewProtectedPairedApplication(before,after,readBlob,report,
  {...pairedDeclaration,caches:['app.js','../owner-refresh.js']}),/PAIRED_APP_INVALID_CACHES/);
});

test('protected paired app proof rejects reordered, overlapping and repeated source hunks',()=>{
 const {before,after,report} = pairedAppFixture();
 const [first,second] = pairedDeclaration.replacements;
 const check = replacements => reviewProtectedPairedApplication(before,after,readBlob,report,{...pairedDeclaration,replacements});
 assert.throws(()=>check([second,first]),/PAIRED_APP_REPLACEMENT_ORDER_OR_OVERLAP/);
 assert.throws(()=>check([first,{before:'"active"); endpoint',after:'replacement'},second]),/PAIRED_APP_REPLACEMENT_ORDER_OR_OVERLAP/);
 assert.throws(()=>check([{before:'("',after:'replacement'}]),/PAIRED_APP_NON_UNIQUE_REPLACEMENT/);
});

test('protected paired app proof accepts a declared root-only cache, with the Staging asset unchanged',()=>{
 const rootDeclaration = {...pairedDeclaration,rootCaches:['extra.js']};
 const {before,after,report} = pairedAppFixture('root-cache');
 assert.deepEqual(reviewProtectedPairedApplication(before,after,readBlob,report,rootDeclaration).review,[]);
 assert.throws(()=>reviewProtectedPairedApplication(before,after,readBlob,report,pairedDeclaration),
  /PAIRED_APP_UNDECLARED_HTML_DELTA/);
 assert.throws(()=>reviewProtectedPairedApplication(before,after,readBlob,report,{...rootDeclaration,rootCaches:[sharedScript]}),
  /PAIRED_APP_INVALID_CACHES/);
 for(const [change,code] of [['root-cache-stage-source','ROOT_SIDECAR_SCOPE_MISMATCH'],['root-cache-stage-html','UNDECLARED_HTML_DELTA']]){
  const fixture = pairedAppFixture(change);
  assert.throws(()=>reviewProtectedPairedApplication(fixture.before,fixture.after,readBlob,fixture.report,rootDeclaration),
   new RegExp('PAIRED_APP_'+code),change);
 }
});

test('protected paired app proof requires the exact declared old root cache token and preserves its query suffix',()=>{
 const fixture = pairedAppFixture('root-cache-legacy');
 const rootDeclaration = {...pairedDeclaration,rootCaches:['extra.js'],legacyRootCacheTokens:{'extra.js':'SH-01.30.71%20v'}};
 const check = ({before,after,report},declaration) => reviewProtectedPairedApplication(before,after,readBlob,report,declaration);
 assert.deepEqual(check(fixture,rootDeclaration).review,[]);
 assert.throws(()=>check(fixture,{...rootDeclaration,legacyRootCacheTokens:{'extra.js':'SH-01.30.72%20v'}}),
  /PAIRED_APP_CACHE_BLOB_MISMATCH/);
 assert.throws(()=>check(fixture,{...rootDeclaration,legacyRootCacheTokens:{'extra.js':'SH-01.30.71%20v&rev=other'}}),
  /PAIRED_APP_INVALID_LEGACY_CACHE/);
 assert.throws(()=>check(fixture,{...rootDeclaration,legacyRootCacheTokens:{'app.js':'SH-01.30.71%20v'}}),
  /PAIRED_APP_INVALID_LEGACY_CACHE/);
 assert.throws(()=>check(pairedAppFixture('root-cache-legacy-suffix'),rootDeclaration),/PAIRED_APP_UNDECLARED_HTML_DELTA/);
});

test('protected paired app proof checks the Stage cache for the existing reviewed feedback package copy',()=>{
 const fixture = pairedAppFixture('feedback-cache');
 const declaration = {...pairedDeclaration,reviewedFeedbackCache:true};
 const check = ({before,after,report}) => reviewProtectedPairedApplication(before,after,readBlob,report,declaration);
 assert.deepEqual(check(fixture).review,[]);
 assert.throws(()=>check(pairedAppFixture('feedback-cache-bad-key')),/PAIRED_APP_CACHE_BLOB_MISMATCH/);
 assert.throws(()=>check(pairedAppFixture('feedback-cache-root-source')),/PAIRED_APP_FEEDBACK_CACHE_SCOPE_MISMATCH/);
 const report = {...fixture.report,promoted:fixture.report.promoted.filter(row=>row.root!==feedbackScript)};
 assert.throws(()=>check({...fixture,report}),/PAIRED_APP_FEEDBACK_CACHE_SCOPE_MISMATCH/);
});

test('protected paired app proof permits only the reviewed contrast styles, cache keys and inline placement',()=>{
 const baseline = tree('.', 'd72a1fc828068b02ffc4f900c50a2cc4fad2d862');
 const reviewed = tree('.', '1f1e84b959ddef51684f522e80f081692888a70b');
 const stages = [
  'style.css','task2.css','offer-score-methodology-20261117.css','lw-contrast-canonical-20261111.css',
  'lw-ved-shared-chat-20261109.css','owner-command-center-20261108.css','portal-contrast-accessibility-20261108.css',
 ];
 const {before,after} = pairedAppFixture();
 const verifiedBlobs = new Map();
 const read = id => {
  const cached = readBlob(id);
  if(cached) return cached;
  if(!verifiedBlobs.has(id)) verifiedBlobs.set(id,execFileSync('git',['cat-file','blob',id],{maxBuffer:32*1024*1024}));
  return verifiedBlobs.get(id);
 };
 const marker = '\n\n<style id="qa011-owner-winner-actions"></style>';
 for(const [source,reference] of [[before,baseline],[after,reviewed]]){
  for(const path of ['bundle.css',...stages,...stages.map(asset=>'test/'+asset)]) source.set(path,reference.get(path));
  for(const [prefix,linked,length] of [['',['bundle.css'],16],['test/',stages,12]]){
   const path = prefix+'index.html';
   const body = read(source.get(path).slice(7)).toString('utf8');
   const links = linked.map(asset=>`<link rel="stylesheet" href="./${asset}?v=${source.get(prefix+asset).slice(7,7+length)}">`).join('');
   const inline = source===after ? promotedContrastMarkup : '';
   source.set(path,blob(`<html><head>${links}${inline}${marker}</head>${body}</html>`));
  }
 }
 const ordinary = auditPromotion(before,after,{readBlob:read});
 const declaration = {...pairedDeclaration,reviewedContrastStyles:true};
 const check = (oldTree,newTree,doc=declaration) => reviewProtectedPairedApplication(oldTree,newTree,read,ordinary,doc);
 const reindex = (source,path,change) => new Map(source).set(path,blob(change(read(source.get(path).slice(7)).toString('utf8'))));

 const result = check(before,after);
 assert.deepEqual(result.review.map(row=>row.path),['test/owner-command-center-20261108.css','test/style.css']);
 assert.deepEqual(result.failures,ordinary.failures);
 assert.throws(()=>check(before,after,pairedDeclaration),/PAIRED_APP_UNDECLARED_HTML_DELTA/);
 assert.throws(()=>check(before,new Map(after).set('style.css',blob('different linked source'))),/PAIRED_APP_CONTRAST_STYLE_BLOB_MISMATCH/);
 assert.throws(()=>check(before,new Map(after).set('test/style.css',after.get('style.css'))),/PAIRED_APP_CONTRAST_STYLE_BLOB_MISMATCH/);
 assert.throws(()=>check(before,reindex(after,'index.html',html=>html.replace('9f24efd3d5744bf5','9f24efd3d574'))),/PAIRED_APP_CACHE_BLOB_MISMATCH/);
 assert.throws(()=>check(before,reindex(after,'test/index.html',html=>html.replace('29af039da9fd','06ccea195e7f'))),/PAIRED_APP_CACHE_BLOB_MISMATCH/);
 assert.throws(()=>check(before,reindex(after,'index.html',html=>html.replace('#8997ad','#000000'))),/PAIRED_APP_UNDECLARED_HTML_DELTA/);
 assert.throws(()=>check(before,reindex(after,'index.html',html=>html.replace(promotedContrastMarkup,'').replace('</head>',promotedContrastMarkup+'</head>'))),/PAIRED_APP_UNDECLARED_HTML_DELTA/);
 assert.throws(()=>check(reindex(before,'index.html',html=>html.replace(marker,marker+marker)),after),/PAIRED_APP_CONTRAST_INSERTION_SCOPE_MISMATCH/);
});

test('protected paired app proof binds both reviewed VED scripts and clears only the divergent shared chat',()=>{
 const baseline = tree('.', 'd72a1fc828068b02ffc4f900c50a2cc4fad2d862');
 const reviewed = tree('.', '1f1e84b959ddef51684f522e80f081692888a70b');
 const chat = 'lw-ved-shared-chat-20261109.js';
 const workspace = 'ved-single-workspace-20261108.js';
 const {before,after} = pairedAppFixture();
 const verifiedBlobs = new Map();
 const read = id => {
  const cached = readBlob(id);
  if(cached) return cached;
  if(!verifiedBlobs.has(id)) verifiedBlobs.set(id,execFileSync('git',['cat-file','blob',id],{maxBuffer:32*1024*1024}));
  return verifiedBlobs.get(id);
 };
 const reindex = (source,path,change) => new Map(source).set(path,blob(change(read(source.get(path).slice(7)).toString('utf8'))));
 for(const [source,reference] of [[before,baseline],[after,reviewed]]){
  for(const [prefix,chatLength,workspaceLength] of [['',16,20],['test/',12,12]]){
   source.set(prefix+chat,reference.get(prefix+chat));
   source.set(prefix+workspace,reference.get(prefix+workspace));
   const chatKey = source.get(prefix+chat).slice(7,7+chatLength);
   const workspaceKey = source===before && !prefix ? 'e0e602c130b51fb75897' : source.get(prefix+workspace).slice(7,7+workspaceLength);
   const tags = `<script src="./${chat}?v=${chatKey}" defer></script><script src="./${workspace}?v=${workspaceKey}" defer></script>`;
   const path = prefix+'index.html';
   source.set(path,blob(tags+read(source.get(path).slice(7)).toString('utf8')));
  }
 }
 const ordinary = auditPromotion(before,after,{readBlob:read});
 const other = {path:'test/other.js',root:'other.js',reason:'DIVERGENT_ENVIRONMENT_RUNTIME_REQUIRES_FUNCTIONAL_REVIEW'};
 const report = {...ordinary,review:[...ordinary.review,other]};
 const declaration = {...pairedDeclaration,reviewedVedAccessAssets:true};
 const check = (oldTree,newTree,doc=declaration) => reviewProtectedPairedApplication(oldTree,newTree,read,report,doc);

 const result = check(before,after);
 assert.deepEqual(result.review,[other]);
 assert.deepEqual(result.promoted.filter(row=>row.mode==='verified-exact-ved-access-assets').map(row=>row.path),['test/'+chat]);
 assert.throws(()=>check(before,after,pairedDeclaration),/PAIRED_APP_UNDECLARED_HTML_DELTA/);
 assert.throws(()=>check(before,after,{...declaration,rootCaches:[chat]}),/PAIRED_APP_INVALID_VED_ACCESS_ASSETS/);
 assert.throws(()=>check(before,new Map(after).set('test/'+workspace,baseline.get('test/'+workspace))),/PAIRED_APP_VED_ACCESS_BLOB_MISMATCH/);
 assert.throws(()=>check(before,new Map(after).set('test/'+chat,after.get(chat))),/PAIRED_APP_VED_ACCESS_BLOB_MISMATCH/);
 assert.throws(()=>check(reindex(before,'index.html',html=>html.replace('e0e602c130b51fb75897','8a65e947688b25857ea9f')),after),/PAIRED_APP_CACHE_BLOB_MISMATCH/);
 assert.throws(()=>check(before,reindex(after,'test/index.html',html=>html.replace('c556d5ce5efd','81451ff9ec5e'))),/PAIRED_APP_CACHE_BLOB_MISMATCH/);
});

test('build marker correction accepts exact bytes only and does not exempt unrelated runtime',()=>{
 const a='const info={currentVersion:"'+'a'.repeat(20)+'"}; function authorize(){return false;}';
 const b=a.replace('a'.repeat(20),'b'.repeat(20));
 const old=blob(a),next=blob(b),root=blob('root stays the same');
 const before=map({'app.js':root,'test/app.js':old});
 const after=map({'app.js':root,'test/app.js':next});
 assert.equal(auditPromotion(before,after).status,'FAIL');
 const result=auditPromotion(before,after,{readBlob});
 assert.equal(result.status,'PASS_STALE_OR_MISSING_GUARD_ONLY');
 assert.equal(result.promoted[0].mode,'verified-generated-build-marker-only');
 for(const value of [b.replace('return false','return true'),b+b,b.replace('currentVersion','wrong'),b.replace('b'.repeat(20),'Z'.repeat(20)),Buffer.concat([Buffer.from(b),Buffer.from([255])])]){
  assert.equal(auditPromotion(before,map({'app.js':root,'test/app.js':blob(value)}),{readBlob}).status,'FAIL');
 }
 for(const readBlob of [()=>Buffer.from(a),()=>{throw Error('missing');}])assert.equal(auditPromotion(before,after,{readBlob}).status,'FAIL');
 assert.equal(auditPromotion(before,map({'app.js':root,'test/app.js':next.replace('100644','100755')}),{readBlob}).status,'FAIL');
 assert.equal(auditPromotion(map({'module.js':root,'test/module.js':old}),map({'module.js':root,'test/module.js':next}),{readBlob}).status,'FAIL');
 assert.equal(auditPromotion(before,map({'test/app.js':next}),{readBlob}).status,'FAIL');
});
test('exact A-04 staging app delta is a build marker only, other promotion findings remain visible',()=>{
 const baseline='e39e3a0a710bee04a649e06932148426f3cc2a6a',candidate='87ce8d30a635abd31fb03101f8496a7a141c11a8';
 const before=tree('.',baseline),after=tree('.',candidate);
 const old=auditPromotion(before,after);
 assert.ok(old.failures.some(f=>f.path==='test/app.js'&&f.reason==='STALE_PRODUCTION_RUNTIME'));
 const next=auditPromotion(before,after,{readBlob:id=>execFileSync('git',['cat-file','blob',id],{maxBuffer:32*1024*1024})});
 assert.ok(next.promoted.some(f=>f.path==='test/app.js'&&f.mode==='verified-generated-build-marker-only'));
 const archived=next.promoted.filter(f=>f.mode==='verified-staging-history-only');
 assert.equal(archived.length,35);
 assert.equal(archived.filter(f=>f.path.includes('/20261201-logic-18/')).length,23);
 assert.equal(archived.filter(f=>!f.path.includes('/20261201-logic-18/')).length,12);
 const proved=new Set(['test/app.js',...archived.map(f=>f.path)]);
 assert.deepEqual(next.failures,old.failures.filter(f=>!proved.has(f.path)));
 assert.deepEqual(next.failures.map(f=>f.path).sort(),['test/business-process-model.json','test/processes/manifest.json']);
 assert.ok(next.promoted.some(f=>f.path==='test/index.html'&&f.mode==='verified-filter-entrypoint-delta'));
 assert.deepEqual(next.review,old.review.filter(f=>f.path!=='test/index.html'));
 assert.deepEqual(next.review.map(f=>f.path),['test/process-map.html']);
 assert.equal(next.status,'FAIL');
 console.log('A04_PROMOTION_REMAINING',JSON.stringify({failures:next.failures,review:next.review,changed:next.changed}));
});

test('SH88-type regression: stale root and new missing modules fail the preflight',()=>{
  const before=map({'app.js':'old-root','test/app.js':'old-stage','owner-command-center-20261108.js':'old','test/owner-command-center-20261108.js':'old'});
  const after=map({'app.js':'old-root','test/app.js':'new-stage','owner-command-center-20261108.js':'old','test/owner-command-center-20261108.js':'fixed','test/procurement-rfq-view.mjs':'new','test/purchasing-execution-view.mjs':'new','test/tests/helper.mjs':'test-only'});
  const r=auditPromotion(before,after);
  assert.equal(r.status,'FAIL');
  assert.equal(r.failures.filter(f=>f.reason==='STALE_PRODUCTION_RUNTIME').length,2);
  assert.equal(r.failures.filter(f=>f.reason==='MISSING_PRODUCTION_RUNTIME').length,2);
  assert.equal(r.changed,4);
});
test('identical promotion passes; unverified divergent runtime blocks promotion',()=>{
  const r=auditPromotion(map({'app.js':'prod-v1','test/app.js':'stage-v1','global-view/map.mjs':'v1','test/global-view/map.mjs':'v1'}),map({'app.js':'prod-v2','test/app.js':'stage-v2','global-view/map.mjs':'v2','test/global-view/map.mjs':'v2'}));
  assert.equal(r.status,'BLOCKED_DIVERGENT_RUNTIME');
  assert.deepEqual(r.review.map(x=>x.root),['app.js']);
  assert.deepEqual(r.promoted.map(x=>x.root),['global-view/map.mjs']);
});
test('existing reviewed feedback packaging is recognized, but no other staging-only runtime is exempt',()=>{
  const r=auditPromotion(map({'portal-feedback-center-20261107.js':'old','test/portal-feedback-center-20261107.js':'old'}),map({'portal-feedback-center-20261107.js':'old','test/portal-feedback-center-20261107.js':'new','test/new.js':'new'}));
  assert.equal(r.promoted[0].mode,'existing-reviewed-package-copy');
  assert.deepEqual(r.failures.map(x=>x.root),['new.js']);
});
test('deleted staging runtime must not silently remain in the root',()=>{
  const r=auditPromotion(map({'global-view/map.mjs':'old','test/global-view/map.mjs':'old'}),map({'global-view/map.mjs':'old'}));
  assert.equal(r.failures[0].reason,'REMOVED_STAGING_RUNTIME_STILL_IN_PRODUCTION');
});
test('unchanged staging and backend-only changes are not flagged as new promotion defects',()=>{
  const same=map({'app.js':'old-root','test/app.js':'old-stage'});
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

// Run the A-04 integration fixture in the existing protected release-contract test group.
import './a04-builder-integration.test.mjs';

import './a04-release-contract.test.mjs';

import './a04-package-gate.test.mjs';

import './a04-archive-proof.test.mjs';

import './a04-entrypoint-proof.test.mjs';

import './a04-process-carry.test.mjs';
