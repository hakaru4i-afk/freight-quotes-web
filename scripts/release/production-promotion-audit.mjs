// Audit guard for the SH88 incident. Never copies, deploys or changes data.
// Detects changed staging runtime files missing from, or stale in, the production root.
// Environment-specific transformations need a separate reviewed promotion
// contract and actual packaged-root browser QA.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {readCurrentSite,readLock,sha40} from './locked-release.mjs';
// Match the publishable asset extensions in locked-pages-assets.mjs.
const runtime=/\.(?:js|mjs|css|html|json|svg|webp|png|jpe?g|gif|ico|wasm|gz|woff2?|ttf|otf|txt)$/i;
// Environment-specific metadata is generated or explicitly isolated by bindPages;
// these are not shared business assets. Do not exempt arbitrary JSON or SVG.
const environmentMetadata=new Set(['build-info.json','release-status.json','site-status.json','staging-manifest.json','production-release-manifest.json','release-lock.json']);
const dirs=new Set(['global-view','processes','process-history']);
const ignored=/(?:^|\/)(?:node_modules|reports|scripts|tests|docs|config|release|verified)(?:\/|$)/i;
// Explicitly reviewed diagnostic/history files, not business-runtime assets.
// A changed blob or appearance in the production root requires a new review.
const isolatedStagingOnly=new Map([
  ["test/development-work-items-20261107.json",{identity:"100644:db0fed47fd2e90686cea341ccbde2ed27ca152a6",reason:"Historical staging-only work register; not current production records"}],
  ["test/task2-candidate.json",{identity:"100644:54f4089747c70e54ffad0753682176147277296b",reason:"Historical not-published candidate receipt"}],
  ["test/global-view/qa.html",{identity:"100644:87207ecc24305a67eed2cc4946a0588207befc34",reason:"Synthetic map fixture using isolated staging CSP"}],
  ["test/qa-environment-info.json",{identity:"100644:bc786aae2c5c3b1101d679dd362f10bde15885b6",reason:"Historical isolated QA environment inventory"}],
  ["test/qa-public-status.json",{identity:"100644:f9ca4978c219be2eff2e9d8a983d7c95f98d4169",reason:"Redacted staging QA status data"}],
  ["test/qa-status.html",{identity:"100644:4f502fc18350d93d76590bc604fbd06877f161ba",reason:"Staging-only redacted QA status page"}],
  ["test/qa-status.mjs",{identity:"100644:3dfe48c55ab12357f9d18d61804a3bcfe08d61e0",reason:"Reader explicitly requires staging status data"}],
  ["test/qa-status.css",{identity:"100644:6c778d9f9224a5d6cf6fbcce33277acb7c72a13c",reason:"Styles for the isolated QA status page"}],
  ["test/task2-panel-260ba5a1c29f.js",{"identity":"100644:c7c15bebdf72ce4bc2bd61794f037b0224849046","reason":"Superseded immutable staging source; current entrypoints use canonical served modules and the reference regression rejects current runtime imports"}],
  ["test/task2-panel-processes-20261107-3ccb1c05.js",{"identity":"100644:7ba20702dc94fee5fe465a1700c100466512995c","reason":"Superseded immutable staging source; current entrypoints use canonical served modules and the reference regression rejects current runtime imports"}],
  ["test/task2-panel-visible-20261107.js",{"identity":"100644:818dc7a36b65ff2704f4ad8b09bc3fd6a9139620","reason":"Superseded immutable staging source; current entrypoints use canonical served modules and the reference regression rejects current runtime imports"}],
  ["test/transport-application-editor-8c01c7cdb211.mjs",{"identity":"100644:dba1691a4db16d631f140969044735127938e354","reason":"Superseded immutable staging source; current entrypoints use canonical served modules and the reference regression rejects current runtime imports"}],
  ["test/transport-application-editor-8e72562b2e35.mjs",{"identity":"100644:7ca31e888b52ee88df4d1b32bca660898604d4cc","reason":"Superseded immutable staging source; current entrypoints use canonical served modules and the reference regression rejects current runtime imports"}],
  ["test/transport-application-model-751a0dca991a.mjs",{"identity":"100644:9332fbed2fdbc02fe0d204dbddd79807aa71e87c","reason":"Superseded immutable staging source; current entrypoints use canonical served modules and the reference regression rejects current runtime imports"}],
  ["test/transport-application-model-8a5e20e5b23e.mjs",{"identity":"100644:f5b3fabcebd33b27b5f78d6d07d5c63c76f40b29","reason":"Superseded immutable staging source; current entrypoints use canonical served modules and the reference regression rejects current runtime imports"}],
]);
// Exact source-reviewed environment transformations; never a wildcard exemption.
// A changed identity needs review. This does not replace locked-pair QA, approval,
// or the authenticated packaged-production browser check before Pages switches.
const reviewedEnvironmentPairs=new Map([
  ["test/index.html",{"stage":"100644:dea60add6d30941993be65fbdb90d1d1b0ae8cc2","root":"100644:af84df05075b322cd5f8ea7a4e59f21cf1ee4a0b","reason":"Matching runtime script order and expanded CSS cascade; CSP, SEO and environment build identity remain distinct"}],
  ["test/portal-release-status-20261117.js",{"stage":"100644:fbd84b2f1b1de2732fc81e7d5cd58eb666f9786f","root":"100644:9d78506a1a85b66bc2867346e93a6342abba9ca1","reason":"Identical Owner-only notice logic; environment-specific release attestations and isolated API routing"}],
  ["test/qa-observer.json",{"stage":"100644:6839f77c162d524ae3b58d14f30afafb84b94edf","root":"100644:8ea72e679fe60247c96c9fbb32efa195755e9699","reason":"Historical staging QA records for separate exact source snapshots; never relabel as current protected acceptance"}],
  ["test/qa-release-readiness.json",{"stage":"100644:89f7bfa3ed53b26fd28362d8b11a778049f2891f","root":"100644:f584917fd857fb45fe3d72e01d0f618b50d66399","reason":"Historical staging QA records for separate exact source snapshots; never relabel as current protected acceptance"}],
  ["test/qa-robot-latest.json",{"stage":"100644:1aa0594ac49117f3ee14f528a75a316f0ed4be69","root":"100644:acc63898b4dd29804bb318f8e4a8a432316e19b8","reason":"Historical staging QA records for separate exact source snapshots; never relabel as current protected acceptance"}],
  ["test/app.js",{"stage":"100644:247723b969f3d760fb8dfc91fecc1ed98b191cf6","root":"100644:0aa68a184f7a9414457835a300438f42e3997db7","reason":"Exact shared business code after normalizing only regional import, API configuration, build ID and environment marker; score explanation now identical"}],
  ["test/staging-api-region.mjs",{"stage":"100644:dddfda1ae62a0a71b4908ba700f1b8752dbad783","root":"100644:5941092eb7e37133f8081c3c0c2b22164950707b","reason":"Separate project allowlists and immutable production API route; both pin Frankfurt"}],
  ["test/staging-transport-20261111.js",{"stage":"100644:aed9e2bf7d549d2699d75091fdef520722f9783f","root":"100644:afd02831dc58f889c2b69e04c173741e20d175ba","reason":"Staging blocks production and shared data and routes only to isolated QA; production preserves immutable release endpoint"}],
  ["test/carrier-cta-hotfix.js",{"stage":"100644:947c1769b3606b4e2c81117329f8e4821b4e18b7","root":"100644:2c33a7068e0393199592ee76d321dc6366d081b3","reason":"Remove staging-only pathname guard in production"}],
  ["test/late-bid-staging-3ff2c9ab03f5.js",{"stage":"100644:447b037d674dc38b2d2608a95a4e014501322ecf","root":"100644:c543f00ff9d716dd90cf7e4ea2e7fbc988020346","reason":"Remove staging-only pathname guard in production"}],
  ["test/late-bid-staging.js",{"stage":"100644:447b037d674dc38b2d2608a95a4e014501322ecf","root":"100644:c543f00ff9d716dd90cf7e4ea2e7fbc988020346","reason":"Canonical late-bid alias follows served module"}],
  ["test/lw-public-cooperation-20261108.js",{"stage":"100644:46eab927308a2ac0eaf8066e1e19694bc3b26887","root":"100644:18d97e203db7a23585a3362e876b433d7355d914","reason":"Isolate idempotency session storage by environment"}],
  ["test/owner-command-center-20261108.js",{"stage":"100644:b7bfce34ad463baef4fbb91f420f06011ea2afaf","root":"100644:67f507f9b74031100b7df0dd297afa106f92fc80","reason":"Four environment-specific interface labels"}],
  ["test/task2-panel-sidebar-only-20261107.js",{"stage":"100644:9c9eeef77849959c4a6aa7b5d7a089a490a534ec","root":"100644:9eb3c8b78efa8d2d9362277e9733448973a5b3ab","reason":"Never prefix production registration numbers with TEST-"}],
  ["test/task2-panel.js",{"stage":"100644:9c9eeef77849959c4a6aa7b5d7a089a490a534ec","root":"100644:9eb3c8b78efa8d2d9362277e9733448973a5b3ab","reason":"Canonical Task2 alias follows served module"}],
  ["test/backup-maintenance-client.js",{"stage":"100644:ce8d04e3f2705795e28c2024c33983736ccbd41a","root":"100644:59952dc60905c825345a58ba373a2ff80df18ccb","reason":"Production maintenance poll follows the versioned API router"}],
]);
const reviewedRootOnly=new Map([
  ["bundle.css",{identity:"100644:55f5f87b919caa3db784b707e1760552fd746f9e",reason:"Generated Production stylesheet bundle; Staging loads equivalent ordered CSS sources"}],
  ["qa011-owner-winner-actions.css",{identity:"100644:d12ca74e32bd9c04661ebda05ce3f10c10299e69",reason:"Identical inline Staging CSS, included in the Production bundle"}],
]);
function publicRuntime(path){
  const parts=path.split('/');
  return path.startsWith('test/')&&parts.length>1&&parts.every(p=>p&&p!=='.'&&p!=='..'&&!p.startsWith('.'))&&
    runtime.test(path)&&!ignored.test(path)&&!environmentMetadata.has(path.slice(5))&&(parts.length===2||dirs.has(parts[1]));
}
export function auditPromotion(before,after){
  const failures=[],review=[],promoted=[],isolated=[],environmentReviewed=[];
  const all=[...before.keys(),...after.keys()];
  const files=[...new Set([...all,...all.filter(p=>!p.startsWith('test/')).map(p=>'test/'+p),...isolatedStagingOnly.keys(),...reviewedEnvironmentPairs.keys()])].filter(publicRuntime).sort();
  for(const path of files){
    const oldStage=before.get(path),newStage=after.get(path);
    const root=path.slice(5),oldRoot=before.get(root),newRoot=after.get(root);
    const rootOnly=reviewedRootOnly.get(root);
    if(rootOnly){
      if(newStage||newRoot&&newRoot!==rootOnly.identity||oldRoot&&!newRoot)review.push({path,root,reason:'GENERATED_ROOT_ASSET_REVIEW_REQUIRED'});
      else if(newRoot)environmentReviewed.push({path,root,reason:rootOnly.reason,rootIdentity:newRoot});
      continue;
    }
    const isolation=isolatedStagingOnly.get(path);
    if(isolation){
      if(newRoot)failures.push({path,root,reason:'ISOLATED_STAGING_ASSET_IN_PRODUCTION'});
      else if(newStage&&newStage!==isolation.identity)review.push({path,root,reason:'ISOLATED_STAGING_ASSET_CHANGED_REVIEW_REQUIRED'});
      else if(oldStage&&!newStage)review.push({path,root,reason:'ISOLATED_STAGING_ASSET_REMOVED_REVIEW_REQUIRED'});
      else if(newStage)isolated.push({path,root,reason:isolation.reason,identity:isolation.identity});
      continue;
    }
    const contract=reviewedEnvironmentPairs.get(path);
    if(contract&&newStage&&newRoot){
      if(newStage===contract.stage&&newRoot===contract.root){
        environmentReviewed.push({path,root,reason:contract.reason,stageIdentity:contract.stage,rootIdentity:contract.root});
        continue;
      }
      if(newStage===newRoot){
        review.push({path,root,reason:'ENVIRONMENT_TRANSFORMATION_CHANGED_REVIEW_REQUIRED'});
        continue;
      }
    }
    if(contract&&!newStage&&newRoot){
      failures.push({path,root,reason:'REVIEWED_ENVIRONMENT_STAGING_RUNTIME_MISSING'});
      continue;
    }
    if(contract&&(oldStage||oldRoot)&&!newStage&&!newRoot){
      failures.push({path,root,reason:'REVIEWED_ENVIRONMENT_RUNTIME_REMOVED'});
      continue;
    }
    if(!oldStage&&!newStage&&newRoot){failures.push({path,root,reason:'MISSING_STAGING_RUNTIME'});continue;}
    if(oldStage===newStage){
      // An unchanged staging file is not proof of a complete production package.
      // Reject inherited missing roots and new root-only changes, even when the
      // baseline was already divergent. An exact repair is eligible for promotion.
      if(newStage&&!newRoot)failures.push({path,root,reason:'MISSING_PRODUCTION_RUNTIME'});
      else if(newStage&&oldRoot!==newRoot){
        if(newRoot===newStage)promoted.push({path,root,mode:'identical'});
        else review.push({path,root,reason:'ROOT_ONLY_CHANGE_BREAKS_SHARED_RUNTIME_PARITY'});
      }else if(newStage&&newRoot!==newStage){
        review.push({path,root,reason:'INHERITED_DIVERGENT_RUNTIME_REQUIRES_FUNCTIONAL_REVIEW'});
      }
      continue;
    }
    if(!newStage){
      if(newRoot)failures.push({path,root,reason:'REMOVED_STAGING_RUNTIME_STILL_IN_PRODUCTION'});
      else promoted.push({path,root,mode:'removed'});
      continue;
    }
    if(!newRoot){failures.push({path,root,reason:'MISSING_PRODUCTION_RUNTIME'});continue;}
    if(newStage===newRoot){promoted.push({path,root,mode:'identical'});continue;}
    if(oldRoot===newRoot){failures.push({path,root,reason:'STALE_PRODUCTION_RUNTIME'});continue;}
    // Both versions changed but differ: without a reviewed transformation contract,
    // block promotion. A changed root hash alone is not functional parity.
    review.push({path,root,reason:'DIVERGENT_ENVIRONMENT_RUNTIME_REQUIRES_FUNCTIONAL_REVIEW'});
  }
  return {status:failures.length?'FAIL':review.length?'BLOCKED_DIVERGENT_RUNTIME':'PASS_STALE_OR_MISSING_GUARD_ONLY',changed:failures.length+review.length+promoted.length,failures,review,promoted,isolated,environmentReviewed};
}
function git(source,args){return execFileSync('git',['-C',source,...args],{encoding:'utf8',maxBuffer:32*1024*1024});}
export function tree(source,sha){
  assert.match(sha,sha40,'INVALID_AUDIT_SHA');
  const records=git(source,['ls-tree','-r','-z',sha]).split('\0').filter(Boolean),files=new Map();
  for(const record of records){
    const m=/^([0-9]+) (blob|commit) ([a-f0-9]{40})\t([\s\S]+)$/.exec(record);
    assert.ok(m,'INVALID_TREE_RECORD');
    // Bind file mode too, so symlinks/executable changes do not masquerade as equality.
    if(m[2]==='blob')files.set(m[4],m[1]+':'+m[3]);
  }
  return files;
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===resolve(process.argv[1])){
  try{
    const source=process.argv[2];assert.ok(source,'CANDIDATE_CHECKOUT_REQUIRED');
    const lock=readLock(),manifest=await readCurrentSite();
    assert.match(manifest.frontendSourceCommit,sha40,'LIVE_FRONTEND_SOURCE_REQUIRED');
    assert.equal(git(source,['rev-parse','HEAD']).trim(),lock.frontendSha,'CANDIDATE_SHA_MISMATCH');
    const report=auditPromotion(tree(source,manifest.frontendSourceCommit),tree(source,lock.frontendSha));
    console.log(JSON.stringify({live:manifest.businessVersion,baseline:manifest.frontendSourceCommit,candidate:lock.frontendSha,...report},null,2));
    if(report.failures.length)throw Error('PRODUCTION_PROMOTION_INCOMPLETE');
    if(report.review.length)throw Error('PRODUCTION_PROMOTION_FUNCTIONAL_REVIEW_REQUIRED');
  }catch(error){console.error(/^[A-Z0-9_]+$/.test(error?.message||'')?error.message:'PRODUCTION_PROMOTION_AUDIT_FAILED');process.exitCode=1;}
}
