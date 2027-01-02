import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {runInNewContext} from "node:vm";
const stage=readFileSync('test/portal-feedback-center-20261107.js','utf8');
const candidate=readFileSync('release/owner-portal-feedback-center-20261122.js','utf8');
const workflow=readFileSync('.github/workflows/owner-portal-release.yml','utf8');
test('archived Production UI matches its published receipt',()=>{
 const manifest=JSON.parse(readFileSync('production-release-manifest.json','utf8'));
 assert.match(manifest.assets['portal-feedback-center-20261107.js'],/^[a-f0-9]{64}$/);
 const releaseMatch=/^SH-01\.30\.(\d+) v$/.exec(manifest.businessVersion);
 assert.ok(releaseMatch&&Number(releaseMatch[1])>=64,'Issue #173 requires the approved SH64 (or later) production receipt');
 assert.equal(createHash('sha256').update(candidate).digest('hex'),manifest.assets['portal-feedback-center-20261107.js'],'published Owner UI must match the verified production asset digest');
 assert.ok(candidate.includes('data-pf="release-update"'));
 assert.ok(!candidate.includes('data-pf="prepare-release"'));
});
test('staging entrypoint uses the current owner UI content hash',()=>{
 const index=readFileSync('test/index.html','utf8');
 const cacheKey=createHash('sha1').update('blob '+Buffer.byteLength(stage)+'\0').update(stage).digest('hex').slice(0,12);
 assert.ok(index.includes('portal-feedback-center-20261107.js?v='+cacheKey));
});
test('Owner can release after verified task progress reaches 100%',()=>{
 const gate=candidate.split('\n').find(s=>s.startsWith('const isReleaseReady='));
 assert.ok(gate.includes("isOwner===true"));
 assert.ok(gate.includes("execution?.step==='ready_for_review'"));
 assert.ok(gate.includes("execution?.checksPassed===true"));
 assert.ok(!gate.includes('readiness?.passed===4'));
 assert.ok(candidate.includes("!releaseReady||isRunning||isConfirmed||busy?'disabled':''"));
 assert.ok(candidate.includes("action:'release_update'"));
});
test('Owner-only release requires the locked pair, backup and verified API before Pages',()=>{
 assert.match(workflow,/workflow_dispatch:/);
 // Every future production publication must originate from the Owner button.
 assert.doesNotMatch(workflow,/^  push:/m);
 assert.match(workflow,/github.actor == 'hakaru4i-afk'/);
 assert.match(workflow,/github.event_name == 'workflow_dispatch'/);
 assert.match(workflow,/deploy-pages:[\s\S]*?runs-on: [^\n]+inputs\.release_runner/);
 assert.match(workflow,/release_runner:[\s\S]*?default: github/);
 const gate=workflow.split('\n  mac-prehost-admission:\n')[1].split('\n  release-tests:\n')[0];
 assert.match(gate,/^    uses: hakaru4i-afk\/freight-quotes-web\/\.github\/workflows\/mac-prehost-admission\.yml@[a-f0-9]{40}$/m);
 const route="github.event_name == 'pull_request' && 'quick-pr' || 'release'";
 for(const key of ['surface','budget-profile'])assert.ok(gate.includes(key+': ${{ '+route+' }}'));
 assert.match(gate,/github.event.action == 'ready_for_review' && github.event.pull_request.draft == false && github.run_attempt == 1/);
 for(const [name,fallback] of [['release-tests','ubuntu-latest'],['mac-route-smoke','ubuntu-24.04-arm']]){
  const job=workflow.split('\n  '+name+':\n')[1].split(/^  [a-z][a-z-]+:/m)[0];
  assert.match(job,/needs\.mac-prehost-admission\.result == 'success' && needs\.mac-prehost-admission\.outputs\.admission-digest != ''/);
  assert.match(job,/needs\.mac-prehost-admission\.outputs\.registration-source-admission != '' && needs\.mac-prehost-admission\.outputs\.merge-sha == github.sha/);
  assert.ok(job.includes("registration-source-admission != '' || needs.mac-prehost-admission.outputs.ordinary-source-only == 'true') && fromJSON('[\"self-hosted\",\"macOS\",\"ARM64\",\"freight-mac-qa\"]') || '"+fallback+"'"));
  assert.match(job,/ref: \$\{\{ needs\.mac-prehost-admission\.outputs\.merge-sha \|\| github.sha \}\}/);
  assert.match(job,/queue: max/);
 }
 assert.match(workflow,/locked-release\.mjs evidence/);
 assert.match(workflow,/locked-release\.mjs publication-backup/);
 assert.match(workflow,/needs\.backup\.result == 'success'/);
 assert.match(workflow,/locked-release-api\.mjs publish/);
 assert.match(workflow,/uses: actions\/deploy-pages@[0-9a-f]{40}\b/);
});
test('deep browser tests can be run manually but do not run for ordinary pushes',()=>{
 const deep=readFileSync('.github/workflows/owner-main-e2e.yml','utf8');
 assert.doesNotMatch(deep,/^  push:/m);
 assert.match(deep,/workflow_dispatch:/);
});
test('cabinet help explains verified recovery and owner approval in all locales',()=>{
 for(const locale of ["ru:{","en:{","zh:{"])assert.ok(stage.includes(locale));
 assert.match(stage,/полной приёмки, проверенного восстановления и подтверждения владельца/);
 assert.match(stage,/complete acceptance, verified recovery, and Owner approval/);
 assert.match(stage,/完成验收、恢复验证和所有者批准/);
 assert.doesNotMatch(stage,/Бэкапы и E2E отдельно|do not block release|不阻止发布/);
 assert.match(readFileSync('scripts/release/owner-portal-pages.mjs','utf8'),/release\/owner-portal-feedback-center-20261122\.js/);
});

test('task status names the blocker in three languages without a development percentage',()=>{
 const start=candidate.indexOf('const taskStatusLabels=');
 const end=candidate.indexOf('const readinessReasonKeys=',start);
 for(const [lang,waiting,failed,ready] of [
  ['ru','Код создан, ожидается PR','Ошибка проверки task-e2e','Проверки пройдены, готов к приёмке'],
  ['en','In progress. Waiting for a pull request','The task-e2e check failed','Checks passed, ready for review'],
  ['zh','开发中，等待拉取请求','task-e2e 检查失败','检查已通过，等待验收']
 ]){
  const context={byLang:lang,releaseT:()=>({readySummary:ready})};
  runInNewContext(candidate.slice(start,end)+'globalThis.statusText=taskStatusText;',context);
  assert.equal(context.statusText({step:'code_committed_pr_required'}), waiting);
  assert.equal(context.statusText({step:'task_e2e_failed'}), failed);
  assert.equal(context.statusText({step:'ready_for_review',checksPassed:true}),ready);
  assert.notEqual(context.statusText({step:'ready_for_review',checksPassed:false}),ready);
 }
 const panel=candidate.split('\n').find(line=>line.includes('const progressPanel='));
 assert.doesNotMatch(panel,/<progress|%/);
});

test('staging Owner QA button uses only the authenticated exact QA action, and evidence is never publication',()=>{
 assert.match(stage,/data-pf="start-locked-qa"/);
 assert.match(stage,/action:'start_locked_qa',id:item.id,expectedStatus:item.status/);
 assert.match(stage,/lockedQaProgress=/);
 assert.match(stage,/out\.qa\.releaseAuthorized!==false/);
 assert.match(stage,/q\.status!=='not_started'/);
 assert.match(stage,/execution\?\.decision==='accepted'/);
 assert.doesNotMatch(readFileSync("portal-feedback-center-20261107.js","utf8"),/data-pf="start-locked-qa"/);
});

test('one QA click authorizes autonomous server continuation; browser polling is read-only',()=>{
 assert.match(stage,/action:'start_locked_qa',id:item.id,expectedStatus:item.status,autoContinue:true/);
 assert.doesNotMatch(stage,/continueRequestId|continueLockedQa|attemptedQaContinuations/);
});
