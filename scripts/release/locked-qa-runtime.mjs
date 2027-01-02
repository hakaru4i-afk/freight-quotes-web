import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {checkoutSha, readJson, runReceipt, weeklyDiagnosticIdentity} from './locked-evidence-run.mjs';
import {buildQaApi,qaInputSha256, verifyQaPackageProof} from './locked-qa-package.mjs';
import {requiresRfqSchema, rfqCatalog, rfqState} from './locked-rfq-schema.mjs';
import {requiresFqR01Schema, fqR01Catalog} from './locked-qa-fq-r01-schema.mjs';
import {matchesTask25Pair,task25} from './locked-qa-task25.mjs';
import {task25FullRequested} from './locked-qa-task25-mode.mjs';
import {legacyQaSchemaQuery} from './locked-qa-legacy-schema.mjs';
import {findStagingProof, verifyExpectedDeployment} from './locked-qa-provenance.mjs';
import {verifyScoringPair,verifyServedScoring} from './locked-offer-scoring.mjs';
import {digest, frontendPlan, qaFunction, qaProject, qaRun, requireCheck, sha64, stagingUrl} from './locked-release.mjs';
import {ownerSingleIntakeScope,readOwnerSingleIntakeLock,readQaStagingLock} from './locked-qa-owner-staging-lock.mjs';
import {attestSelectedManualPublication} from './locked-qa-manual-staging.mjs';
import {assertCandidateSourceScope} from './locked-candidate-source-scope.mjs';

// Only idempotent readback requests may retry a transient upstream transport failure.
export async function request(url, headers, {read=fetch, pause=ms=>new Promise(resolve=>setTimeout(resolve,ms))}={}) {
  for (let attempt=1; attempt<=3; attempt++) {
    let response;
    try {
      response=await read(url, {method:'GET', headers, redirect:'error', cache:'no-store', signal:AbortSignal.timeout(30000)});
    } catch (error) {
      if (attempt===3 || !['TypeError','TimeoutError','AbortError'].includes(error?.name)) throw error;
      console.warn('LOCKED_QA_READBACK_RETRY',attempt,error.name);
      await pause(attempt*1000);
      continue;
    }
    if (response.ok) return response;
    if (attempt===3 || ![429,502,503,504].includes(response.status)) requireCheck(false,'LOCKED_QA_HTTP_'+response.status);
    console.warn('LOCKED_QA_READBACK_RETRY',attempt,response.status);
    await response.body?.cancel();
    await pause(attempt*1000);
  }
  throw Error('LOCKED_QA_READBACK_EXHAUSTED');
}

// Management API returns either relative source paths or deployment-qualified paths.
export function qaPackageFilename(filename, metadata, {legacyVersionZero = false} = {}) {
  const prefix = metadata && /^[a-f0-9-]{36}$/.test(metadata.id) &&
    Number.isSafeInteger(metadata.version) && metadata.version >= (legacyVersionZero ? 0 : 1)
    ? '/tmp/user_fn_' + [qaProject, metadata.id, metadata.version].join('_') + '/' : '';
  let name = filename;
  if (prefix && name.startsWith(prefix)) name = name.slice(prefix.length);
  if (name.startsWith('source/')) name = name.slice(7);
  requireCheck(['index.ts', 'deno.json'].includes(name), 'UNEXPECTED_QA_API_DOWNLOAD_PART');
  return name;
}
async function downloadedFiles(form, metadata) {
  const files = new Map();
  for (const [key, value] of form) {
    if (key === 'metadata' && typeof value === 'string') continue;
    requireCheck(value instanceof File, 'UNEXPECTED_QA_API_DOWNLOAD_PART');
    const name = qaPackageFilename(value.name, metadata);
    requireCheck(!files.has(name), 'UNEXPECTED_QA_API_DOWNLOAD_PART');
    files.set(name, Buffer.from(await value.arrayBuffer()));
  }
  return files;
}

export async function verifyDownloadedPackage(form, apiPackage, metadata) {
  const files = await downloadedFiles(form, metadata);
  for (const name of ['index.ts', 'deno.json']) {
    requireCheck(files.get(name)?.equals(readFileSync(join(apiPackage, name))), 'SERVED_QA_API_SOURCE_MISMATCH');
  }
}

export async function verifyDownloadedHashes(form, proof, metadata) {
  const files = await downloadedFiles(form, metadata);
  for (const [name, expected] of [['index.ts', proof.entrySha256], ['deno.json', proof.configSha256]]) {
    requireCheck(files.has(name) && digest(files.get(name)) === expected, 'SERVED_QA_API_SOURCE_MISMATCH');
  }
}

const servedAssetNames = ['index.html', 'app.js', 'style.css'];

// Verify the full reviewed projection, keeping the browser and retry receipt at three hashes.
export async function verifyServedAssets(frontend, read = request, lock) {
  const plan = lock && frontendPlan(lock);
  const names = new Set([...servedAssetNames, ...Object.keys(plan?.stage ?? {})]);
  const entries = await Promise.all([...names].map(async name => {
    const url = new URL(name, stagingUrl);
    url.searchParams.set('locked-qa', String(Date.now()));
    const bytes = Buffer.from(await (await read(url)).arrayBuffer());
    requireCheck(bytes.equals(readFileSync(join(frontend, 'test', name))), 'SERVED_STAGING_ASSET_MISMATCH:' + name);
    const hash = digest(bytes);
    if (plan && Object.hasOwn(plan.stage, name)) {
      requireCheck(hash === plan.stage[name], 'SERVED_STAGING_PROJECTION_MISMATCH:' + name);
    }
    return [name, hash];
  }));
  return Object.fromEntries(entries.filter(([name]) => servedAssetNames.includes(name)));
}

// Candidate-dependent, read-only preflight before any API build or deployment.
const preflightFields = {
 legacy: ['keys_ready','legacy_columns','container_ready','no_fq_r01_indexes','legacy_guard','legacy_booking_guard','legacy_booking_index','private_ready'],
 fqR01: ['keys_ready','columns_ready','indexes_ready','old_key_absent','guard_ready','private_ready','booking_ready']
};
export async function preflightQaSchema(source, token, {read=request, post=fetch, lock, catalogToken=token}={}) {
 requireCheck(token,'QA_PROVIDER_READBACK_CREDENTIAL_REQUIRED');
 const fq=requiresFqR01Schema(source), rfq=requiresRfqSchema(source);
 const schema='freight_qa_'+qaRun, role=schema+'_runner';
 const mode=fq?'fqR01':'legacy', flag=fq?'fqR01SchemaReady':'legacyQaSchemaReady';
 const management='https://api.supabase.com/v1/projects/'+qaProject;
 const headers={Authorization:'Bearer '+token};
 const url=management+'/functions/'+qaFunction;
 const metadata=await (await read(url,headers)).json();
 requireCheck(metadata.slug===qaFunction&&metadata.status==='ACTIVE'&&metadata.verify_jwt===false&&
   /^[a-f0-9-]{36}$/.test(metadata.id)&&Number.isSafeInteger(metadata.version)&&metadata.version>0&&sha64.test(metadata.ezbr_sha256),
   'QA_SCHEMA_PREFLIGHT_PROVIDER_IDENTITY_INVALID');
 const health=await (await read('https://'+qaProject+'.supabase.co/functions/v1/'+qaFunction+'/health')).json();
 requireCheck(health.ok===true&&health.projectRef===qaProject&&health.environment==='staging'&&health.qaRun===qaRun&&
   /^[a-f0-9]{40}$/.test(health.backendSha)&&health.deploymentId===[qaProject,metadata.id,metadata.version].join('_'),
   'QA_SCHEMA_PREFLIGHT_RUNTIME_IDENTITY_INVALID');
 requireCheck(health.qaDataSchema===undefined||health.qaDataSchema===schema,'QA_SCHEMA_PREFLIGHT_TARGET_MISMATCH');
 // Existing fixed runtime probe is restricted-role, read-only. A negative result must not be overridden.
 // If the prior candidate has no applicable probe, use only the fixed catalog SELECT on the
 // provider's read-only endpoint; missing permission blocks rather than expanding credentials.
 const catalog=async query=>{
   requireCheck(catalogToken,'QA_SCHEMA_PREFLIGHT_DATABASE_READ_CREDENTIAL_REQUIRED');
   const response=await post(management+'/database/query/read-only',{method:'POST',headers:{Authorization:'Bearer '+catalogToken,'Content-Type':'application/json'},body:JSON.stringify({query}),redirect:'error',signal:AbortSignal.timeout(30000)});
   requireCheck(response.ok,'QA_SCHEMA_PREFLIGHT_READ_ONLY_HTTP_'+response.status);
   const rows=await response.json();
   requireCheck(Array.isArray(rows)&&rows.length===1,'QA_SCHEMA_PREFLIGHT_CATALOG_INVALID');
   return rows;
 };
 const legacy=legacyQaSchemaQuery.replaceAll('current_user::regrole',"to_regrole('"+role+"')").replace("current_user='"+role+"'","to_regrole('"+role+"') IS NOT NULL");
 const check=async (key,query,fields)=>{
   const sameSchema=health.qaDataSchema===schema||health.qaDataSchema===undefined;
   if(sameSchema&&Object.hasOwn(health,key))requireCheck(health[key]===true,'QA_SCHEMA_PREFLIGHT_NOT_READY:'+key);
   else {
     const rows=await catalog(query);
     requireCheck(fields.every(k=>rows[0][k]===true),'QA_SCHEMA_PREFLIGHT_NOT_READY:'+key);
   }
 };
 await check(flag,fq?fqR01Catalog():legacy,preflightFields[mode]);
 if(rfq){
   if(Object.hasOwn(health,'rfqSchemaReady'))requireCheck(health.rfqSchemaReady===true,'QA_SCHEMA_PREFLIGHT_NOT_READY:rfqSchemaReady');
   else {
     requireCheck(rfqState(await catalog(rfqCatalog('staging')))==='ready','QA_SCHEMA_PREFLIGHT_NOT_READY:rfqSchemaReady');
     const rows=await catalog("SELECT EXISTS(SELECT 1 FROM pg_catalog.pg_class WHERE oid=pg_catalog.to_regclass('"+schema+".supplier_rfq_requests') AND relowner=pg_catalog.to_regrole('"+role+"') AND NOT relforcerowsecurity) AS owner_ready");
     requireCheck(rows[0].owner_ready===true,'QA_SCHEMA_PREFLIGHT_RFQ_OWNER_INVALID');
   }
 }
 const confirm=await (await read(url,headers)).json();
 requireCheck(confirm.id===metadata.id&&confirm.version===metadata.version&&confirm.ezbr_sha256===metadata.ezbr_sha256,'QA_SCHEMA_PREFLIGHT_PROVIDER_CHANGED');
 return {mode,rfq,productionAuthorized:false};
}

export async function attestQaApi(lock, proof, token, expectedDeployment, read = request) {
  requireCheck(token, 'QA_PROVIDER_READBACK_CREDENTIAL_REQUIRED');
  const management = 'https://api.supabase.com/v1/projects/' + qaProject + '/functions/' + qaFunction;
  const headers = {Authorization: 'Bearer ' + token};
  const metadata = await (await read(management, headers)).json();
  requireCheck(metadata.slug === qaFunction && metadata.status === 'ACTIVE' && metadata.verify_jwt === false &&
    Number.isSafeInteger(metadata.version) && metadata.version > 0 && sha64.test(metadata.ezbr_sha256) &&
    typeof metadata.id === 'string' && /^[a-f0-9-]{36}$/.test(metadata.id), 'SERVED_QA_API_PROVIDER_PROOF_MISSING');
  const plan = frontendPlan(lock);
  if (plan) verifyExpectedDeployment(plan.qa, metadata);
  if (expectedDeployment) verifyExpectedDeployment(expectedDeployment, metadata);
  const [deployed, health] = await Promise.all([
    read(management + '/body', {...headers, Accept: 'multipart/form-data'}),
    read('https://' + qaProject + '.supabase.co/functions/v1/' + qaFunction + '/health').then(response => response.json())
  ]);
  requireCheck(deployed.headers.get('content-type')?.startsWith('multipart/form-data;'), 'SERVED_QA_API_DOWNLOAD_INVALID');
  await verifyDownloadedHashes(await deployed.formData(), proof, metadata);
  requireCheck(health.ok === true && health.projectRef === qaProject && health.environment === 'staging' &&
    health.qaRun === qaRun && health.backendSha === lock.backendSha &&
    health.deploymentId === [qaProject, metadata.id, metadata.version].join('_'), 'SERVED_QA_API_RUNTIME_MISMATCH');
  requireCheck(health.qaDataSchema==='freight_qa_'+qaRun||health.qaDataSchema===undefined,
    'SERVED_QA_DATA_SCHEMA_MISMATCH');
  if(proof.rfqSchemaRequired===true)requireCheck(health.rfqSchemaReady===true,'RFQ_QA_SCHEMA_RUNTIME_NOT_READY');
   if(proof.fqR01SchemaRequired===true)requireCheck(health.fqR01SchemaReady===true,'FQ_R01_QA_SCHEMA_RUNTIME_NOT_READY');
   if(proof.fqR01SchemaRequired===false)requireCheck(health.legacyQaSchemaReady===true,'QA_LEGACY_SCHEMA_RUNTIME_NOT_READY');
  const confirm = await (await read(management, headers)).json();
  requireCheck(confirm.id === metadata.id && confirm.version === metadata.version &&
    confirm.ezbr_sha256 === metadata.ezbr_sha256, 'SERVED_QA_API_CHANGED_DURING_READBACK');
  return {project: qaProject, function: qaFunction, id: metadata.id, version: metadata.version, bundle: metadata.ezbr_sha256};
}


// Canonical current runtime receipt, independent of historical shared-staging fields.
export const stagingPairFile = 'active-runtime-pair.json';
const stagingIdentityFiles = [...servedAssetNames,'build-info.json','staging-manifest.json','site-status.json','release-status.json','staging-transport-20261111.js'];
export function stagingIdentityAssets(frontend) {
  return Object.fromEntries(stagingIdentityFiles.map(name=>[name,readFileSync(join(frontend,'test',name))]));
}
export function createStagingPair(lock,deployment,assets) {
  const parse=name=>JSON.parse(assets[name].toString('utf8'));
  const build=parse('build-info.json'), manifest=parse('staging-manifest.json'), site=parse('site-status.json'), release=parse('release-status.json');
  const version=build.primaryBusinessVersion, assetBuild=build.stagingAssetBuildId;
  requireCheck(/^[a-f0-9]{40}$/.test(lock.frontendSha)&&/^[a-f0-9]{40}$/.test(lock.backendSha),'STAGING_PAIR_SOURCE_INVALID');
  requireCheck(build.environment==='staging'&&manifest.environment==='staging'&&site.environment==='staging'&&
    /^SH-\d{2}\.\d{2}\.\d{2} v$/.test(version)&&manifest.primaryBusinessVersion===version&&site.release?.version===version&&release.version===version&&
    /^[a-f0-9]{20}$/.test(assetBuild)&&build.version===assetBuild&&site.version===assetBuild,'STAGING_VERSION_METADATA_MISMATCH');
  requireCheck(deployment.project===qaProject&&deployment.function===(matchesTask25Pair(lock)&&deployment.function===task25.api?task25.api:qaFunction)&&/^[a-f0-9-]{36}$/.test(deployment.id)&&
    Number.isSafeInteger(deployment.version)&&deployment.version>0&&sha64.test(deployment.bundle),'STAGING_PAIR_DEPLOYMENT_INVALID');
  requireCheck(assets['staging-transport-20261111.js'].toString('utf8').includes('LOCKED_STAGING_ISOLATION_V1'),'STAGING_TRANSPORT_NOT_ISOLATED');
  return {schemaVersion:1,environment:'staging',productionAuthorized:false,frontendSha:lock.frontendSha,backendSha:lock.backendSha,
    sourceBusinessVersion:version,frontendAssetBuild:assetBuild,apiProject:deployment.project,apiFunction:deployment.function,
    apiVersion:deployment.version,apiDeploymentId:[deployment.project,deployment.id,deployment.version].join('_'),apiBundleSha256:deployment.bundle,
    assets:Object.fromEntries(stagingIdentityFiles.map(name=>[name,digest(assets[name])]))};
}
export const stagingPairBytes = pair=>Buffer.from(JSON.stringify(pair,null,2)+'\n');
export async function verifyActiveStagingPair(frontend,lock,deployment,servedHashes,read=request) {
  const assets=stagingIdentityAssets(frontend),pair=createStagingPair(lock,deployment,assets);
  for(const name of servedAssetNames) requireCheck(servedHashes[name]===pair.assets[name],'SERVED_STAGING_ASSET_MISMATCH:'+name);
  const fetchBytes=async name=>{
    const url=new URL(name,stagingUrl);url.searchParams.set('locked-qa',String(Date.now()));
    return Buffer.from(await (await read(url)).arrayBuffer());
  };
  await Promise.all(stagingIdentityFiles.slice(servedAssetNames.length).map(async name=>{
    requireCheck((await fetchBytes(name)).equals(assets[name]),'SERVED_STAGING_METADATA_MISMATCH:'+name);
  }));
  const receipt=await fetchBytes(stagingPairFile);
  requireCheck(receipt.equals(stagingPairBytes(pair)),'SERVED_STAGING_ACTIVE_PAIR_MISMATCH');
  return pair;
}

export async function attestRuntime(lock, frontend, proof, token, expectedDeployment) {
  checkoutSha(frontend, lock.frontendSha, {cleanPath: 'test'});
  const [deployment, servedHashes] = await Promise.all([
    attestQaApi(lock, proof, token, expectedDeployment),
    verifyServedAssets(frontend, request, lock)
  ]);
  const activeRuntimePair = await verifyActiveStagingPair(frontend,lock,deployment,servedHashes);
  return {...lock, function: qaFunction, version: deployment.version, bundle: deployment.bundle, deployment,activeRuntimePair,
    sourceCommit: lock.backendSha, qaEntrySha256: proof.entrySha256, qaInputSha256: proof.qaInputSha256,
    stagingUrl, servedHashes, observedAt: new Date().toISOString()};
}

async function attestDedicated(mode,frontend,backend,packagePath,receiptPath,lock){
  const {attestTask25Route}=await import('./locked-qa-task25-route.mjs');
  const {buildTask25QaApi,qaTask25InputSha256}=await import('./locked-qa-task25-package.mjs');
  const {prepareTask25Broker}=await import('./locked-qa-task25-broker-deploy.mjs');
  checkoutSha(frontend,lock.frontendSha,{cleanPath:'test'});
  verifyScoringPair(frontend,backend,lock);
  const input=qaTask25InputSha256(backend,lock);
  let expected,expectedBroker,proof;
  if(mode==='select-and-attest'){
    const {verifyTask25SecurityFixtures}=await import('./locked-qa-task25-fixtures.mjs');
    await verifyTask25SecurityFixtures(lock,process.env.FQ_TASK25_DB_READ_TOKEN);
    const tmp=mkdtempSync(join(tmpdir(),'task25-api-attestation-'));
    try{proof=buildTask25QaApi(backend,join(tmp,'api'),lock);}
    finally{rmSync(tmp,{recursive:true,force:true});}
  }else{
    requireCheck(mode==='attest','UNKNOWN_LOCKED_QA_COMMAND');
    const prior=readJson(packagePath);
    proof=prior.package;
    expected=prior.deployment;
    expectedBroker=prior.broker;
  }
  verifyQaPackageProof(proof,lock,input,false,false);
  const route=await attestTask25Route(lock,proof,process.env.SUPABASE_ACCESS_TOKEN);
  const broker=await (await prepareTask25Broker(lock,process.env.SUPABASE_ACCESS_TOKEN))(route,{attestOnly:true});
  const deployment={project:route.project,function:route.function,id:route.id,version:route.version,bundle:route.bundle};
  if(expected)requireCheck(JSON.stringify(deployment)===JSON.stringify(expected),'TASK25_DEPLOYMENT_CHANGED_DURING_RUN');
  if(mode==='attest')requireCheck(JSON.stringify(broker)===JSON.stringify(expectedBroker),'TASK25_BROKER_CHANGED_DURING_RUN');
  else writeFileSync(packagePath,JSON.stringify({package:proof,deployment,broker})+'\n',{flag:'wx',mode:0o600});
  const activeRuntimePair=createStagingPair(lock,deployment,stagingIdentityAssets(frontend));
  const servedHashes=Object.fromEntries(servedAssetNames.map(name=>[name,activeRuntimePair.assets[name]]));
  const runtime={...lock,function:route.function,version:route.version,bundle:route.bundle,deployment,broker,activeRuntimePair,
    sourceCommit:lock.backendSha,qaEntrySha256:proof.entrySha256,qaInputSha256:proof.qaInputSha256,
    qaDataSchema:task25.schema,qaStorageBucket:task25.bucket,frontendTransport:'RUNNER_FROZEN_GIT',
    stagingUrl:task25.browserSite,servedHashes,observedAt:new Date().toISOString()};
  writeFileSync(receiptPath,JSON.stringify(runtime)+'\n',{flag:'wx',mode:0o600});
}

async function main() {
  const [mode, frontend, backend, packagePath, receiptPath] = process.argv.slice(2);
  const lock = readQaStagingLock();
  if (process.env.GITHUB_EVENT_NAME==='schedule') weeklyDiagnosticIdentity(lock);
  else runReceipt(lock, 'e2e');
  const single=readOwnerSingleIntakeLock();
  if(single){
    assertCandidateSourceScope(frontend,lock.frontendSha,'frontend');
    assertCandidateSourceScope(backend,lock.backendSha,'backend');
  }
  if(task25FullRequested(lock)){
    await attestDedicated(mode,frontend,backend,packagePath,receiptPath,lock);
    return;
  }
  const input = qaInputSha256(backend, lock);
  checkoutSha(frontend, lock.frontendSha, {cleanPath: 'test'});
  console.log('OFFER_SCORING_SERVED_PAIR_PASS',await verifyServedScoring(frontend,backend,lock));
  let staging;
  if (mode === 'select-and-attest') {
    staging = findStagingProof(lock, input, process.env.GH_TOKEN);
    requireCheck(staging, 'TRUSTED_QA_STAGING_RECEIPT_NOT_FOUND');
    writeFileSync(packagePath, JSON.stringify(staging) + '\n', {flag: 'wx', mode: 0o600});
  } else if (mode === 'attest') {
    staging = readJson(packagePath);
  } else throw Error('UNKNOWN_LOCKED_QA_COMMAND');
  requireCheck(staging.frontendSha === lock.frontendSha && staging.backendSha === lock.backendSha, 'QA_STAGING_RECEIPT_IDENTITY_MISMATCH');
  requireCheck(single ? staging.scope===ownerSingleIntakeScope&&staging.productionAuthorized===false :
    staging.scope!==ownerSingleIntakeScope,'OWNER_INTAKE_STAGING_RECEIPT_SCOPE_MISMATCH');
  const proof = verifyQaPackageProof(staging.package, lock, input, requiresRfqSchema(backend), requiresFqR01Schema(backend));
  const token = process.env.SUPABASE_ACCESS_TOKEN;
  const runtime = await attestRuntime(lock, frontend, proof, token, staging.deployment);
  const manualStaging = await attestSelectedManualPublication(frontend, staging.manualStaging, token);
  const fresh = {...runtime, ...(manualStaging ? {manualStaging} : {})};
  if (process.env.ORDINARY_UI_MODE === 'INTERFACE ONLY') {
    const {verifyOrdinaryEvidence,ordinaryRuntimeDigest} = await import('./ordinary-ui-evidence.mjs');
    const evidence = verifyOrdinaryEvidence(JSON.parse(process.env.RELEASE_EVIDENCE),lock,process.env.GITHUB_SHA);
    requireCheck(staging.scope==='ordinary-interface-only' && staging.runId===evidence.staging.runId &&
      staging.attempt===evidence.staging.attempt && staging.workflowSha===evidence.staging.workflowSha &&
      digest(JSON.stringify(staging))===evidence.staging.receiptSha256 &&
      ordinaryRuntimeDigest(fresh)===evidence.runtimeSha256,'ORDINARY_UI_STAGING_DRIFT');
    const {verifyOrdinaryScope} = await import('./ordinary-ui-scope.mjs');
    const {readCurrentSite} = await import('./locked-release.mjs');
    const scope=verifyOrdinaryScope({control:process.cwd(),frontend,backend,lock,
      manifest:await readCurrentSite(),workflowSha:process.env.GITHUB_SHA});
    requireCheck(JSON.stringify(scope)===JSON.stringify(evidence.scope),'ORDINARY_UI_SOURCE_DRIFT');
    const {attestOrdinaryStagingDenial}=await import('./mac-ordinary-ui-admission.mjs');
    await attestOrdinaryStagingDenial();
  }
  writeFileSync(receiptPath, JSON.stringify(fresh) + '\n', {flag: 'wx', mode: 0o600});
}

// Start the CLI without top-level await: the dedicated route imports this module's hash verifier.
if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  main().catch(error => { console.error(error); process.exitCode = 1; });
}
