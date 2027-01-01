// Native, read-only admission for a protected, independently reviewed UI-only
// release. The actual publisher remains the existing locked Staging/release
// workflow; this module is never a second deployment route.
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {digest,qaProject,qaFunction,project,readCurrentSite,validateFrontendPlan,verifyFrontendProjection,web} from './locked-release.mjs';
import {manifestIdentity,readProtectedReview,requireReviewedBuilderInput} from './a04-release-contract.mjs';
import {tree} from './production-promotion-audit.mjs';
import {readFiles,live} from './locked-pages-assets.mjs';
import {attestQaApi} from './locked-qa-runtime.mjs';
import {existingQaPackage} from './locked-qa-package.mjs';
import {githubPagesRequest,readPagesControl} from './staging-pages-window.mjs';
import {PAGES_WRITER_WORKFLOWS,readPagesInventory} from './staging-pages-window-inventory.mjs';

const owner='hakaru4i-afk',ownerId=349383214,repositoryId=1437417858;
const sha40=/^(?!0{40}$)[a-f0-9]{40}$/;
const sha64=/^(?!0{64}$)[a-f0-9]{64}$/;
const meters=['github-hosted-minutes','github-artifact-bytes','supabase-edge-invocations',
  'supabase-egress','supabase-log-ingestion','supabase-storage'];
const maxAge=15*60*1000;
const exact=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&
  Object.keys(value).sort().join(',')===[...keys].sort().join(',');
const check=(ok,code)=>{if(!ok)throw Error('MAC_PREHOST_ORDINARY_'+code);};
const git=(dir,...args)=>execFileSync('git',['--no-replace-objects','-C',dir,...args],{
  encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:30000,maxBuffer:32*1024*1024}).trim();
const integer=v=>Number.isSafeInteger(v)&&v>=0;
const realOwner=v=>v?.id===ownerId&&v.login===owner;
const absolute=(control,frontend,backend)=>[control,frontend,backend].map(path=>resolve(path));

// This is a bounded, genuine Owner declaration from the GitHub/Supabase
// dashboards, equivalent in trust to the existing Owner472 declaration. It
// is not presented as an independent provider API response. The exact native
// Owner workflow dispatch, immutable source and zero-spend policy are checked
// separately by the existing native-source verifier.
export function verifyOrdinaryBudget(raw,lock,invocation,{now=Date.now(),minimums}={}){
  check(typeof raw==='string'&&Buffer.byteLength(raw)<=8192,'BUDGET_INPUT');
  let doc;try{doc=JSON.parse(raw);}catch{check(false,'BUDGET_JSON');}
  check(exact(doc,['schemaVersion','scope','frontendSha','backendSha','surface','spendCapMicros','meters'])&&
    doc.schemaVersion===1&&doc.scope==='owner-dashboard-observation'&&doc.frontendSha===lock.frontendSha&&
    doc.backendSha===lock.backendSha&&doc.surface===invocation.surface&&doc.spendCapMicros===0&&
    Array.isArray(doc.meters)&&doc.meters.length===meters.length&&exact(minimums,meters),'BUDGET_SCOPE');
  const rows=new Map(doc.meters.map(row=>[row?.name,row]));
  const expires=[];
  for(const name of meters){
    const row=rows.get(name);
    check(exact(row,['name','includedRemaining','plannedUpperBound','observedAt','periodEndsAt','observationSha256'])&&
      integer(row.includedRemaining)&&integer(row.plannedUpperBound)&&integer(minimums[name])&&minimums[name]>0&&
      row.plannedUpperBound>=minimums[name]&&row.includedRemaining>=row.plannedUpperBound&&
      sha64.test(row.observationSha256??''),'BUDGET_METER');
    const observed=Date.parse(row.observedAt),periodEnd=Date.parse(row.periodEndsAt);
    check(observed<=now&&now-observed<maxAge&&periodEnd>now,'BUDGET_STALE');
    expires.push(Math.min(observed+maxAge,periodEnd));
  }
  return {kind:'owner-dashboard-declaration',sha256:digest(raw),expiresAt:Math.min(...expires),
    planned:Object.fromEntries([...rows].map(([name,row])=>[name,row.plannedUpperBound]))};
}

export function resolveOrdinaryUi({control,lock,invocation,policy,inputs,now=Date.now()}){
  check(invocation.kind==='workflow_dispatch'&&invocation.attempt===1&&
    ['staging','release','isolated-e2e','backend-regression','release-stabilization'].includes(invocation.surface)&&
    (invocation.surface!=='staging'||invocation.mode==='STAGING ONLY')&&
    ![true,'true'].includes(inputs.owner_single_task_staging)&&![true,'true'].includes(inputs.owner_task_staging)&&
    ![true,'true'].includes(inputs.isolated_candidate)&&![true,'true'].includes(inputs.guarded_baseline_apply)&&
    !inputs.guarded_baseline_receipt&&(!inputs.diagnostic_mode||inputs.diagnostic_mode==='none')&&
    ![true,'true'].includes(inputs.initialize_standard_owner),'INVOCATION');
  check(policy?.ordinaryUi?.schemaVersion===1&&sha40.test(policy.ordinaryUi.issuerBlob??'')&&
    git(control,'rev-parse',invocation.checkout+':scripts/release/mac-ordinary-ui-admission.mjs')===policy.ordinaryUi.issuerBlob,
    'ISSUER_NOT_REVIEWED');
  const review=readProtectedReview(control,invocation.checkout,lock);
  const plan=validateFrontendPlan(lock,review);
  const budget=verifyOrdinaryBudget(inputs.ordinary_ui_budget,lock,invocation,{now,minimums:policy.ordinaryUi.minimums});
  return {review,plan,budget};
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

// Real, read-only provider metadata and health. Actual production publication
// further re-downloads the entire package and verifies old auth implementation.
export async function attestOrdinaryProductionApi(plan,manifest,token,{fetcher=fetch}={}){
  check(typeof token==='string'&&token.length>0,'PROVIDER_CREDENTIAL');
  const slug=plan.api.apiFunction;
  check(/^freight-api-release-[a-f0-9]{32}$/.test(slug),'PRODUCTION_SLUG');
  const url='https://api.supabase.com/v1/projects/'+project+'/functions/'+slug;
  const get=async(target,headers={})=>{
    const response=await fetcher(target,{headers,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000)});
    check(response.ok,'PROVIDER_READBACK');return response.json();
  };
  const headers={Authorization:'Bearer '+token};
  const [meta,health]=await Promise.all([get(url,headers),get('https://'+project+'.supabase.co/functions/v1/'+slug+'/health')]);
  check(meta?.slug===slug&&meta.status==='ACTIVE'&&meta.verify_jwt===false&&
    [project,meta.id,meta.version].join('_')===manifest.apiDeploymentId&&meta.version===manifest.backendApiVersion&&
    meta.ezbr_sha256===manifest.backendApiBundleSha256&&health?.ok===true&&
    health.projectRef===project&&health.environment==='production'&&health.deploymentId===manifest.apiDeploymentId&&
    health.backendSha===plan.api.backendSha&&health.frontendSha===plan.api.frontendSha&&
    health.apiFunction===slug&&health.release===plan.api.businessVersion&&health.contract==='carrier-remedy-v1','PRODUCTION_API_IDENTITY');
  const denial=await fetcher('https://'+project+'.supabase.co/functions/v1/'+slug+'/api/owner-register-execution?register=remarks',
    {redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000)});
  check(denial.status===403,'PRODUCTION_ANONYMOUS_ACCESS');
  const again=await get(url,headers);
  check(again.id===meta.id&&again.version===meta.version&&again.ezbr_sha256===meta.ezbr_sha256,'PRODUCTION_API_DRIFT');
  return {apiDeploymentId:manifest.apiDeploymentId,apiBundleSha256:meta.ezbr_sha256,anonymousDenied:true};
}

export async function attestOrdinaryStagingDenial(fetcher=fetch){
  const response=await fetcher('https://'+qaProject+'.supabase.co/functions/v1/'+qaFunction+'/api/owner-register-execution?register=remarks',
    {redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000)});
  check(response.status===401||response.status===403,'STAGING_ANONYMOUS_ACCESS');
  return true;
}

export async function attestOrdinaryUi({control,frontend,backend,lock,invocation,policy,inputs,source,env},
  deps={readCurrentSite,attestQaApi,attestOrdinaryProductionApi,attestOrdinaryStagingDenial,live,readPagesInventory,readPagesControl,githubPagesRequest}){
  [control,frontend,backend]=absolute(control,frontend,backend);
  const {plan,review,budget}=resolveOrdinaryUi({control,lock,invocation,policy,inputs});
  const cwd=process.cwd();process.chdir(control);
  try {
    const baseline=await deps.readCurrentSite();
    requireReviewedBuilderInput({workflowRoot:control,workflowSha:invocation.checkout,source:frontend,
      before:tree(frontend,baseline.frontendSourceCommit),after:tree(frontend,lock.frontendSha),manifest:baseline,lock});
    const candidateFiles=readFiles(frontend);
    verifyFrontendProjection(lock,baseline,candidateFiles,plan);
    if(invocation.writes){
      // Reserve at least both uncompressed Pages snapshots plus one 64 KiB
      // native receipt and per-entry ZIP overhead. Owner's full plan may be
      // larger: this floor never asserts that actual provider usage was seen.
      const bytes=[...candidateFiles.values()].reduce((n,file)=>n+file.length,0);
      const floor=2*bytes+candidateFiles.size*1024+65536;
      check(budget.planned['github-artifact-bytes']>=floor,'PAGES_ARTIFACT_BUDGET');
    }
    check(manifestIdentity(baseline)===review.baseline.manifestSha256,'BASELINE_DRIFT');
    check(git(backend,'rev-parse','HEAD')===lock.backendSha&&lock.backendSha===baseline.backendSourceCommit,'BACKEND_CHANGED');
    const qa=await deps.attestQaApi(lock,existingQaPackage(backend,lock),env.SUPABASE_ACCESS_TOKEN,plan.qa);
    const stagingAnonymousDenied=await deps.attestOrdinaryStagingDenial();
    const prod=await deps.attestOrdinaryProductionApi(plan,baseline,env.SUPABASE_ACCESS_TOKEN);
    const rawPair=await deps.live('test/active-runtime-pair.json');
    const pair=JSON.parse(rawPair);
    const expectedFrontend=invocation.surface==='staging'?baseline.frontendSourceCommit:lock.frontendSha;
    check(pair.environment==='staging'&&pair.productionAuthorized===false&&pair.frontendSha===expectedFrontend&&
      pair.backendSha===lock.backendSha&&pair.apiProject===qaProject&&pair.apiFunction===qaFunction&&
      pair.apiDeploymentId===[qaProject,qa.id,qa.version].join('_')&&pair.apiBundleSha256===qa.bundle,'STAGING_PAIR_DRIFT');
    // The ordinary Staging and release jobs perform the complete independent
    // Pages rollback/root readbacks before publication. Admission checks that
    // only the current serialized workflow can publish and no prior deploy is live.
    let pages=null;
    if(invocation.writes){
      verifyPublisherSourceLock(control,invocation.checkout);
      const github=deps.githubPagesRequest(env.GITHUB_TOKEN);
      const controlPlane=await deps.readPagesControl(github);
      check(controlPlane.reviewRuleId===null,'GUARDED_PAGES_WINDOW_ACTIVE');
      pages=await deps.readPagesInventory(github,{mainSha:invocation.checkout,requireOwnerReview:false,
        ordinaryRun:{id:invocation.runId,workflow:invocation.workflow}});
      check(pages.ordinaryRunId===invocation.runId,'PAGES_WINDOW_NOT_VERIFIED');
    }
    const newer=await deps.readCurrentSite();
    check(manifestIdentity(newer)===manifestIdentity(baseline)&&
      (await deps.live('test/active-runtime-pair.json')).equals(rawPair)&&Date.now()<budget.expiresAt,'LIVE_DRIFT_OR_QUOTA_EXPIRED');
    return {scope:'ordinary-interface-only-native',source,invocationSha256:invocation.invocationSha256,
      consumerRunId:invocation.runId,baselineSha256:manifestIdentity(baseline),qa,prod,stagingAnonymousDenied,
      stagingPairSha256:digest(rawPair),pages,budget,
      providerMutationsAuthorized:false,dataMutationAuthorized:false,productionAuthorized:false};
  } finally {process.chdir(cwd);}
}
