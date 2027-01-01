import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {manifestIdentity} from './a04-release-contract.mjs';
import {contrastBlock, contrastFollowingStyle, reviewedVedChatBlobs, vedChat} from './production-paired-source-promotion.mjs';

const divergence = 'DIVERGENT_ENVIRONMENT_RUNTIME_REQUIRES_FUNCTIONAL_REVIEW';
const eligibleFiles = new Map([['test/app.js', 'app.js'], ['test/index.html', 'index.html']]);
const generatedMarker = 'currentVersion:"BUILD_ID"';
const assetName = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}\.(?:js|mjs|css)$/;
const cacheTokenSource = '(?:[a-zA-Z0-9._~-]|%[a-fA-F0-9]{2}){1,96}';
const cacheToken = new RegExp(`^${cacheTokenSource}$`);
const gitCacheKey = /^[a-f0-9]{12,40}$/;
const feedbackScript = 'portal-feedback-center-20261107.js';
const vedWorkspace = 'ved-single-workspace-20261108.js';
const vedWorkspaceOldBlob = '8a65e947688b25857ea9f7a13626329df955aa92';
const vedWorkspaceNewBlob = '04c213e1c51adce1b805b8ca3a9b1cea5a529dca';
const vedAccessAssets = [
  ...reviewedVedChatBlobs.map(([path, oldBlob, newBlob]) => [path, oldBlob, newBlob, path.startsWith('test/') ? 12 : 16]),
  [vedWorkspace, vedWorkspaceOldBlob, vedWorkspaceNewBlob, 20, 'e0e602c130b51fb75897'],
  ['test/' + vedWorkspace, vedWorkspaceOldBlob, vedWorkspaceNewBlob, 12],
];
// Exact reviewed CSS source blobs from d72a1fc8 to 1f1e84b9. Only the
// bundle and the seven loaded Staging styles have entrypoint cache keys.
const contrastStyles = [
  ['bundle.css', 'affff89a5c27be0fe243fffb88e6ad09e9a21af1', '9f24efd3d5744bf52b28d9901931e5ed91442d9f', 16],
  ['lw-contrast-canonical-20261111.css', '4af668352c0cbc7bca471d6173aa1af474ef6dee', '82c296db42a2760f63756956b8b9da739a73b0fa'],
  ['lw-ved-shared-chat-20261109.css', '0a8bb110d39a9b238c49bfbe636a209fe6e833e1', 'a2a0e00f9fa23126820eed67b9a94cb1dd6e0a14'],
  ['offer-score-methodology-20261117.css', '911ebccb8e9bb8d6f556459a28e17e6f0179945a', '2ccbab00fafd80cde5c3b4f70e32966276a4358b'],
  ['owner-command-center-20261108.css', 'd5b494ebc7dadab7a6a0b461eb71d50488203614', '38fbd76326fef41a44a592bc2081862dece1afd6'],
  ['portal-contrast-accessibility-20261108.css', '0ea5bc79466fe103fdd0ff5f6882168c4d12b8d7', 'a2ea40ef9e256c3475152d87d35a3adffb315f88'],
  ['style.css', '57001b594fd95bf61a265123d550a6edab45199e', '4ab288c049a2ea9ed32508b2fcb4862d1fe124cc'],
  ['task2.css', 'cf021f5d09aa658537b208609e0f48e7ff399014', 'd5c6dfbead55d98095cb4216a7b94521f45607a3'],
  ['test/lw-contrast-canonical-20261111.css', '4af668352c0cbc7bca471d6173aa1af474ef6dee', '82c296db42a2760f63756956b8b9da739a73b0fa', 12],
  ['test/lw-ved-shared-chat-20261109.css', '0a8bb110d39a9b238c49bfbe636a209fe6e833e1', 'a2a0e00f9fa23126820eed67b9a94cb1dd6e0a14', 12],
  ['test/offer-score-methodology-20261117.css', '911ebccb8e9bb8d6f556459a28e17e6f0179945a', '2ccbab00fafd80cde5c3b4f70e32966276a4358b', 12],
  ['test/owner-command-center-20261108.css', '0e59d2cb56e8dda5330f46fcf68711ed15cd8fa2', '52503b60a7921ad8425ba2ec9045f630c303e0bd', 12],
  ['test/portal-contrast-accessibility-20261108.css', '0ea5bc79466fe103fdd0ff5f6882168c4d12b8d7', 'a2ea40ef9e256c3475152d87d35a3adffb315f88', 12],
  ['test/style.css', '06ccea195e7f6ebf5dea6a1b5d71a424218a80b5', '29af039da9fdfff7de2ba414918314f2287c864b', 12],
  ['test/task2.css', 'cf021f5d09aa658537b208609e0f48e7ff399014', 'd5c6dfbead55d98095cb4216a7b94521f45607a3', 12],
];
const maximumHunks = 32;
const maximumHunkBytes = 16 * 1024;
const maximumTotalBytes = 256 * 1024;

function exactKeys(value, keys) {
  return value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

function validateDeclaration(declaration) {
  const keys = ['schemaVersion', 'replacements', 'caches'];
  for (const key of ['rootCaches', 'legacyRootCacheTokens', 'reviewedFeedbackCache', 'reviewedContrastStyles', 'reviewedVedAccessAssets']) {
    if (declaration && Object.hasOwn(declaration, key)) keys.push(key);
  }
  assert.ok(exactKeys(declaration, keys) &&
    declaration.schemaVersion === 1, 'PAIRED_APP_INVALID_DECLARATION');
  const {replacements, caches, rootCaches = []} = declaration;
  assert.ok(Array.isArray(replacements) && replacements.length > 0 && replacements.length <= maximumHunks,
      'PAIRED_APP_INVALID_REPLACEMENTS');
  let totalBytes = 0;
  for (const edit of replacements) {
    assert.ok(exactKeys(edit, ['before', 'after']) && typeof edit.before === 'string' &&
      edit.before.length > 0 && typeof edit.after === 'string' && edit.before !== edit.after,
    'PAIRED_APP_INVALID_REPLACEMENTS');
    for (const value of [edit.before, edit.after]) {
      const length = Buffer.byteLength(value, 'utf8');
      assert.ok(length <= maximumHunkBytes && Buffer.from(value, 'utf8').toString('utf8') === value,
        'PAIRED_APP_INVALID_REPLACEMENTS');
      totalBytes += length;
    }
  }
  assert.ok(totalBytes <= maximumTotalBytes, 'PAIRED_APP_INVALID_REPLACEMENTS');
  assert.ok(Array.isArray(caches) && Array.isArray(rootCaches) && caches.includes('app.js') &&
    caches.length + rootCaches.length <= 16, 'PAIRED_APP_INVALID_CACHES');
  const allCaches = [...caches, ...rootCaches];
  assert.ok(new Set(allCaches).size === allCaches.length && allCaches.every(asset =>
    typeof asset === 'string' && asset.trim() === asset && assetName.test(asset)),
    'PAIRED_APP_INVALID_CACHES');
  if (Object.hasOwn(declaration, 'legacyRootCacheTokens')) {
    const legacy = declaration.legacyRootCacheTokens;
    assert.ok(legacy && typeof legacy === 'object' && !Array.isArray(legacy), 'PAIRED_APP_INVALID_LEGACY_CACHE');
    const tokens = Object.entries(legacy);
    assert.ok(tokens.length > 0 && tokens.every(([asset, token]) => rootCaches.includes(asset) &&
      typeof token === 'string' && token.trim() === token && cacheToken.test(token)), 'PAIRED_APP_INVALID_LEGACY_CACHE');
  }
  if (Object.hasOwn(declaration, 'reviewedFeedbackCache')) {
    assert.ok(declaration.reviewedFeedbackCache === true && !allCaches.includes(feedbackScript),
      'PAIRED_APP_INVALID_FEEDBACK_CACHE');
  }
  if (Object.hasOwn(declaration, 'reviewedContrastStyles')) {
    assert.ok(declaration.reviewedContrastStyles === true &&
      !contrastStyles.some(([path]) => allCaches.includes(path)), 'PAIRED_APP_INVALID_CONTRAST_STYLES');
  }
  if (Object.hasOwn(declaration, 'reviewedVedAccessAssets')) {
    assert.ok(declaration.reviewedVedAccessAssets === true && !allCaches.includes(vedChat) && !allCaches.includes(vedWorkspace),
      'PAIRED_APP_INVALID_VED_ACCESS_ASSETS');
  }
}

function readGitFile(tree, path, readBlob) {
  const identity = tree.get(path);
  assert.ok(/^100644:[a-f0-9]{40}$/.test(identity ?? ''), 'PAIRED_APP_INVALID_BLOB_IDENTITY');
  const blobSha = identity.slice(7);
  const bytes = readBlob(blobSha);
  assert.ok(Buffer.isBuffer(bytes) && createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex') === blobSha,
    'PAIRED_APP_BLOB_MISMATCH');
  return {blobSha, bytes};
}

function utf8(bytes) {
  const source = bytes.toString('utf8');
  assert.ok(Buffer.from(source, 'utf8').equals(bytes), 'PAIRED_APP_INVALID_UTF8');
  return source;
}

function normalizedApp(bytes) {
  const source = utf8(bytes);
  const matches = [...source.matchAll(/currentVersion:"[a-f0-9]{20}"/g)];
  assert.ok(matches.length === 1 && !source.includes(generatedMarker), 'PAIRED_APP_INVALID_BUILD_MARKER');
  const [match] = matches;
  const marker = match.index;
  const [actual] = match;
  return {marker, text: source.slice(0, marker) + generatedMarker + source.slice(marker + actual.length)};
}

function applyEdits(source, edits) {
  let cursor = 0;
  const parts = [];
  for (const {start, end, value} of edits) {
    parts.push(source.slice(cursor, start), value);
    cursor = end;
  }
  return parts.join('') + source.slice(cursor);
}

function verifyReplacements(oldBytes, newBytes, replacements) {
  const {marker, text} = normalizedApp(oldBytes);
  const next = normalizedApp(newBytes).text;
  let previousEnd = 0;
  const edits = [];
  for (const {before, after} of replacements) {
    const start = text.indexOf(before);
    assert.ok(start !== -1 && text.indexOf(before, start + 1) === -1, 'PAIRED_APP_NON_UNIQUE_REPLACEMENT');
    const end = start + before.length;
    assert.ok(start >= previousEnd, 'PAIRED_APP_REPLACEMENT_ORDER_OR_OVERLAP');
    assert.ok(end <= marker || start >= marker + generatedMarker.length, 'PAIRED_APP_REPLACEMENT_TOUCHES_BUILD_MARKER');
    edits.push({start, end, value: after});
    previousEnd = end;
  }
  assert.ok(next !== text && applyEdits(text, edits) === next, 'PAIRED_APP_UNDECLARED_SOURCE_DELTA');
}

function cacheReferences(html, assets, prefix = './') {
  const references = new Map();
  // Verify cache keys only on the canonical tags used by the entrypoints.
  // Tag boundaries include quoted attributes and HTML tag-name delimiters.
  const tokens = /<!--[\s\S]*?(?:--!?>|$)|<\/?([a-zA-Z][a-zA-Z0-9-]*)(?=[\t\n\f\r />])(?:[^"'<>]|"[^"]*"|'[^']*')*>/g;
  const rawElements = new Set(['script', 'style', 'textarea', 'title', 'noscript', 'iframe', 'xmp', 'noembed', 'noframes', 'plaintext']);
  let raw = null;
  let templates = 0;
  const assetUrl = prefix === '../' ? String.raw`\.\.\/` : String.raw`\.\/`;
  const url = String.raw`"${assetUrl}([^"?]+)\?v=(${cacheTokenSource})(?:&[^"<>\s]+)?"`;
  const script = new RegExp(`^<script(?: type="module"| defer)? src=${url}(?: defer)?>`);
  const stylesheet = new RegExp(`^<link rel="stylesheet" href=${url}>`);
  for (const token of html.matchAll(tokens)) {
    const [markup, name] = token;
    const element = name?.toLowerCase();
    if (element === undefined) continue;
    const closing = markup.startsWith('</');
    if (raw) {
      if (closing && raw === element && raw !== 'plaintext') raw = null;
      continue;
    }
    if (element === 'template') templates += closing ? -1 : 1;
    if (!closing && rawElements.has(element)) raw = element;
    if (templates || closing) continue;
    const cache = script.exec(markup) ?? stylesheet.exec(markup);
    if (!cache || !assets.has(cache[1])) continue;
    const [tag, asset, key] = cache;
    const literal = `${prefix}${asset}?v=`;
    const start = token.index + tag.indexOf(literal) + literal.length;
    assert.ok(html.indexOf(literal) === start - literal.length &&
      html.indexOf(literal, start) === -1, 'PAIRED_APP_AMBIGUOUS_CACHE_REFERENCE');
    references.set(asset, {start, end: start + key.length, key});
  }
  assert.ok(references.size === assets.size, 'PAIRED_APP_CACHE_REFERENCE_MISSING');
  return references;
}

function contrastInsertion(html) {
  const marker = html.indexOf(contrastFollowingStyle);
  const head = html.indexOf('<head>');
  const end = html.indexOf('</head>');
  assert.ok(head !== -1 && marker > head && marker < end &&
    html.indexOf(contrastFollowingStyle, marker + 1) === -1 && !html.includes('staging-input-contrast'),
    'PAIRED_APP_CONTRAST_INSERTION_SCOPE_MISMATCH');
  return {start: marker, end: marker, value: contrastBlock};
}

function verifyCaches(oldBytes, newBytes, assets, useContrastStyles) {
  const html = utf8(oldBytes);
  const next = utf8(newBytes);
  const oldReferences = cacheReferences(html, assets);
  const newReferences = cacheReferences(next, assets);
  const edits = useContrastStyles ? [contrastInsertion(html)] : [];
  for (const [asset, {oldBlob, newBlob, legacyOldToken, keyLength}] of assets) {
    const {start, end, key: oldKey} = oldReferences.get(asset);
    const {key: newKey} = newReferences.get(asset);
    const oldMatches = legacyOldToken === undefined ? gitCacheKey.test(oldKey) && oldBlob.startsWith(oldKey) : oldKey === legacyOldToken;
    assert.ok(oldKey !== newKey && oldMatches && gitCacheKey.test(newKey) && newBlob.startsWith(newKey) &&
      (keyLength === undefined || oldKey.length === keyLength && newKey.length === keyLength),
      'PAIRED_APP_CACHE_BLOB_MISMATCH');
    edits.push({start, end, value: newKey});
  }
  edits.sort((a, b) => a.start - b.start);
  assert.ok(applyEdits(html, edits) === next, 'PAIRED_APP_UNDECLARED_HTML_DELTA');
}

function verifyReviewedAssets(before, after, readBlob, pins, caches, mismatch) {
  for (const [path, oldBlob, newBlob, keyLength, legacyOldToken] of pins) {
    assert.ok(before.get(path) === '100644:' + oldBlob && after.get(path) === '100644:' + newBlob, mismatch);
    readGitFile(before, path, readBlob);
    readGitFile(after, path, readBlob);
    if (keyLength === undefined) continue;
    const stage = path.startsWith('test/');
    caches.get(stage ? 'test/' : '').set(stage ? path.slice(5) : path, {oldBlob, newBlob, keyLength, legacyOldToken});
  }
}

// Invoke only after the immutable workflow review has verified its whole source
// inventory. This proof applies to the two exact divergent runtime findings.
export function reviewProtectedPairedApplication(before, after, readBlob, report, declaration) {
  if (declaration === undefined) return report;
  validateDeclaration(declaration);
  const sidecars = new Map();
  const rootSidecars = new Map();
  const stageSidecars = new Map();
  const environmentCaches = new Map([['', rootSidecars], ['test/', stageSidecars]]);
  const legacyRootTokens = new Map(Object.entries(declaration.legacyRootCacheTokens ?? {}));
  for (const asset of declaration.caches) {
    if (asset === 'app.js') continue;
    const {blobSha: oldBlob} = readGitFile(before, asset, readBlob);
    const {blobSha: newBlob} = readGitFile(after, asset, readBlob);
    assert.ok(oldBlob !== newBlob && before.get('test/' + asset) === before.get(asset) &&
      after.get('test/' + asset) === after.get(asset), 'PAIRED_APP_SIDECAR_NOT_IDENTICAL');
    sidecars.set(asset, {oldBlob, newBlob});
  }
  for (const asset of declaration.rootCaches ?? []) {
    const {blobSha: oldBlob} = readGitFile(before, asset, readBlob);
    const {blobSha: newBlob} = readGitFile(after, asset, readBlob);
    const stage = 'test/' + asset;
    readGitFile(before, stage, readBlob);
    assert.ok(oldBlob !== newBlob && before.get(stage) === after.get(stage), 'PAIRED_APP_ROOT_SIDECAR_SCOPE_MISMATCH');
    rootSidecars.set(asset, {oldBlob, newBlob, legacyOldToken: legacyRootTokens.get(asset)});
  }
  if (declaration.reviewedFeedbackCache) {
    const stage = 'test/' + feedbackScript;
    const {blobSha: oldBlob} = readGitFile(before, stage, readBlob);
    const {blobSha: newBlob} = readGitFile(after, stage, readBlob);
    readGitFile(before, feedbackScript, readBlob);
    assert.ok(oldBlob !== newBlob && before.get(feedbackScript) === after.get(feedbackScript) &&
      report.promoted.some(({path, root, mode}) => path === stage && root === feedbackScript && mode === 'existing-reviewed-package-copy'),
      'PAIRED_APP_FEEDBACK_CACHE_SCOPE_MISMATCH');
    stageSidecars.set(feedbackScript, {oldBlob, newBlob});
  }
  if (declaration.reviewedContrastStyles) {
    verifyReviewedAssets(before, after, readBlob, contrastStyles, environmentCaches, 'PAIRED_APP_CONTRAST_STYLE_BLOB_MISMATCH');
  }
  if (declaration.reviewedVedAccessAssets) {
    verifyReviewedAssets(before, after, readBlob, vedAccessAssets, environmentCaches, 'PAIRED_APP_VED_ACCESS_BLOB_MISMATCH');
  }
  for (const prefix of ['', 'test/']) {
    const oldApp = readGitFile(before, prefix + 'app.js', readBlob);
    const newApp = readGitFile(after, prefix + 'app.js', readBlob);
    verifyReplacements(oldApp.bytes, newApp.bytes, declaration.replacements);
    const assets = new Map(sidecars).set('app.js', {oldBlob: oldApp.blobSha, newBlob: newApp.blobSha});
    for (const [asset, identity] of environmentCaches.get(prefix)) assets.set(asset, identity);
    verifyCaches(readGitFile(before, prefix + 'index.html', readBlob).bytes,
      readGitFile(after, prefix + 'index.html', readBlob).bytes, assets, declaration.reviewedContrastStyles);
  }
  const eligible = ({path, root, reason}) => reason === divergence &&
    (eligibleFiles.has(path) && eligibleFiles.get(path) === root || declaration.reviewedVedAccessAssets && path === 'test/' + vedChat && root === vedChat);
  const review = report.review.filter(row => !eligible(row));
  const promoted = report.review.filter(eligible).map(({path, root}) => ({
    path, root, mode: root === vedChat ? 'verified-exact-ved-access-assets' : 'verified-paired-application-replacements',
  }));
  const status = report.failures.length ? 'FAIL' : review.length ? 'BLOCKED_DIVERGENT_RUNTIME' : 'PASS_STALE_OR_MISSING_GUARD_ONLY';
  return {...report, review, status, promoted: [...report.promoted, ...promoted]};
}

const foregroundPair = {
  frontendSha: 'a6aa829457c94f95654775dc3378a26b22757b9e',
  backendSha: 'c7115d838505feae0421122c97033a9e29df4764',
  baselineManifestSha256: '80392ab1afb04f770eadfdeeb02d069ffec2c949bb1324ec3c4be1019fbaa3e7',
};
const lateBid = 'late-bid-staging-3ff2c9ab03f5.js';
const lateBidAlias = 'late-bid-staging.js';
const stagingOnlyRefresh = [
  'lw-pending-tasks-all-roles-20261109.js',
  'owner-command-center-20261108.js',
  'portal-release-status-20261117.js',
];
const foregroundAssetPins = [
  ['late-bid-staging-3ff2c9ab03f5.js', '84de09ee3d3c5ab6adca5a45fe74ed9ed10b2217', 'affe7e6aa98030b76d8705b02ad7d28e3a660a32', 12],
  ['test/late-bid-staging-3ff2c9ab03f5.js', '447b037d674dc38b2d2608a95a4e014501322ecf', 'c4b6c6210d1b7ee7e4585d7d836b5bc7edc7bc1c', 12],
  ['test/lw-pending-tasks-all-roles-20261109.js', '00a87e924c73f29845e2732654c6085dfc48b3b9', '1c36a3a3295c2dd96f93e182c5f08bfb31f84cf6', 12],
  ['test/owner-command-center-20261108.js', '0f6515776fa4eecce3ebd5e618e9bbefce867784', '7083a52fc1d0016bd69ca2e1766b8261ea4a341a', 12],
  ['test/portal-release-status-20261117.js', '3b770509a95851023e2a4bbd81dd2f5c1da636a7', '6753f20d6a2d1e7f4db31b954b0e335fb96cca3c', 12],
  ['test/portal-feedback-center-20261107.js', '06cb7c31995f55e19a41d8938f023b8a13fa45db', 'ed228eee586f1da66a14c949d308a33d6ebbd3e5', 12],
];
const foregroundFindings = new Map([
  ['test/index.html', divergence],
  [`test/${lateBid}`, divergence],
  [`test/${lateBidAlias}`, 'MISSING_PRODUCTION_RUNTIME'],
  ...stagingOnlyRefresh.map(asset => [`test/${asset}`, 'STALE_PRODUCTION_RUNTIME']),
]);

// Run after the independent exact-pair source contract and builder input checks.
export function reviewProtectedForegroundSource(before, after, readBlob, report, {manifest, lock}) {
  if (lock.frontendSha !== foregroundPair.frontendSha || lock.backendSha !== foregroundPair.backendSha) return report;
  assert.equal(manifestIdentity(manifest), foregroundPair.baselineManifestSha256, 'FOREGROUND_BASELINE_MANIFEST_MISMATCH');
  const caches = new Map([['', new Map()], ['test/', new Map()]]);
  verifyReviewedAssets(before, after, readBlob, foregroundAssetPins, caches, 'FOREGROUND_SOURCE_BLOB_MISMATCH');

  const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
  for (const asset of [lateBid, ...stagingOnlyRefresh]) {
    assert.equal(sha256(readGitFile(before, asset, readBlob).bytes), manifest.assets[asset], 'FOREGROUND_LIVE_ROOT_MISMATCH');
  }
  for (const asset of stagingOnlyRefresh) {
    assert.equal(after.get(asset), before.get(asset), 'FOREGROUND_ROOT_SIDECAR_CHANGED');
  }
  for (const [prefix, assets] of caches) {
    verifyCaches(readGitFile(before, `${prefix}index.html`, readBlob).bytes,
      readGitFile(after, `${prefix}index.html`, readBlob).bytes, assets, false);
  }

  const manual = utf8(readGitFile(after, 'test/manual/index.html', readBlob).bytes);
  const manualAssets = new Map(caches.get('test/'));
  manualAssets.delete('portal-release-status-20261117.js');
  for (const [asset, {key}] of cacheReferences(manual, manualAssets, '../')) {
    assert.equal(key, manualAssets.get(asset).newBlob.slice(0, 12), 'FOREGROUND_MANUAL_CACHE_MISMATCH');
  }
  for (const entrypoint of ['index.html', 'test/index.html', 'test/manual/index.html']) {
    assert.ok(!utf8(readGitFile(after, entrypoint, readBlob).bytes).includes(lateBidAlias), 'FOREGROUND_ALIAS_REFERENCED');
  }

  assert.ok(!before.has(lateBidAlias) && !after.has(lateBidAlias), 'FOREGROUND_ALIAS_OUTSIDE_STAGING');
  const alias = readGitFile(after, `test/${lateBidAlias}`, readBlob);
  const served = readGitFile(after, `test/${lateBid}`, readBlob);
  assert.equal(alias.blobSha, served.blobSha, 'FOREGROUND_ALIAS_BYTES_MISMATCH');
  const buildInfo = JSON.parse(utf8(readGitFile(after, 'test/build-info.json', readBlob).bytes));
  const stagingManifest = JSON.parse(utf8(readGitFile(after, 'test/staging-manifest.json', readBlob).bytes));
  const digest = sha256(served.bytes);
  assert.equal(buildInfo.lateBidUiScript, lateBid, 'FOREGROUND_ALIAS_ASSET_MISMATCH');
  assert.equal(buildInfo.lateBidUiSha, served.blobSha, 'FOREGROUND_ALIAS_GIT_MISMATCH');
  assert.equal(buildInfo.currentAssetSha256[lateBid], digest, 'FOREGROUND_ALIAS_HASH_MISMATCH');
  assert.deepEqual(buildInfo.task2.frontendCandidateComponents[lateBidAlias], {gitBlob: served.blobSha, sha256: digest},
    'FOREGROUND_ALIAS_COMPONENT_MISMATCH');
  for (const asset of [lateBid, lateBidAlias]) {
    assert.equal(stagingManifest.assetHashes[`test/${asset}`], digest, 'FOREGROUND_ALIAS_MANIFEST_MISMATCH');
  }

  const eligible = ({path, root, reason}) => foregroundFindings.has(path) &&
    foregroundFindings.get(path) === reason && root === path.slice('test/'.length);
  const failures = report.failures.filter(finding => !eligible(finding));
  const review = report.review.filter(finding => !eligible(finding));
  const promoted = [...report.failures, ...report.review].filter(eligible).map(({path, root}) => ({
    path, root, mode: 'verified-foreground-environment-source',
  }));
  const status = failures.length ? 'FAIL' : review.length ? 'BLOCKED_DIVERGENT_RUNTIME' : 'PASS_STALE_OR_MISSING_GUARD_ONLY';
  return {...report, failures, review, status, promoted: [...report.promoted, ...promoted]};
}
