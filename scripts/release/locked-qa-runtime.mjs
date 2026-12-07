import {readFileSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {checkoutSha, readJson, runReceipt, weeklyDiagnosticIdentity} from './locked-evidence-run.mjs';
import {qaInputSha256, verifyQaPackageProof} from './locked-qa-package.mjs';
import {requiresRfqSchema} from './locked-rfq-schema.mjs';
import {requiresFqR01Schema} from './locked-qa-fq-r01-schema.mjs';
import {findStagingProof, verifyExpectedDeployment} from './locked-qa-provenance.mjs';
import {verifyServedScoring} from './locked-offer-scoring.mjs';
import {digest, qaFunction, qaProject, qaRun, readLock, requireCheck, sha64, stagingUrl} from './locked-release.mjs';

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
export function qaPackageFilename(filename, metadata) {
  const prefix = metadata && /^[a-f0-9-]{36}$/.test(metadata.id) &&
    Number.isSafeInteger(metadata.version) && metadata.version > 0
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

// Read independent assets concurrently; any mismatch still blocks attestation.
export async function verifyServedAssets(frontend, read = request) {
  const names = ['index.html', 'app.js', 'style.css'];
  const entries = await Promise.all(names.map(async name => {
    const url = new URL(name, stagingUrl);
    url.searchParams.set('locked-qa', String(Date.now()));
    const bytes = Buffer.from(await (await read(url)).arrayBuffer());
    requireCheck(bytes.equals(readFileSync(join(frontend, 'test', name))), 'SERVED_STAGING_ASSET_MISMATCH:' + name);
    return [name, digest(bytes)];
  }));
  return Object.fromEntries(entries);
}

export async function attestQaApi(lock, proof, token, expectedDeployment, read = request) {
  requireCheck(token, 'QA_PROVIDER_READBACK_CREDENTIAL_REQUIRED');
  const management = 'https://api.supabase.com/v1/projects/' + qaProject + '/functions/' + qaFunction;
  const headers = {Authorization: 'Bearer ' + token};
  const metadata = await (await read(management, headers)).json();
  requireCheck(metadata.slug === qaFunction && metadata.status === 'ACTIVE' && metadata.verify_jwt === false &&
    Number.isSafeInteger(metadata.version) && metadata.version > 0 && sha64.test(metadata.ezbr_sha256) &&
    typeof metadata.id === 'string' && /^[a-f0-9-]{36}$/.test(metadata.id), 'SERVED_QA_API_PROVIDER_PROOF_MISSING');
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
const stagingIdentityFiles = ['index.html','app.js','style.css','build-info.json','staging-manifest.json','site-status.json','release-status.json','staging-transport-20261111.js'];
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
  requireCheck(deployment.project===qaProject&&deployment.function===qaFunction&&/^[a-f0-9-]{36}$/.test(deployment.id)&&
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
  for(const name of ['index.html','app.js','style.css']) requireCheck(servedHashes[name]===pair.assets[name],'SERVED_STAGING_ASSET_MISMATCH:'+name);
  const fetchBytes=async name=>{
    const url=new URL(name,stagingUrl);url.searchParams.set('locked-qa',String(Date.now()));
    return Buffer.from(await (await read(url)).arrayBuffer());
  };
  await Promise.all(stagingIdentityFiles.slice(3).map(async name=>{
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
    verifyServedAssets(frontend)
  ]);
  const activeRuntimePair = await verifyActiveStagingPair(frontend,lock,deployment,servedHashes);
  return {...lock, function: qaFunction, version: deployment.version, bundle: deployment.bundle, deployment,activeRuntimePair,
    sourceCommit: lock.backendSha, qaEntrySha256: proof.entrySha256, qaInputSha256: proof.qaInputSha256,
    stagingUrl, servedHashes, observedAt: new Date().toISOString()};
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  const [mode, frontend, backend, packagePath, receiptPath] = process.argv.slice(2);
  const lock = readLock();
  if (process.env.GITHUB_EVENT_NAME==='schedule') weeklyDiagnosticIdentity(lock);
  else runReceipt(lock, 'e2e');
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
  const proof = verifyQaPackageProof(staging.package, lock, input, requiresRfqSchema(backend), requiresFqR01Schema(backend));
  const runtime = await attestRuntime(lock, frontend, proof, process.env.SUPABASE_ACCESS_TOKEN, staging.deployment);
  writeFileSync(receiptPath, JSON.stringify(runtime) + '\n', {flag: 'wx', mode: 0o600});
}
