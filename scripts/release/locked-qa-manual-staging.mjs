import {lstatSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import {digest, qaProject, requireCheck, sha64, site} from './locked-release.mjs';
import {live} from './locked-pages-assets.mjs';

const functionName = 'freight-api';
const manualRoute = 'test/manual/';
const manualEntrypoint = manualRoute + 'index.html';
const manualScripts = ['test/manual-transport.js', 'test/manual-app.js', 'test/manual-chat.js'];
const manualPaths = [manualEntrypoint, ...manualScripts];
const deploymentId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const managementUrl = `https://api.supabase.com/v1/projects/${qaProject}/functions/${functionName}`;
const healthUrl = `https://${qaProject}.supabase.co/functions/v1/${functionName}/health?forceFunctionRegion=eu-central-1`;

export function manualAssetDigests(root) {
  return Object.fromEntries(manualPaths.map(name => {
    const path = join(root, name);
    const stat = lstatSync(path, {throwIfNoEntry: false});
    requireCheck(stat, 'MANUAL_STAGING_ASSET_MISSING:' + name);
    requireCheck(stat.isFile(), 'MANUAL_STAGING_ASSET_UNSAFE:' + name);
    const bytes = readFileSync(path);
    requireCheck(bytes.length > 0, 'MANUAL_STAGING_ASSET_EMPTY:' + name);
    return [name, digest(bytes)];
  }));
}

function verifyManualDigests(reference, actual, error) {
  requireCheck(reference && Object.keys(reference).length === manualPaths.length && manualPaths.every(name =>
    sha64.test(reference[name]) && reference[name] === actual[name]), error);
}

function needsManualProof(has, proof) {
  const count = manualPaths.filter(has).length;
  requireCheck(count === 0 || count === manualPaths.length, 'MANUAL_STAGING_SOURCE_INCOMPLETE');
  requireCheck(count !== 0 || proof === undefined, 'MANUAL_STAGING_PROOF_WITHOUT_SOURCE');
  return count === manualPaths.length;
}

function verifyManualScope(proof) {
  requireCheck(proof?.schemaVersion === 1 && proof.scope === 'manual-staging-publication' &&
    proof.url === new URL(manualRoute, site).href && proof.productionAuthorized === false,
  'MANUAL_STAGING_PUBLICATION_PROOF_MISSING');
}

function verifyAttestedManualProof(proof) {
  verifyManualScope(proof);
  const api = proof.api;
  requireCheck(proof.verifiedAssets === manualPaths.length && api?.project === qaProject &&
    api.function === functionName && typeof api.id === 'string' && deploymentId.test(api.id) &&
    Number.isSafeInteger(api.version) && api.version > 0 && typeof api.bundleSha256 === 'string' &&
    sha64.test(api.bundleSha256) && api.verifyJwt === false &&
    typeof api.importMap === 'boolean', 'MANUAL_STAGING_ATTESTATION_INVALID');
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
    typeof metadata.import_map === 'boolean' && deploymentId.test(metadata.id) &&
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

async function verifyServedManualDigests(assets, read) {
  await Promise.all(manualPaths.map(async name => {
    const served = await read(name === manualRoute + 'index.html' ? manualRoute : name);
    requireCheck(digest(served) === assets[name], 'MANUAL_STAGING_SERVED_ASSET_DRIFT:' + name);
  }));
}

export async function verifyManualPublication(frontend, proof, token, {fetcher = fetch, read = live} = {}) {
  verifyManualScope(proof);
  const assets = manualAssetDigests(frontend);
  verifyManualDigests(assets, proof.assets ?? {}, 'MANUAL_STAGING_SOURCE_DRIFT');
  await verifyServedManualDigests(assets, read);
  const api = await readManualApi(token, fetcher);
  requireCheck(Object.entries(api).every(([field, value]) => proof.api?.[field] === value),
    'MANUAL_STAGING_API_CHANGED_DURING_PUBLICATION');
  return {...sourceProof(assets, api), verifiedAssets: manualPaths.length};
}

export async function attestSelectedManualPublication(frontend, proof, token, options) {
  if (!needsManualProof(name => !!lstatSync(join(frontend, name), {throwIfNoEntry: false}), proof)) return;
  verifyAttestedManualProof(proof);
  return verifyManualPublication(frontend, proof, token, options);
}

function staticReferenceText(text) {
  const ascii = (full, value, radix) => {
    const code = Number.parseInt(value, radix);
    return code < 128 ? String.fromCharCode(code) : full;
  };
  return text.replace(/%([a-f0-9]{2})/gi, (full, hex) => ascii(full, hex, 16))
    .replace(/&#(?:x([a-f0-9]{1,6})|([0-9]{1,7}));?/gi,
      (full, hex, decimal) => ascii(full, hex ?? decimal, hex ? 16 : 10))
    .replace(/\\(?:x([a-f0-9]{2})|u([a-f0-9]{4})|u\{([a-f0-9]{1,6})\})/gi,
      (full, short, long, braced) => ascii(full, short ?? long ?? braced, 16))
    .replace(/&(?:sol|period|hyphen|dash);/gi, reference =>
      ({'&sol;':'/', '&period;':'.', '&hyphen;':'-', '&dash;':'-'})[reference.toLowerCase()])
    .toLowerCase();
}

function assertIsolatedManualSources(files) {
  const bytes = files.get(manualEntrypoint);
  requireCheck(Buffer.isBuffer(bytes), 'MANUAL_STAGING_SOURCE_INCOMPLETE');
  const text = bytes.toString('utf8');
  requireCheck(Buffer.from(text).equals(bytes), 'MANUAL_STAGING_ENTRYPOINT_ENCODING');
  const html = text.replace(/<!--[\s\S]*?-->|<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, '');
  requireCheck(!/<(?:base|template|noscript|textarea|xmp|plaintext|iframe)\b/i.test(html), 'MANUAL_STAGING_ENTRYPOINT_CONTEXT');
  const scripts = [...html.matchAll(/<script\b[^<>]*>[\s\S]*?<\/script\s*>/gi)].flatMap(([tag]) => {
    const exact = /^<script(?: type="module")? src="([^"]+)"(?: defer)?><\/script>$/.exec(tag);
    return exact ? [exact[1]] : [];
  });
  const normalized = staticReferenceText(html);
  for (const asset of manualScripts) {
    const name = asset.slice('test/'.length);
    const script = files.get(asset);
    requireCheck(Buffer.isBuffer(script) && script.length > 0, 'MANUAL_STAGING_SOURCE_INCOMPLETE');
    const src = '../' + name + '?v=' + digest(script).slice(0, 12);
    requireCheck(scripts.filter(url => url === src).length === 1 && normalized.split(name).length === 2,
      'MANUAL_STAGING_ENTRYPOINT_SCRIPT_MISMATCH:' + name);
  }
  for (const [path, content] of files) {
    // Scan published text beyond the Manual assets, including shared Staging
    // dependencies that can become Production inputs during package generation.
    if (manualPaths.includes(path) || path === 'production-release-manifest.json' ||
        !/\.(?:m?js|html|css|svg|json)$/i.test(path)) continue;
    const source = staticReferenceText(content.toString('utf8'));
    requireCheck(!/manual-(?:transport|app|chat)\.js|\btest\/manual\//.test(source),
      'MANUAL_STAGING_DEPENDENCY_OUTSIDE_LANE:' + path);
  }
}

// Only call after the protected exact source inventory and builder input pass.
// The classification still requires independently attested Manual bytes before
// the rollback snapshot, Production package and independent package gate.
export function reviewManualStagingPromotion(after, files, report) {
  const eligible = report.failures.filter(({path, root, reason}) => manualScripts.includes(path) &&
    root === path.slice('test/'.length) && reason === 'MISSING_PRODUCTION_RUNTIME');
  if (!eligible.length || new Set(eligible.map(({path}) => path)).size !== eligible.length ||
      manualPaths.some(path => !after.has(path) || after.has(path.slice('test/'.length)))) return report;
  try { assertIsolatedManualSources(files); }
  catch { return report; }
  const failures = report.failures.filter(finding => !eligible.includes(finding));
  const status = failures.length ? 'FAIL' : report.review.length ? 'BLOCKED_DIVERGENT_RUNTIME' : 'PASS_STALE_OR_MISSING_GUARD_ONLY';
  return {...report, failures, status, promoted: [...report.promoted, ...eligible.map(({path, root}) =>
    ({path, root, mode: 'verified-manual-staging-only-source'}))]};
}

export function verifyManualReleaseAssets(files, proof) {
  for (const name of manualPaths) {
    const rootName = name.slice('test/'.length);
    requireCheck(!files.has(rootName), 'MANUAL_STAGING_ASSET_AT_PRODUCTION_ROOT:' + rootName);
  }
  for (const name of files.keys()) {
    if (name.startsWith(manualRoute)) {
      requireCheck(manualPaths.includes(name), 'MANUAL_STAGING_RELEASE_PATH_UNREVIEWED:' + name);
    }
  }
  if (!needsManualProof(name => files.has(name), proof)) return;
  verifyAttestedManualProof(proof);
  const actual = Object.fromEntries(manualPaths.map(name => {
    const bytes = files.get(name);
    requireCheck(Buffer.isBuffer(bytes) && bytes.length > 0, 'MANUAL_STAGING_ASSET_UNSAFE:' + name);
    return [name, digest(bytes)];
  }));
  verifyManualDigests(proof.assets, actual, 'MANUAL_STAGING_RELEASE_ASSET_DRIFT');
  assertIsolatedManualSources(files);
}

export async function verifyServedAttestedManualAssets(proof, read = live) {
  if (proof === undefined) return;
  verifyAttestedManualProof(proof);
  await verifyServedManualDigests(proof.assets, read);
}

export async function attestCurrentManualPublication(frontend, token, {fetcher = fetch, read = live} = {}) {
  const before = sourceProof(manualAssetDigests(frontend), await readManualApi(token, fetcher));
  return verifyManualPublication(frontend, before, token, {fetcher, read});
}
