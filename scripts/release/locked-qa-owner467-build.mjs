import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {digest, requireCheck, validateLock} from './locked-release.mjs';

const releaseRoot = fileURLToPath(new URL('../..',import.meta.url));
const approvalPath = 'release/owner-467-custody-build-review.v1.json';
const callerPath = '.github/workflows/owner-467-external-dispatch.yml';
const protectedBase = '6c4acb668161e73ef2e75861aef5c405f3837676';
const sha = /^(?!0{40}$)[a-f0-9]{40}$/;
const hex = /^(?!0{64}$)[a-f0-9]{64}$/;
const meters = [
  'github-hosted-minutes','github-artifact-bytes','supabase-edge-invocations',
  'supabase-egress','supabase-log-ingestion','supabase-storage',
];
const fields = (value,keys) => value && typeof value === 'object' && !Array.isArray(value) &&
  Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value,key));
const natural = value => Number.isSafeInteger(value) && value >= 0;
const git = (root,...args) => execFileSync('git',['--no-replace-objects','-C',root,...args],{
  encoding:'utf8',maxBuffer:256*1024,timeout:15000,stdio:['ignore','pipe','pipe'],
}).trim();

function blob(root, head, path) {
  const entry = /^100644 blob ([a-f0-9]{40})\t([^\n]+)$/.exec(git(root,'ls-tree',head,'--',path));
  requireCheck(entry?.[2] === path,'OWNER_467_CUSTODY_REVIEWED_BLOB');
  return entry[1];
}

function reviewed(root) {
  const head = git(root,'rev-parse','HEAD');
  if (!git(root,'ls-tree',head,'--name-only','--',approvalPath)) return undefined;
  blob(root,head,approvalPath);
  const approval = JSON.parse(git(root,'show',head + ':' + approvalPath));
  requireCheck(fields(approval,['schemaVersion','frontendSha','backendSha','callerBlob']) &&
    approval.schemaVersion === 1 &&
    [approval.frontendSha,approval.backendSha,approval.callerBlob].every(value => typeof value === 'string' && sha.test(value)),
  'OWNER_467_CUSTODY_BUILD_REVIEW_INVALID');
  return {head,approval};
}

export function reviewedOwner467CustodyPins(lock, root = releaseRoot) {
  const record = reviewed(root);
  if (!record || record.approval.frontendSha !== lock.frontendSha || record.approval.backendSha !== lock.backendSha) return undefined;
  const {head,approval} = record;
  requireCheck(head !== protectedBase && approval.frontendSha !== head && approval.frontendSha !== protectedBase &&
    git(root,'rev-parse','refs/remotes/origin/main') === head, 'OWNER_467_CUSTODY_EXACT_MAIN');
  git(root,'merge-base','--is-ancestor',protectedBase,approval.frontendSha);
  git(root,'merge-base','--is-ancestor',approval.frontendSha,head);
  requireCheck(blob(root,approval.frontendSha,callerPath) === approval.callerBlob &&
    blob(root,head,callerPath) === approval.callerBlob,'OWNER_467_CUSTODY_REVIEWED_SOURCE');
  const caller = git(root,'show',head + ':' + callerPath);
  const slots = caller.split('\n  recover-owner-467:\n');
  const sender = slots[1]?.split(/\n {0,2}\S/)[0];
  requireCheck(slots.length === 2 && caller.includes('\n  preflight-owner-467:\n') &&
    sender?.includes('\n    needs: preflight-owner-467') &&
    sender.includes('\n    runs-on: ubuntu-24.04') && sender.includes(['','    environment:','      name: isolated-qa','      deployment: false'].join('\n')) &&
    sender.includes('\n      id-token: write') && !/^    uses:/m.test(sender),'OWNER_467_CUSTODY_DIRECT_JOB');
  return Object.freeze({workflowSha:head});
}

export function readReviewedOwner467CustodyLock(root = releaseRoot) {
  const record = reviewed(root);
  requireCheck(record,'OWNER_467_CUSTODY_BUILD_REVIEW_REQUIRED');
  const lock = validateLock({frontendSha:record.approval.frontendSha,backendSha:record.approval.backendSha});
  requireCheck(reviewedOwner467CustodyPins(lock,root),'OWNER_467_CUSTODY_BUILD_REVIEW_REQUIRED');
  return lock;
}

// Prepare review bytes only after immutable source adoption. The registration
// commit contains these bytes and is never used as its own source identity.
export function prepareOwner467CustodyReview(frontendSha,backendSha,root=releaseRoot) {
  const lock=validateLock({frontendSha,backendSha});
  requireCheck(frontendSha!==protectedBase && git(root,'rev-parse','refs/remotes/origin/main')===frontendSha &&
    git(root,'rev-parse','HEAD')===frontendSha && !reviewed(root),'OWNER_467_CUSTODY_SOURCE_NOT_ADOPTED');
  git(root,'merge-base','--is-ancestor',protectedBase,frontendSha);
  const callerBlob=blob(root,frontendSha,callerPath);
  return {schemaVersion:1,...lock,callerBlob};
}

export const owner467CustodyPinsDigest = pins => pins && digest(JSON.stringify(pins));

export function reviewedOwner467CustodyBudget(budget, lock, now = Date.now()) {
  requireCheck(fields(budget,['schemaVersion','frontendSha','backendSha','spendCapMicros','meters']) &&
    budget.schemaVersion === 1 && budget.frontendSha === lock.frontendSha && budget.backendSha === lock.backendSha &&
    budget.spendCapMicros === 0 && Array.isArray(budget.meters) && budget.meters.length === meters.length,
  'OWNER_467_CUSTODY_BUDGET');
  const rows = new Map(budget.meters.map(row => [row?.name,row]));
  requireCheck(rows.size === meters.length,'OWNER_467_CUSTODY_BUDGET_SCOPE');
  let expiresAt=Infinity;
  const minimums={'github-hosted-minutes':31,'github-artifact-bytes':3*65536,'supabase-edge-invocations':5};
  for (const name of meters) {
    const row = rows.get(name);
    requireCheck(fields(row,['name','includedRemaining','plannedUpperBound','observedAt','periodEndsAt','observationSha256']) &&
      natural(row.includedRemaining) && natural(row.plannedUpperBound) && row.plannedUpperBound <= row.includedRemaining &&
      row.plannedUpperBound >= (minimums[name] ?? 0) &&
      hex.test(row.observationSha256 ?? ''),'OWNER_467_CUSTODY_BUDGET_METER');
    const observed = Date.parse(row.observedAt);
    const expires=Math.min(observed+15*60000,Date.parse(row.periodEndsAt));
    requireCheck(observed <= now && expires > now,'OWNER_467_CUSTODY_BUDGET_STALE');
    expiresAt=Math.min(expiresAt,expires);
  }
  return {digest:digest(JSON.stringify(budget)),expiresAt};
}

if(process.argv[1] && resolve(process.argv[1])===resolve(import.meta.filename)) {
  const [frontendSha,backendSha]=process.argv.slice(2);
  console.log(JSON.stringify(prepareOwner467CustodyReview(frontendSha,backendSha),null,2));
}
