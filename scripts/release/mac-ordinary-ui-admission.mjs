// Native, read-only admission for a protected, independently reviewed UI-only
// release. The actual publisher remains the existing locked Staging/release
// workflow; this module is never a second deployment route.
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {digest,qaProject,qaFunction,project,readCurrentSite,validateFrontendPlan,web} from './locked-release.mjs';
import {manifestIdentity,readProtectedReview} from './a04-release-contract.mjs';
import {readFiles,live} from './locked-pages-assets.mjs';
import {attestQaApi} from './locked-qa-runtime.mjs';
import {existingQaPackage} from './locked-qa-package.mjs';
import {githubPagesRequest,readPagesControl} from './staging-pages-window.mjs';
import {PAGES_WRITER_WORKFLOWS,readPagesInventory} from './staging-pages-window-inventory.mjs';
import {verifyUiSourceScope} from './locked-candidate-source-scope.mjs';

const owner='hakaru4i-afk',ownerId=349383214,repositoryId=1437417858;
const sha40=/^(?!0{40}$)[a-f0-9]{40}$/;
const sha64=/^(?!0{64}$)[a-f0-9]{64}$/;
export const ordinaryTransportBounds=Object.freeze({pagesBytes:160*1024*1024,rollbackBytes:256*1024*1024,evidenceBytes:32*1024*1024,maxFiles:2000});
const maxReadbackAge=15*60*1000;
const exact=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&
  Object.keys(value).sort().join(',')===[...keys].sort().join(',');
const check=(ok,code)=>{if(!ok)throw Error('MAC_PREHOST_ORDINARY_'+code);};
const git=(dir,...args)=>execFileSync('git',['--no-replace-objects','-C',dir,...args],{
  encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:30000,maxBuffer:32*1024*1024}).trim();
const integer=v=>Number.isSafeInteger(v)&&v>=0;
const realOwner=v=>v?.id===ownerId&&v.login===owner;
const absolute=(control,frontend,backend)=>[control,frontend,backend].map(path=>resolve(path));

// Explicit visual-only release mode, not a quota declaration or a claim that
// billing was observed. Existing provider billing controls remain unchanged.
export function verifyOrdinaryMode(raw,policy){
  check(raw==='INTERFACE ONLY'&&policy?.schemaVersion===2&&
    exact(policy.bounds,Object.keys(ordinaryTransportBounds))&&
    Object.entries(ordinaryTransportBounds).every(([k,v])=>policy.bounds[k]===v),'INTERFACE_MODE');
  return {kind:'reviewed-bounded-ui-transport',...ordinaryTransportBounds,
    providerUsageObserved:false,providerBillingSettingsChanged:false,providerMutationsAuthorized:false};
}
export function resolveOrdinaryUi({control,lock,invocation,policy,inputs,now=Date.now()}){
  check(invocation.kind==='workflow_dispatch'&&invocation.attempt===1&&
    ['staging','release','isolated-e2e','backend-regression','release-stabilization'].includes(invocation.surface)&&
    (invocation.surface!=='staging'||invocation.mode==='STAGING ONLY')&&
    ![true,'true'].includes(inputs.owner_single_task_staging)&&![true,'true'].includes(inputs.owner_task_staging)&&
    ![true,'true'].includes(inputs.isolated_candidate)&&![true,'true'].includes(inputs.guarded_baseline_apply)&&
    !inputs.guarded_baseline_receipt&&(!inputs.diagnostic_mode||inputs.diagnostic_mode==='none')&&
    ![true,'true'].includes(inputs.initialize_standard_owner),'INVOCATION');
  check(policy?.ordinaryUi?.schemaVersion===2&&sha40.test(policy.ordinaryUi.issuerBlob??'')&&
    git(control,'rev-parse',invocation.checkout+':scripts/release/mac-ordinary-ui-admission.mjs')===policy.ordinaryUi.issuerBlob,
    'ISSUER_NOT_REVIEWED');
  const review=readProtectedReview(control,invocation.checkout,lock);
  const plan=validateFrontendPlan(lock,review);
  const bounds=verifyOrdinaryMode(inputs.ordinary_ui_mode,policy.ordinaryUi);
  return {review,plan,bounds};
}

// All current publishing workflows hold the same workflow-level concurrency
// group on their native dispatch, including both historical rollback publishers.
// Unknown workflow bytes or a competing live run/deployment block.
export function verifyPublisherSourceLock(control,mainSha){
  for(const workflow of PAGES_WRITER_WORKFLOWS){
    const source=git(control,'show',mainSha+':'+workflow.path);
    const block=/^concurrency:\n((?:^[ \t].*\n|^\s*#.*\n)+)/m.exec(source)?.[1];
    check(block&&block.includes('owner-portal-production-release')&&
      (workflow.path.endsWith('locked-qa-staging.yml')?
        block.includes("|| 'owner-portal-production-release' }}")&&block.includes('cancel-in-progress: false'):
       workflow.path.endsWith('owner-portal-release.yml')?
        block.includes("|| 'owner-portal-production-release' }}")&&block.includes("cancel-in-progress: \${{ github.event_name == 'pull_request' }}"):
        /^\s*group: owner-portal-production-release\s*$/m.test(block)&&block.includes('cancel-in-progress: false')),
      'PUBLISHER_LOCK');
  }
}

// The isolated QA job can read public health only. The protected github-pages
// job checks provider metadata, package bytes and auth before publishing.
export async function attestOrdinaryProductionApi(plan,manifest,{fetcher=fetch}={}){
  const slug=plan.api.apiFunction;
  check(/^freight-api-release-[a-f0-9]{32}$/.test(slug),'PRODUCTION_SLUG');
  const url='https://'+project+'.supabase.co/functions/v1/'+slug;
  const get=async path=>{
    const response=await fetcher(url+path,{method:'GET',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000)});
    check(response.ok,'PRODUCTION_HEALTH');return response.json();
  };
  const matches=health=>health?.ok===true&&
    health.projectRef===project&&health.environment==='production'&&health.deploymentId===manifest.apiDeploymentId&&
    health.backendSha===plan.api.backendSha&&health.frontendSha===plan.api.frontendSha&&
    health.apiFunction===slug&&health.release===plan.api.businessVersion&&health.contract==='carrier-remedy-v1';
  check(plan.api.apiDeploymentId===manifest.apiDeploymentId&&plan.api.backendApiVersion===manifest.backendApiVersion&&
    plan.api.backendApiBundleSha256===manifest.backendApiBundleSha256&&matches(await get('/health')),'PRODUCTION_API_IDENTITY');
  const denial=await fetcher(url+'/api/owner-register-execution?register=remarks',
    {method:'GET',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000)});
  check(denial.status===403,'PRODUCTION_ANONYMOUS_ACCESS');
  check(matches(await get('/health')),'PRODUCTION_API_DRIFT');
  return {scope:'public-health-and-anonymous-denial',apiDeploymentId:manifest.apiDeploymentId,anonymousDenied:true};
}

export async function attestOrdinaryStagingDenial(fetcher=fetch){
  const response=await fetcher('https://'+qaProject+'.supabase.co/functions/v1/'+qaFunction+'/api/owner-register-execution?register=remarks',
    {redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000)});
  check(response.status===401||response.status===403,'STAGING_ANONYMOUS_ACCESS');
  return true;
}

// Only fixed phase names and recognised failure classes reach the workflow log.
// Git stderr, provider bodies, paths, URLs and credential-bearing messages stay local.
export async function ordinaryPhase(phase, action) {
  try {
    return await action();
  } catch (error) {
    const message = error?.message ?? '';
    const code = error?.cause?.code ?? error?.code;
    let reason = 'FAILED';
    if (['TimeoutError','AbortError'].includes((error?.cause ?? error)?.name) || ['ETIMEDOUT','UND_ERR_CONNECT_TIMEOUT','UND_ERR_HEADERS_TIMEOUT','UND_ERR_BODY_TIMEOUT'].includes(code)) {
      reason = 'TIMEOUT';
    } else if (['ECONNRESET','ENOTFOUND','EAI_AGAIN','ECONNREFUSED','UND_ERR_SOCKET'].includes(code) ||
        ((error?.cause ?? error) instanceof TypeError && (error?.cause ?? error).message === 'fetch failed')) {
      reason = 'NETWORK';
    } else if (/^(?:LIVE_PAGES_METADATA_HTTP_|LOCKED_QA_HTTP_|OWNER_467_AUTHORIZER_READ_HTTP_|PAGES_HTTP_)[1-5]\d\d$/.test(message)) {
      reason = message.slice(-8);
    } else if (/^(?:UNCHANGED_SH92_[A-Z0-9_]+|CANDIDATE_[A-Z_]+|A04_[A-Z_]+|FRONTEND_[A-Z_]+|SERVED_QA_[A-Z_]+|STAGING_PAGES_(?:INVENTORY|WINDOW)_[A-Z_]+|EVIDENCE_[A-Z_]+|QA_UNCHANGED_API_SCOPE_REQUIRED|LIVE_PAGES_RELEASE_RECEIPT_MISMATCH|QA_LEGACY_SCHEMA_RUNTIME_NOT_READY)$/.test(message)) {
      reason = message;
    } else if (/^MAC_PREHOST_[A-Z0-9_]+$/.test(message)) {
      throw error;
    } else if (error instanceof SyntaxError) {
      reason = 'INVALID_JSON';
    } else if (error?.status != null || code === 'ENOENT') {
      reason = 'SOURCE_UNAVAILABLE';
    }
    throw Error('MAC_PREHOST_' + phase + '_' + reason);
  }
}

export async function readPagesResponse(url,options,fetcher=fetch) {
  const response=await fetcher(url,options);
  if(!response.ok)throw Error('PAGES_HTTP_'+response.status);
  return response;
}

export async function attestOrdinaryUi({control,frontend,backend,lock,invocation,policy,inputs,source,env},
  deps={readCurrentSite,attestQaApi,attestOrdinaryProductionApi,attestOrdinaryStagingDenial,live,readPagesInventory,readPagesControl,githubPagesRequest}){
  [control,frontend,backend]=absolute(control,frontend,backend);
  const {plan,review,bounds}=resolveOrdinaryUi({control,lock,invocation,policy,inputs});
  const startedAt=Date.now();
  const cwd=process.cwd();process.chdir(control);
  try {
    const baseline=await ordinaryPhase('SITE_BASELINE',()=>deps.readCurrentSite());
    const {verifyOrdinaryScope}=await import('./ordinary-ui-scope.mjs');
    const scope=await ordinaryPhase('SOURCE_SCOPE',()=>verifyOrdinaryScope({control,frontend,backend,lock,manifest:baseline,workflowSha:invocation.checkout}));
    const verifiedTree=await ordinaryPhase('UI_SOURCE',()=>verifyUiSourceScope(control,lock,lock.frontendSha,plan,baseline,deps.live));
    check(verifiedTree===source.frontendTree,'FRONTEND_TREE_DRIFT');
    const candidateFiles=await ordinaryPhase('FRONTEND_FILES',()=>readFiles(frontend));
    const bytes=[...candidateFiles.values()].reduce((n,file)=>n+file.length,0);
    check(bytes+candidateFiles.size*1024<=bounds.pagesBytes&&candidateFiles.size<=bounds.maxFiles,'PAGES_TRANSPORT_BOUND');
    check(manifestIdentity(baseline)===review.baseline.manifestSha256,'BASELINE_DRIFT');
    check(git(backend,'rev-parse','HEAD')===lock.backendSha&&lock.backendSha===baseline.backendSourceCommit,'BACKEND_CHANGED');
    const proof=await ordinaryPhase('QA_PACKAGE',()=>existingQaPackage(backend,lock));
    const qa=await ordinaryPhase('QA_API',()=>deps.attestQaApi(lock,proof,env.SUPABASE_ACCESS_TOKEN,plan.qa));
    const stagingAnonymousDenied=await ordinaryPhase('QA_DENIAL',()=>deps.attestOrdinaryStagingDenial());
    const prod=await ordinaryPhase('PRODUCTION_API',()=>deps.attestOrdinaryProductionApi(plan,baseline));
    const rawPair=await ordinaryPhase('STAGING_PAIR',()=>deps.live('test/active-runtime-pair.json'));
    const pair=await ordinaryPhase('STAGING_PAIR',()=>JSON.parse(rawPair));
    const expectedFrontend=invocation.surface==='staging'?baseline.frontendSourceCommit:lock.frontendSha;
    check(pair.environment==='staging'&&pair.productionAuthorized===false&&pair.frontendSha===expectedFrontend&&
      pair.backendSha===lock.backendSha&&pair.apiProject===qaProject&&pair.apiFunction===qaFunction&&
      pair.apiDeploymentId===[qaProject,qa.id,qa.version].join('_')&&pair.apiBundleSha256===qa.bundle,'STAGING_PAIR_DRIFT');
    // The ordinary Staging and release jobs perform the complete independent
    // Pages rollback/root readbacks before publication. Admission checks that
    // only the current serialized workflow can publish and no prior deploy is live.
    let pages=null;
    if(invocation.writes){
      await ordinaryPhase('PUBLISHER_LOCK',()=>verifyPublisherSourceLock(control,invocation.checkout));
      const github=deps.githubPagesRequest(env.GITHUB_TOKEN,readPagesResponse);
      const controlPlane=await ordinaryPhase('PAGES_CONTROL',()=>deps.readPagesControl(github));
      check(controlPlane.reviewRuleId===null,'GUARDED_PAGES_WINDOW_ACTIVE');
      pages=await ordinaryPhase('PAGES_INVENTORY',()=>deps.readPagesInventory(github,{mainSha:invocation.checkout,requireOwnerReview:false,
        ordinaryRun:{id:invocation.runId,workflow:invocation.workflow}}));
      check(pages.ordinaryRunId===invocation.runId,'PAGES_WINDOW_NOT_VERIFIED');
    }
    const newer=await ordinaryPhase('SITE_RECHECK',()=>deps.readCurrentSite());
    check(manifestIdentity(newer)===manifestIdentity(baseline)&&
      (await ordinaryPhase('PAIR_RECHECK',()=>deps.live('test/active-runtime-pair.json'))).equals(rawPair)&&Date.now()-startedAt<maxReadbackAge,'LIVE_DRIFT_OR_READBACK_EXPIRED');
    return {scope:'ordinary-interface-only-native',source,reviewedScope:scope,invocationSha256:invocation.invocationSha256,
      consumerRunId:invocation.runId,baselineSha256:manifestIdentity(baseline),qa,prod,stagingAnonymousDenied,
      stagingPairSha256:digest(rawPair),pages,bounds,
      providerMutationsAuthorized:false,dataMutationAuthorized:false,productionAuthorized:false};
  } finally {process.chdir(cwd);}
}
