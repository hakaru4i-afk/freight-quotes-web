// Audit guard for the SH88 incident. Never copies, deploys or changes data.
// Detects changed staging runtime files missing from, or stale in, the production root.
// Environment-specific transformations beyond the already reviewed feedback copy
// need a separate reviewed promotion contract and actual packaged-root browser QA.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {frontendPlan,readCurrentSite,readLock,sha40,verifyFrontendProjection} from './locked-release.mjs';
import {isP0,reviewP0Source} from './p0-carrier-promotion.mjs';
import {requireReviewedBuilderInput,manifestIdentity} from './a04-release-contract.mjs';
import {reviewPairedSourcePromotion} from './production-paired-source-promotion.mjs';
import {reviewProtectedPairedApplication} from './production-paired-application.mjs';
import {readFiles,captureRoot} from './locked-pages-assets.mjs';
import {reviewStagingHistoryDelta} from './a04-archive-proof.mjs';
import {reviewFilterEntrypoints,reviewFrontendEntrypoints} from './a04-entrypoint-proof.mjs';
import {reviewManualStagingPromotion} from './locked-qa-manual-staging.mjs';
import {isA04ProcessCarry,reviewA04ProcessSource,needsReviewedProcessCarry,carryReviewedProcessRoot,reviewCarriedStageProcessMetadata} from './a04-process-carry.mjs';
// Match the publishable asset extensions in locked-pages-assets.mjs.
const runtime=/\.(?:js|mjs|css|html|json|svg|webp|png|jpe?g|gif|ico|wasm|gz|woff2?|ttf|otf|txt)$/i;
// Environment-specific metadata is generated or explicitly isolated by bindPages;
// these are not shared business assets. Do not exempt arbitrary JSON or SVG.
const environmentMetadata=new Set(['build-info.json','release-status.json','site-status.json','staging-manifest.json','production-release-manifest.json','release-lock.json']);
const dirs=new Set(['global-view','processes','process-history']);
const ignored=/(?:^|\/)(?:node_modules|reports|scripts|tests|docs|config|release|verified)(?:\/|$)/i;
const reviewedFeedback='portal-feedback-center-20261107.js';
function publicRuntime(path){
  const parts=path.split('/');
  return path.startsWith('test/')&&parts.length>1&&parts.every(p=>p&&p!=='.'&&p!=='..'&&!p.startsWith('.'))&&
    runtime.test(path)&&!ignored.test(path)&&!environmentMetadata.has(path.slice(5))&&(parts.length===2||dirs.has(parts[1]));
}
import {createHash} from 'node:crypto';
// Accept only a byte-identical application with a changed generated build marker.
// A supplied blob must match the immutable Git tree identity, not merely its name.
export function reviewBuildMarkerDelta(oldStage,newStage,readBlob){
  if(typeof readBlob!=='function'||oldStage===newStage)return false;
  try{
    const checked=id=>{
      if(!/^100644:[a-f0-9]{40}$/.test(id??''))return null;
      const bytes=readBlob(id.slice(7));
      if(!Buffer.isBuffer(bytes))return null;
      const actual='100644:'+createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
      if(actual!==id)return null;
      const source=bytes.toString('utf8');
      if(!Buffer.from(source,'utf8').equals(bytes))return null;
      const markers=[...source.matchAll(/currentVersion:"([a-f0-9]{20})"/g)];
      return markers.length===1?{id:markers[0][1],normalized:source.replace(markers[0][0],'currentVersion:"BUILD_ID"')}:null;
    };
    const a=checked(oldStage),b=checked(newStage);
    return !!a&&!!b&&a.id!==b.id&&a.normalized===b.normalized;
  }catch{return false;}
}

export function auditPromotion(before,after,{readBlob,frontend}={}){
  const failures=[],review=[],promoted=[];
  const files=[...new Set([...before.keys(),...after.keys()])].filter(publicRuntime).sort();
  for(const path of files){
    const oldStage=before.get(path),newStage=after.get(path);
    if(oldStage===newStage)continue;
    const root=path.slice(5),oldRoot=before.get(root),newRoot=after.get(root);
    if(!newStage){
      if(newRoot)failures.push({path,root,reason:'REMOVED_STAGING_RUNTIME_STILL_IN_PRODUCTION'});
      else promoted.push({path,root,mode:'removed'});
      continue;
    }
    if(!newRoot){
      if(reviewStagingHistoryDelta(path,before,after,readBlob)){promoted.push({path,root,mode:'verified-staging-history-only'});continue;}
      failures.push({path,root,reason:'MISSING_PRODUCTION_RUNTIME'});continue;
    }
    // bindPages already copies this exact staging asset and updates its cache key.
    if(root===reviewedFeedback){promoted.push({path,root,mode:'existing-reviewed-package-copy'});continue;}
    if(newStage===newRoot){promoted.push({path,root,mode:'identical'});continue;}
    if(oldRoot===newRoot){
      if(path==='test/app.js'&&reviewBuildMarkerDelta(oldStage,newStage,readBlob)){promoted.push({path,root,mode:'verified-generated-build-marker-only'});continue;}
      failures.push({path,root,reason:'STALE_PRODUCTION_RUNTIME'});continue;
    }
    // Both versions changed but differ: without a reviewed transformation contract,
    // block promotion. A changed root hash alone is not functional parity.
    if(path==='test/index.html'&&reviewFilterEntrypoints(before,after,readBlob,reviewBuildMarkerDelta)){promoted.push({path,root,mode:'verified-filter-entrypoint-delta'});continue;}
    if(path==='test/index.html'&&reviewFrontendEntrypoints(before,after,readBlob,frontend)){promoted.push({path,root,mode:'verified-frontend-entrypoint-delta'});continue;}
    review.push({path,root,reason:'DIVERGENT_ENVIRONMENT_RUNTIME_REQUIRES_FUNCTIONAL_REVIEW'});
  }
  return {status:failures.length?'FAIL':review.length?'BLOCKED_DIVERGENT_RUNTIME':'PASS_STALE_OR_MISSING_GUARD_ONLY',changed:failures.length+review.length+promoted.length,failures,review,promoted};
}
// A-04: independently inspect root-only changes. Narrow promotion reviewers
// may certify the staging-triggered delta, but must never erase these findings.
export function auditRootOnlyChanges(before,after){
  const failures=[];
  const paths=[...new Set([...before.keys(),...after.keys()])].filter(path=>
    !path.startsWith('test/')&&(path==='.nojekyll'||publicRuntime('test/'+path)||
      (environmentMetadata.has(path)&&!['production-release-manifest.json','release-lock.json'].includes(path)))
  ).sort();
  for(const root of paths){
    const path='test/'+root,oldRoot=before.get(root),newRoot=after.get(root);
    if(oldRoot===newRoot||before.get(path)!==after.get(path))continue;
    const reason=newRoot===undefined?'ROOT_ONLY_REMOVAL':oldRoot===undefined?'ROOT_ONLY_ADDITION':'ROOT_ONLY_MODIFICATION';
    failures.push({path,root,reason});
  }
  return failures;
}
function git(source,args){return execFileSync('git',['-C',source,...args],{encoding:'utf8',maxBuffer:32*1024*1024});}
export function tree(source,sha){
  assert.match(sha,sha40,'INVALID_AUDIT_SHA');
  const records=git(source,['ls-tree','-r','-z',sha]).split('\0').filter(Boolean),files=new Map();
  for(const record of records){
    const m=/^([0-9]+) (blob|commit) ([a-f0-9]{40})\t([\s\S]+)$/.exec(record);
    assert.ok(m,'INVALID_TREE_RECORD');
    // Bind file mode too, so symlinks/executable changes do not masquerade as equality.
    files.set(m[4],m[1]+':'+m[3]);
  }
  return files;
}

// Obsolete experimental pairs cannot be re-admitted by a generic promotion proof.
const retiredFrontend=new Set(['1ea6e81aa2557fe165af13d353891d4c124fdcdf','7216364ccf34c9e79f6e1d0ad4cb02bcd52d08eb']);
const retiredBackend=new Set(['fcde6f8915a788dc0548bcd013c6d0b120ec5b62','7be5b14eb4f64869f5a754d8428b066a16fa51d0','b19d1d0a358ddc0ff5b2ab7f672830c863c2555c']);
export function rejectRetiredPromotion(lock){
  assert.ok(!retiredFrontend.has(lock.frontendSha)&&!retiredBackend.has(lock.backendSha),'RETIRED_PROMOTION_CANDIDATE');
}

// A narrow, version-independent proof of equivalent edits in independently
// reviewed root and staging sources. It never approves a pair or masks other
// findings; a different transformation remains blocked.
export function reviewEquivalentPromotion(before,after,readBlob,report){
 const approved=new Set(),diagnostics=[];
 const read=(tree,path)=>{
  const id=tree.get(path);assert.match(id??'',/^100644:[a-f0-9]{40}$/);
  const bytes=readBlob(id.slice(7));assert.ok(Buffer.isBuffer(bytes));
  assert.equal('100644:'+createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),id,'A04_PROMOTION_BLOB_MISMATCH');
  const text=bytes.toString('utf8');assert.ok(Buffer.from(text,'utf8').equals(bytes));
  return text;
 };
 const replace=(s,from,to)=>{assert.equal(s.split(from).length,2,'A04_PROMOTION_MARKER_AMBIGUOUS');return s.replace(from,()=>to);};
 const normApp=s=>{
  const markers=[...s.matchAll(/currentVersion:"[a-f0-9]{20}"/g)];assert.equal(markers.length,1);
  return replace(s,markers[0][0],'currentVersion:"BUILD_ID"');
 };
 const hash=s=>createHash('sha256').update(s).digest('hex');
 const delta=(a,b)=>{
  let i=0,j=0;while(i<a.length&&i<b.length&&a[i]===b[i])i++;
  while(j<a.length-i&&j<b.length-i&&a[a.length-1-j]===b[b.length-1-j])j++;
  return {from:a.slice(i,a.length-j),to:b.slice(i,b.length-j),left:a.slice(Math.max(0,i-100),i),right:a.slice(a.length-j,a.length-j+100)};
 };
 const proof=(name,paths,fn)=>{
  try{fn();for(const p of paths)approved.add(p);}
  catch(e){diagnostics.push({scope:name,reason:String(e?.message??'REVIEW_FAILED').split('\n')[0].slice(0,200)});}
 };
 const findings=[...report.failures,...report.review];
 if(findings.some(x=>x.path==='test/app.js'))proof('application-delta',['test/app.js'],()=>{
  const a=delta(normApp(read(before,'app.js')),normApp(read(after,'app.js')));
  const b=delta(normApp(read(before,'test/app.js')),normApp(read(after,'test/app.js')));
  assert.ok(a.from!==a.to&&a.left.length&&a.right.length);
  assert.deepEqual(a,b,'A04_ENV_APPLICATION_DELTA_MISMATCH');
 });
 if(findings.some(x=>x.path==='test/index.html'))proof('application-cache',['test/index.html'],()=>{
  for(const prefix of ['', 'test/']){
   const a=read(before,prefix+'index.html'),b=read(after,prefix+'index.html');
   const keys=s=>[...s.matchAll(/\.\/app\.js\?v=([a-f0-9]{12,40})(?=["'])/g)];
   const x=keys(a),y=keys(b);assert.equal(x.length,1);assert.equal(y.length,1);
   assert.equal(replace(a,x[0][0],'./app.js?v=HASH'),replace(b,y[0][0],'./app.js?v=HASH'),'A04_NON_CACHE_HTML_DELTA');
   assert.ok(after.get(prefix+'app.js')?.slice(7).startsWith(y[0][1]),'A04_APPLICATION_CACHE_MISMATCH');
  }
 });
 const modelPath='business-process-model.json',mapPath='process-map.html',manifestPath='processes/manifest.json';
 const processPaths=['test/'+modelPath,'test/'+mapPath,'test/'+manifestPath];
 if(findings.some(x=>processPaths.includes(x.path)))proof('process-description-delta',processPaths,()=>{
  const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const marker=m=>'<footer>Модель '+m.version+' · SHA256 '+hash(JSON.stringify(m)).slice(0,16)+'.';
  const edits=[];
  for(const prefix of ['', 'test/']){
   const a=JSON.parse(read(before,prefix+modelPath)),b=JSON.parse(read(after,prefix+modelPath));
   assert.equal(a.processes.length,b.processes.length);const expected=structuredClone(a);
   let html=read(before,prefix+mapPath);const additions=[];
   for(const [i,p] of a.processes.entries()){
    const q=b.processes[i];assert.equal(q.id,p.id);
    for(const [key,label] of [['actual','Сейчас'],['verification','Проверка']]){
     if(p[key]===q[key])continue;
     assert.ok(typeof p[key]==='string'&&typeof q[key]==='string'&&q[key].startsWith(p[key])&&q[key].length>p[key].length,'A04_PROCESS_NON_APPEND_EDIT');
     additions.push({id:p.id,key,append:q[key].slice(p[key].length)});
     expected.processes[i][key]=q[key];
     html=replace(html,'<p><b>'+label+':</b> '+esc(p[key])+'</p>','<p><b>'+label+':</b> '+esc(q[key])+'</p>');
    }
   }
   if(prefix==='test/'){
    const sig='test/app.js';
    assert.ok(Object.hasOwn(expected.reviewedSourceSignatures,sig));
    expected.reviewedSourceSignatures[sig]=hash(normApp(read(after,sig)));
    const m=JSON.parse(read(before,prefix+manifestPath)),n=JSON.parse(read(after,prefix+manifestPath));
    assert.deepEqual(m.modelSnapshot,a);assert.equal(m.modelSha256,hash(JSON.stringify(a)));
    assert.equal(m.version,a.version);assert.equal(n.version,b.version);
    assert.deepEqual(n,{...m,modelSnapshot:b,modelSha256:hash(JSON.stringify(b))},'A04_PROCESS_STAGE_MANIFEST_DELTA');
   }
   assert.deepEqual(b,expected,'A04_PROCESS_UNREVIEWED_MODEL_DELTA');
   assert.equal(read(after,prefix+mapPath),replace(html,marker(a),marker(b)),'A04_PROCESS_MAP_DELTA');
   edits.push(additions);
  }
  assert.ok(edits[0].length>0);assert.deepEqual(edits[0],edits[1],'A04_PROCESS_ENV_DELTA_MISMATCH');
  assert.ok(!before.has(manifestPath)&&!after.has(manifestPath),'A04_PROCESS_SOURCE_MANIFEST_UNEXPECTED');
 });
 const eligible=x=>approved.has(x.path)&&(
  x.reason==='DIVERGENT_ENVIRONMENT_RUNTIME_REQUIRES_FUNCTIONAL_REVIEW'||
  (x.path==='test/'+manifestPath&&x.reason==='MISSING_PRODUCTION_RUNTIME'));
 const resolved=findings.filter(eligible);
 const failures=report.failures.filter(x=>!eligible(x)),review=report.review.filter(x=>!eligible(x));
 return {...report,failures,review,status:failures.length?'FAIL':review.length?'BLOCKED_DIVERGENT_RUNTIME':'PASS_STALE_OR_MISSING_GUARD_ONLY',
  promoted:[...report.promoted,...resolved.map(({path,root})=>({path,root,mode:'verified-equivalent-source-delta'}))],equivalentReviewDiagnostics:diagnostics};
}

if(process.argv[1]&&fileURLToPath(import.meta.url)===resolve(process.argv[1])){
  try{
    const source=process.argv[2];assert.ok(source,'CANDIDATE_CHECKOUT_REQUIRED');
    const lock=readLock();
    rejectRetiredPromotion(lock);
    const manifest=await readCurrentSite();
    assert.match(manifest.frontendSourceCommit,sha40,'LIVE_FRONTEND_SOURCE_REQUIRED');
    assert.equal(git(source,['rev-parse','HEAD']).trim(),lock.frontendSha,'CANDIDATE_SHA_MISMATCH');
    const before=tree(source,manifest.frontendSourceCommit),after=tree(source,lock.frontendSha);
    const {pairedApplication,...fullSource}=requireReviewedBuilderInput({workflowRoot:process.cwd(),workflowSha:process.env.GITHUB_SHA,source,before,after,manifest,lock});
    const readBlob=id=>execFileSync('git',['-C',source,'cat-file','blob',id],{maxBuffer:32*1024*1024});
    const plan=frontendPlan(lock);
    const files=readFiles(source);
    const frontend=plan&&verifyFrontendProjection(lock,manifest,files,plan);
    const ordinary=auditPromotion(before,after,{readBlob,frontend});
    const rootOnlyFailures=auditRootOnlyChanges(before,after);
    let reviewed=isP0(lock)?reviewP0Source(source,lock,manifest,ordinary):isA04ProcessCarry(lock)?reviewA04ProcessSource(before,after,readBlob,ordinary,lock,manifest):ordinary;
    if(!isP0(lock)&&!isA04ProcessCarry(lock)){
      if(needsReviewedProcessCarry(files,manifest)){
        const snapshot=await captureRoot();
        assert.equal(manifestIdentity(JSON.parse(snapshot.get('production-release-manifest.json'))),manifestIdentity(manifest),'A04_LIVE_BASELINE_CHANGED');
        carryReviewedProcessRoot(files,manifest,p=>snapshot.get(p),p=>execFileSync('git',['-C',source,'show',manifest.frontendSourceCommit+':'+p],{maxBuffer:32*1024*1024}));
        reviewed=reviewEquivalentPromotion(before,after,readBlob,ordinary);
        reviewed=reviewCarriedStageProcessMetadata(before,after,readBlob,reviewed,manifest,files);
      }
      reviewed=reviewManualStagingPromotion(after,files,reviewed);
    }
    // A root-only delta is eligible only after the independently reviewed full
    // source contract above proves its exact before/after identities. Keep the
    // existing narrower staging-promotion requirements as an additional gate.
    reviewed=reviewPairedSourcePromotion(before,after,readBlob,reviewed,{
      baselineFrontendSha:manifest.frontendSourceCommit,candidateFrontendSha:lock.frontendSha,
    });
    reviewed=reviewProtectedPairedApplication(before,after,readBlob,reviewed,pairedApplication);
    const report={...reviewed,fullSource,reviewedRootOnlyChanges:rootOnlyFailures};
    console.log(JSON.stringify({live:manifest.businessVersion,baseline:manifest.frontendSourceCommit,candidate:lock.frontendSha,...report},null,2));
    if(report.failures.length)throw Error('PRODUCTION_PROMOTION_INCOMPLETE');
    if(report.review.length)throw Error('PRODUCTION_PROMOTION_FUNCTIONAL_REVIEW_REQUIRED');
  }catch(error){if(error?.report)console.error(JSON.stringify(error.report));console.error(error?.code==='A04_UNREVIEWED_SOURCE'?error.code:/^[A-Z0-9_]+$/.test(error?.message||'')?error.message:/^A04_[A-Z0-9_]+$/.test(String(error?.message||'').split('\n')[0])?String(error.message).split('\n')[0]:'PRODUCTION_PROMOTION_AUDIT_FAILED');process.exitCode=1;}
}
