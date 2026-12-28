import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {digest, qaProject, requireCheck, sha64, site} from './locked-release.mjs';
import {live} from './locked-pages-assets.mjs';

const functionName = 'freight-api';
const manualRoute = 'test/manual/';
const manualPaths = [manualRoute + 'index.html', 'test/manual-transport.js', 'test/manual-app.js', 'test/manual-chat.js'];
const managementUrl = `https://api.supabase.com/v1/projects/${qaProject}/functions/${functionName}`;
const healthUrl = `https://${qaProject}.supabase.co/functions/v1/${functionName}/health?forceFunctionRegion=eu-central-1`;

export function manualAssetDigests(root) {
  return Object.fromEntries(manualPaths.map(name => {
    let bytes;
    try { bytes = readFileSync(join(root, name)); }
    catch { throw Error('MANUAL_STAGING_ASSET_MISSING:' + name); }
    requireCheck(bytes.length > 0, 'MANUAL_STAGING_ASSET_EMPTY:' + name);
    return [name, digest(bytes)];
  }));
}

function verifyManualDigests(reference, actual, error) {
  requireCheck(reference && Object.keys(reference).length === manualPaths.length && manualPaths.every(name =>
    sha64.test(reference[name]) && reference[name] === actual[name]), error);
}

export function verifyManualPackage(frontend, pages, proof) {
  const expected = manualAssetDigests(frontend);
  verifyManualDigests(expected, manualAssetDigests(pages), 'MANUAL_STAGING_PACKAGE_DRIFT');
  verifyManualDigests(expected, proof?.assets ?? {}, 'MANUAL_STAGING_PACKAGE_PROOF_MISSING');
}

async function readManualApi(token, fetcher) {
  requireCheck(token, 'MANUAL_STAGING_PROVIDER_CREDENTIAL_REQUIRED');
  async function json(url, headers, error) {
    const response = await fetcher(url, {method: 'GET', headers, redirect: 'error', cache: 'no-store',
      signal: AbortSignal.timeout(12000)});
    requireCheck(response.ok, error);
    try { return await response.json(); }
    catch { throw Error(error); }
  }
  const [metadata, health] = await Promise.all([
    json(managementUrl, {Authorization: 'Bearer ' + token, Accept: 'application/json'}, 'MANUAL_STAGING_API_METADATA_UNAVAILABLE'),
    json(healthUrl, {Accept: 'application/json'}, 'MANUAL_STAGING_API_HEALTH_UNAVAILABLE'),
  ]);
  requireCheck(metadata?.slug === functionName && metadata.status === 'ACTIVE' && metadata.verify_jwt === false &&
    typeof metadata.import_map === 'boolean' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(metadata.id) &&
    Number.isSafeInteger(metadata.version) && metadata.version > 0 && sha64.test(metadata.ezbr_sha256),
  'MANUAL_STAGING_API_METADATA_INVALID');
  requireCheck(health?.ok === true && health.environment === 'staging' && health.projectRef === qaProject &&
    !health.qaRun, 'MANUAL_STAGING_API_HEALTH_SCOPE_INVALID');
  return {project: qaProject, function: functionName, id: metadata.id, version: metadata.version,
    bundleSha256: metadata.ezbr_sha256, verifyJwt: metadata.verify_jwt, importMap: metadata.import_map};
}

function sourceProof(assets, api) {
  return {schemaVersion: 1, scope: 'manual-staging-publication', url: new URL(manualRoute, site).href,
    assets, api, productionAuthorized: false};
}

export async function captureManualPublication(pages, previousAssets, token, {fetcher = fetch} = {}) {
  requireCheck(previousAssets && manualPaths.every(name => sha64.test(previousAssets[name])),
    'MANUAL_STAGING_ROLLBACK_ASSETS_REQUIRED');
  return sourceProof(manualAssetDigests(pages), await readManualApi(token, fetcher));
}

export async function verifyManualPublication(frontend, proof, token, {fetcher = fetch, read = live} = {}) {
  requireCheck(proof?.schemaVersion === 1 && proof.scope === 'manual-staging-publication' &&
    proof.url === new URL(manualRoute, site).href && proof.productionAuthorized === false,
  'MANUAL_STAGING_PUBLICATION_PROOF_MISSING');
  const assets = manualAssetDigests(frontend);
  verifyManualDigests(assets, proof.assets ?? {}, 'MANUAL_STAGING_SOURCE_DRIFT');
  await Promise.all(manualPaths.map(async name => {
    const served = await read(name === manualRoute + 'index.html' ? manualRoute : name);
    requireCheck(digest(served) === proof.assets[name], 'MANUAL_STAGING_SERVED_ASSET_DRIFT:' + name);
  }));
  const api = await readManualApi(token, fetcher);
  requireCheck(Object.entries(api).every(([field, value]) => proof.api?.[field] === value),
    'MANUAL_STAGING_API_CHANGED_DURING_PUBLICATION');
  return {...sourceProof(assets, api), verifiedAssets: manualPaths.length};
}

export async function attestCurrentManualPublication(frontend, token, {fetcher = fetch, read = live} = {}) {
  const before = sourceProof(manualAssetDigests(frontend), await readManualApi(token, fetcher));
  return verifyManualPublication(frontend, before, token, {fetcher, read});
}
