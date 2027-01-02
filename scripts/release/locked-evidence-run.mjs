import {execFileSync} from 'node:child_process';
import {readFileSync, writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fixtureRepair} from './locked-browser-fixtures.mjs';
import {digest, protectedBackupSafetySource, requireCheck, sha40, validId, web} from './locked-release.mjs';
import {owner467CustodyScope, ownerSingleIntakeScope, readIsolatedCandidate, readOwner467CustodyStagingLock, readOwnerSingleIntakeLock, readQaStagingLock} from './locked-qa-owner-staging-lock.mjs';

export const readJson = path => JSON.parse(readFileSync(path, 'utf8'));

export function checkoutSha(directory, expected, {ancestor = false, cleanPath} = {}) {
  const git = (...args) => execFileSync('git', ['-C', directory, ...args], {encoding: 'utf8'}).trim();
  requireCheck(git('rev-parse', 'HEAD') === expected, 'EVIDENCE_CHECKOUT_MISMATCH');
  if (ancestor) git('merge-base', '--is-ancestor', expected, 'refs/remotes/origin/main');
  if (cleanPath) requireCheck(git('status', '--porcelain', '--untracked-files=all', '--', cleanPath) === '',
    'EVIDENCE_SOURCE_FILES_MODIFIED');
  return expected;
}

export function runReceipt(lock, kind, env = process.env) {
  requireCheck(env.GITHUB_ACTIONS === 'true' && env.GITHUB_REPOSITORY === web &&
    env.GITHUB_REF === 'refs/heads/main' && env.GITHUB_EVENT_NAME === 'workflow_dispatch' &&
    env.GITHUB_ACTOR === 'hakaru4i-afk' && env.GITHUB_TRIGGERING_ACTOR === 'hakaru4i-afk' &&
    validId(env.GITHUB_RUN_ID) && validId(env.GITHUB_RUN_ATTEMPT) && sha40.test(env.GITHUB_SHA),
  'PROTECTED_MAIN_EVIDENCE_REQUIRED');
  const custody=readOwner467CustodyStagingLock(env);
  const single=custody || readOwnerSingleIntakeLock(env);
  if(single)requireCheck(single.frontendSha===lock.frontendSha&&single.backendSha===lock.backendSha,
    'OWNER_INTAKE_STAGING_RECEIPT_PAIR_MISMATCH');
  const candidate = readIsolatedCandidate(env);
  if (candidate) requireCheck(candidate.lock.frontendSha === lock.frontendSha &&
    candidate.lock.backendSha === lock.backendSha, 'ISOLATED_CANDIDATE_EVIDENCE_PAIR_MISMATCH');
  return {...lock, kind, runId: env.GITHUB_RUN_ID, attempt: env.GITHUB_RUN_ATTEMPT, workflowSha: env.GITHUB_SHA,
    ...(single?{scope:custody ? owner467CustodyScope : ownerSingleIntakeScope,productionAuthorized:false}:{}),
    ...(candidate ? {scope: 'isolated-candidate', taskIdentity: candidate.taskIdentity,
      dispatchDigest: candidate.dispatchDigest, productionAuthorized: false} : {})};
}

 
// Weekly diagnostics may attest the same runtime, but cannot mint a release receipt.
// Keep runReceipt strictly manual for every existing release consumer.
export function weeklyDiagnosticIdentity(lock, env=process.env, event=readJson(env.GITHUB_EVENT_PATH)) {
  requireCheck(env.GITHUB_ACTIONS==='true' && env.GITHUB_REPOSITORY===web &&
    env.GITHUB_REF==='refs/heads/main' && env.GITHUB_EVENT_NAME==='schedule' &&
    env.GITHUB_ACTOR==='hakaru4i-afk' && env.GITHUB_ACTOR_ID==='349383214' &&
    env.GITHUB_TRIGGERING_ACTOR==='hakaru4i-afk' &&
    env.GITHUB_WORKFLOW_REF===web+'/.github/workflows/isolated-qa-oidc-browser.yml@refs/heads/main' &&
    env.RUNNER_ENVIRONMENT==='github-hosted' && env.WEEKLY_REGRESSION==='true' &&
    event?.schedule==='0 6 1,15 * *' && validId(env.GITHUB_RUN_ID) &&
    validId(env.GITHUB_RUN_ATTEMPT) && sha40.test(env.GITHUB_SHA),
    'PROTECTED_WEEKLY_DIAGNOSTIC_REQUIRED');
  return {...lock, kind:'weekly-diagnostic', runId:env.GITHUB_RUN_ID, attempt:env.GITHUB_RUN_ATTEMPT,
    workflowSha:env.GITHUB_SHA, releaseAuthorized:false, productionAuthorized:false};
}

// Do not await the CLI at module scope: locked-qa-package imports checkoutSha from this module.
async function main() {
  const [kind, candidate, reportPath, outputPath] = process.argv.slice(2);
  const lock = readQaStagingLock();
  const field = {frontend: 'frontendSha', backend: 'backendSha'}[kind];
  requireCheck(field, 'UNKNOWN_REGRESSION_KIND');
  const sourceSha = checkoutSha(candidate, lock[field], {ancestor: kind === 'backend'});
  const report = readFileSync(reportPath);
  const receipt = {...runReceipt(lock, kind), sourceSha, generatedAt: new Date().toISOString(), reportSha256: digest(report)};
  if (kind === 'frontend') receipt.fixtureRepair = fixtureRepair('verify',candidate,sourceSha);
  if (kind === 'backend') {
    const {qaInputSha256} = await import('./locked-qa-package.mjs');
    receipt.qaInputSha256 = qaInputSha256(candidate, lock);
    const tested = process.env.TESTED_BACKUP_CONTROL_SHA;
    requireCheck(tested === (protectedBackupSafetySource(lock) ?? sourceSha), 'BACKUP_SAFETY_SOURCE_NOT_ATTESTED');
    receipt.backupControlSha = tested;
  }
  writeFileSync(outputPath, JSON.stringify(receipt) + '\n', {flag: 'wx'});
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  main().catch(error => { console.error(error); process.exitCode = 1; });
}
