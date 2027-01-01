import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {join,dirname,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {digest,frontendPlan,ghJson,isFrontendOnly,qaProject,qaFunction,readCurrentSite,requireCheck,verifyFrontendProjection} from './locked-release.mjs';
import {readQaStagingLock} from './locked-qa-owner-staging-lock.mjs';
import {assertQaBeforeDeploy,captureQaRollback,openRollback,qaRollbackProvider,requiresHistoricalQaRegion,requiresQaStagingRollback,restoreQaApi,sealRollback} from './locked-qa-rollback.mjs';
import {requireGuardedStorageRollback} from './locked-qa-protected-storage-rollback.mjs';
import {captureQaPages,packageQaRecovery,verifyQaRecoveredPages,verifyRootFiles,assertRecoverablePages} from './locked-qa-pages-rollback.mjs';
import {attestCurrentManualPublication,captureManualPublication,verifyManualPackage,verifyManualPublication} from './locked-qa-manual-staging.mjs';
import {task25} from './locked-qa-task25.mjs';
import {checkoutSha,runReceipt,readJson} from './locked-evidence-run.mjs';
import {captureRoot, readFiles, stagingFiles, live} from './locked-pages-assets.mjs';
export {captureRoot, stagingFiles, rootInventory, live} from './locked-pages-assets.mjs';
import {preflightQaSchema,attestQaApi,attestRuntime,verifyDownloadedPackage,createStagingPair,stagingIdentityAssets,stagingPairFile,stagingPairBytes} from './locked-qa-runtime.mjs';
import {buildQaApi,existingQaPackage,qaInputSha256,verifyQaPackageProof} from './locked-qa-package.mjs';
import {verifyFrontendStaging} from './locked-release-pages.mjs';
import {verifyExpectedDeployment} from './locked-qa-provenance.mjs';
import {requireReviewedBuilderInput} from './a04-release-contract.mjs';
import {tree} from './production-promotion-audit.mjs';
import {verifyOrdinaryScope} from './ordinary-ui-scope.mjs';
import {verifyServedScoring} from './locked-offer-scoring.mjs';
import {assertCandidateRuntimeScope,assertCandidateSourceScope,assertUnchangedSh92Backend,assertUnchangedSh92QaReadback,verifyUiSourceScope} from './locked-candidate-source-scope.mjs';

import {requiresRfqSchema,reviewedRfqSql,validateRfqStagingContext} from './locked-rfq-schema.mjs';

import {requiresFqR01Schema,validateFqR01Staging} from './locked-qa-fq-r01-schema.mjs';

const manifestName='production-release-manifest.json';
function assertStagingBackend(source,lock){
 if(isFrontendOnly(lock)&&lock.frontendSha==='e30df3503b8ec6d5c80009e3351059d057d12ca9')
  return assertUnchangedSh92Backend(source,lock);
 return assertCandidateSourceScope(source,lock.backendSha,'backend');
}
export async function packageStage(candidate,out,receipt,lock){
 checkoutSha(candidate,lock.frontendSha,{cleanPath:'test'});
 if(!isFrontendOnly(lock))assertCandidateSourceScope(candidate,lock.frontendSha,'frontend');
 const root=await captureRoot(),stage=stagingFiles(candidate);
 if (isFrontendOnly(lock)) {
  const baseline=JSON.parse(root.get(manifestName));
  const plan=verifyFrontendProjection(lock,baseline,readFiles(candidate));
  await verifyUiSourceScope('.',lock,lock.frontendSha,plan,baseline,live);
 }
 mkdirSync(out);
 for(const [name,bytes] of [...root,...stage,['.nojekyll',Buffer.alloc(0)]]){
  const dest=join(out,name);mkdirSync(dirname(dest),{recursive:true});writeFileSync(dest,bytes);
 }
 writeFileSync(receipt,JSON.stringify({...lock,productionManifestSha256:digest(root.get(manifestName)),rootAssets:root.size,stagingAssets:stage.size,productionAuthorized:false})+'\n',{flag:'wx'});
}
export async function assertRootUnchanged(receipt,lock,read=live){
 requireCheck(receipt.frontendSha===lock.frontendSha&&receipt.backendSha===lock.backendSha&&receipt.productionAuthorized===false,'STAGING_RECEIPT_LOCK_MISMATCH');
 const files=await captureRoot(read);
 requireCheck(digest(files.get(manifestName))===receipt.productionManifestSha256&&files.size===receipt.rootAssets,'PRODUCTION_ROOT_CHANGED');
 return files.size;
}
async function provider(url,token,options={}){
 const response=await fetch(url,{...options,headers:{Authorization:'Bearer '+token,...options.headers},redirect:'error',signal:AbortSignal.timeout(options.method==='POST'?180000:30000)});
 requireCheck(response.ok,'QA_PROVIDER_HTTP_'+response.status);
 return response;
}
async function verifyAnonymousDenial(lock) {
 const url=new URL('https://'+qaProject+'.supabase.co/functions/v1/'+qaFunction+'/api/owner-register-execution?register=remarks');
 if(requiresHistoricalQaRegion(lock))url.searchParams.set('forceFunctionRegion',task25.region);
 const denial=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(20000)});
 requireCheck(denial.status!==402,'QA_PROVIDER_HTTP_402');
 requireCheck(denial.status===401||denial.status===403,'QA_PRIVATE_REGISTER_ACCESS_NOT_DENIED');
}

// A signed-out GET cannot stand in for authenticated QA evidence.
export async function verifyPublicUiSession(fetcher=fetch) {
 const url='https://'+qaProject+'.supabase.co/functions/v1/'+qaFunction+'/api/session?forceFunctionRegion=eu-central-1';
 const response=await fetcher(url,{method:'GET',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(20000)});
 requireCheck(response.status===200,'UI_PUBLIC_SESSION_UNAVAILABLE');
 const session=await response.json();
 requireCheck(session.authenticated===false&&session.role==null&&!session.sessionToken,'UI_PUBLIC_SESSION_NOT_ANONYMOUS');
}

function assertQaFallbackRuntimeScope(snapshot) {
 const entry=snapshot.files?.['index.ts'];
 requireCheck(typeof entry==='string','QA_ROLLBACK_SNAPSHOT_REQUIRED');
 assertCandidateRuntimeScope(Buffer.from(entry,'base64'));
}

export async function deployQa(api,lock,proof,token,snapshot,origin){
 requireCheck(token,'QA_PROVIDER_CREDENTIAL_REQUIRED');
 requireCheck(!isFrontendOnly(lock),'FRONTEND_API_REDEPLOY_FORBIDDEN');
 requireCheck(requiresQaStagingRollback(lock),'QA_ROLLBACK_PAIR_REQUIRED');
 const entry=readFileSync(join(api,'index.ts'));
 requireCheck(proof.sourceCommit===lock.backendSha&&digest(entry)===proof.entrySha256&&
  digest(readFileSync(join(api,'deno.json')))===proof.configSha256,'QA_PACKAGE_LOCK_MISMATCH');
 assertCandidateRuntimeScope(entry);
 requireGuardedStorageRollback(proof,snapshot,{origin});
 const matchingSnapshot=snapshot&&JSON.stringify(snapshot.planned)===JSON.stringify(proof);
 if(matchingSnapshot)assertQaFallbackRuntimeScope(snapshot);
 const base='https://api.supabase.com/v1/projects/'+qaProject+'/functions/';
 const previous=await (await provider(base+qaFunction,token)).json();
 requireCheck(previous.slug===qaFunction&&previous.status==='ACTIVE'&&previous.verify_jwt===false,'EXISTING_ISOLATED_QA_REQUIRED');
 const matches=async metadata=>{
  const body=await provider(base+qaFunction+'/body',token,{headers:{Accept:'multipart/form-data'}});
  requireCheck(body.headers.get('content-type')?.startsWith('multipart/form-data;'),'QA_PACKAGE_READBACK_INVALID');
  await verifyDownloadedPackage(await body.formData(),api,metadata);
 };
 let same=false;try{await matches(previous);same=true;}catch(e){if(e.message!=='SERVED_QA_API_SOURCE_MISMATCH'&&e.message!=='UNEXPECTED_QA_API_DOWNLOAD_PART')throw e;}
 if(!same){
  requireCheck(matchingSnapshot,'QA_ROLLBACK_SNAPSHOT_REQUIRED');
  await assertQaBeforeDeploy(qaRollbackProvider(provider,token),snapshot);
  const form=new FormData();
  form.set('metadata',JSON.stringify({name:qaFunction,entrypoint_path:'index.ts',import_map_path:'deno.json',verify_jwt:false}));
  for(const name of ['index.ts','deno.json'])form.append('file',new Blob([readFileSync(join(api,name))],{type:'application/octet-stream'}),name);
  await provider(base+'deploy?slug='+encodeURIComponent(qaFunction),token,{method:'POST',body:form});
 }
 for(let i=0;i<18;i++){
  try{
   const deployment=await attestQaApi(lock,proof,token);
   await verifyAnonymousDenial(lock);
   console.log('ISOLATED_QA_DEPLOYED_AND_READ_BACK',deployment.version,deployment.bundle);
   return deployment;
  }catch(e){if(i===17||/\b[A-Z_]+HTTP_402\b/.test(e.message))throw e;await new Promise(done=>setTimeout(done,6000));}
 }
}

async function planQaRollback(source,api,snapshotFile,pages,lock,env){
 requireCheck(requiresQaStagingRollback(lock),'QA_ROLLBACK_PAIR_REQUIRED');
 assertStagingBackend(source,lock);
 const proof=isFrontendOnly(lock) ? existingQaPackage(source,lock) : buildQaApi(source,api,lock);
 const token=env.SUPABASE_ACCESS_TOKEN;
 requireCheck(token,'QA_PROVIDER_CREDENTIAL_REQUIRED');
 const snapshot=await captureQaRollback(qaRollbackProvider(provider,token),proof);
 if (isFrontendOnly(lock)) {
  verifyExpectedDeployment(frontendPlan(lock).qa, snapshot.previous);
  requireCheck(snapshot.health.backendSha===lock.backendSha &&
   digest(Buffer.from(snapshot.files['index.ts'],'base64'))===proof.entrySha256 &&
   digest(Buffer.from(snapshot.files['deno.json'],'base64'))===proof.configSha256,
   'QA_UNCHANGED_API_DRIFT');
 }
 if(isFrontendOnly(lock)&&lock.frontendSha==='e30df3503b8ec6d5c80009e3351059d057d12ca9'){
  assertUnchangedSh92QaReadback(snapshot,lock);
  assertUnchangedSh92Backend(source,lock);
 }else{
  assertQaFallbackRuntimeScope(snapshot);
  assertCandidateSourceScope(source,snapshot.health.backendSha,'backend');
 }
 snapshot.pages=await captureQaPages(snapshot);
 if (isFrontendOnly(lock)) {
  const baseline=await readCurrentSite();
  const pair=snapshot.pages.pair;
  requireCheck(pair.frontendSha===baseline.frontendSourceCommit &&
   digest(stagingPairBytes(pair))===baseline.assets['test/'+stagingPairFile] &&
   Object.entries(snapshot.pages.assets).every(([path,hash])=>baseline.assets[path]===hash),
   'FRONTEND_ROLLBACK_BASELINE_CHANGED');
  await verifyUiSourceScope('.',lock,pair.frontendSha,frontendPlan(lock),baseline,live);
 } else assertCandidateSourceScope('.',snapshot.pages.pair.frontendSha,'frontend');
 const origin=runReceipt(lock,'qa-staging');
 requireGuardedStorageRollback(proof,snapshot,{origin});
 snapshot.manualStaging=await captureManualPublication(pages,snapshot.pages.assets,token);
 writeFileSync(snapshotFile,sealRollback(snapshot,origin,token),{flag:'wx',mode:0o600});
 writeFileSync(join(dirname(snapshotFile),'rollback-origin.json'),JSON.stringify(origin)+'\n',{flag:'wx'});
 console.log('QA_ROLLBACK_SNAPSHOT_SEALED',snapshot.previous.version,snapshot.previous.ezbr_sha256);
}

async function prepareStagingApi(source,api,receipt,lock,env,snapshotFile) {
 assertStagingBackend(source,lock);
 const rfqRequired=requiresRfqSchema(source),fqR01Required=requiresFqR01Schema(source);
 if(fqR01Required)validateFqR01Staging(source,lock,env);
 if(rfqRequired){validateRfqStagingContext(lock,env);reviewedRfqSql(source,'staging');}
 // The QA credential is deliberately limited to Edge deployments. The approved QA migration
 // is applied separately; exact deployed bytes and a fixed restricted-role read-only check
 // must prove the live schema before staging Pages can be touched.
 const input=qaInputSha256(source,lock);
 requireCheck(requiresQaStagingRollback(lock),'QA_ROLLBACK_PAIR_REQUIRED');
 requireCheck(snapshotFile,'QA_ROLLBACK_SNAPSHOT_REQUIRED');
 const origin=runReceipt(lock,'qa-staging');
 const snapshot=openRollback(readFileSync(snapshotFile),origin,env.SUPABASE_ACCESS_TOKEN);
 requireCheck(snapshot.manualStaging?.scope==='manual-staging-publication','MANUAL_STAGING_PUBLICATION_PROOF_MISSING');
 const proof=verifyQaPackageProof(snapshot.planned,lock,input,rfqRequired,fqR01Required);
 // A UI update has no authority to deploy or restore an Edge Function.
 const deployment=isFrontendOnly(lock)
   ? await attestQaApi(lock,proof,env.SUPABASE_ACCESS_TOKEN,{
       id:snapshot.previous.id,version:snapshot.previous.version,bundle:snapshot.previous.ezbr_sha256})
   : await deployQa(api,lock,proof,env.SUPABASE_ACCESS_TOKEN,snapshot,origin);
 if (isFrontendOnly(lock)) await verifyAnonymousDenial(lock);
 writeFileSync(receipt,JSON.stringify({...runReceipt(lock,'qa-staging'),package:proof,deployment,manualStaging:snapshot.manualStaging,rfqSchema:{required:rfqRequired,verified:rfqRequired,mode:'isolated-runtime'},fqR01Schema:{required:fqR01Required,verified:fqR01Required,mode:'isolated-runtime'}})+'\n',{flag:'wx',mode:0o600});
}

function writeStagingPair(frontend,pages,receipt,lock) {
 const build=readJson(receipt),run=runReceipt(lock,'qa-staging');
 requireCheck(Object.entries(run).every(([key,value])=>build[key]===value)&&build.package?.sourceCommit===lock.backendSha,'QA_STAGING_BUILD_ATTEMPT_MISMATCH');
 checkoutSha(frontend,lock.frontendSha,{cleanPath:'test'});
 const assets=stagingIdentityAssets(frontend),packaged=stagingIdentityAssets(pages);
 for(const [name,bytes] of Object.entries(assets))requireCheck(bytes.equals(packaged[name]),'STAGING_PACKAGE_ASSET_MISMATCH:'+name);
 verifyManualPackage(frontend,pages,build.manualStaging);
 writeFileSync(join(pages,'test',stagingPairFile),stagingPairBytes(createStagingPair(lock,build.deployment,assets)),{flag:'wx'});
}

export async function verifyStagingApi(frontend,source,receipt,output,lock,env) {
 const ordinary=env.ORDINARY_UI_MODE==='INTERFACE ONLY';
 if(ordinary) {
  const inputs=readJson(env.GITHUB_EVENT_PATH).inputs;
  requireCheck(env.GITHUB_REF_PROTECTED==='true'&&env.GITHUB_RUN_ATTEMPT==='1'&&
   env.GITHUB_WORKFLOW_REF===env.GITHUB_REPOSITORY+'/.github/workflows/locked-qa-staging.yml@refs/heads/main'&&
   inputs?.confirmation==='STAGING ONLY'&&inputs.ordinary_ui_mode==='INTERFACE ONLY','ORDINARY_UI_STAGING_CONTEXT');
 }
 const plan=frontendPlan(lock);
 const baseline=plan?await readCurrentSite():null;
 if(plan)await verifyUiSourceScope('.',lock,lock.frontendSha,plan,baseline,live);
 else assertCandidateSourceScope(frontend,lock.frontendSha,'frontend');
 assertStagingBackend(source,lock);
 const build=readJson(receipt);
 const run=runReceipt(lock,'qa-staging');
 requireCheck(Object.entries(run).every(([key,value])=>build[key]===value),'QA_STAGING_BUILD_ATTEMPT_MISMATCH');
 const proof=verifyQaPackageProof(build.package,lock,qaInputSha256(source,lock),requiresRfqSchema(source),requiresFqR01Schema(source));
 const runtime=await attestRuntime(lock,frontend,proof,env.SUPABASE_ACCESS_TOKEN,build.deployment);
 const manualStaging=await verifyManualPublication(frontend,build.manualStaging,env.SUPABASE_ACCESS_TOKEN);
 const attestation={...runtime,...run,package:proof,manualStaging,generatedAt:runtime.observedAt};
 if (plan) {
  const readback=await verifyFrontendStaging(lock,baseline,readFiles(frontend));
  if(ordinary) {
   requireCheck(!run.scope,'ORDINARY_UI_STAGING_CONTEXT');
   const scope=verifyOrdinaryScope({control:process.cwd(),frontend,backend:source,lock,manifest:baseline,workflowSha:run.workflowSha});
   const scoringSha256=await verifyServedScoring(frontend,source,lock);
   await verifyAnonymousDenial(lock);
   const {verifyOrdinaryBrowser}=await import('./ordinary-ui-browser.mjs');
   const visual=await verifyOrdinaryBrowser({frontend,lock,plan});
   attestation.scope='ordinary-interface-only';
   attestation.productionAuthorized=false;
   attestation.dataMutationAuthorized=false;
   attestation.ordinaryUi={scope,visual,readback:{...readback,scoringSha256,anonymousDenied:true}};
   attestation.generatedAt=new Date().toISOString();
  } else await verifyPublicUiSession();
 } else requireCheck(!ordinary,'ORDINARY_UI_REVIEW_REQUIRED');
 writeFileSync(output,JSON.stringify(attestation)+'\n',{flag:'wx',mode:0o600});
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const [mode,a,b,c,d]=process.argv.slice(2),lock=readQaStagingLock();runReceipt(lock,'qa-staging');
 if(mode==='preflight'){
  checkoutSha(a,lock.backendSha,{ancestor:true,cleanPath:'src'});
  requireCheck(b,'CANDIDATE_SCOPE_FRONTEND_REQUIRED');
  checkoutSha(b,lock.frontendSha,{cleanPath:'test'});
  assertStagingBackend(a,lock);
  if(!isFrontendOnly(lock))assertCandidateSourceScope(b,lock.frontendSha,'frontend');
  const baseline=await readCurrentSite();
  if (isFrontendOnly(lock)) {
   // The protected workflow has full history. The candidate checkout only needs its locked commit.
   const workflowRoot=process.cwd();
   requireReviewedBuilderInput({workflowRoot,workflowSha:process.env.GITHUB_SHA,source:b,
    before:tree(workflowRoot,baseline.frontendSourceCommit),after:tree(b,lock.frontendSha),manifest:baseline,lock});
   const plan=verifyFrontendProjection(lock,baseline,readFiles(b));
   await verifyUiSourceScope(workflowRoot,lock,lock.frontendSha,plan,baseline,live);
  } else {
   requireCheck(lock.backendSha!==baseline.backendSourceCommit || lock.frontendSha===baseline.frontendSourceCommit,
    'FRONTEND_REVIEW_REQUIRED');
  }
  const catalogToken=process.env.FREIGHT_ISOLATED_CANDIDATE_LOCK==='true' ? process.env.FQ_TASK25_DB_READ_TOKEN||'' : undefined;
  console.log('ISOLATED_QA_SCHEMA_PREFLIGHT_PASS',JSON.stringify(await preflightQaSchema(a,process.env.SUPABASE_ACCESS_TOKEN,{lock,catalogToken})));
 }
 else if(mode==='package')await packageStage(a,b,c,lock);
 else if(mode==='verify-root')console.log('PRODUCTION_ROOT_UNCHANGED',await assertRootUnchanged(readJson(a),lock));
 else if(mode==='plan-rollback')await planQaRollback(a,b,c,d,lock,process.env);
 else if(mode==='prepare-api')await prepareStagingApi(a,b,c,lock,process.env,d);
 else if(mode==='rollback-api'){
  requireCheck(requiresQaStagingRollback(lock),'QA_ROLLBACK_PAIR_REQUIRED');
  const token=process.env.SUPABASE_ACCESS_TOKEN;
  const origin=readJson(b),active=runReceipt(lock,'qa-staging');
  const recovery=process.env.QA_RECOVERY_SOURCE_RUN;
  const expected=recovery||process.env.GITHUB_RUN_ID;
  requireCheck(origin.runId===expected&&origin.kind==='qa-staging'&&
   origin.frontendSha===lock.frontendSha&&origin.backendSha===lock.backendSha&&
   origin.scope===active.scope&&origin.taskIdentity===active.taskIdentity&&
   origin.dispatchDigest===active.dispatchDigest,'QA_RECOVERY_ORIGIN_MISMATCH');
  if(recovery){
   requireCheck(origin.attempt===process.env.QA_RECOVERY_SOURCE_ATTEMPT,'QA_RECOVERY_ATTEMPT_MISMATCH');
   const run=ghJson('repos/hakaru4i-afk/freight-quotes-web/actions/runs/'+recovery+'/attempts/'+origin.attempt,process.env.GH_TOKEN);
   requireCheck(String(run.id)===recovery&&String(run.run_attempt)===origin.attempt&&run.head_sha===origin.workflowSha&&
    run.head_branch==='main'&&run.event==='workflow_dispatch'&&run.path==='.github/workflows/locked-qa-staging.yml'&&
    run.repository?.full_name==='hakaru4i-afk/freight-quotes-web'&&run.actor?.login==='hakaru4i-afk'&&
    run.status==='completed'&&['failure','cancelled','timed_out'].includes(run.conclusion),'QA_RECOVERY_UNTRUSTED_ORIGIN');
  }else requireCheck(origin.workflowSha===process.env.GITHUB_SHA&&Number(origin.attempt)<=Number(process.env.GITHUB_RUN_ATTEMPT),'QA_RECOVERY_ATTEMPT_MISMATCH');
  const snapshot=openRollback(readFileSync(a),origin,token);
  if(isFrontendOnly(lock)) {
   const baseline=await readCurrentSite();
   requireCheck(snapshot.pages?.pair?.frontendSha===baseline.frontendSourceCommit,'FRONTEND_ROLLBACK_BASELINE_CHANGED');
   await verifyUiSourceScope('.',lock,snapshot.pages.pair.frontendSha,frontendPlan(lock),baseline,live);
  } else assertCandidateSourceScope('.',snapshot.pages?.pair?.frontendSha,'frontend');
  await assertRecoverablePages(snapshot.pages,lock);
  verifyRootFiles(await captureRoot(),snapshot.pages.root);
  let restored;
  if (isFrontendOnly(lock)) {
   const previous=snapshot.previous;
   await attestQaApi(lock,snapshot.planned,token,{id:previous.id,version:previous.version,bundle:previous.ezbr_sha256});
   restored=previous;
  } else {
   restored=await restoreQaApi(qaRollbackProvider(provider,token),snapshot,{origin});
  }
  const receipt=await packageQaRecovery(snapshot.pages,restored,c);
  writeFileSync(d,JSON.stringify(receipt)+'\n',{flag:'wx'});
  console.log('QA_PREVIOUS_API_AND_SCHEMA_VERIFIED',restored.version);
 }
 else if(mode==='verify-rollback-root')verifyRootFiles(await captureRoot(),readJson(a).root);
 else if(mode==='verify-rollback-pages')await verifyQaRecoveredPages(readJson(a));
 else if(mode==='write-pair')writeStagingPair(a,b,c,lock);
 else if(mode==='verify-api')await verifyStagingApi(a,b,c,d,lock,process.env);
 else if(mode==='verify-manual'){
  const {workflowSha,runId,attempt}=runReceipt(lock,'manual-staging');
  requireCheck(process.env.GITHUB_REF_PROTECTED==='true'&&process.env.GITHUB_ACTOR_ID==='349383214'&&attempt==='1'&&
    process.env.GITHUB_WORKFLOW_REF==='hakaru4i-afk/freight-quotes-web/.github/workflows/locked-qa-staging.yml@refs/heads/main',
  'MANUAL_STAGING_VERIFICATION_CONTEXT_DENIED');
  checkoutSha(a,workflowSha,{cleanPath:'test'});
  const manualStaging=await attestCurrentManualPublication(a,process.env.SUPABASE_ACCESS_TOKEN);
  writeFileSync(b,JSON.stringify({state:'CURRENT_MANUAL_STAGING_VERIFIED',runId,attempt,workflowSha,manualSourceCommit:workflowSha,
    manualStaging,observedAt:new Date().toISOString(),productionAuthorized:false})+'\n',{flag:'wx',mode:0o600});
 }
 else throw Error('UNKNOWN_LOCKED_STAGING_COMMAND');
}
