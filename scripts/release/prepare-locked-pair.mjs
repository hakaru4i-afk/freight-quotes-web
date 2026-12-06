// Upstream of the existing two-SHA lock and protected QA. No refs, lock file,
// credentials, deployments or approvals are written by this command.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {readCurrentSite,validateLock} from './locked-release.mjs';
import {prepareCandidateCommit} from './compose-release-tree.mjs';

function verifyMain(repo,plan){
 const git=(...args)=>execFileSync('git',['-C',repo,...args],{encoding:'utf8'}).trim();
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
 verifyMain(frontendRepo,plan.frontend);verifyMain(backendRepo,plan.backend);
 assert.deepEqual(baselineIdentity(await readSite()),baselineIdentity(live),'LIVE_BASELINE_CHANGED');
 const releaseLock=validateLock({frontendSha:frontend.candidateSha,backendSha:backend.candidateSha});
 return {state:'PREPARED_NOT_ACCEPTED',releaseLock,frontend,backend,productionAuthorized:false};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const [planPath,frontendRepo,backendRepo]=process.argv.slice(2);
 assert.ok(planPath&&frontendRepo&&backendRepo,'USAGE: prepare-locked-pair.mjs reviewed-pair.json frontend-repo backend-repo');
 const plan=JSON.parse(readFileSync(planPath,'utf8'));
 console.log(JSON.stringify(await prepareLockedPair({plan,frontendRepo,backendRepo}),null,2));
}
