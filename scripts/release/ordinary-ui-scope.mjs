import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
import {productionReviewPaths, readProtectedReview, verifyBuilderInput, verifyReviewedSource} from './a04-release-contract.mjs';
import {assertUnchangedSh92Backend, assertUnchangedSh92Review} from './locked-candidate-source-scope.mjs';
import {assertOrdinaryProductionCutover} from './locked-classification-cutover-admission.mjs';
import {checkoutSha} from './locked-evidence-run.mjs';
import {readFiles} from './locked-pages-assets.mjs';
import {existingQaPackage} from './locked-qa-package.mjs';
import {digest, readLock, requireCheck, validateFrontendPlan, validateLock, verifyFrontendProjection} from './locked-release.mjs';
import {auditPromotion, tree} from './production-promotion-audit.mjs';

const hash = value => digest(JSON.stringify(value));
const visualAssets = ['index.html', 'lw-premium-landing-20261108.js', 'p001-entry.css', 'p001-workspace.jpg'];

function git(directory, ...args) {
  return execFileSync('git', ['--no-replace-objects', '-C', directory, ...args], {
    maxBuffer: 32 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe']
  });
}

// The ordinary proof is only for the reviewed visual change. The active
// protected workflow, actual checkout and immutable review must all agree.
export function verifyOrdinaryScope({control, frontend, backend, lock, manifest, workflowSha}) {
  validateLock(lock);
  const review = readProtectedReview(control, workflowSha, lock);
  const plan = validateFrontendPlan(lock, review);
  assertUnchangedSh92Review(lock, plan);
  const locked = readLock(join(control, 'release-lock.json'));
  requireCheck(locked.frontendSha === lock.frontendSha && locked.backendSha === lock.backendSha &&
    Object.keys(plan.root).length === visualAssets.length &&
    visualAssets.every(name => Object.hasOwn(plan.root, name)), 'ORDINARY_UI_VISUAL_SCOPE');
  const paths = productionReviewPaths(lock);
  const contract = git(control, 'show', workflowSha + ':' + paths.contract);
  requireCheck(git(control, 'rev-parse', workflowSha + ':' + paths.contract).toString().trim() ===
    '2b2ae62953d974bdbbb977b5f5f57adf72d9b3ad', 'ORDINARY_UI_REVIEW_CHANGED');

  checkoutSha(frontend, lock.frontendSha, {cleanPath: '.'});
  const before = tree(control, plan.baseline.frontendSha);
  const after = tree(frontend, lock.frontendSha);
  verifyReviewedSource(before, after, review, manifest, lock);
  const files = readFiles(frontend);
  verifyBuilderInput(after, files);
  verifyFrontendProjection(lock, manifest, files, plan);
  const expected = [...visualAssets, ...Object.keys(plan.stage).map(name => 'test/' + name)].sort();
  const changes = git(control, 'diff', '--name-only', '--no-renames', '-z', plan.baseline.frontendSha, lock.frontendSha)
    .toString().split('\0').filter(Boolean).sort();
  requireCheck(changes.length === expected.length && changes.every((path, i) => path === expected[i]),
    'ORDINARY_UI_UNREVIEWED_CHANGE');
  const promotion = auditPromotion(before, after, {
    frontend: plan, readBlob: id => git(control, 'cat-file', 'blob', id)
  });
  requireCheck(!promotion.failures.length && !promotion.review.length && promotion.changed === 5 &&
    promotion.promoted.some(p => p.path === 'test/app.js' && p.mode === 'verified-generated-build-marker-only') &&
    promotion.promoted.some(p => p.path === 'test/index.html' && p.mode === 'verified-frontend-entrypoint-delta'),
    'ORDINARY_UI_FUNCTIONAL_CHANGE');

  // The backend tree binds all writers, role definitions and schema bytes.
  // The existing QA proof additionally binds the exact build recipe and API.
  checkoutSha(backend, lock.backendSha, {cleanPath: '.'});
  const backendTree = assertUnchangedSh92Backend(backend, lock, plan);
  assertOrdinaryProductionCutover(lock, backend);
  const proof = existingQaPackage(backend, lock);
  const frontendTree = git(frontend, 'rev-parse', 'HEAD^{tree}').toString().trim();
  return {
    kind: 'ordinary-interface-only', workflowSha, ...lock, frontendTree, backendTree,
    baselineSha256: plan.baseline.manifestSha256, reviewSha256: digest(contract),
    projectionSha256: hash({root: plan.root, stage: plan.stage, published: plan.published}),
    writerSha256: hash({backendTree, frontendTree, qaInputSha256: proof.qaInputSha256}),
    qaInputSha256: proof.qaInputSha256, apiIdentitySha256: hash(plan.api),
    qaIdentitySha256: hash(plan.qa), backupControlSha: plan.backupControlSha
  };
}
