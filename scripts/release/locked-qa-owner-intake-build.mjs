import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {digest,requireCheck,sha40,validateLock} from './locked-release.mjs';

const reviewPath = 'release/owner-single-intake-build-review.v2.json';
const callerPath = '.github/workflows/isolated-qa-oidc-browser.yml';
const workflowId = 418947981;
const jobName = 'isolated-owner-task-intake';
const runNamePrefix = 'Isolated Owner single task intake';
const releaseRoot = fileURLToPath(new URL('../..', import.meta.url));
const fields = ['schemaVersion','frontendSha','backendSha','workflowId','callerBlob'];
const git = (root,args) => execFileSync('git',['-C',root,...args],{encoding:'utf8',maxBuffer:256*1024}).trim();

function trackedBlob(root,commit,path) {
  const entry = git(root,['ls-tree',commit,'--',path]);
  const match = /^100644 blob ([a-f0-9]{40})\t([^\n]+)$/.exec(entry);
  requireCheck(match?.[2]===path,'OWNER_INTAKE_REVIEWED_FILE_REQUIRED');
  return match[1];
}

function readReview(root,head) {
  if (!git(root,['ls-tree',head,'--name-only','--',reviewPath])) return undefined;
  trackedBlob(root,head,reviewPath);
  const review = JSON.parse(git(root,['show',head+':'+reviewPath]));
  requireCheck(review&&Object.getPrototypeOf(review)===Object.prototype&&Object.keys(review).length===fields.length&&
    fields.every(field=>Object.hasOwn(review,field))&&review.schemaVersion===2&&review.workflowId===workflowId&&
    [review.frontendSha,review.backendSha,review.callerBlob].every(value=>typeof value==='string'&&sha40.test(value)&&!/^0+$/.test(value)),
  'OWNER_INTAKE_BUILD_REVIEW_INVALID');
  return review;
}

// callerBlob already seals this dependency and the direct job's admission
// condition. Historical callers without a Mac gate keep their original pins.
function reviewedMacPrehostPin(callerSource, job) {
  const slots = callerSource.split('\n  mac-prehost-admission:\n');
  const guarded = /^    needs: mac-prehost-admission$/m.test(job) &&
    /^    if: needs\.mac-prehost-admission\.result == 'success' && needs\.mac-prehost-admission\.outputs\.admission-digest != '' && /m.test(job);
  if (slots.length === 1) {
    requireCheck(!job.includes('mac-prehost-admission'), 'OWNER_INTAKE_MAC_ADMISSION_MISMATCH');
    return {};
  }
  const gate = slots[1].split(/\n {0,2}\S/)[0];
  const references = [...gate.matchAll(/^    uses: hakaru4i-afk\/freight-quotes-web\/\.github\/workflows\/mac-prehost-admission\.yml@([a-f0-9]{40})$/gm)];
  const sha = references[0]?.[1];
  requireCheck(slots.length === 2 && guarded && references.length === 1 && !/^0+$/.test(sha ?? '') &&
    /^      surface: isolated-e2e$/m.test(gate) && /^      budget-profile: isolated-e2e$/m.test(gate),
  'OWNER_INTAKE_MAC_ADMISSION_MISMATCH');
  return {macPrehostWorkflowSha:sha};
}

// The registered direct job is defined by the exact trusted FE checkout.
// Resolve the workflow revision there so review can precede its final merge SHA.
export function reviewedOwnerIntakeWorkflowPins(lock,root=releaseRoot) {
  const head = git(root,['rev-parse','HEAD']);
  const review = readReview(root,head);
  if (!review||lock.frontendSha!==review.frontendSha||lock.backendSha!==review.backendSha) return undefined;
  git(root,['merge-base','--is-ancestor',head,'refs/remotes/origin/main']);
  requireCheck(trackedBlob(root,head,callerPath)===review.callerBlob,'OWNER_INTAKE_WORKFLOW_BLOB_MISMATCH');
  const callerSource = git(root,['show',head+':'+callerPath]);
  const [before, direct, duplicate] = callerSource.split('\n  '+jobName+':\n');
  const job = direct?.split(/\n {0,2}\S/)[0];
  const title = "inputs.diagnostic_mode == 'owner_task_intake' && inputs.owner_task_confirmation == 'ONE NEW OWNER TASK' && format('"+
    runNamePrefix+" / {0}', github.run_id)";
  requireCheck(duplicate===undefined && before.split('\n').some(line=>line.startsWith('run-name: ')&&line.includes(title)) &&
    job?.includes('\n    runs-on: ubuntu-24.04') && job.includes('\n    environment: isolated-qa') &&
    job.includes('\n      id-token: write') && !/^    uses:/m.test(job), 'OWNER_INTAKE_DIRECT_JOB_MISMATCH');
  return Object.freeze({workflowId,workflowPath:callerPath,workflowSha:head,jobName,runNamePrefix,
    ...reviewedMacPrehostPin(callerSource,job)});
}

export function readReviewedOwnerIntakeLock(root=releaseRoot) {
  const head=git(root,['rev-parse','HEAD']);
  const review=readReview(root,head);
  requireCheck(review,'OWNER_INTAKE_BUILD_REVIEW_REQUIRED');
  const lock=validateLock({frontendSha:review.frontendSha,backendSha:review.backendSha});
  requireCheck(reviewedOwnerIntakeWorkflowPins(lock,root),'OWNER_INTAKE_BUILD_REVIEW_REQUIRED');
  return lock;
}

export const ownerIntakeWorkflowPinsDigest = pins=>pins&&digest(JSON.stringify(pins));
