import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';

const divergence = 'DIVERGENT_ENVIRONMENT_RUNTIME_REQUIRES_FUNCTIONAL_REVIEW';
const eligibleFiles = new Map([['test/app.js', 'app.js'], ['test/index.html', 'index.html']]);
const generatedMarker = 'currentVersion:"BUILD_ID"';
const assetName = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}\.(?:js|mjs|css)$/;
const cacheTokenSource = '(?:[a-zA-Z0-9._~-]|%[a-fA-F0-9]{2}){1,96}';
const cacheToken = new RegExp(`^${cacheTokenSource}$`);
const gitCacheKey = /^[a-f0-9]{12,40}$/;
const feedbackScript = 'portal-feedback-center-20261107.js';
const maximumHunks = 32;
const maximumHunkBytes = 16 * 1024;
const maximumTotalBytes = 256 * 1024;

function exactKeys(value, keys) {
  return value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

function validateDeclaration(declaration) {
  const keys = ['schemaVersion', 'replacements', 'caches'];
  for (const key of ['rootCaches', 'legacyRootCacheTokens', 'reviewedFeedbackCache']) {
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

function cacheReferences(html, assets) {
  const references = new Map();
  // Verify cache keys only on the canonical tags used by the entrypoints.
  // Tag boundaries include quoted attributes and HTML tag-name delimiters.
  const tokens = /<!--[\s\S]*?(?:--!?>|$)|<\/?([a-zA-Z][a-zA-Z0-9-]*)(?=[\t\n\f\r />])(?:[^"'<>]|"[^"]*"|'[^']*')*>/g;
  const rawElements = new Set(['script', 'style', 'textarea', 'title', 'noscript', 'iframe', 'xmp', 'noembed', 'noframes', 'plaintext']);
  let raw = null;
  let templates = 0;
  const url = String.raw`"\.\/([^"?]+)\?v=(${cacheTokenSource})(?:&[^"<>\s]+)?"`;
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
    const literal = `./${asset}?v=`;
    const start = token.index + tag.indexOf(literal) + literal.length;
    assert.ok(html.indexOf(literal) === start - literal.length &&
      html.indexOf(literal, start) === -1, 'PAIRED_APP_AMBIGUOUS_CACHE_REFERENCE');
    references.set(asset, {start, end: start + key.length, key});
  }
  assert.ok(references.size === assets.size, 'PAIRED_APP_CACHE_REFERENCE_MISSING');
  return references;
}

function verifyCaches(oldBytes, newBytes, assets) {
  const html = utf8(oldBytes);
  const next = utf8(newBytes);
  const oldReferences = cacheReferences(html, assets);
  const newReferences = cacheReferences(next, assets);
  const edits = [];
  for (const [asset, {oldBlob, newBlob, legacyOldToken}] of assets) {
    const {start, end, key: oldKey} = oldReferences.get(asset);
    const {key: newKey} = newReferences.get(asset);
    const oldMatches = legacyOldToken === undefined ? gitCacheKey.test(oldKey) && oldBlob.startsWith(oldKey) : oldKey === legacyOldToken;
    assert.ok(oldKey !== newKey && oldMatches && gitCacheKey.test(newKey) && newBlob.startsWith(newKey),
      'PAIRED_APP_CACHE_BLOB_MISMATCH');
    edits.push({start, end, value: newKey});
  }
  edits.sort((a, b) => a.start - b.start);
  assert.ok(applyEdits(html, edits) === next, 'PAIRED_APP_UNDECLARED_HTML_DELTA');
}

// Invoke only after the immutable workflow review has verified its whole source
// inventory. This proof applies to the two exact divergent runtime findings.
export function reviewProtectedPairedApplication(before, after, readBlob, report, declaration) {
  if (declaration === undefined) return report;
  validateDeclaration(declaration);
  const sidecars = new Map();
  const rootSidecars = new Map();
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
  let feedback;
  if (declaration.reviewedFeedbackCache) {
    const stage = 'test/' + feedbackScript;
    const {blobSha: oldBlob} = readGitFile(before, stage, readBlob);
    const {blobSha: newBlob} = readGitFile(after, stage, readBlob);
    readGitFile(before, feedbackScript, readBlob);
    assert.ok(oldBlob !== newBlob && before.get(feedbackScript) === after.get(feedbackScript) &&
      report.promoted.some(({path, root, mode}) => path === stage && root === feedbackScript && mode === 'existing-reviewed-package-copy'),
      'PAIRED_APP_FEEDBACK_CACHE_SCOPE_MISMATCH');
    feedback = {oldBlob, newBlob};
  }
  for (const prefix of ['', 'test/']) {
    const oldApp = readGitFile(before, prefix + 'app.js', readBlob);
    const newApp = readGitFile(after, prefix + 'app.js', readBlob);
    verifyReplacements(oldApp.bytes, newApp.bytes, declaration.replacements);
    const assets = new Map(sidecars).set('app.js', {oldBlob: oldApp.blobSha, newBlob: newApp.blobSha});
    if (!prefix) {
      for (const [asset, identity] of rootSidecars) assets.set(asset, identity);
    }
    if (prefix && feedback) assets.set(feedbackScript, feedback);
    verifyCaches(readGitFile(before, prefix + 'index.html', readBlob).bytes,
      readGitFile(after, prefix + 'index.html', readBlob).bytes, assets);
  }
  const eligible = ({path, root, reason}) => eligibleFiles.has(path) && eligibleFiles.get(path) === root && reason === divergence;
  const review = report.review.filter(row => !eligible(row));
  const promoted = report.review.filter(eligible).map(({path, root}) => ({path, root, mode: 'verified-paired-application-replacements'}));
  const status = report.failures.length ? 'FAIL' : review.length ? 'BLOCKED_DIVERGENT_RUNTIME' : 'PASS_STALE_OR_MISSING_GUARD_ONLY';
  return {...report, review, status, promoted: [...report.promoted, ...promoted]};
}
