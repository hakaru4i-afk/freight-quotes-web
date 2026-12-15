import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { assertHolderJob, assertLeaseBudget, awaitLegacyLease, PAGES_RESERVE_MS, readLease, sameLease, verifyPagesProof } from './locked-qa-checkpoint-lease.mjs';
import { digest, qaProject, qaFunction, readLock, requireCheck } from './locked-release.mjs';
import { captureRoot, live, stagingFiles } from './locked-pages-assets.mjs';
import { attestQaApi, createStagingPair, stagingIdentityAssets, stagingPairBytes, stagingPairFile, verifyActiveStagingPair, verifyServedAssets } from './locked-qa-runtime.mjs';
import { verifyRootFiles } from './locked-qa-pages-rollback.mjs';

export const target={frontendSha:'57fd98d54f3962551cfa94e00d4089b8187a9ce5',backendSha:'b6832573a74429cf3db7e40a269744cebf2e05dd'};
const checkpoint={frontendSha:'86de69c26830354251ff26f346e1a02afd93d4f6',backendSha:'8e71a8383503337061f1a11a06aabf74313a0da5'};
const sourceTree='900f9500c0ed2106ae26b86d32f5ff39cd944ec0';
const previousPairSha='ee86b91b2192ed8e8d69a5e9324a1f49550ad9e23d2c54872247d0ef43d6ae1c';
const rootManifestSha='756fa7a7e74edb21b6b741c782ced9810fd818912d1dcfe83427fd078a8984a3';
const deployment={project:qaProject,function:qaFunction,id:'0d4cedaf-3bcd-487b-b820-7b6a0b8d5a82',version:81,bundle:'d700f7a7a783d330c69653a32b5fe2419fac1b775625835c455a08bb3c4d207e'};
const providerProof={sourceCommit:checkpoint.backendSha,entrySha256:'3e507e5ca51b4b6eeb8ce0cd4062913bf1f7c9b05c1677bf54d6acdffa00985d',configSha256:'c763bbdc70830ca35a00587d5a4d6486f5b137445812d4e349ce3f5604d1729c',fqR01SchemaRequired:false,rfqSchemaRequired:false};
const receiptPath='test/'+stagingPairFile;
const git=(cwd,...args)=>execFileSync('git',['-C',cwd,...args],{encoding:'utf8'}).trim();
const rootOf=files=>({manifest:digest(files.get('production-release-manifest.json')),files:Object.fromEntries([...files].map(([n,b])=>[n,digest(b)]))});

export function authorizeCheckpoint({event,repository,ref,actor,triggeringActor,actorId,window,lock}){
 requireCheck(event==='workflow_dispatch'&&repository==='hakaru4i-afk/freight-quotes-web'&&ref==='refs/heads/main'&&actor==='hakaru4i-afk'&&triggeringActor===actor&&actorId==='349383214'&&window==='task25-shared-recovery','QA_CHECKPOINT_CONTEXT_DENIED');
 requireCheck(lock.frontendSha===target.frontendSha&&lock.backendSha===target.backendSha,'QA_CHECKPOINT_LOCK_CHANGED');
}
export function classifyCheckpoint(bytes,expected){
 if(bytes.equals(stagingPairBytes(expected)))return 'checkpoint';
 requireCheck(digest(bytes)===previousPairSha,'QA_CHECKPOINT_UNRELATED_PAGES');
 return 'observed-split';
}
async function liveBarrier({ allowLegacyPending = false } = {}){
 const base='https://'+qaProject+'.supabase.co/functions/v1/'+qaFunction;
 const get=async path=>{
  const r=await fetch(base+path,{method:'GET',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(10000)});
  requireCheck(r.ok,'QA_CHECKPOINT_LIVE_READBACK_FAILED');
  return r.json();
 };
 const [health,barrier]=await Promise.all([get('/health'),get('/api/backup-maintenance')]);
 requireCheck(health.ok===true&&health.projectRef===qaProject&&health.environment==='staging'&&health.qaRun==='rc20261110'&&
  health.backendSha===checkpoint.backendSha&&health.deploymentId===[qaProject,deployment.id,deployment.version].join('_')&&
  (health.qaDataSchema===undefined||health.qaDataSchema==='freight_qa_rc20261110'),
  'QA_CHECKPOINT_LIVE_IDENTITY_CHANGED');
 requireCheck(barrier.maintenance===true,'QA_CHECKPOINT_MAINTENANCE_CLOSED_GATE_REQUIRED');
 if (allowLegacyPending && health.legacyQaSchemaReady===false) return false;
 requireCheck(health.legacyQaSchemaReady===true,'QA_CHECKPOINT_LIVE_LEGACY_NOT_READY');
 return true;
}
async function fresh(frontend,token){
 await liveBarrier();
 requireCheck(git(frontend,'rev-parse','HEAD')===target.frontendSha&&git(frontend,'rev-parse','HEAD:test')===sourceTree,'QA_CHECKPOINT_TREE_CHANGED');
 requireCheck(stagingFiles(frontend).size===637,'QA_CHECKPOINT_ASSET_COUNT');
 const actual=await attestQaApi(checkpoint,providerProof,token,deployment);
 const pair=createStagingPair(checkpoint,actual,stagingIdentityAssets(frontend));
 const root=rootOf(await captureRoot());
 requireCheck(root.manifest===rootManifestSha,'QA_CHECKPOINT_PRODUCTION_ROOT_CHANGED');
 return {pair,root};
}
async function checkPages(frontend,plan){
 const targets=[...stagingFiles(frontend)];let n=0;
 await Promise.all(Array.from({length:6},async()=>{while(n<targets.length){const [path,bytes]=targets[n++];requireCheck((await live(path)).equals(bytes),'QA_CHECKPOINT_SERVED_ASSET:'+path);}}));
 await verifyActiveStagingPair(frontend,checkpoint,deployment,await verifyServedAssets(frontend));
 verifyRootFiles(await captureRoot(),plan.root);
}
export async function main([mode,frontend,pages,proofPath,leasePath],env){
 authorizeCheckpoint({event:env.GITHUB_EVENT_NAME,repository:env.GITHUB_REPOSITORY,ref:env.GITHUB_REF,actor:env.GITHUB_ACTOR,triggeringActor:env.GITHUB_TRIGGERING_ACTOR,actorId:env.GITHUB_ACTOR_ID,window:env.FQ_QA_CHECKPOINT_WINDOW,lock:readLock()});
 const scope={sha:env.GITHUB_SHA,runId:env.GITHUB_RUN_ID,attempt:env.GITHUB_RUN_ATTEMPT};
 requireCheck(/^[a-f0-9]{40}$/.test(scope.sha),'QA_CHECKPOINT_WORKFLOW_SHA_INVALID');
 const scoped=proof=>proof?.sha===scope.sha&&proof.runId===scope.runId&&proof.attempt===scope.attempt;
 if(mode==='await-legacy'){
  const lease=await awaitLegacyLease(env,{legacyReady:()=>liveBarrier({allowLegacyPending:true})});
  writeFileSync(leasePath,JSON.stringify({...scope,lease})+'\n',{flag:'wx'});
  return;
 }
 const previousBytes=mode==='prepare' ? null : readFileSync(proofPath);
 const previous=previousBytes ? JSON.parse(previousBytes) : null;
 if(previous) {
  requireCheck(scoped(previous)&&previous.kind==='qa-checkpoint-only'&&previous.productionAuthorized===false&&
    previous.apiMutationAuthorized===false,'QA_CHECKPOINT_PROOF_WRONG_RUN');
  requireCheck(previous.root.manifest===rootManifestSha,'QA_CHECKPOINT_PRODUCTION_ROOT_CHANGED');
 }
 if(mode==='verify-root'||mode==='verify-root-after'){
  verifyRootFiles(await captureRoot(),previous.root);
  await assertHolderJob(env);
  await liveBarrier();
  if(mode==='verify-root'){
   verifyPagesProof(JSON.parse(readFileSync(leasePath)),previous.lease,digest(previousBytes),env);
  } else {
   assertLeaseBudget(previous.lease,env,120_000);
  }
  return;
 }
 if(mode==='predeploy'||mode==='postdeploy'){
  await assertHolderJob(env);
  await liveBarrier();
  const actual=await readLease(env);
  requireCheck(sameLease(previous.lease,actual),'QA_CHECKPOINT_WORKING_LEASE_CHANGED');
  if(mode==='postdeploy'){
   assertLeaseBudget(actual,env,120_000);
   return;
  }
  assertLeaseBudget(actual,env,PAGES_RESERVE_MS);
  writeFileSync(leasePath,JSON.stringify({...scope,kind:'staging-checkpoint-before-pages',
   buildDigest:digest(previousBytes),lease:actual,checkedAt:Date.now()})+'\n',{flag:'wx'});
  return;
 }
 const pinned=mode==='prepare' ? JSON.parse(readFileSync(leasePath)) : previous;
 requireCheck(scoped(pinned),'QA_CHECKPOINT_PROOF_WRONG_RUN');
 const lease=pinned.lease;
 assertLeaseBudget(lease,env,mode==='prepare' ? PAGES_RESERVE_MS : 120_000);
 requireCheck(sameLease(lease,await readLease(env)),'QA_CHECKPOINT_WORKING_LEASE_CHANGED');
 await assertHolderJob(env);
 const current=await fresh(frontend,env.SUPABASE_ACCESS_TOKEN);
 const observed=classifyCheckpoint(await live(receiptPath),current.pair);
 if(mode==='prepare'){
  // Files are from the existing packageStage step. Only the test/ receipt is added.
  for(const [name,bytes] of stagingFiles(frontend))requireCheck(readFileSync(join(pages,name)).equals(bytes),'QA_CHECKPOINT_PACKAGE_DRIFT');
  verifyRootFiles(await captureRoot(),current.root);
  writeFileSync(join(pages,receiptPath),stagingPairBytes(current.pair),{flag:'wx'});
  requireCheck(sameLease(lease,await readLease(env)),'QA_CHECKPOINT_WORKING_LEASE_CHANGED');
  writeFileSync(proofPath,JSON.stringify({...current,lease,observed,kind:'qa-checkpoint-only',productionAuthorized:false,apiMutationAuthorized:false,...scope})+'\n',{flag:'wx'});
 } else if(mode==='verify'){
  requireCheck(previous.kind==='qa-checkpoint-only'&&previous.productionAuthorized===false&&previous.apiMutationAuthorized===false&&previous.runId===env.GITHUB_RUN_ID&&previous.attempt===env.GITHUB_RUN_ATTEMPT&&stagingPairBytes(previous.pair).equals(stagingPairBytes(current.pair)),'QA_CHECKPOINT_PROOF_WRONG_RUN');
  requireCheck(sameLease(previous.lease,lease),'QA_CHECKPOINT_WORKING_LEASE_CHANGED');
  requireCheck(observed==='checkpoint','QA_CHECKPOINT_NOT_LIVE');
  await checkPages(frontend,previous);
  await liveBarrier();
  requireCheck(sameLease(lease,await readLease(env)),'QA_CHECKPOINT_WORKING_LEASE_CHANGED');
  await assertHolderJob(env);
  assertLeaseBudget(lease,env,60_000);
  console.log('QA_CHECKPOINT_VERIFIED_NON_FQ_637_API_V81_NO_PRODUCTION');
 } else throw Error('QA_CHECKPOINT_UNKNOWN_MODE');
}
if(process.argv[1]?.endsWith('/locked-qa-shared-checkpoint.mjs')||process.argv[1]==='locked-qa-shared-checkpoint.mjs')await main(process.argv.slice(2),process.env);
