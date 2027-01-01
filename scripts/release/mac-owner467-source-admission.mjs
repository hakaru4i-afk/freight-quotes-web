import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {appendFileSync,readFileSync,writeFileSync,mkdirSync,statSync} from 'node:fs';
import {setGlobalProxyFromEnv} from 'node:http';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';
import {macBootstrapRulesAreExact,macBootstrapRulesRevision} from './mac-bootstrap-ref.mjs';
import {verifyRegistrationBudget,verifyRegistrationAllocation,registrationArtifactInventory,registrationArtifactBytes,registrationInventoryReport} from './mac-p001-registration-budget.mjs';
import {validateGuardedStorageRollbackReview} from './locked-qa-protected-storage-rollback.mjs';
import {reviewedOwnerSingleStagingIssuer} from './mac-owner-single-staging.mjs';
import {decodeOwner467Archive,downloadOwner467VerifiedArchive,readOwner467AuthenticatedJson} from './owner-467-external-authorizer.mjs';

const repo='hakaru4i-afk/freight-quotes-web', repoId=1437417858, owner='hakaru4i-afk', ownerId=349383214;
const branch='draft/owner-intake-existing-broker-v2', branchRef='refs/heads/'+branch, ruleset=30958260;
const bootstrapBase='759e3fbfaec651f6f53133ebc41aeb172ee18065';
const inspector='.github/workflows/inspect-qa-evidence.yml', inspectorId=419092833;
const pairWorkflow='.github/workflows/locked-qa-staging.yml', pairWorkflowId=430050506;
const witnessJob='Verify exact Owner 467 source on Mac', witnessTitle='Owner 467 Mac source / ';
const pairKind='owner467-git-source-selection', witnessKind='owner467-mac-source';
const sha=/^[a-f0-9]{40}$/, digestShape=/^[a-f0-9]{64}$/, receiptLifetime=3600000;
const backendPins=Object.freeze({
  backendMainSha:'5ea7f1904880d9a92403bd22b23412d1862e28ed',
  backendMainTree:'1015b021e717ac0aafc8da9d11e0c33b0745323a',
  adapterSha:'4bff33c231c82370c56ff9c18ecc79ce7e814c11',
  adapterTree:'3c46817849cd60cbdaf38f48db68b2c19185ae27',
});
const controllerFiles=[
  '.github/workflows/mac-prehost-admission.yml',inspector,pairWorkflow,
  'scripts/release/mac-owner467-source-admission.mjs','scripts/release/mac-owner467-pair-selection.mjs',
  'tests/locked-qa-checkpoint-lease.test.mjs','tests/locked-qa-package.test.mjs','tests/locked-qa-pages-rollback.test.mjs',
];
const custodyBase='6c4acb668161e73ef2e75861aef5c405f3837676';
const previousController='eb3193a79c23beb95c9358586632b425dbeeb51f';
const custodyBuildReview='release/owner-467-custody-build-review.v1.json';
const retryPredecessor='a1a698dd20d0d9effa115148a7622b96e9408c95';
const retryBase='8ce212723df219d13c6898877fbec2e03ad994e8';
const retainedRegistration='a28aaca981f72671b6e8de33a2dc5d16ad02abeb';
const controllerPath='scripts/release/mac-owner467-source-admission.mjs';
const guardedBaselineBase='70df6c1638996ab9641771ce1da8b4df8d0975c2';
const guardedBaselinePredecessor='4bb945395f88cf285a1e6a6fb087f915feceba6d';
const guardedBaselineControllerFiles=[
  controllerPath,'tests/mac-guarded-baseline-source-admission.test.mjs',
];
const guardedSmokeBase='c0756bf7badff36c8d28ceb7babebe15636203ed';
const guardedSmokePredecessor='6c8ee8ede0a806977e7f4f4752091418aefbb80e';
const guardedSmokeTest='tests/owner-portal-one-click-release.test.mjs';
const guardedSmokeControllerFiles=[...guardedBaselineControllerFiles,guardedSmokeTest];
// Independently approved, exact source-only adoption of existing ordinary
// release control review. It authorizes no Staging/Production effects.
const ordinaryBootstrapBase='6e5854098e6fd23506ef3526af44effca7eee014';
const ordinaryReviewedHead='6d4e05d07f639b4ce0f94dc4ff39c5b0b1e1a115';
const ordinaryReviewedTree='d54a585ee082cb4522d361c8bd462e858139ae1b';
const ordinaryPriorController='c07471689e7f53028ed01391679bec40ec58d45c';
const ordinaryBootstrapFiles=[controllerPath,'.github/workflows/mac-prehost-admission.yml','scripts/release/mac-prehost-admission.mjs','scripts/release/mac-ordinary-ui-admission.mjs','scripts/release/locked-candidate-source-scope.mjs'];
// This exact independently accepted P001 data/control registration is a
// source-only successor to the actually merged protected control revision.
const registrationBase='6e5854098e6fd23506ef3526af44effca7eee014';
const registrationReviewedHead='be8b7e5fd8b57e92473dbdc6594fa1a0666c79de';
const registrationReviewedTree='28745f95a42a33016f76677d1b7474417e7ea2f4';
const registrationPriorController='cd1ebe05788f0094f0303ac4cc9ba39cfb3c5f1b';
const registrationFiles=[controllerPath,inspector,'.github/workflows/mac-prehost-admission.yml','scripts/release/mac-prehost-admission.mjs','scripts/release/mac-ordinary-ui-admission.mjs','scripts/release/locked-candidate-source-scope.mjs','scripts/release/mac-p001-registration-budget.mjs','scripts/release/locked-release.mjs'];
const registrationData=Object.freeze({
  'release-lock.json':'7e39432d061ffed1c36c9031a2b07cec43667fd3',
  'release/production-reviews/e30df3503b8ec6d5c80009e3351059d057d12ca9/6cddebe066eebe6d1c07876d7349eae9acf023d2/contract.json':'2b2ae62953d974bdbbb977b5f5f57adf72d9b3ad',
  'release/production-reviews/e30df3503b8ec6d5c80009e3351059d057d12ca9/6cddebe066eebe6d1c07876d7349eae9acf023d2/evidence.md':'4610237cd62de4ec48a96763fa01ab7709e64793',
});
const ordinaryCallers=[
  '.github/actions-runtime-lock.json',
  '.github/workflows/actions-runtime-policy.yml','.github/workflows/controlled-sh59-publish.yml',
  '.github/workflows/isolated-qa-oidc-browser.yml','.github/workflows/issue47-staging-check.yml',
  '.github/workflows/locked-backend-regression.yml','.github/workflows/locked-qa-staging.yml',
  '.github/workflows/locked-release-readiness.yml','.github/workflows/owner-portal-release.yml',
  '.github/workflows/owner-three-registers-stage1.yml','.github/workflows/pr-quick-checks.yml',
  '.github/workflows/qa-publication-security.yml','.github/workflows/release-stabilization.yml',
];
const guardedBaselineFiles=Object.freeze({
  '.github/workflows/locked-qa-staging.yml':'6c13dccbd9ccb0ebb1ebba77a7747bba5a6e2135',
  '.github/workflows/owner-portal-release.yml':'4579ab889830de3b903870846cb2ca6080f15a18',
  '.github/workflows/owner-sh88-rollback.yml':'8e6daeb40e59cb54eddb4d6c698662809416a394',
  '.github/workflows/sh59-staging-only-pages.yml':'8f9a209f6a2d507baa6144a782a71d549b32a737',
  '.github/workflows/sh73-restore-previous-pages.yml':'33b1b816cf4e2c20c0b68c34155c97fa53fc405b',
  'scripts/release/mac-prehost-admission.mjs':'cd673d5c2a3f42cccb4ec887eee32d3c790269d9',
  'scripts/release/staging-guarded-baseline-plan.mjs':'ae3a66bf918f3f76e22aec6a2a0706245bc71a24',
  'scripts/release/staging-pages-window-inventory.mjs':'04c32eee25f49006339e73bbeff7d9cfb4f162b6',
  'scripts/release/staging-pages-window.mjs':'0528f1fd2abd8d85b657a45c516b2688703a04ef',
  'scripts/release/staging-qa-pat-window.mjs':'05aa665b00dee55d74629324dc8a389b5877e387',
  'tests/locked-qa-package.test.mjs':'7efe1813d791d695b0ee87fa939367bce8c04f49',
  'tests/staging-guarded-baseline-plan.test.mjs':'41cee4dfc154a5c0e78f27f7a6eeec0e1c57a041',
  'tests/staging-pages-window-inventory.test.mjs':'302a7e0a34167b1990e09a9ae5758d3254057ea8',
  'tests/staging-pages-window.test.mjs':'6fa8b190a1fc379ab9479f1a4c559263bde74f69',
  'tests/staging-qa-pat-window.test.mjs':'0fab825161bb7eb4ccc33044cb94bf3b5b5b8aa5',
});
const guardedBootstrapReview='release/guarded-baseline-bootstrap-review.v1.json';
const guardedBaselineBackendTree='3a58d6c8a3a68eea661e4fc329fd4a0ec68ae858';
const cutoffVerifier='scripts/release/staging-write-window-evidence.mjs';
const cutoffChannels=['auth','background','edge_functions','external_effects','management_sql','pg_cron','pg_net',
  'postgres_direct','postgres_pooler','postgrest','storage_http_rest','storage_http_signed_tus','storage_http_tus','storage_s3'];
const canonicalStageIssuer='.github/workflows/canonical-staging-alignment.yml';
const canonicalStageProof='Verify isolated Staging write window and issue receipt';
const admissionPolicy='release/reviewed-mac-prehost-admission.v1.json';
const rollbackReview='release/isolated-storage-rollback-review.v1.json';
const custodyStagePolicy=[admissionPolicy,rollbackReview].sort();
const guardedFollowOnFiles=[guardedBootstrapReview,rollbackReview,admissionPolicy];
const custodyCaller='.github/workflows/owner-467-external-dispatch.yml';
const custodyFiles=[
  custodyCaller,'.github/workflows/locked-qa-staging.yml',
  'scripts/release/locked-evidence-run.mjs','scripts/release/locked-qa-owner467-build.mjs',
  'scripts/release/locked-qa-owner-staging-lock.mjs','scripts/release/locked-qa-package.mjs',
  'scripts/release/locked-qa-protected-storage-rollback.mjs','scripts/release/locked-qa-provenance.mjs',
  'scripts/release/mac-owner-single-staging.mjs','scripts/release/mac-owner467-source-admission.mjs',
  'scripts/release/mac-prehost-admission.mjs','scripts/release/owner-467-external-authorizer.mjs',
  'scripts/release/owner-467-native-custody.mjs','tests/owner-467-native-custody.test.mjs',
];
const callerFiles=[
  '.github/actions-runtime-lock.json',
  '.github/workflows/actions-runtime-policy.yml','.github/workflows/controlled-sh59-publish.yml',
  '.github/workflows/issue47-staging-check.yml','.github/workflows/owner-three-registers-stage1.yml',
  '.github/workflows/pr-quick-checks.yml','.github/workflows/qa-publication-security.yml',
];
const installerFiles=Object.freeze({
  '.github/workflows/owner-467-runner-adapter-install.yml':'e11ea21245f68a5fd160d61672ed948df45b07b7',
  'scripts/release/owner-467-runner-adapter-install-cli.mjs':'a4a554e0220859b9adcff44f22e4b70ff899a8ad',
  'scripts/release/owner-467-runner-adapter-install-cli.test.mjs':'946bd4bf038ecb4b3ae9ad4c44e66d02ac1fbe65',
  'scripts/release/owner-467-runner-adapter-install-workflow.test.mjs':'35f4350ca4349a3e1328207472c2630f65b4fbac',
  'scripts/release/owner-467-runner-adapter-install.mjs':'b60aef43cc548f14abdcbfaee88bf007fff2fdd4',
  'scripts/release/owner-467-runner-adapter-replace.test.mjs':'9b342bebc2dd286cd83a6acf9eec104168f3cf83',
});
const check=(condition,error)=>{if(!condition)throw Error('OWNER467_SOURCE_'+error);};
const id=value=>Number.isSafeInteger(value)&&value>0;
const ownerIs=user=>user?.id===ownerId&&user.login===owner&&user.type==='User';
const repoIs=value=>value?.id===repoId&&value.full_name===repo;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export const subjectDigest=subject=>createHash('sha256').update(JSON.stringify(subject)).digest('hex');
const githubPath='/repos/'+repo;
// Known transient Node/Undici transport failures only. The existing bounded
// retry applies to read-only GET requests including the response-body stream.
const transientCodes=new Set(['EAI_AGAIN','ECONNRESET','ETIMEDOUT',
  'UND_ERR_SOCKET','UND_ERR_CONNECT_TIMEOUT','UND_ERR_HEADERS_TIMEOUT','UND_ERR_BODY_TIMEOUT']);
const safeError=(phase,detail)=>Error('OWNER467_SOURCE_'+phase+'_'+detail);

function transientReadError(error) {
  for(let depth=0; depth<4&&error; depth++,error=error.cause) {
    if(error.name==='TimeoutError'||error.name==='AbortError')return 'TIMEOUT';
    if(transientCodes.has(error.code))return error.code;
    // Fetch wraps transport failures in TypeError. Don't retry validation failures.
    if(error.name!=='TypeError')break;
  }
  return null;
}

export function sourceReaders(token,{fetcher=fetch,pause=delay}={}) {
  // One retry per failed GET, with at most two extra GETs for this admission.
  let remaining=2;
  async function get(phase,operation) {
    for(let attempt=0; ; attempt++) {
      try { return await operation(); }
      catch(error) {
        const transient=transientReadError(error);
        if(transient&&attempt===0&&remaining>0) {
          remaining--;
          await pause(250);
          continue;
        }
        if(transient)throw safeError(phase,transient);
        if(error?.message===safeError(phase,'LIMIT').message)throw error;
        const reason=/^OWNER_467_AUTHORIZER_READ_(HTTP_[1-5][0-9]{2}|JSON|LIMIT)$/.exec(error?.message??'');
        throw safeError(phase,reason?.[1]??'UNAVAILABLE');
      }
    }
  }
  const read=(route,phase)=>get(phase,()=>
    readOwner467AuthenticatedJson('https://api.github.com'+githubPath+route,token,fetcher));

  async function archive(artifact,phase,limit=65536) {
    const maxBytes=artifact.size_in_bytes;
    check(Number.isSafeInteger(maxBytes)&&maxBytes>0&&maxBytes<=limit,'ISSUER_ARTIFACT');
    try {
      return await downloadOwner467VerifiedArchive(artifact,token,(target,options)=>{
        const redirect=options.redirect==='manual';
        const hop=phase+(redirect?'_REDIRECT':'_BODY');
        check((options.method??'GET')==='GET','ARCHIVE_METHOD');
        return get(hop,async()=>{
          const response=await fetcher(target,{...options,signal:AbortSignal.timeout(10000)});
          if(redirect ? response.status!==302 : !response.ok) {
            throw Error('OWNER_467_AUTHORIZER_READ_HTTP_'+response.status);
          }
          if(redirect||!response.body)return response;
          // Keep reads within the retry boundary. Size and digest still pass
          // through the native verifier before any extraction or receipt use.
          let size=0;
          const chunks=[];
          for await(const part of response.body) {
            size+=part.byteLength;
            if(size>maxBytes)throw safeError(hop,'LIMIT');
            chunks.push(part);
          }
          return new Response(Buffer.concat(chunks,size),{status:response.status,headers:response.headers});
        });
      });
    } catch(error) {
      if(/^OWNER467_SOURCE_[A-Z0-9_]+$/.test(error?.message??''))throw error;
      const assertion=error?.code==='ERR_ASSERTION'&&error.message?.split('\n',1)[0];
      if(['SOURCE_ARTIFACT_DIGEST_MISMATCH','SOURCE_ARTIFACT_SIZE_MISMATCH'].includes(assertion)) {
        throw safeError(phase,assertion.slice('SOURCE_ARTIFACT_'.length));
      }
      throw safeError(phase,'INVALID_ARCHIVE');
    }
  }
  return {read,archive};
}

function git(directory,...args){
  try {
    return execFileSync('git',['--no-replace-objects','-C',directory,...args],
      {encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:45000,maxBuffer:4*1024*1024}).trim();
  } catch(error) {
    const phase=args[0]==='fetch'?'GIT_FETCH':args[0]==='ls-remote'?'GIT_LIVE_REF':'GIT_OBJECT';
    const reason=error?.code==='ETIMEDOUT'?'TIMEOUT':'UNAVAILABLE';
    throw Error('OWNER467_SOURCE_'+phase+'_'+reason);
  }
}

function checkRules(policy,active,explicit){
  check(policy?.id===ruleset&&policy.enforcement==='active'&&policy.source===repo&&policy.source_type==='Repository'&&
    policy.target==='branch'&&
    Object.keys(policy.conditions??{}).length===1&&Object.keys(policy.conditions?.ref_name??{}).length===2&&
    same(policy.conditions?.ref_name?.include,[branchRef])&&same(policy.conditions?.ref_name?.exclude,[])&&
    macBootstrapRulesAreExact(policy.rules),'FREEZE');
  // The Owner confirms the exact revision with an authenticated digest. An
  // Actions read token may omit bypass_actors, but may never report any bypass.
  check(same(policy.bypass_actors,[])||(!explicit&&!Object.hasOwn(policy,'bypass_actors')),'BYPASS');
  const actual=Array.isArray(active)&&active.filter(row=>row.ruleset_id===ruleset);
  check(actual&&actual.every(row=>row.ruleset_source===repo&&row.ruleset_source_type==='Repository')&&
    macBootstrapRulesAreExact(actual),'EFFECTIVE_FREEZE');
  return macBootstrapRulesRevision(policy);
}

export async function readSubject({directory,token,draft,read=sourceReaders(token).read,explicit=false,gitRead=git,prior=null}){
  const pulls='/pulls?'+new URLSearchParams({state:'open',base:'main',head:owner+':'+branch,per_page:'2'});
  const phase=prior===null?'SUBJECT':'FINAL_SUBJECT';
  const open=await read(pulls,phase+'_LIST');
  check(Array.isArray(open)&&open.length===1&&id(open[0].number)&&open[0].number!==624,'PR_UNIQUE');
  const number=open[0].number;
  const [pr,base,head,policy,active]=await Promise.all([
    read('/pulls/'+number,phase+'_PR'),read('/branches/main',phase+'_BASE'),
    read('/branches/'+encodeURIComponent(branch),phase+'_HEAD'),
    read('/rulesets/'+ruleset,phase+'_RULESET'),read('/rules/branches/'+encodeURIComponent(branch),phase+'_RULES'),
  ]);
  const revision=checkRules(policy,active,explicit);
  check(pr?.number===number&&pr.state==='open'&&pr.merged===false&&pr.draft===draft&&ownerIs(pr.user)&&
    repoIs(pr.base?.repo)&&repoIs(pr.head?.repo)&&pr.base.ref==='main'&&pr.head.ref===branch&&
    base?.name==='main'&&base.protected===true&&base.commit?.sha===pr.base.sha&&
    head?.name===branch&&head.protected===true&&head.commit?.sha===pr.head.sha&&
    [pr.base.sha,pr.head.sha,pr.merge_commit_sha].every(value=>sha.test(value??'')),'PR_REF');
  const origin=gitRead(directory,'remote','get-url','origin');
  check([ 'https://github.com/'+repo, 'https://github.com/'+repo+'.git' ].includes(origin),'ORIGIN');
  const ref='refs/pull/'+number+'/merge';
  let merge;
  if(prior===null){
    // Graph and tree comparisons need commit/tree objects, not historical file bytes.
    gitRead(directory,'fetch','--no-tags','--no-recurse-submodules','--depth=32','--filter=blob:none','origin',ref);
    merge=gitRead(directory,'rev-parse','FETCH_HEAD');
  }else{
    // Independently read the current exact ref again. The verified graph from
    // the first fetch is immutable; any changed or ambiguous ref is denied.
    check(prior.number===number&&prior.merge===pr.merge_commit_sha,'MERGE_REF_DRIFT');
    check(gitRead(directory,'ls-remote','--exit-code','--refs','origin',ref)===prior.merge+'\t'+ref,'MERGE_LIVE_REF');
    merge=prior.merge;
  }
  check(merge===pr.merge_commit_sha&&gitRead(directory,'show','-s','--format=%P',merge)===pr.base.sha+' '+pr.head.sha,
    'MERGE_REF');
  const tree=gitRead(directory,'rev-parse',merge+'^{tree}');
  check(tree===gitRead(directory,'rev-parse',pr.head.sha+'^{tree}'),'MERGE_TREE');
  return {number,base:pr.base.sha,head:pr.head.sha,merge,tree,ruleset,revision};
}

function blob(directory,commit,path){
  const entry=git(directory,'ls-tree',commit,'--',path);
  const match=/^100644 blob ([a-f0-9]{40})\t/.exec(entry);
  check(match,'FILE_MODE');
  return match[1];
}

function changedPaths(directory,base,head) {
  return git(directory,'diff','--name-only','--no-renames',base,head).split('\n').sort();
}

function gitBytes(directory,commit,path) {
  const object=blob(directory,commit,path);
  try {
    return execFileSync('git',['--no-replace-objects','-C',directory,'cat-file','blob',object],
      {stdio:['ignore','pipe','pipe'],timeout:15000,maxBuffer:1024*1024});
  } catch(error) {
    throw safeError('GIT_BLOB',error?.code==='ETIMEDOUT'?'TIMEOUT':'UNAVAILABLE');
  }
}

function isRetrySuccessor(directory,controller) {
  return git(directory,'show','-s','--format=%P',controller)===retryPredecessor;
}

function runtimeBindings(directory,base,oldController,controller,files=callerFiles) {
  const workflow='.github/workflows/mac-prehost-admission.yml';
  const from=repo+'/'+workflow+'@'+oldController, to=repo+'/'+workflow+'@'+controller;
  const [lockPath,...callers]=files;
  const lock=JSON.parse(gitBytes(directory,base,lockPath).toString('utf8'));
  check(Object.hasOwn(lock,from)&&!Object.hasOwn(lock,to),'CUSTODY_RUNTIME_LOCK');
  const digest=createHash('sha256').update(gitBytes(directory,controller,workflow)).digest('hex');
  const rebound=Object.fromEntries(Object.entries(lock).map(([key,value]) =>
    key===from ? [to,{path:workflow,sha256:digest}] : [key,value]));
  const result={[lockPath]:JSON.stringify(rebound,null,2)+'\n'};
  for(const path of callers) {
    const source=gitBytes(directory,base,path).toString('utf8');
    check(source.split(from).length===2,'CUSTODY_RUNTIME_CALLER');
    result[path]=source.replace(from,to);
  }
  return result;
}

function isGuardedBaselineSuccessor(directory,controller) {
  return git(directory,'show','-s','--format=%P',controller)===guardedBaselineBase;
}

function isGuardedSmokeSuccessor(directory,controller) {
  return git(directory,'show','-s','--format=%P',controller)===guardedSmokeBase;
}

function isOrdinaryBootstrapSuccessor(directory,controller) {
  return git(directory,'show','-s','--format=%P',controller)===ordinaryBootstrapBase;
}

function isRegistrationSuccessor(directory,controller) {
  return git(directory,'show','-s','--format=%P',controller)===registrationBase&&
    changedPaths(directory,registrationBase,controller).includes('scripts/release/mac-p001-registration-budget.mjs');
}
export function custodyRuntimeBindings(directory,controller) {
  check(sha.test(controller??''),'CUSTODY_CONTROLLER');
  if(isRegistrationSuccessor(directory,controller)) {
    check(same(changedPaths(directory,registrationBase,controller),[...registrationFiles].sort()),'REGISTRATION_CONTROLLER_SCOPE');
    check(git(directory,'rev-parse',registrationReviewedHead+'^{tree}')===registrationReviewedTree,'REGISTRATION_REVIEW_TREE');
    for(const path of registrationFiles.filter(path=>path!==controllerPath))
      check(blob(directory,controller,path)===blob(directory,registrationReviewedHead,path),'REGISTRATION_CONTROLLER_FILE');
    for(const [path,pin] of Object.entries(registrationData))
      check(blob(directory,registrationReviewedHead,path)===pin,'REGISTRATION_DATA_PIN');
    return runtimeBindings(directory,registrationReviewedHead,registrationPriorController,controller,ordinaryCallers);
  }
  if(isOrdinaryBootstrapSuccessor(directory,controller)) {
    check(same(changedPaths(directory,ordinaryBootstrapBase,controller),[...ordinaryBootstrapFiles].sort()),
      'ORDINARY_BOOTSTRAP_CONTROLLER_SCOPE');
    check(git(directory,'rev-parse',ordinaryReviewedHead+'^{tree}')===ordinaryReviewedTree,
      'ORDINARY_BOOTSTRAP_REVIEW_TREE');
    for(const path of ordinaryBootstrapFiles.filter(path=>path!==controllerPath))
      check(blob(directory,controller,path)===blob(directory,ordinaryReviewedHead,path),
        'ORDINARY_BOOTSTRAP_CONTROLLER_FILE');
    return runtimeBindings(directory,ordinaryReviewedHead,ordinaryPriorController,controller,ordinaryCallers);
  }
  if(isGuardedSmokeSuccessor(directory,controller)) {
    check(same(changedPaths(directory,guardedSmokeBase,controller),[...guardedSmokeControllerFiles].sort()),
      'GUARDED_SMOKE_CONTROLLER_DELTA');
    return runtimeBindings(directory,guardedSmokeBase,guardedSmokePredecessor,controller);
  }
  if(isGuardedBaselineSuccessor(directory,controller)) {
    check(same(changedPaths(directory,guardedBaselineBase,controller),[...guardedBaselineControllerFiles].sort()),
      'GUARDED_BASELINE_CONTROLLER_DELTA');
    return runtimeBindings(directory,guardedBaselineBase,guardedBaselinePredecessor,controller);
  }
  if(isRetrySuccessor(directory,controller)) {
    check(same(changedPaths(directory,retryPredecessor,controller),[controllerPath]),'RETRY_CONTROLLER_DELTA');
    return runtimeBindings(directory,retryBase,retryPredecessor,controller);
  }
  check(git(directory,'show','-s','--format=%P',controller)===custodyBase&&
    same(changedPaths(directory,custodyBase,controller),[...custodyFiles].sort()),'CUSTODY_CONTROLLER');
  return runtimeBindings(directory,custodyBase,previousController,controller);
}

function verifyGuardedMerge(directory,subject) {
  if(subject.merge!==subject.head) {
    check(git(directory,'show','-s','--format=%P',subject.merge)===subject.base+' '+subject.head&&
      git(directory,'rev-parse',subject.merge+'^{tree}')===git(directory,'rev-parse',subject.head+'^{tree}'),
    'GUARDED_BASELINE_MERGE');
  }
}

function verifyGuardedSource(directory,commit,controller) {
  const paths=isGuardedSmokeSuccessor(directory,controller)?guardedSmokeControllerFiles:guardedBaselineControllerFiles;
  for(const path of paths) {
    check(blob(directory,commit,path)===blob(directory,controller,path),'GUARDED_BASELINE_CONTROLLER_FILE');
  }
  for(const [path,pin] of Object.entries(guardedBaselineFiles)) {
    check(blob(directory,commit,path)===pin,'GUARDED_BASELINE_PAYLOAD_FILE');
  }
  for(const [path,contents] of Object.entries(custodyRuntimeBindings(directory,controller))) {
    check(gitBytes(directory,commit,path).equals(Buffer.from(contents)),'GUARDED_BASELINE_RUNTIME_FILE');
  }
}

function guardedSmokeSourceScope(directory,subject,controller,changes) {
  check(subject.base===guardedSmokeBase,'GUARDED_SMOKE_BASE');
  verifyGuardedMerge(directory,subject);
  check(same(changes,[...guardedSmokeControllerFiles,...callerFiles].sort()),'GUARDED_SMOKE_SCOPE');
  verifyGuardedSource(directory,subject.head,controller);
  return 'guarded-baseline-source';
}

function guardedBaselineSourceScope(directory,subject,controller,changes) {
  // A separate Owner review pins the immutable controller before Mac execution.
  check(subject.base===guardedBaselineBase,'GUARDED_BASELINE_BASE');
  verifyGuardedMerge(directory,subject);
  check(same(changes,[...guardedBaselineControllerFiles,...Object.keys(guardedBaselineFiles),...callerFiles].sort()),
    'GUARDED_BASELINE_SCOPE');
  verifyGuardedSource(directory,subject.head,controller);
  return 'guarded-baseline-source';
}

function exactKeys(record,keys) {
  return record&&typeof record==='object'&&!Array.isArray(record)&&
    same(Object.keys(record).sort(),[...keys].sort());
}

const nonzeroSha=(value,pattern)=>typeof value==='string'&&pattern.test(value)&&/[1-9a-f]/.test(value);
const controlIdentity=value=>typeof value==='string'&&/^[A-Za-z0-9_.:-]{1,100}$/.test(value);

function guardedBootstrapPolicy(directory,commit) {
  const review=JSON.parse(gitBytes(directory,commit,guardedBootstrapReview).toString('utf8'));
  const {issuer,baseline,target}=review;
  const releaseLock=JSON.parse(gitBytes(directory,guardedBaselineBase,'release-lock.json').toString('utf8'));
  const custodyLock=JSON.parse(gitBytes(directory,guardedBaselineBase,custodyBuildReview).toString('utf8'));
  const targetKeys=['frontendSha','frontendTree','backendSha','backendTree'];
  const withPackage=exactKeys(target,[...targetKeys,'entrySha256','configSha256']);
  check(exactKeys(review,['schemaVersion','issuerCommit','issuer','baseline','target'])&&review.schemaVersion===1&&
    nonzeroSha(review.issuerCommit,sha)&&baseline?.scope==='isolated-storage-legacy-predecessor'&&
    baseline.frontendSha===releaseLock.frontendSha&&baseline.backendSha===releaseLock.backendSha&&
    (exactKeys(target,targetKeys)||withPackage)&&target.frontendSha===custodyLock.frontendSha&&
    target.backendSha===custodyLock.backendSha&&target.backendTree===guardedBaselineBackendTree&&
    target.frontendTree===git(directory,'rev-parse',custodyLock.frontendSha+'^{tree}'),'GUARDED_BOOTSTRAP_PAIR');
  validateGuardedStorageRollbackReview({...baseline,scope:'isolated-storage-all-application-write-rollback'});
  check(!withPackage||(nonzeroSha(target.entrySha256,digestShape)&&nonzeroSha(target.configSha256,digestShape)&&
    target.entrySha256!==baseline.entrySha256),'GUARDED_BOOTSTRAP_PACKAGE');
  check(exactKeys(issuer,['workflowId','workflowPath','workflowBlob','jobName','proofStep','runner','sourceFiles',
    'controls','bootstrapControlId'])&&id(issuer.workflowId)&&
    typeof issuer.workflowPath==='string'&&/^\.github\/workflows\/[a-z0-9_-]+\.yml$/.test(issuer.workflowPath)&&
    nonzeroSha(issuer.workflowBlob,sha)&&[issuer.jobName,issuer.proofStep].every(
      value=>typeof value==='string'&&value.length>0&&value.length<=120)&&
    exactKeys(issuer.runner,['id','name'])&&id(issuer.runner.id)&&controlIdentity(issuer.runner.name)&&
    controlIdentity(issuer.bootstrapControlId)&&Array.isArray(issuer.sourceFiles)&&issuer.sourceFiles.length<=12&&
    new Set(issuer.sourceFiles.map(file=>file?.path)).size===issuer.sourceFiles.length&&
    issuer.sourceFiles.some(file=>file?.path===cutoffVerifier)&&issuer.sourceFiles.every(file=>
      exactKeys(file,['path','blob'])&&typeof file.path==='string'&&/^scripts\/release\/[a-z0-9_-]+\.mjs$/.test(file.path)&&
      nonzeroSha(file.blob,sha))&&exactKeys(issuer.controls,cutoffChannels)&&Object.values(issuer.controls).every(
      control=>exactKeys(control,['id','mode'])&&controlIdentity(control.id)&&
      ['provider_fence','sole_journal_ingress','verified_absent'].includes(control.mode)),'GUARDED_BOOTSTRAP_ISSUER');
  return review;
}

function guardedRollbackPolicy(directory,commit,bootstrap) {
  const rollback=validateGuardedStorageRollbackReview(JSON.parse(gitBytes(directory,commit,rollbackReview).toString('utf8')));
  const {target,baseline}=bootstrap;
  const [priorProject,priorId,priorVersion]=baseline.apiDeploymentId.split('_');
  const [project,apiId,version]=rollback.apiDeploymentId.split('_');
  check(rollback.frontendSha===target.frontendSha&&rollback.backendSha===target.backendSha&&
    project===priorProject&&apiId===priorId&&Number(version)>Number(priorVersion)&&
    rollback.apiBundleSha256!==baseline.apiBundleSha256&&rollback.entrySha256!==baseline.entrySha256&&
    (!Object.hasOwn(target,'entrySha256')||(rollback.entrySha256===target.entrySha256&&
      rollback.configSha256===target.configSha256)),'GUARDED_ROLLBACK_TARGET');
}

function guardedFollowOnScope(directory,subject,controller,changes) {
  check(changes.length===1&&guardedFollowOnFiles.includes(changes[0]),'GUARDED_REVIEW_SCOPE');
  check(git(directory,'show','-s','--format=%P',subject.head)===subject.base,'GUARDED_REVIEW_PARENT');
  verifyGuardedMerge(directory,subject);
  verifyGuardedSource(directory,subject.base,controller);
  for(const path of ['release-lock.json',custodyBuildReview,custodyCaller,inspector]) {
    check(blob(directory,subject.base,path)===blob(directory,guardedBaselineBase,path),'GUARDED_REVIEW_BASE');
  }
  const [path]=changes;
  if(path===guardedBootstrapReview) {
    check(!git(directory,'ls-tree',subject.base,'--name-only','--',path),'GUARDED_BOOTSTRAP_ALREADY_REVIEWED');
    guardedBootstrapPolicy(directory,subject.head);
    return 'guarded-baseline-bootstrap-review';
  }
  const bootstrap=guardedBootstrapPolicy(directory,subject.base);
  if(path===rollbackReview) {
    check(!git(directory,'ls-tree',subject.base,'--name-only','--',path),'GUARDED_ROLLBACK_ALREADY_REVIEWED');
    guardedRollbackPolicy(directory,subject.head,bootstrap);
    return 'guarded-baseline-rollback-review';
  }
  guardedRollbackPolicy(directory,subject.base,bootstrap);
  const before=JSON.parse(gitBytes(directory,subject.base,admissionPolicy).toString('utf8'));
  const after=JSON.parse(gitBytes(directory,subject.head,admissionPolicy).toString('utf8'));
  const issuer=reviewedOwnerSingleStagingIssuer(after?.surfaces?.['staging-owner-single']);
  check(before.schemaVersion===1&&before.surfaces&&!Object.hasOwn(before.surfaces,'staging-owner-single')&&
    issuer.workflowPath===canonicalStageIssuer&&issuer.jobName==='canonical'&&issuer.proofStep===canonicalStageProof&&
    same(after,{...before,surfaces:{...before.surfaces,'staging-owner-single':issuer}}),'GUARDED_STAGE_REGISTRY');
  return 'guarded-baseline-stage-registry';
}

function retryTransitionScope(directory,subject,controller,changes) {
  // Structural admission only. The Owner must independently approve and pin
  // the immutable successor before execution; this check is not that approval.
  git(directory,'merge-base','--is-ancestor',retryBase,subject.base);
  git(directory,'merge-base','--is-ancestor',retainedRegistration,subject.head);
  const withRegistration=subject.base===retryBase;
  if(!withRegistration) {
    git(directory,'merge-base','--is-ancestor',retainedRegistration,subject.base);
    check(same(changedPaths(directory,retryBase,subject.base),[custodyBuildReview]),'RETRY_BASE_DRIFT');
  }
  const expected=[controllerPath,...callerFiles,...(withRegistration?[custodyBuildReview]:[])].sort();
  check(same(changes,expected),'RETRY_SCOPE');
  check(blob(directory,subject.head,custodyBuildReview)===blob(directory,retainedRegistration,custodyBuildReview),
    'RETRY_REGISTRATION_DRIFT');
  for(const path of custodyFiles) {
    check(blob(directory,subject.base,path)===blob(directory,retryPredecessor,path)&&
      blob(directory,subject.head,path)===blob(directory,controller,path),'RETRY_CONTROLLER_SOURCE');
  }
  for(const [path,contents] of Object.entries(custodyRuntimeBindings(directory,controller))) {
    check(blob(directory,subject.base,path)===blob(directory,retryBase,path)&&
      gitBytes(directory,subject.head,path).equals(Buffer.from(contents)),'RETRY_RUNTIME_FILE');
  }
  return 'custody-retry-controller';
}

function ordinaryBootstrapScope(directory,subject,controller,changes) {
  check(subject.base===ordinaryBootstrapBase,'ORDINARY_BOOTSTRAP_BASE');
  verifyGuardedMerge(directory,subject);
  git(directory,'merge-base','--is-ancestor',ordinaryReviewedHead,subject.head);
  const expected=[...new Set([...changedPaths(directory,ordinaryBootstrapBase,ordinaryReviewedHead),...ordinaryBootstrapFiles])].sort();
  check(same(changes,expected),'ORDINARY_BOOTSTRAP_SCOPE');
  const bindings=custodyRuntimeBindings(directory,controller);
  for(const path of expected) {
    if(Object.hasOwn(bindings,path)) {
      check(gitBytes(directory,subject.head,path).equals(Buffer.from(bindings[path])),'ORDINARY_BOOTSTRAP_BINDING');
    } else {
      check(blob(directory,subject.head,path)===blob(directory,ordinaryBootstrapFiles.includes(path)?controller:ordinaryReviewedHead,path),
        'ORDINARY_BOOTSTRAP_PAYLOAD');
    }
  }
  return 'custody-ordinary-bootstrap-source';
}

function registrationScope(directory,subject,controller,changes) {
  check(subject.base===registrationBase,'REGISTRATION_BASE');
  verifyGuardedMerge(directory,subject);
  git(directory,'merge-base','--is-ancestor',registrationReviewedHead,subject.head);
  const expected=[...new Set([...changedPaths(directory,registrationBase,registrationReviewedHead),...registrationFiles])].sort();
  check(same(changes,expected),'REGISTRATION_SCOPE');
  const bindings=custodyRuntimeBindings(directory,controller);
  for(const path of expected){
    if(Object.hasOwn(bindings,path))check(gitBytes(directory,subject.head,path).equals(Buffer.from(bindings[path])),'REGISTRATION_BINDING');
    else check(blob(directory,subject.head,path)===blob(directory,registrationFiles.includes(path)?controller:registrationReviewedHead,path),'REGISTRATION_PAYLOAD');
  }
  for(const [path,pin] of Object.entries(registrationData))check(blob(directory,subject.head,path)===pin,'REGISTRATION_DATA_PIN');
  return 'custody-p001-source-registration';
}
export function sourceScope(directory,subject,controller){
  check(sha.test(controller??''),'CONTROLLER');
  git(directory,'merge-base','--is-ancestor',controller,subject.head);
  git(directory,'merge-base','--is-ancestor',subject.base,subject.head);
  const changes=changedPaths(directory,subject.base,subject.merge);
  if(isRegistrationSuccessor(directory,controller))return registrationScope(directory,subject,controller,changes);
  if(isOrdinaryBootstrapSuccessor(directory,controller)) {
    return ordinaryBootstrapScope(directory,subject,controller,changes);
  }
  const guardedSmoke=isGuardedSmokeSuccessor(directory,controller);
  const guardedBaseline=guardedSmoke||isGuardedBaselineSuccessor(directory,controller);
  if(guardedSmoke&&changes.includes(controllerPath)) {
    return guardedSmokeSourceScope(directory,subject,controller,changes);
  }
  if(guardedBaseline&&changes.includes(controllerPath)) {
    return guardedBaselineSourceScope(directory,subject,controller,changes);
  }
  if(guardedBaseline&&guardedFollowOnFiles.some(path=>changes.includes(path))) {
    return guardedFollowOnScope(directory,subject,controller,changes);
  }
  if(isRetrySuccessor(directory,controller)&&changes.includes(controllerPath)) {
    return retryTransitionScope(directory,subject,controller,changes);
  }
  if(subject.base===custodyBase) {
    const bindings=custodyRuntimeBindings(directory,controller);
    check(same(changes,[...custodyFiles,...callerFiles].sort()),'CUSTODY_SOURCE_SCOPE');
    for(const path of custodyFiles)check(blob(directory,subject.head,path)===blob(directory,controller,path),'CUSTODY_SOURCE_FILE');
    for(const [path,contents] of Object.entries(bindings)) {
      check(gitBytes(directory,subject.head,path).equals(Buffer.from(contents)),'CUSTODY_RUNTIME_FILE');
    }
    return 'custody-source';
  }
  const registration=changes.includes(custodyBuildReview);
  const stageRegistration=changes.includes(admissionPolicy);
  const reviewPaths=[...(registration?[custodyBuildReview]:[]),...(stageRegistration?custodyStagePolicy:[])].sort();
  if(reviewPaths.length&&same(changes,reviewPaths)) {
    git(directory,'merge-base','--is-ancestor',controller,subject.base);
    const bindings=custodyRuntimeBindings(directory,controller);
    for(const path of custodyFiles) {
      const pin=(guardedBaseline&&guardedBaselineFiles[path])||blob(directory,controller,path);
      check(blob(directory,subject.base,path)===pin,'CUSTODY_REGISTRATION_SOURCE');
    }
    for(const [path,contents] of Object.entries(bindings)) {
      check(gitBytes(directory,subject.head,path).equals(Buffer.from(contents)),'CUSTODY_RUNTIME_FILE');
    }
    const record=JSON.parse(gitBytes(directory,subject.head,custodyBuildReview).toString('utf8'));
    check(same(Object.keys(record).sort(),['backendSha','callerBlob','frontendSha','schemaVersion'])&&
      record.schemaVersion===1&&sha.test(record.frontendSha??'')&&
      (!registration || (record.frontendSha===subject.base&&
        !git(directory,'ls-tree',subject.base,'--name-only','--',custodyBuildReview)))&&
      /^(?!0{40}$)[a-f0-9]{40}$/.test(record.backendSha??'')&&
      record.callerBlob===blob(directory,record.frontendSha,custodyCaller)&&
      record.callerBlob===blob(directory,subject.head,custodyCaller),'CUSTODY_REGISTRATION');
    git(directory,'merge-base','--is-ancestor',record.frontendSha,subject.base);
    if(stageRegistration) {
      const before=JSON.parse(gitBytes(directory,subject.base,admissionPolicy).toString('utf8'));
      const after=JSON.parse(gitBytes(directory,subject.head,admissionPolicy).toString('utf8'));
      check(before.schemaVersion===1&&!Object.hasOwn(before.surfaces,'staging-owner-single')&&
        !git(directory,'ls-tree',subject.base,'--name-only','--',rollbackReview),'CUSTODY_STAGE_REGISTRATION');
      const issuer=reviewedOwnerSingleStagingIssuer(after.surfaces?.['staging-owner-single']);
      check(same(after,{...before,surfaces:{...before.surfaces,'staging-owner-single':issuer}}),
        'CUSTODY_STAGE_POLICY');
      validateGuardedStorageRollbackReview(JSON.parse(gitBytes(directory,subject.head,rollbackReview).toString('utf8')));
    }
    return 'custody-registration';
  }
  if(subject.base===bootstrapBase){
    check(same(changes,[...controllerFiles,...callerFiles].sort()),'CONTROLLER_SCOPE');
    for(const path of controllerFiles){
      check(blob(directory,subject.head,path)===blob(directory,controller,path),'CONTROLLER_FILE');
    }
    for(const path of callerFiles)blob(directory,subject.head,path);
    return 'controller';
  }
  git(directory,'merge-base','--is-ancestor',controller,subject.base);
  check(same(changes,Object.keys(installerFiles).sort()),'INSTALLER_SCOPE');
  for(const [path,pin] of Object.entries(installerFiles)){
    check(blob(directory,subject.head,path)===pin,'INSTALLER_FILE');
  }
  return 'installer';
}

function ownerRun(run,runId,workflowId,path,head,headBranch,now){
  const start=Date.parse(run?.run_started_at),end=Date.parse(run?.updated_at);
  check(run?.id===runId&&run.workflow_id===workflowId&&run.path===path&&run.event==='workflow_dispatch'&&
    run.head_sha===head&&run.head_branch===headBranch&&run.run_attempt===1&&
    run.status==='completed'&&run.conclusion==='success'&&repoIs(run.repository)&&repoIs(run.head_repository)&&
    ownerIs(run.actor)&&ownerIs(run.triggering_actor)&&start<=end&&end<=now&&now<start+receiptLifetime,'ISSUER_RUN');
  return start+receiptLifetime;
}

async function nativeArchive({read,archive,phase,run,jobName,steps,artifactName,member,artifactId,now,registration=false}){
  const path='/actions/runs/'+run.id;
  const [{jobs,total_count:jobCount},{artifacts,total_count:artifactCount}]=await Promise.all([
    read(path+'/attempts/1/jobs?per_page=50',phase+'_JOBS'),read(path+'/artifacts?per_page='+(registration?'10':'2'),phase+'_ARTIFACTS'),
  ]);
  check(Array.isArray(jobs)&&jobs.length===jobCount&&jobs.filter(job=>job.name===jobName).length===1&&
    Array.isArray(artifacts)&&artifacts.length===artifactCount&&artifactCount===(registration?4:1),'ISSUER_INVENTORY');
  const job=jobs.find(job=>job.name===jobName),artifact=artifacts.find(a=>a.name===artifactName);
  const registrationArtifacts=registration?registrationArtifactInventory(artifacts,run,now) : null;
  const start=Date.parse(run.run_started_at),end=Date.parse(run.updated_at);
  check(id(job.id)&&job.run_id===run.id&&job.run_attempt===1&&job.head_sha===run.head_sha&&
    job.status==='completed'&&job.conclusion==='success'&&job.runner_id===21&&job.runner_name==='freight-mac-web-qa'&&
    ['self-hosted','macOS','ARM64','freight-mac-qa'].every(label=>job.labels?.includes(label))&&
    jobs.every(other=>other===job||(other.status==='completed'&&other.conclusion==='skipped'))&&
    steps.every(name=>job.steps?.filter(step=>step.name===name&&step.conclusion==='success').length===1),'ISSUER_MAC_JOB');
  const registrationUploadTimes=registration?Object.fromEntries(Object.entries({
    'runtime-receipt':'Upload exact registration workflow receipt',
    'runtime-pages':'Upload exact registration Pages sample',
    'source-review-report':'Upload exact registration source report',
    'source-witness':'Upload exact registration source witness'
  }).map(([kind,name])=>{
    const step=job.steps.find(step=>step.name===name&&step.conclusion==='success');
    const begun=Date.parse(step?.started_at),done=Date.parse(step?.completed_at);
    check(begun>=start&&done>=begun&&done<=end&&done-begun<=60000,'REGISTRATION_UPLOAD_STEP_TIME');
    return [kind,{begun,done}];
  })):null;
  const origin=artifact.workflow_run;
  check(id(artifact.id)&&(artifactId===undefined||artifact.id===artifactId)&&artifact.name===artifactName&&
    artifact.expired===false&&id(artifact.size_in_bytes)&&artifact.size_in_bytes<=65536&&
    /^sha256:[a-f0-9]{64}$/.test(artifact.digest??'')&&origin?.id===run.id&&origin.head_sha===run.head_sha&&
    origin.head_branch===run.head_branch&&origin.repository_id===repoId&&origin.head_repository_id===repoId&&
    Date.parse(artifact.created_at)>=start&&Date.parse(artifact.created_at)<=end&&Date.parse(artifact.expires_at)>now,
    'ISSUER_ARTIFACT');
  const bytes=await archive(artifact,phase+'_ZIP');
  const digest=createHash('sha256').update(bytes).digest('hex');
  check(artifact.digest==='sha256:'+digest,'ISSUER_DIGEST');
  try {
    return {artifactId:artifact.id,digest,receipt:decodeOwner467Archive(bytes,member),registrationArtifacts,registrationUploadTimes};
  } catch(error) {
    throw safeError(phase+'_ZIP_DECODE',error?.code==='ETIMEDOUT'?'TIMEOUT':'INVALID');
  }
}

async function readPair({read,archive},subject,runId,artifactId,now){
  check(id(runId)&&id(artifactId),'PAIR_ID');
  const run=await read('/actions/runs/'+runId,'PAIR_RUN');
  const expires=ownerRun(run,runId,pairWorkflowId,pairWorkflow,subject.base,'main',now);
  const artifact=await nativeArchive({read,archive,phase:'PAIR',run,artifactId,now,jobName:'prepare-owner467-selection',
    steps:['Verify exact protected Git-only pair','Run actions/upload-artifact@b7c566a772e6b6bfb58ed0dc250532a479d7789f'],
    artifactName:'exact-source-selection-attempt-1',member:'selection-receipt.json'});
  const receipt=artifact.receipt;
  check(receipt?.kind===pairKind&&receipt.productionAuthorized===false&&receipt.runId===runId&&
    same(receipt.subject,subject)&&Object.entries(backendPins).every(([key,value])=>receipt[key]===value),'PAIR_RECEIPT');
  return {runId,artifactId,digest:artifact.digest,expires};
}

function actionContext(env){
  return env.GITHUB_ACTIONS==='true'&&env.GITHUB_REPOSITORY===repo&&env.GITHUB_REPOSITORY_ID===String(repoId)&&
    env.GITHUB_ACTOR===owner&&env.GITHUB_ACTOR_ID===String(ownerId)&&env.GITHUB_TRIGGERING_ACTOR===owner&&
    env.GITHUB_RUN_ATTEMPT==='1'&&id(Number(env.GITHUB_RUN_ID))&&
    env.RUNNER_ENVIRONMENT==='self-hosted'&&env.RUNNER_OS==='macOS'&&env.RUNNER_ARCH==='ARM64'&&
    process.platform==='darwin'&&process.arch==='arm64'&&env.HOME==='/Users/freight-qa';
}

async function issue(directory,inputs,env){
  const token=env.GITHUB_TOKEN, reads=sourceReaders(token);
  const runId=Number(env.GITHUB_RUN_ID);
  const controller=inputs.bootstrap_selection_binding;
  check(actionContext(env)&&env.GITHUB_EVENT_NAME==='workflow_dispatch'&&env.GITHUB_REF===branchRef&&
    env.GITHUB_REF_PROTECTED==='true'&&env.GITHUB_WORKFLOW_REF===repo+'/'+inspector+'@'+branchRef&&
    env.GITHUB_WORKFLOW_SHA===env.GITHUB_SHA&&inputs.mode==='diagnostics'&&!inputs.run_id&&
    env.GITHUB_JOB==='owner467-source-only'&&sha.test(controller??'')&&
    git(directory,'rev-parse','HEAD')===controller&&token,'DRAFT_ISSUER');
  const subject=await readSubject({directory,token,draft:true,read:reads.read});
  check(subject.head===env.GITHUB_SHA&&inputs.bootstrap_head_sha===subject.head&&inputs.bootstrap_base_sha===subject.base&&
    inputs.bootstrap_merge_sha===subject.merge&&inputs.bootstrap_ruleset_id===String(subject.ruleset)&&
    inputs.bootstrap_invocation_sha256===subjectDigest(subject),'OWNER_CONFIRMED_SUBJECT');
  const scope=sourceScope(directory,subject,controller);
  check(blob(directory,subject.head,inspector)===blob(directory,controller,inspector),'WITNESS_WORKFLOW');
  const now=Date.now();
  let pair=null;
  if(scope==='installer'){
    const run=Number(inputs.bootstrap_selection_run_id), artifact=Number(inputs.bootstrap_selection_artifact_id);
    check(String(run)===inputs.bootstrap_selection_run_id&&String(artifact)===inputs.bootstrap_selection_artifact_id,'PAIR_ID');
    pair=await readPair(reads,subject,run,artifact,now);
  }else{
    check(!inputs.bootstrap_selection_run_id&&!inputs.bootstrap_selection_artifact_id,'CONTROLLER_PAIR_UNEXPECTED');
  }
  check(same(await readSubject({directory,token,draft:true,read:reads.read,prior:subject}),subject),'PR_DRIFT');
  const observedAt=Date.now();
  const registration=scope==='custody-p001-source-registration';
  check(registration===Boolean(inputs.registration_budget),'REGISTRATION_BUDGET_REQUIRED');
  let reportSha256;
  if(registration){
    const quota=verifyRegistrationBudget(inputs.registration_budget,subject,observedAt);
    const reviewDir='release/production-reviews/e30df3503b8ec6d5c80009e3351059d057d12ca9/6cddebe066eebe6d1c07876d7349eae9acf023d2/';
    const review=JSON.parse(gitBytes(directory,subject.head,reviewDir+'contract.json'));
    const baseline='fca0c22ea9fa4f630dc72c3e4997a1cba9304e9a',candidate='e30df3503b8ec6d5c80009e3351059d057d12ca9';
    check(review.baseline?.frontendSha===baseline&&review.candidate?.frontendSha===candidate,'REGISTRATION_SOURCE_IDENTITY');
    // The 32-deep subject fetch proves the current proposal graph, not the
    // historical source pair. Read only the two exact immutable commits and
    // their trees when absent; do not claim shallow history proves ancestry.
    for(const source of [baseline,candidate]){
      let present=false;
      try{present=git(directory,'rev-parse','--verify',source+'^{commit}')===source;}catch{}
      if(!present)git(directory,'fetch','--no-tags','--no-recurse-submodules','--depth=1','--filter=blob:none','origin',source);
      check(git(directory,'rev-parse','--verify',source+'^{commit}')===source,'REGISTRATION_SOURCE_COMMIT');
      check(sha.test(git(directory,'rev-parse',source+'^{tree}')),'REGISTRATION_SOURCE_TREE');
    }
    const report=await registrationInventoryReport(directory,review,gitBytes(directory,subject.head,reviewDir+'evidence.md'));
    verifyRegistrationAllocation(quota,'source-review-report',report.length,Date.now());
    reportSha256=createHash('sha256').update(report).digest('hex');
    writeFileSync(join(env.RUNNER_TEMP,'production-source-inventory.json'),report,{flag:'wx',mode:0o600});
    const sample=join(env.RUNNER_TEMP,'sample-pages');mkdirSync(join(sample,'test'),{recursive:true});
    for(const [file,text] of [['receipt.txt','workflow receipt\n'],['sample-pages/index.html','public root\n'],['sample-pages/test/index.html','isolated staging\n'],['sample-pages/.hidden','excluded\n']])
      writeFileSync(join(env.RUNNER_TEMP,file),text,{flag:'wx',mode:0o600});
  }
  const bytes=Buffer.from(JSON.stringify({
    kind:witnessKind,scope,subject,controller,runId,pair,observedAt,productionAuthorized:false,
    ...(registration?{registrationBudget:inputs.registration_budget,registrationReportSha256:reportSha256}:{}),
  })+'\n');
  if(registration)verifyRegistrationAllocation(verifyRegistrationBudget(inputs.registration_budget,subject,observedAt),'source-witness',bytes.length,Date.now());
  writeFileSync(join(env.RUNNER_TEMP,'mac-prehost-evidence.json'),bytes,{mode:0o600,flag:'wx'});
}

async function sealRegistrationArtifacts(directory,env){
  const path=join(env.RUNNER_TEMP,'mac-prehost-evidence.json');
  const witness=JSON.parse(readFileSync(path,'utf8')),controller=git(directory,'rev-parse','HEAD'),runId=Number(env.GITHUB_RUN_ID);
  const {read,archive}=sourceReaders(env.GITHUB_TOKEN);
  check(actionContext(env)&&env.GITHUB_EVENT_NAME==='workflow_dispatch'&&env.GITHUB_REF===branchRef&&
    env.GITHUB_REF_PROTECTED==='true'&&env.GITHUB_WORKFLOW_REF===repo+'/'+inspector+'@'+branchRef&&env.GITHUB_JOB==='owner467-source-only'&&
    witness.scope==='custody-p001-source-registration'&&witness.controller===controller&&witness.runId===runId&&witness.subject.head===env.GITHUB_SHA,'REGISTRATION_SEAL_CONTEXT');
  const subject=await readSubject({directory,token:env.GITHUB_TOKEN,draft:true,read,prior:witness.subject});
  check(same(subject,witness.subject)&&sourceScope(directory,subject,controller)===witness.scope,'REGISTRATION_SEAL_DRIFT');
  const run=await read('/actions/runs/'+runId,'REGISTRATION_SEAL_RUN');
  check(run?.id===runId&&run.workflow_id===inspectorId&&run.path===inspector&&run.event==='workflow_dispatch'&&
    run.head_sha===subject.head&&run.head_branch===branch&&run.run_attempt===1&&run.status==='in_progress'&&ownerIs(run.actor)&&ownerIs(run.triggering_actor),'REGISTRATION_SEAL_RUN');
  let inventory=await read('/actions/runs/'+runId+'/artifacts?per_page=10','REGISTRATION_SEAL_ARTIFACTS');
  // Upload actions can finish before the provider inventory is visible.
  // One bounded reread only when no unexpected artifact is present.
  if(Array.isArray(inventory.artifacts)&&inventory.artifacts.length<3&&inventory.artifacts.every(a=>['registration-runtime-receipt','registration-runtime-pages','registration-source-report'].includes(a.name))){
    await delay(1000);
    inventory=await read('/actions/runs/'+runId+'/artifacts?per_page=10','REGISTRATION_SEAL_ARTIFACTS');
  }
  check(inventory.total_count===inventory.artifacts?.length,'REGISTRATION_SEAL_INVENTORY');
  const items=registrationArtifactInventory(inventory.artifacts,run,Date.now(),{includeWitness:false});
  const expected={'runtime-receipt':env.REGISTRATION_RECEIPT_ID,'runtime-pages':env.REGISTRATION_PAGES_ID,'source-review-report':env.REGISTRATION_REPORT_ID};
  for(const [kind,item] of Object.entries(items)){
    check(String(item.id)===expected[kind],'REGISTRATION_UPLOAD_ID');
    const actual=inventory.artifacts.find(a=>a.id===item.id);
    // Verify actual ZIP bytes/digest and exact provider-reported compressed size.
    await archive(actual,'REGISTRATION_'+kind.toUpperCase().replaceAll('-','_'),kind==='source-review-report'?4194304+65536:65536);
  }
  const quota=verifyRegistrationBudget(witness.registrationBudget,subject,witness.observedAt);
  const report=readFileSync(join(env.RUNNER_TEMP,'production-source-inventory.json'));
  check(createHash('sha256').update(report).digest('hex')===witness.registrationReportSha256,'REGISTRATION_REPORT_DRIFT');
  witness.registrationArtifacts=items;
  const bytes=Buffer.from(JSON.stringify(witness)+'\n');
  verifyRegistrationAllocation(quota,'source-witness',bytes.length,Date.now());
  writeFileSync(path,bytes,{flag:'w',mode:0o600});
}
async function verifyRegistrationConsumer(read,subject,witness,env){
  const id=Number(env.GITHUB_RUN_ID);
  const run=await read('/actions/runs/'+id,'REGISTRATION_CONSUMER');
  const ids=new Map([[426034081,'.github/workflows/pr-quick-checks.yml'],[432621338,'.github/workflows/actions-runtime-policy.yml'],
    [425176465,'.github/workflows/controlled-sh59-publish.yml'],[405893085,'.github/workflows/issue47-staging-check.yml'],
    [426294160,'.github/workflows/owner-three-registers-stage1.yml'],[409623923,'.github/workflows/qa-publication-security.yml'],
    [426860313,'.github/workflows/owner-portal-release.yml']]);
  check(run?.id===id&&ids.get(run.workflow_id)===run.path&&run.event==='pull_request'&&run.run_attempt===1&&
    [subject.head,subject.merge].includes(run.head_sha)&&ownerIs(run.actor)&&ownerIs(run.triggering_actor)&&
    repoIs(run.repository)&&repoIs(run.head_repository)&&Date.parse(run.created_at)>=witness.observedAt,'REGISTRATION_CONSUMER');
  const query=new URLSearchParams({event:'pull_request',head_sha:run.head_sha,
    created:'>='+new Date(witness.observedAt).toISOString().replace(/\.\d{3}Z$/,'Z'),per_page:'20'});
  const list=await read('/actions/workflows/'+run.workflow_id+'/runs?'+query,'REGISTRATION_CONSUMER_LIST');
  check(Array.isArray(list.workflow_runs)&&list.total_count===list.workflow_runs.length&&list.workflow_runs.length===1&&
    list.workflow_runs[0].id===id,'REGISTRATION_CONSUMER_UNIQUE');
}
async function verify(directory,controller,event,env){
  const token=env.GITHUB_TOKEN, reads=sourceReaders(token), {read,archive}=reads, now=Date.now();
  check(actionContext(env)&&env.GITHUB_EVENT_NAME==='pull_request'&&event.action==='ready_for_review'&&
    git(directory,'rev-parse','HEAD')===controller&&token,'REVIEW_CONTEXT');
  const subject=await readSubject({directory,token,draft:false,read});
  check(event.number===subject.number&&event.pull_request?.number===subject.number&&
    event.pull_request.head.sha===subject.head&&event.pull_request.base.sha===subject.base&&
    env.GITHUB_SHA===subject.merge&&env.GITHUB_REF==='refs/pull/'+subject.number+'/merge','REVIEW_SUBJECT');
  const scope=sourceScope(directory,subject,controller);
  const title=witnessTitle+subjectDigest(subject);
  const query=new URLSearchParams({branch,event:'workflow_dispatch',status:'success',head_sha:subject.head,
    created:'>='+new Date(now-receiptLifetime).toISOString().replace(/\.\d{3}Z$/,'Z'),per_page:'20'});
  const inventory=await read('/actions/workflows/'+inspectorId+'/runs?'+query,'WITNESS_INDEX');
  check(Array.isArray(inventory.workflow_runs)&&inventory.total_count===inventory.workflow_runs.length&&
    inventory.workflow_runs.length<=20,'WITNESS_LIST');
  const matches=inventory.workflow_runs.filter(run=>run.display_title===title);
  check(matches.length===1&&id(matches[0].id)&&matches[0].id!==Number(env.GITHUB_RUN_ID),'WITNESS_UNIQUE');
  const runId=matches[0].id;
  const run=await read('/actions/runs/'+runId,'WITNESS_RUN');
  const expires=ownerRun(run,runId,inspectorId,inspector,subject.head,branch,now);
  check(run.display_title===title&&blob(directory,run.head_sha,inspector)===blob(directory,controller,inspector),
    'WITNESS_WORKFLOW');
  const registration=scope==='custody-p001-source-registration';
  const artifact=await nativeArchive({read,archive,phase:'WITNESS',run,now,jobName:witnessJob,registration,
    steps:['Verify and seal the exact Owner 467 source',...(registration?['Verify fresh registration workflow receipt budget','Upload exact registration workflow receipt','Verify fresh registration Pages sample budget','Upload exact registration Pages sample','Verify fresh registration source report budget','Upload exact registration source report','Download exact registration workflow receipt','Download exact registration Pages sample','Download exact registration source report','Verify native registration artifact roundtrip bytes','Seal exact native registration artifact identities','Recheck fresh P001 source receipt budget before upload','Upload exact registration source witness']:['Run actions/upload-artifact@b7c566a772e6b6bfb58ed0dc250532a479d7789f'])],
    artifactName:'mac-prehost-evidence',member:'mac-prehost-evidence.json'});
  const witness=artifact.receipt;
  check(witness?.kind===witnessKind&&witness.productionAuthorized===false&&witness.scope===scope&&
    witness.runId===runId&&witness.controller===controller&&same(witness.subject,subject)&&
    id(witness.observedAt)&&witness.observedAt>=Date.parse(run.run_started_at)&&
    witness.observedAt<=Date.parse(run.updated_at)&&witness.observedAt<=now,'WITNESS_SUBJECT');
  if(scope==='installer'){
    check(same(witness.pair,await readPair(reads,subject,witness.pair?.runId,witness.pair?.artifactId,Date.now())),
      'WITNESS_PAIR');
  }else{
    check(witness.pair===null,'WITNESS_SCOPE');
  }
  check(registration===Boolean(witness.registrationBudget),'REGISTRATION_BUDGET_REQUIRED');
  let quota=null;
  if(registration){
    quota=verifyRegistrationBudget(witness.registrationBudget,subject,witness.observedAt);
    for(const [kind,item] of Object.entries(artifact.registrationArtifacts)){
      const {begun,done}=artifact.registrationUploadTimes[kind];
      check(begun>=witness.observedAt&&done<=quota.expiresAt&&Date.parse(item.createdAt)>=begun&&Date.parse(item.createdAt)<=done,'REGISTRATION_QUOTA_ALLOCATION_TIME');
    }
    const {['source-witness']:nativeWitness,...actual}=artifact.registrationArtifacts;
    check(nativeWitness.id===artifact.artifactId&&same(witness.registrationArtifacts,actual)&&digestShape.test(witness.registrationReportSha256??''),'REGISTRATION_ARTIFACT_BINDING');
    await verifyRegistrationConsumer(read,subject,witness,env);
    quota={...quota,runId,artifacts:actual,reportSha256:witness.registrationReportSha256};
  }
  check(same(await readSubject({directory,token,draft:false,read,prior:subject}),subject)&&Date.now()<expires&&
    (witness.pair===null||Date.now()<witness.pair.expires),'REVIEW_DRIFT');
  appendFileSync(env.GITHUB_OUTPUT,'merge-sha='+subject.merge+'\nadmission-digest='+artifact.digest+'\n'+
    (quota?'registration-quota='+JSON.stringify(quota)+'\n':''));
}

async function localPreopen(directory,controller,head,read){
  check(sha.test(head??''),'PREOPEN_HEAD');
  const [base,draft,policy,active,open,repository,codeql,classic,mainRules]=await Promise.all([
    read('/branches/main'),read('/branches/'+encodeURIComponent(branch)),read('/rulesets/'+ruleset),
    read('/rules/branches/'+encodeURIComponent(branch)),
    read('/pulls?'+new URLSearchParams({state:'open',base:'main',head:owner+':'+branch,per_page:'2'})),
    read(''),read('/code-scanning/default-setup'),read('/branches/main/protection/required_status_checks'),
    read('/rules/branches/main'),
  ]);
  const revision=checkRules(policy,active,true);
  check(base.protected===true&&base.name==='main'&&sha.test(base.commit?.sha??'')&&
    draft.protected===true&&draft.name===branch&&sha.test(draft.commit?.sha??'')&&
    Array.isArray(open)&&open.length===0,'PREOPEN_REFS');
  // GitHub reports JavaScript/TypeScript under several equivalent language IDs.
  const languages=Array.isArray(codeql.languages)&&codeql.languages.every(language=>typeof language==='string')
    ? [...new Set(codeql.languages.map(language=>['javascript','javascript-typescript','typescript'].includes(language)
      ? 'javascript-typescript':language))].sort() : [];
  check(repoIs(repository)&&repository.visibility==='public'&&repository.permissions?.admin===true&&
    codeql.state==='configured'&&codeql.runner_type==='standard'&&
    same(languages,['actions','javascript-typescript','python']),'PREOPEN_CODEQL');
  check(classic.strict===true&&Array.isArray(classic.checks)&&
    same(classic.checks.map(entry=>[entry.context,entry.app_id]).sort(),
      [['Audit GitHub Actions runtimes',15368],['Round-trip workflow and Pages artifacts',15368]])&&
    Array.isArray(mainRules)&&mainRules.some(rule=>rule.type==='required_status_checks'&&
      rule.parameters?.strict_required_status_checks_policy===true&&rule.parameters.required_status_checks?.some(
        entry=>entry.context==='Syntax and fast Node tests'&&entry.integration_id===15368))&&
    mainRules.some(rule=>rule.type==='code_scanning'&&rule.parameters?.code_scanning_tools?.some(
      tool=>tool.tool==='CodeQL'&&tool.alerts_threshold==='errors'&&tool.security_alerts_threshold==='medium_or_higher')),
  'PREOPEN_REQUIRED_CHECKS');
  git(directory,'merge-base','--is-ancestor',draft.commit.sha,head);
  const scope=sourceScope(directory,{base:base.commit.sha,head,merge:head},controller);
  if(scope.startsWith('custody-')) {
    for(const [path,contents] of Object.entries(custodyRuntimeBindings(directory,controller))) {
      check(gitBytes(directory,head,path).equals(Buffer.from(contents)),'CUSTODY_RUNTIME_FILE');
    }
  }
  const ref=repo+'/.github/workflows/mac-prehost-admission.yml@'+controller;
  const lock=JSON.parse(git(directory,'show',head+':.github/actions-runtime-lock.json'));
  check(lock[ref]?.path==='.github/workflows/mac-prehost-admission.yml'&&
    lock[ref].sha256===createHash('sha256').update(execFileSync('git',['--no-replace-objects','-C',directory,
      'show',controller+':.github/workflows/mac-prehost-admission.yml'],
      {timeout:15000,stdio:['ignore','pipe','pipe']})).digest('hex')&&
    callerFiles.slice(1).every(path=>git(directory,'show',head+':'+path).includes(ref)),'CONTROLLER_RUNTIME_LOCK');
  return {scope,base:base.commit.sha,head,tree:git(directory,'rev-parse',head+'^{tree}'),
    retainedHead:draft.commit.sha,controller,ruleset,revision,publicStandardCodeQL:true,nativeMacAdmission:false};
}

async function main(){
  const [command,directory,controller,head]=process.argv.slice(2);
  if(command==='custody-runtime-bindings'){
    console.log(JSON.stringify(custodyRuntimeBindings(directory,controller),null,2));
    return;
  }
  if(command==='describe'||command==='preopen'){
    const ownerRead=path=>JSON.parse(execFileSync('gh',['api','--hostname','github.com','--method','GET',path],
      {encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:15000}));
    check(ownerIs(ownerRead('user')),'OWNER_SESSION');
    const read=path=>ownerRead(githubPath+path);
    if(command==='preopen'){
      console.log(JSON.stringify(await localPreopen(directory,controller,head,read),null,2));
    }else{
      const subject=await readSubject({directory,draft:true,explicit:true,read});
      const scope=sourceScope(directory,subject,controller);
      console.log(JSON.stringify({subject,scope,controller,digest:subjectDigest(subject)},null,2));
    }
    return;
  }
  setGlobalProxyFromEnv();
  const env=process.env, event=JSON.parse(readFileSync(env.GITHUB_EVENT_PATH,'utf8'));
  if(command==='issue')await issue(directory,event.inputs??{},env);
  else if(command==='seal-registration')await sealRegistrationArtifacts(directory,env);
  else if(command==='verify')await verify(directory,controller,event,env);
  else check(false,'COMMAND');
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  main().catch(error=>{
    console.error(/^OWNER467_SOURCE_[A-Z0-9_]+$/.test(error?.message??'')?error.message:'OWNER467_SOURCE_UNAVAILABLE');
    process.exitCode=1;
  });
}
