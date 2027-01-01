// Upstream of the existing two-SHA lock and protected QA. No refs, lock file,
// credentials, deployments or approvals are written by this command.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {digest,readCurrentSite,validateLock} from './locked-release.mjs';
import {composeReleaseTree,prepareCandidateCommit} from './compose-release-tree.mjs';
import {assertCandidateSourceScope} from './locked-candidate-source-scope.mjs';

function verifyMain(repo,plan){
 const git=(...args)=>execFileSync('git',['-C',repo,...args],{encoding:'utf8',stdio:['pipe','pipe','pipe']}).trim();
 assert.equal(git('rev-parse','--verify','refs/remotes/origin/main^{commit}'),plan.mainSha,'MAIN_SNAPSHOT_CHANGED');
}
function baselineIdentity(site){
 return [site.businessVersion,site.frontendBuild,site.frontendSourceCommit,site.backendSourceCommit];
}

export async function prepareLockedPair({plan,frontendRepo,backendRepo,readSite=readCurrentSite}){
 assert.ok(plan?.frontend&&plan?.backend,'MISSING_PAIR_SELECTION');
 assert.notEqual(resolve(frontendRepo),resolve(backendRepo),'REPOSITORIES_MUST_BE_DISTINCT');
 const live=await readSite();
 validateLock({frontendSha:live.frontendSourceCommit,backendSha:live.backendSourceCommit});
 assert.equal(plan.frontend.baselineSha,live.frontendSourceCommit,'FRONTEND_BASELINE_NOT_LIVE');
 assert.equal(plan.backend.baselineSha,live.backendSourceCommit,'BACKEND_BASELINE_NOT_LIVE');
 verifyMain(frontendRepo,plan.frontend);verifyMain(backendRepo,plan.backend);
 assert.ok(plan.frontend.selections?.length||plan.backend.selections?.length,'EMPTY_PAIR_SELECTION');
 const frontend=prepareCandidateCommit(frontendRepo,plan.frontend);
 const backend=prepareCandidateCommit(backendRepo,plan.backend);
 assertCandidateSourceScope(frontendRepo,frontend.candidateSha,'frontend');
 assertCandidateSourceScope(backendRepo,backend.candidateSha,'backend');
 verifyMain(frontendRepo,plan.frontend);verifyMain(backendRepo,plan.backend);
 assert.deepEqual(baselineIdentity(await readSite()),baselineIdentity(live),'LIVE_BASELINE_CHANGED');
 const releaseLock=validateLock({frontendSha:frontend.candidateSha,backendSha:backend.candidateSha});
 return {state:'PREPARED_NOT_ACCEPTED',releaseLock,frontend,backend,productionAuthorized:false};
}
// Independently verify the actual adopted remote commits against the approved
// source plan. No release lock is proposed from an orphan or a different tree.
export async function verifyAdoptedPair({plan,releaseLock,frontendRepo,backendRepo,readSite=readCurrentSite}){
 validateLock(releaseLock);
 assert.notEqual(resolve(frontendRepo),resolve(backendRepo),'REPOSITORIES_MUST_BE_DISTINCT');
 assert.ok(plan?.frontend&&plan?.backend,'MISSING_PAIR_SELECTION');
 assert.ok(plan.frontend.selections?.length||plan.backend.selections?.length,'EMPTY_PAIR_SELECTION');
 const live=await readSite();
 const check=(repo,side,candidate,baseline)=>{
  assert.equal(side.baselineSha,baseline,'BASELINE_NOT_LIVE');
  const git=(...args)=>execFileSync('git',['-C',repo,...args],{encoding:'utf8',stdio:['pipe','pipe','pipe']}).trim();
  const remote=git('rev-parse','--verify','refs/remotes/origin/main^{commit}');
  git('merge-base','--is-ancestor',side.mainSha,remote);
  git('merge-base','--is-ancestor',baseline,side.mainSha);
  git('merge-base','--is-ancestor',candidate,remote);
  if(!side.selections.length){
   assert.equal(candidate,baseline,'UNCHANGED_SIDE_MUST_USE_BASELINE');
  }else{
   const expected=composeReleaseTree(repo,side);
   assert.equal(git('rev-parse',candidate+'^{tree}'),expected.candidateTree,'ADOPTED_TREE_MISMATCH');
   assert.equal(git('show','-s','--format=%P',candidate),baseline,'ADOPTED_PARENT_MISMATCH');
  }
  return {candidateSha:candidate,remoteMainSha:remote,tree:git('rev-parse',candidate+'^{tree}')};
 };
 const frontend=check(frontendRepo,plan.frontend,releaseLock.frontendSha,live.frontendSourceCommit);
 const backend=check(backendRepo,plan.backend,releaseLock.backendSha,live.backendSourceCommit);
 assertCandidateSourceScope(frontendRepo,frontend.candidateSha,'frontend');
 assertCandidateSourceScope(backendRepo,backend.candidateSha,'backend');
 assert.deepEqual(baselineIdentity(await readSite()),baselineIdentity(live),'LIVE_BASELINE_CHANGED');
 return {state:'ADOPTED_SOURCE_VERIFIED_NOT_ACCEPTED',releaseLock,frontend,backend,productionAuthorized:false};
}

export function parseReviewedSelection(bytes,approvedDigest){
 assert.match(approvedDigest,/^[a-f0-9]{64}$/,'INVALID_APPROVED_SELECTION_DIGEST');
 assert.equal(digest(bytes),approvedDigest,'APPROVED_SELECTION_DIGEST_MISMATCH');
 return JSON.parse(bytes.toString('utf8'));
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const [planPath,frontendRepo,backendRepo]=process.argv.slice(2);
 assert.ok(planPath&&frontendRepo&&backendRepo,'USAGE: prepare-locked-pair.mjs reviewed-pair.json frontend-repo backend-repo');
 try{
 const plan=parseReviewedSelection(readFileSync(planPath),process.env.APPROVED_SELECTION_SHA256||'');
 const args={plan,frontendRepo,backendRepo};
 const lock=process.env.ADOPTED_RELEASE_PAIR;
 const result=lock?await verifyAdoptedPair({...args,releaseLock:JSON.parse(lock)}):await prepareLockedPair(args);
 // The public workflow must never expose private backend paths or source bytes.
 const summary={...result,frontend:{...result.frontend,changedPaths:undefined},backend:{...result.backend,changedPaths:undefined}};
 console.log(JSON.stringify(summary,null,2));
 }catch(error){
  // Do not print private paths, command stderr or source data to public CI.
  const code=String(error?.message||'').match(/^[A-Z][A-Z0-9_]{5,80}(?=[:\n]|$)/)?.[0]||'EXACT_SOURCE_SELECTION_FAILED';
  console.error(code);process.exitCode=1;
 }
}
