import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {digest,qaFunction,qaProject,qaRun,requireCheck,sha40,sha64} from './locked-release.mjs';
import {owner467CustodyScope,ownerSingleIntakeScope} from './locked-qa-owner-staging-lock.mjs';

const reviewPath = 'release/isolated-storage-rollback-review.v1.json';
const releaseRoot = fileURLToPath(new URL('../..', import.meta.url));
const fields = ['schemaVersion','scope','project','apiFunction','qaRun','frontendSha','backendSha',
  'apiDeploymentId','apiBundleSha256','entrySha256','configSha256'];

export function readGuardedStorageRollbackReview(root = releaseRoot) {
  const git = args => execFileSync('git',['-C',root,...args],{
    encoding:'utf8',maxBuffer:64*1024,stdio:['ignore','pipe','pipe'],
  }).trim();
  const head = git(['rev-parse','HEAD']);
  const entry = git(['ls-tree',head,'--',reviewPath]);
  requireCheck(/^100644 blob [a-f0-9]{40}\trelease\/isolated-storage-rollback-review\.v1\.json$/.test(entry),
    'QA_GUARDED_STORAGE_ROLLBACK_REVIEW_REQUIRED');
  try {
    git(['merge-base','--is-ancestor',head,'refs/remotes/origin/main']);
  } catch {
    throw Error('QA_GUARDED_STORAGE_ROLLBACK_PROTECTED_MAIN_REQUIRED');
  }
  return validateGuardedStorageRollbackReview(JSON.parse(git(['show',head+':'+reviewPath])));
}

export function validateGuardedStorageRollbackReview(review) {
  const [project,id,version,extra] = typeof review?.apiDeploymentId==='string' ?
    review.apiDeploymentId.split('_') : [];
  requireCheck(review && Object.keys(review).length===fields.length && fields.every(key=>Object.hasOwn(review,key)) &&
    review.schemaVersion===1 && review.scope==='isolated-storage-all-application-write-rollback' &&
    review.project===qaProject && review.apiFunction===qaFunction && review.qaRun===qaRun && project===qaProject &&
    /^[a-f0-9-]{36}$/.test(id??'') && /^[1-9][0-9]{0,14}$/.test(version??'') && extra===undefined &&
    [review.frontendSha,review.backendSha].every(value=>typeof value==='string'&&sha40.test(value)&&!/^0+$/.test(value)) &&
    [review.apiBundleSha256,review.entrySha256,review.configSha256].every(value=>typeof value==='string'&&sha64.test(value)),
  'QA_GUARDED_STORAGE_ROLLBACK_REVIEW_INVALID');
  return review;
}

// The reviewed active baseline must guard uploads and legacy deletions
// covered by the selected package. The review pins its actual served bytes;
// a Task2-only draft or the old unguarded archive cannot satisfy this contract.
export function requireGuardedStorageRollback(planned,snapshot,{origin,root=releaseRoot}={}) {
  const intake = Object.hasOwn(planned??{},'ownerIntakeWorkflowPinsSha256');
  const custody = Object.hasOwn(planned??{},'owner467CustodyPinsSha256');
  requireCheck(!(intake&&custody) && (!origin || (intake===(origin.scope===ownerSingleIntakeScope) &&
    custody===(origin.scope===owner467CustodyScope))), 'QA_GUARDED_STORAGE_ROLLBACK_SCOPE_MISMATCH');
  if(!intake&&!custody)return;
  const pin = custody ? planned.owner467CustodyPinsSha256 : planned.ownerIntakeWorkflowPinsSha256;
  requireCheck(sha64.test(pin),'QA_GUARDED_STORAGE_ROLLBACK_SCOPE_MISMATCH');
  requireCheck(planned.fqR01SchemaRequired===false,'QA_GUARDED_STORAGE_LEGACY_SCHEMA_REQUIRED');
  const review = readGuardedStorageRollbackReview(root);
  const previous = snapshot?.previous;
  const pair = snapshot?.pages?.pair;
  const files = snapshot?.files;
  requireCheck(previous?.slug===qaFunction && previous.status==='ACTIVE' && previous.verify_jwt===false &&
    [qaProject,previous.id,previous.version].join('_')===review.apiDeploymentId &&
    previous.ezbr_sha256===review.apiBundleSha256 && snapshot.health?.backendSha===review.backendSha &&
    snapshot.health.legacyQaSchemaReady===true && snapshot.health.fqR01SchemaReady===null &&
    pair?.environment==='staging' && pair.productionAuthorized===false && pair.apiProject===qaProject &&
    pair.apiFunction===qaFunction && pair.frontendSha===review.frontendSha && pair.backendSha===review.backendSha &&
    pair.apiDeploymentId===review.apiDeploymentId && pair.apiBundleSha256===review.apiBundleSha256 &&
    typeof files?.['index.ts']==='string' && typeof files?.['deno.json']==='string' &&
    digest(Buffer.from(files['index.ts'],'base64'))===review.entrySha256 &&
    digest(Buffer.from(files['deno.json'],'base64'))===review.configSha256,
  'QA_GUARDED_STORAGE_ROLLBACK_ACTIVE_BASELINE_REQUIRED');
}
