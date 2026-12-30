import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {digest,requireCheck,sha40,web} from './locked-release.mjs';

const reviewPath = 'release/owner-single-intake-build-review.v2.json';
const callerPath = '.github/workflows/owner-single-intake.yml';
const reusablePath = '.github/workflows/owner-single-intake-authority.yml';
const jobName = 'owner-single-intake / intake';
const runNamePrefix = 'Owner single CRM intake';
const releaseRoot = fileURLToPath(new URL('../..', import.meta.url));
const fields = ['schemaVersion','frontendSha','backendSha','workflowId','callerBlob','reusableSha','reusableBlob'];
const git = (root,args) => execFileSync('git',['-C',root,...args],{encoding:'utf8',maxBuffer:256*1024}).trim();

function trackedBlob(root,commit,path) {
  const entry = git(root,['ls-tree',commit,'--',path]);
  const match = /^100644 blob ([a-f0-9]{40})\t([^\n]+)$/.exec(entry);
  requireCheck(match?.[2]===path,'OWNER_INTAKE_REVIEWED_FILE_REQUIRED');
  return match[1];
}

// Both workflow definitions must come from the trusted FE checkout. The
// workflow revision is derived from that checkout so the review can be
// committed before its final main SHA is known.
export function reviewedOwnerIntakeWorkflowPins(lock,root=releaseRoot) {
  const head = git(root,['rev-parse','HEAD']);
  if (!git(root,['ls-tree',head,'--name-only','--',reviewPath])) return undefined;
  trackedBlob(root,head,reviewPath);
  const review = JSON.parse(git(root,['show',head+':'+reviewPath]));
  requireCheck(review&&Object.getPrototypeOf(review)===Object.prototype&&Object.keys(review).length===fields.length&&
    fields.every(field=>Object.hasOwn(review,field))&&review.schemaVersion===2&&Number.isSafeInteger(review.workflowId)&&review.workflowId>0&&
    [review.frontendSha,review.backendSha,review.callerBlob,review.reusableSha,review.reusableBlob].every(value=>typeof value==='string'&&sha40.test(value)&&!/^0+$/.test(value)),
  'OWNER_INTAKE_BUILD_REVIEW_INVALID');
  if (lock.frontendSha!==review.frontendSha||lock.backendSha!==review.backendSha) return undefined;
  git(root,['merge-base','--is-ancestor',head,'refs/remotes/origin/main']);
  requireCheck(trackedBlob(root,head,callerPath)===review.callerBlob&&
    trackedBlob(root,review.reusableSha,reusablePath)===review.reusableBlob,'OWNER_INTAKE_WORKFLOW_BLOB_MISMATCH');
  const callerSource = git(root,['show',head+':'+callerPath]);
  const reusableRef = 'uses: '+web+'/'+reusablePath+'@'+review.reusableSha;
  requireCheck(callerSource.split('\n').filter(line=>line.trim()===reusableRef).length===1,
    'OWNER_INTAKE_REUSABLE_PIN_MISMATCH');
  return Object.freeze({workflowId:review.workflowId,workflowPath:callerPath,workflowSha:head,
    jobWorkflowPath:reusablePath,jobWorkflowSha:review.reusableSha,jobName,runNamePrefix});
}

export const ownerIntakeWorkflowPinsDigest = pins=>pins&&digest(JSON.stringify(pins));
