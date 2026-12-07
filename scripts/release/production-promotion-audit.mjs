// Audit guard for the SH88 incident. Never copies, deploys or changes data.
// Detects changed staging runtime files missing from, or stale in, the production root.
// Environment-specific transformations beyond the already reviewed feedback copy
// need a separate reviewed promotion contract and actual packaged-root browser QA.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {readCurrentSite,readLock,sha40} from './locked-release.mjs';
import {isP0,reviewP0Source} from './p0-carrier-promotion.mjs';
import {isFqNarrow,reviewFqNarrowSource} from './fq-r01-narrow-promotion.mjs';
import {requireReviewedBuilderInput} from './a04-release-contract.mjs';
import {reviewStagingHistoryDelta} from './a04-archive-proof.mjs';
import {reviewFilterEntrypoints} from './a04-entrypoint-proof.mjs';
import {isA04ProcessCarry,reviewA04ProcessSource} from './a04-process-carry.mjs';
import {isSh90Startup,reviewSh90Startup} from './sh90-startup-promotion.mjs';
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

export function auditPromotion(before,after,{readBlob}={}){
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
if(process.argv[1]&&fileURLToPath(import.meta.url)===resolve(process.argv[1])){
  try{
    const source=process.argv[2];assert.ok(source,'CANDIDATE_CHECKOUT_REQUIRED');
    const lock=readLock(),manifest=await readCurrentSite();
    assert.match(manifest.frontendSourceCommit,sha40,'LIVE_FRONTEND_SOURCE_REQUIRED');
    assert.equal(git(source,['rev-parse','HEAD']).trim(),lock.frontendSha,'CANDIDATE_SHA_MISMATCH');
    const before=tree(source,manifest.frontendSourceCommit),after=tree(source,lock.frontendSha);
    const fullSource=requireReviewedBuilderInput({workflowRoot:process.cwd(),workflowSha:process.env.GITHUB_SHA,source,before,after,manifest,lock});
    const ordinary=auditPromotion(before,after,{readBlob:id=>execFileSync('git',['-C',source,'cat-file','blob',id],{maxBuffer:32*1024*1024})});
    const rootOnlyFailures=auditRootOnlyChanges(before,after);
    const reviewed=isP0(lock)?reviewP0Source(source,lock,manifest,ordinary):isFqNarrow(lock)?reviewFqNarrowSource(source,lock,manifest,ordinary):isA04ProcessCarry(lock)?reviewA04ProcessSource(before,after,id=>execFileSync('git',['-C',source,'cat-file','blob',id],{maxBuffer:32*1024*1024}),ordinary,lock,manifest):isSh90Startup(lock)?reviewSh90Startup(before,after,id=>execFileSync('git',['-C',source,'cat-file','blob',id],{maxBuffer:32*1024*1024}),ordinary,lock,manifest):ordinary;
    // A root-only delta is eligible only after the independently reviewed full
    // source contract above proves its exact before/after identities. Keep the
    // existing narrower staging-promotion requirements as an additional gate.
    const report={...reviewed,fullSource,reviewedRootOnlyChanges:rootOnlyFailures};
    console.log(JSON.stringify({live:manifest.businessVersion,baseline:manifest.frontendSourceCommit,candidate:lock.frontendSha,...report},null,2));
    if(report.failures.length)throw Error('PRODUCTION_PROMOTION_INCOMPLETE');
    if(report.review.length)throw Error('PRODUCTION_PROMOTION_FUNCTIONAL_REVIEW_REQUIRED');
  }catch(error){if(error?.report)console.error(JSON.stringify(error.report));console.error(error?.code==='A04_UNREVIEWED_SOURCE'?error.code:/^[A-Z0-9_]+(?::[A-Za-z0-9_./-]+)?$/.test((error?.message||'').split('\n')[0])?(error.message.split('\n')[0]):'PRODUCTION_PROMOTION_AUDIT_FAILED');process.exitCode=1;}
}
