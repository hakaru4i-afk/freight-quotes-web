import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';

const cssPaths = new Set(['owner-command-center-20261108.css', 'style.css']);
export const vedChat = 'lw-ved-shared-chat-20261109.js';
export const reviewedVedChatBlobs = [
  [vedChat, '578827cdb6bc106921375fac8cb174e8fbfcdd2b', '034dee864a6b0797c775fb5b9f626c959cea6354'],
  ['test/' + vedChat, '81451ff9ec5e9cf8229041d946145461134d41c0', 'c556d5ce5efd020426a63ab215991ace8cc365f5'],
];
// The runtime evidence covers these exact Production and Staging scripts and
// their surrounding frontend revisions.
const vedChatRevisions = {
  baselineFrontendSha: 'd72a1fc828068b02ffc4f900c50a2cc4fad2d862',
  candidateFrontendSha: '1f1e84b959ddef51684f522e80f081692888a70b',
};
const cacheKeyLengths = {
  '': new Map([
    ['bundle.css', 16],
    ['lw-ved-shared-chat-20261109.js', 16],
    ['ved-single-workspace-20261108.js', 20],
  ]),
  'test/': new Map([
    'app.js', 'lw-contrast-canonical-20261111.css', 'lw-ved-shared-chat-20261109.css',
    'lw-ved-shared-chat-20261109.js', 'offer-score-methodology-20261117.css',
    'owner-command-center-20261108.css', 'portal-contrast-accessibility-20261108.css',
    'portal-feedback-center-20261107.js', 'style.css', 'task2.css', 'ved-single-workspace-20261108.js',
  ].map(path => [path, 12])),
};
export const contrastFollowingStyle = '\n\n<style id="qa011-owner-winner-actions">';
export const contrastBlock = `

<style id="staging-input-contrast">
#root .cycle-login .auth-card input:not([type="hidden"]) {
  border-color:#8997ad!important;
}
#root .cabinet-app[data-cabinet-role="owner"] .cabinet-panel[data-section="team"]
  article.notice form.section input[type="password"],
#root .cabinet-app[data-cabinet-role="logistic"] #lw-ved-chat-page
  form.lw-ved-chat-composer textarea[name="body"]:not(:disabled) {
  border-color:#526e89!important;
}
body dialog.public-support :is(input,textarea):not([type="checkbox"]):not([type="radio"]):not(.support-trap) {
  color-scheme:light;
  color:#13283e!important;
  -webkit-text-fill-color:#13283e!important;
  caret-color:#13283e!important;
}
</style>`;

function readGitText(tree, path, readBlob) {
  const identity = tree.get(path);
  assert.match(identity ?? '', /^100644:[a-f0-9]{40}$/);
  const bytes = readBlob(identity.slice(7));
  assert.ok(Buffer.isBuffer(bytes));
  const digest = createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
  assert.equal(identity, '100644:' + digest);
  const text = bytes.toString('utf8');
  assert.ok(Buffer.from(text).equals(bytes));
  return text;
}

function cssHunks(previous, candidate) {
  const before = previous.split('\n');
  const after = candidate.split('\n');
  assert.equal(before.length, after.length);
  const regions = [];
  const context = 3;
  for (const [line, value] of before.entries()) {
    if (value === after[line]) continue;
    const start = line - context;
    const end = line + context + 1;
    assert.ok(start >= 0 && end <= before.length);
    const current = regions.at(-1);
    if (current && start <= current.end) current.end = end;
    else regions.push({start, end});
  }
  assert.ok(regions.length > 0);
  return regions.map(({start, end}) => {
    const oldHunk = before.slice(start, end).join('\n');
    const newHunk = after.slice(start, end).join('\n');
    assert.equal(previous.split(oldHunk).length, 2);
    assert.equal(candidate.split(newHunk).length, 2);
    return [oldHunk, newHunk];
  });
}

function proveEntrypoint(before, after, prefix, readBlob) {
  const path = prefix + 'index.html';
  const previous = readGitText(before, path, readBlob);
  const candidate = readGitText(after, path, readBlob);
  const blockId = 'id="staging-input-contrast"';
  assert.ok(!previous.includes(blockId) && candidate.split(blockId).length === 2);
  const blockAt = candidate.indexOf(contrastBlock);
  const headStart = candidate.indexOf('<head>');
  const headEnd = candidate.indexOf('</head>');
  assert.ok(headStart >= 0 && blockAt > headStart && blockAt + contrastBlock.length < headEnd);
  assert.equal(previous.split(contrastFollowingStyle).length, 2);
  assert.ok(candidate.startsWith(contrastFollowingStyle, blockAt + contrastBlock.length));
  const withoutContrast = candidate.replace(contrastBlock, '');

  const assetReference = /\b(?:src|href)="\.\/([A-Za-z0-9_./-]+\.(?:js|mjs|css))(?:\?v=([a-f0-9]{12,40}))?"/g;
  const priorRefs = [...previous.matchAll(assetReference)];
  const nextRefs = [...withoutContrast.matchAll(assetReference)];
  assert.equal(priorRefs.length, nextRefs.length);
  const changedPaths = new Set();
  let index = 0;
  const reconstructed = withoutContrast.replace(assetReference, (reference, asset, key) => {
    const [, priorAsset, priorKey] = priorRefs[index++];
    assert.equal(asset, priorAsset);
    const assetPath = prefix + asset;
    const assetChanged = before.get(assetPath) !== after.get(assetPath);
    assert.equal(key !== priorKey, assetChanged);
    if (!assetChanged) return reference;
    const keyLength = cacheKeyLengths[prefix].get(asset);
    assert.match(before.get(assetPath) ?? '', /^100644:[a-f0-9]{40}$/);
    assert.ok(keyLength && key?.length === keyLength && priorKey?.length === keyLength);
    assert.ok(!changedPaths.has(asset));
    readGitText(after, assetPath, readBlob);
    assert.equal(key, after.get(assetPath).slice(7, 7 + keyLength));
    changedPaths.add(asset);
    return reference.replace(key + '"', priorKey + '"');
  });
  assert.ok(changedPaths.size > 0);
  assert.equal(reconstructed, previous);
}

function proveVedChat(before, after, readBlob, sourceRevisions) {
  assert.deepEqual(sourceRevisions, vedChatRevisions);
  for (const [path, oldBlob, newBlob] of reviewedVedChatBlobs) {
    assert.equal(before.get(path), '100644:' + oldBlob);
    assert.equal(after.get(path), '100644:' + newBlob);
  }
  for (const [path] of reviewedVedChatBlobs) {
    readGitText(before, path, readBlob);
    readGitText(after, path, readBlob);
  }
}

// Invoke after protected source review. Content and runtime checks still apply
// to the exact locked pair.
export function reviewPairedSourcePromotion(before, after, readBlob, report, sourceRevisions) {
  const promoted = [];
  const review = report.review.filter(finding => {
    const {path, root, reason} = finding;
    if (path !== `test/${root}` || reason !== 'DIVERGENT_ENVIRONMENT_RUNTIME_REQUIRES_FUNCTIONAL_REVIEW') return true;
    if (!cssPaths.has(root) && root !== 'index.html' && root !== vedChat) return true;
    try {
      if (root === 'index.html') {
        proveEntrypoint(before, after, '', readBlob);
        proveEntrypoint(before, after, 'test/', readBlob);
      } else if (root === vedChat) {
        proveVedChat(before, after, readBlob, sourceRevisions);
      } else {
        const hunks = source => cssHunks(readGitText(before, source, readBlob), readGitText(after, source, readBlob));
        assert.deepEqual(hunks(root), hunks(path));
      }
    } catch (error) {
      if (error?.code === 'ERR_ASSERTION') return true;
      throw error;
    }
    const mode = root === vedChat ? 'verified-exact-ved-chat-source-delta' : 'verified-paired-contrast-source-delta';
    promoted.push({path, root, mode});
    return false;
  });
  const status = report.failures.length ? 'FAIL' : review.length ? 'BLOCKED_DIVERGENT_RUNTIME' : 'PASS_STALE_OR_MISSING_GUARD_ONLY';
  return {...report, review, status, promoted: [...report.promoted, ...promoted]};
}
