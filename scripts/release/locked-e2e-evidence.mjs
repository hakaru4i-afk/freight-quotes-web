import {task25,task25DeploymentFromReceipt} from './locked-qa-task25.mjs';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {readJson, runReceipt, weeklyDiagnosticIdentity} from './locked-evidence-run.mjs';
import {readQaStagingLock} from './locked-qa-owner-staging-lock.mjs';
import {matrixRetryActors} from './retry-cabinet-matrix.mjs';
import {
  digest,
  qaFunction,
  qaProject,
  requireFreshTime,
  sha64,
  stagingUrl,
} from './locked-release.mjs';


const SECURITY_BASE_IDS=Object.freeze([
 'fixtures-real-owner-assignments','carrierA-cross-id-list-export-notifications','carrierB-cross-id-list-export-notifications',
 'supplier-cross-supplier-order-files-chat-export','supplierB-cross-supplier-order-files-chat-export',
 'active-tender-minimal-anonymous-exception','closed-and-cancelled-tenders-revoke-exception',
 'finalized-tender-retains-only-own-source-records','addressed-logistic-no-ved-authority-or-unrelated-shipment',
 'supplier-ved-logistic-anonymous-cannot-open-tender-data'
]);
export const ROLE_REPORT_SECURITY_ID='role-reports-real-authorization-and-export';
// Resolve the actual locked source, not a feature flag or the current workflow's checkout.
export function candidateRequiresRoleReports(sha){
 assert.match(sha,/^[a-f0-9]{40}$/,'INVALID_REPORT_CANDIDATE_SHA');
 execFileSync('git',['cat-file','-e',sha+'^{commit}']);
 const path='test/role-report-charts.mjs';
 const listing=execFileSync('git',['ls-tree',sha,'--',path],{encoding:'utf8'}).trim();
 if(!listing)return false;
 const source=execFileSync('git',['show',sha+':'+path],{encoding:'utf8'});
 return source.includes('export function reportPeriodComparison(');
}
export function requireSecurityCheckSet(checks,roleReportsRequired){
 assert.ok(Array.isArray(checks),'SECURITY_CHECKS_MISSING');
 const required=[...SECURITY_BASE_IDS,...(roleReportsRequired?[ROLE_REPORT_SECURITY_ID]:[])];
 assert.deepEqual(checks.map(check=>check.id).sort(),required.sort(),'SECURITY_REQUIRED_CHECK_SET_MISMATCH');
 assert.ok(checks.every(check=>check.result==='PASS'),'SECURITY_REQUIRED_CHECK_FAILED');
}

export function compileE2e(lock, runtime, after, reports, run, startedAt, now = Date.now(), roleReportsRequired = false, cumulative = null) {
  const {observedAt: beforeTime, ...beforeIdentity} = runtime;
  const {observedAt: afterTime, ...afterIdentity} = after;
  assert.deepEqual(afterIdentity, beforeIdentity, 'STAGING_RUNTIME_CHANGED_DURING_E2E');
  requireFreshTime(afterTime, Date.parse(beforeTime), now);
  assert.equal(runtime.frontendSha, lock.frontendSha);
  assert.equal(runtime.backendSha, lock.backendSha);
  assert.equal(runtime.sourceCommit, lock.backendSha);
  const dedicated=runtime.function===task25.api||runtime.frontendTransport==='RUNNER_FROZEN_GIT';
  if(dedicated)task25DeploymentFromReceipt(runtime);
  assert.equal(runtime.function, dedicated?task25.api:qaFunction);
  assert.equal(runtime.stagingUrl, dedicated?task25.browserSite:stagingUrl);
  assert.match(runtime.bundle, sha64);
  assert.match(runtime.qaEntrySha256, sha64);
  if (Object.hasOwn(runtime, 'qaInputSha256')) assert.match(runtime.qaInputSha256, sha64);
  assert.ok(Number.isSafeInteger(runtime.version) && runtime.version > 0);
  assert.deepEqual(Object.keys(runtime.servedHashes).sort(), ['app.js', 'index.html', 'style.css']);
  for (const hash of Object.values(runtime.servedHashes)) assert.match(hash, sha64);

  const hash = sha64;
  const seen = new Map();
  let refs = [];
  const mixed=cumulative?.dedicatedMixed===true;
  if(mixed)assert.ok(dedicated&&cumulative.reuse===true,'MIXED_RECEIPTS_REQUIRE_DEDICATED_QA');
  const sourceRuntime=file=>{
    if(mixed){take(file);return seen.get(file).boundRuntime;}
    return cumulative?.reuse?cumulative.sourceFor(file).runtime:runtime;
  };
  const sourceFrontend=file=>sourceRuntime(file).frontendSha;
  function take(file) {
    if (!seen.has(file)) {
      const binding=mixed?cumulative.bind(file):null;
      if(mixed)assert.ok(binding&&['original','current'].includes(binding.origin),'MIXED_RECEIPT_UNBOUND:'+file);
      const source=mixed?(binding.origin==='original'?binding.source:null):cumulative?.sourceFor(file);
      if(mixed&&binding.origin==='original'){
        assert.ok(source?.reports&&source.runtime&&source.runId!==run.runId&&source.attempt&&source.workflowSha,
          'MIXED_ORIGINAL_IDENTITY_MISSING:'+file);
        assert.ok(Number.isFinite(source.startedAt)&&Number.isFinite(source.endedAt)&&source.startedAt<=source.endedAt,
          'MIXED_ORIGINAL_WINDOW_INVALID:'+file);
      }
      const bytes = readFileSync(join(source?.reports ?? reports, file));
      if(mixed){
        assert.match(binding.sha256,sha64,'MIXED_RECEIPT_DIGEST_MISSING:'+file);
        assert.equal(digest(bytes),binding.sha256,'MIXED_RECEIPT_DIGEST_CHANGED:'+file);
      }
      const evidence = JSON.parse(bytes);
      const boundRuntime=source?.runtime??runtime;
      if(mixed&&(Object.hasOwn(evidence,'runtime')||/(?:business-api-real|security-gate-real|previous-production-ui-compatibility)\.json$/.test(file))){
        assert.deepEqual(evidence.runtime,boundRuntime,'MIXED_RECEIPT_RUNTIME_MISMATCH:'+file);
      }
      assert.equal(evidence.runId, source?.runId ?? run.runId, 'WRONG_RECEIPT_RUN:' + file);
      assert.equal(evidence.runAttempt, source?.attempt ?? run.attempt, 'WRONG_RECEIPT_ATTEMPT:' + file);
      requireFreshTime(evidence.startedAt, source?.startedAt ?? startedAt, source?.endedAt ?? now);
      requireFreshTime(evidence.completedAt ?? evidence.finishedAt, Date.parse(evidence.startedAt), source?.endedAt ?? now);
      if (source && (evidence.runtime || /(?:business-api-real|security-gate-real|previous-production-ui-compatibility)\.json$/.test(file))) assert.deepEqual(evidence.runtime, source.runtime, 'CUMULATIVE_RECEIPT_RUNTIME_MISMATCH:' + file);
      seen.set(file, {file, sha256: digest(bytes), evidence, boundRuntime, ...(source ? {sourceRunId:source.runId,sourceAttempt:source.attempt,sourceWorkflowSha:source.workflowSha} : {})});
    }
    const entry = seen.get(file);
    const {evidence, boundRuntime, ...reference} = entry;
    refs.push(reference);
    return entry.evidence;
  }

  function browser(file, actor) {
    const evidence = take(file);
    assert.equal(evidence.frontendSha, sourceFrontend(file));
    const originalRuntime=sourceRuntime(file);
    assert.equal(evidence.backendSourceCommit, originalRuntime.backendSha);
    assert.equal(evidence.backendFunction, originalRuntime.function);
    assert.equal(evidence.backendVersion, originalRuntime.version);
    assert.equal(evidence.backendBundle, originalRuntime.bundle);
    assert.equal(evidence.sourceSite, originalRuntime.stagingUrl);
    if(dedicated)assert.equal(evidence.frontendTransport,'RUNNER_FROZEN_GIT');
    assert.equal(evidence.transport, 'TLS_VERIFIED_REAL_HTTP');
    assert.equal(evidence.mocks, false);
    assert.equal(evidence.immutableSource, true);
    assert.equal(evidence.sourceTreeDirty, false);
    for (const [name, hash] of Object.entries(originalRuntime.servedHashes)) {
      assert.equal(evidence.servedAssetHashes[name], hash, 'BROWSER_STAGING_ASSET_MISMATCH:' + name);
    }
    const role = evidence.roles.find((role) => role.actor === actor);
    assert.equal(role?.status, 'PASS');
    assert.ok(
      evidence.calls.some(
        (call) => call.actor === actor && call.path.startsWith('/api/') && call.status === 200,
      ),
      'MISSING_VERIFIED_BROWSER_HTTP:' + file + ':' + actor,
    );
    return role;
  }

  const main = (actor, phase) =>
    browser('isolated-rc/browser-results-' + actor + '-' + phase + '.json', actor);
  const create = () => main('owner', 'create');
  const selection = () => main('owner', 'select');
  const winner = (prefix) => {
    const result = browser(prefix + '/browser-results-owner-select.json', 'owner');
    assert.ok(['carrierA', 'carrierB'].includes(result.selection.winnerActor));
    return result.selection.winnerActor;
  };
  const rail = (actor, phase, prefix = 'nov14-published') =>
    browser(prefix + '/browser-results-' + actor + '-nov14-' + phase + '.json', actor).nov14;

  function api(id) {
    const evidence = take('isolated-rc/business-api-real.json');
    if (!cumulative) assert.deepEqual(evidence.runtime, runtime);
    assert.equal(evidence.environment, 'isolated-qa');
    assert.equal(evidence.mode, 'AUTHENTICATED_QA_API');
    assert.equal(evidence.frontendSha, sourceFrontend('isolated-rc/business-api-real.json'));
    assert.equal(evidence.productionDataUsed, false);
    assert.equal(evidence.result, 'PASS');
    assert.equal(evidence.checks.length, 8);
    assert.ok(evidence.calls.some((call) => call.status === 200));
    const check = evidence.checks.find((check) => check.id === id);
    assert.equal(check?.status, 'PASS');
    return check.evidence;
  }

  const fields = () => api('published_fields_files_and_incoterms_survive_owner_edit');
  const variants = () => api('multiple_variants_currency_edit_and_stale_write');
  const late = () => api('late_preparation_blocks_winner_and_submitted_offer_stays_reviewable');
  const refusal = () => api('timely_refusal_requires_reason_and_never_penalizes_service_level');
  const required = () => api('required_fields_server_negatives');
  const csv = () => main('carrierA', 'bid-csv');
  const xlsx = () => main('carrierB', 'bid-xlsx');
  const acceptance = () => main(selection().selection.winnerActor, 'accept').acceptance;
  const ordinary = () => rail('owner', 'finish', 'nov14-ordinary');

  function security() {
    const evidence = take('isolated-rc/security-gate-real.json');
    if (!cumulative) assert.deepEqual(evidence.runtime, runtime);
    assert.equal(evidence.mocks, false);
    assert.equal(evidence.result, 'PASS');
    requireSecurityCheckSet(evidence.checks,roleReportsRequired);
  }

  function matrix() {
    const file = 'isolated-rc/browser-results-all-cabinet-read.json';
    const actors = [
      'owner',
      'carrierA',
      'carrierB',
      'ved',
      'logistic',
      'supplier',
      'supplierB',
      'designer',
      'content',
      'purchasing',
      'certification',
    ];
    const original = take(file);
    assert.equal(original.roles.length, actors.length);
    assert.deepEqual(original.roles.map(role => role.actor).sort(), [...actors].sort());
    const retryActors = new Set(matrixRetryActors(original));
    let cells = 0;
    for (const actor of actors) {
      const first = original.roles.find(role => role.actor === actor);
      const source = first.status === 'PASS' ? file : 'isolated-rc/browser-results-' + actor + '-matrix-retry.json';
      if(first.status !== 'PASS'){
        assert.ok(retryActors.has(actor), 'NON_RETRYABLE_MATRIX_FAILURE:' + actor);
        const retry = take(source);
        assert.equal(retry.scenario, 'matrix-retry');
        assert.deepEqual(retry.roles.map(role => role.actor), [actor]);
        assert.ok(Date.parse(retry.startedAt) >= Date.parse(original.completedAt), 'MATRIX_RETRY_PRECEDES_FAILURE');
      }
      const role = browser(source, actor);
      assert.deepEqual(role.cabinetMatrixFailures, []);
      assert.deepEqual(role.runtimeErrors, []);
      for (const cell of role.cabinetMatrix) {
        assert.ok([390, 1366].includes(cell.width) && cell.scroll <= cell.width + 4);
        assert.deepEqual(cell.axe.violations, []);
        assert.match(cell.screenshotSha256, hash);
        cells++;
      }
    }
    assert.equal(cells, 96);
  }

  function compatibility() {
    const evidence = take('isolated-rc/previous-production-ui-compatibility.json');
    if (!cumulative) assert.deepEqual(evidence.runtime, runtime);
    assert.equal(evidence.frontendSha, sourceFrontend('isolated-rc/previous-production-ui-compatibility.json'));
    assert.equal(evidence.result, 'PASS');
    assert.equal(evidence.productionApiAccessed, false);
    assert.equal(evidence.productionWrites, false);
    assert.deepEqual(
      evidence.roles.map((role) => role.actor),
      ['owner', 'carrierA'],
    );
    assert.ok(evidence.roles.every((role) => role.status === 'PASS' && role.readOnly === true));
    assert.deepEqual(evidence.transportErrors ?? [], []);
    assert.ok(evidence.calls.every(call => ['GET', 'HEAD'].includes(call.method) && !call.blockedMutation));
  }

  const rules = [
    [
      'T1-01',
      'owner',
      () =>
        required().serverRejectsMissingFields === true &&
        required().rejectedFields.length === 8 &&
        create().requiredFieldUiValidation.numberOnlyDisabled === true &&
        create().requiredFieldUiValidation.numberAndDeadlineDisabled === true &&
        create().publication.http === 200,
    ],
    [
      'T1-02',
      'owner+carrier',
      () =>
        fields().sourceFieldsAndIncotermPlacePreserved === true &&
        fields().staleEditDenied === true &&
        create().publication.http === 200,
    ],
    [
      'T1-03',
      'owner+carrier+ved+supplier',
      () =>
        fields().ownerOnlyEdit === true &&
        fields().staleEditDenied === true &&
        selection().selection.uniqueWinnerReadback === true,
    ],
    [
      'T1-04',
      'owner+carrier',
      () => fields().sourceFieldsAndIncotermPlacePreserved === true && create().publication.http === 200,
    ],
    [
      'T1-05',
      'owner+carrier',
      () =>
        fields().bitrixNumbers === 2 &&
        create().publication.bitrixNumbers === 2 &&
        /^TR-/.test(create().publication.registrationNumber),
    ],
    [
      'T1-06',
      'owner+carrier',
      () =>
        fields().uploadedTogether === 2 &&
        fields().downloadedByRoles === 3 &&
        fields().removedOnce === true &&
        hash.test(fields().sha256) &&
        create().fileInputs > 0,
    ],
    [
      'T1-07',
      'owner+carrier',
      () =>
        create().publication.recipients === 2 &&
        selection().selection.notificationId &&
        csv().quote.http === 200 &&
        xlsx().quote.http === 200,
    ],
    [
      'T1-08',
      'owner+carrierA+carrierB',
      () =>
        fields().downloadedByRoles === 3 &&
        fields().sourceFieldsAndIncotermPlacePreserved === true &&
        csv().quote.readbackVerified === true &&
        xlsx().quote.readbackVerified === true,
    ],
    [
      'T1-09',
      'owner+carrierA+carrierB+supplier',
      () => {
        security();
        return acceptance().loserDenied === true;
      },
    ],
    [
      'T1-10',
      'all eleven roles',
      () => {
        matrix();
        return true;
      },
    ],
    [
      'T1-11',
      'owner+carrier',
      () => {
        matrix();
        compatibility();
        return true;
      },
    ],
    [
      'T2-01',
      'carrier+owner',
      () =>
        refusal().emptyReasonDenied === true &&
        refusal().ownerCannotImpersonateCarrier === true &&
        refusal().resumedBeforeDeadline === true &&
        csv().quote.http === 200,
    ],
    [
      'T2-02',
      'all eleven roles',
      () => {
        security();
        return acceptance().loserDenied === true && acceptance().vedDeniedBefore === true;
      },
    ],
    [
      'T2-03',
      'certification+owner+carrier',
      () => {
        const e = api('two_sessions_and_three_wrong_passwords');
        return (
          e.oldSessionRevoked === true &&
          e.maximumActiveSessions === 2 &&
          e.wrongAttempts === 3 &&
          e.recoveryRequested === true &&
          csv().quote.http === 200
        );
      },
    ],
    [
      'T2-04',
      'owner+carrier',
      () =>
        late().winnerSelectedAfterSubmission === true &&
        late().lateVariants === 2 &&
        acceptance().vedAvailableAfter === true,
    ],
    [
      'T2-05',
      'owner+carrier',
      () =>
        variants().variants === 2 &&
        variants().replayDidNotDuplicate === true &&
        xlsx().workbookImport.previewConfirmed === true,
    ],
    [
      'T2-06',
      'owner+carrier',
      () =>
        variants().currency === 'EUR' &&
        variants().staleWrite === 409 &&
        variants().forbiddenRoles === 3 &&
        variants().sourceFieldsPreserved === true &&
        selection().selection.comparedBids === 2,
    ],
    [
      'T2-07',
      'carrierB',
      () =>
        xlsx().workbookImport.status === 'PASS' &&
        xlsx().workbookImport.previewConfirmed === true &&
        xlsx().workbookImport.importDidNotSubmit === true &&
        xlsx().quote.readbackVerified === true,
    ],
    [
      'T2-08',
      'carrierA',
      () =>
        csv().csvImport.utf8Bom === true &&
        csv().csvImport.invalidDateRejectedAtomically === true &&
        csv().csvImport.previewConfirmed === true &&
        csv().csvImport.importDidNotSubmit === true &&
        csv().quote.readbackVerified === true,
    ],
    [
      'T2-09',
      'carrier+owner',
      () =>
        refusal().timelyRefusalNoPenalty === true &&
        refusal().resumedBeforeDeadline === true &&
        late().applicationClockUnchanged === true &&
        csv().quote.http === 200,
    ],
    [
      'T2-10',
      'carrier+owner',
      () =>
        late().lateVariants === 2 &&
        late().lateBidDoesNotRestoreScore === true &&
        late().onePenaltyEvent === true &&
        late().qaPenaltyNeutralized === true &&
        selection().selection.uniqueWinnerReadback === true,
    ],
    [
      'T2-11',
      'carrier+owner',
      () =>
        late().activePreparationWinnerStatus === 409 &&
        late().winnerSelectedAfterSubmission === true &&
        selection().selection.uniqueWinnerReadback === true,
    ],
    [
      'T2-12',
      'owner',
      () => selection().selection.comparedBids === 2 && selection().selection.uniqueWinnerReadback === true,
    ],
    [
      'T2-13',
      'owner+winner+loser',
      () =>
        selection().selection.uniqueWinnerReadback === true &&
        acceptance().loserDenied === true &&
        acceptance().http === 200,
    ],
    [
      'T2-14',
      'owner+carriers',
      () => {
        const a = api('competitive_tender_step_final_protocol_and_role_guard'),
          p = main('owner', 'cabinet-read').tenderPdf;
        return (
          a.step === 15 &&
          a.acceptedImprovement === 20 &&
          a.duplicateOfferProtected === true &&
          a.preliminaryWinnerChanged === true &&
          a.originalBidsPreserved === true &&
          a.executionBlockedDuringAuction === true &&
          a.ownerTimingVerified === true &&
          a.uniqueSourceAward === true &&
          a.final === true &&
          a.winningAmount === 1480 &&
          p.status === 'PASS' &&
          p.serverValuesVerifiedInPdf === true &&
          p.tenderId === a.id &&
          p.order === a.order &&
          p.protocolNumber === a.protocol &&
          p.winningAmount === a.winningAmount &&
          p.final === true
        );
      },
    ],
    [
      'T2-15',
      'owner+carrier+ved',
      () =>
        selection().selection.notificationId &&
        late().onePenaltyEvent === true &&
        rail('ved', 'remarks').replayAndReloadDeduplicated === true,
    ],
    [
      'T2-16',
      'carrier+ved',
      () =>
        acceptance().vedDeniedBefore === true &&
        acceptance().vedAvailableAfter === true &&
        acceptance().http === 200 &&
        rail('owner', 'claim-open').noticeSentWithoutFormalAct === true,
    ],
    [
      'T2-17',
      'carrier+owner',
      () => {
        const x = rail(winner('nov14-published'), 'carrier');
        return (
          x.futureRejected === true &&
          x.fourReschedules === true &&
          x.weeklyRows === 10 &&
          x.stationPoints === 2 &&
          x.reloadPreserved === true &&
          x.mutationsAfterReload === 0
        );
      },
    ],
    [
      'T2-18',
      'owner+carrier+ved',
      () => {
        const modes = main('carrierA', 'mode-matrix').modeMatrix;
        const a = api('sea_air_multimodal_shipments_retain_actual_tracking_without_guessed_coordinates');
        return (
          modes.length === 3 &&
          modes.every(
            (m) =>
              m.noGuessedCoordinates === true && m.reloadPreserved === true && m.screenshots.length === 4 &&
              a.shipments.some(shipment => shipment.order === m.order && shipment.mode === m.mode),
          ) &&
          new Set(modes.map(mode => mode.order)).size === 3 &&
          a.unchangedReplay === true &&
          a.roleDenials === true &&
          rail(winner('nov14-published'), 'carrier').routeStops === 4
        );
      },
    ],
    [
      'T2-19',
      'owner+carrier+ved+logistic',
      () => {
        const v = main('ved', 'ved-work'),
          p = main('ved', 'ved-verify').persistence,
          l = main('logistic', 'logistic-document').documentHandoff,
          s = main('logistic', 'logistic-security').addressedSecurity;
        return (
          v.sharedChat.realRecipients === 3 &&
          v.sharedChat.files === 1 &&
          v.sharedChat.loserDenied === true &&
          p.draftPreserved === true &&
          p.reloadVerified === true &&
          p.submissionRequests === 0 &&
          l.completed === true &&
          l.wrongActorDenied === true &&
          l.ptoReviewUnchanged === true &&
          s.retryDeduplicated === true &&
          s.ptoUnchanged === true
        );
      },
    ],
    [
      'T2-20',
      'owner+carrier+ved',
      () =>
        rail('owner', 'start-review').reviewTask === rail('ved', 'remarks').sameOpenTask &&
        rail('ved', 'remarks').sameOpenTask === rail('ved', 'approve').approvedTask &&
        rail('ved', 'remarks').remarksDeliveredToThreeRoles === true &&
        rail(winner('nov14-published'), 'stages').stagesSaved === true,
    ],
    [
      'T2-21',
      'owner+carrier',
      () =>
        rail(winner('nov14-published'), 'stages').stagesSaved === true &&
        ordinary().ordinaryCompletion.noContainer === true &&
        ordinary().ordinaryCompletion.explicitOwnerDecision === true &&
        ordinary().ordinaryCompletion.replayIdempotent === true,
    ],
    [
      'T2-22',
      'owner+carrier',
      () =>
        ordinary().ordinaryCompletion.noClaim === true &&
        ordinary().ordinaryCompletion.carrierDenied === true &&
        ordinary().completedAndArchived === true &&
        ordinary().dashboardAgrees === true &&
        rail('owner', 'approve-cost', 'nov14-ordinary').finalCostApproved.ownerOnly === true,
    ],
    [
      'T2-23',
      'owner+carrier',
      () =>
        rail('owner', 'claim-open').noticeSentWithoutFormalAct === true &&
        rail(winner('nov14-published'), 'claim-propose').carrierProposed === true &&
        rail('owner', 'claim-approve').exactProposalApproved === true &&
        rail(winner('nov14-published'), 'claim-fulfill').freshOwnProofSubmitted === true &&
        rail('owner', 'claim-resolve').claimSettledWithoutAutomaticShipmentCompletion === true &&
        rail('owner', 'finish').completedAndArchived === true &&
        rail('owner', 'approve-cost-revision').finalCostApproved.staleApprovalDenied === true,
    ],
    [
      'T2-24',
      'carrier+owner',
      () =>
        late().onePenaltyEvent === true &&
        late().lateBidDoesNotRestoreScore === true &&
        refusal().timelyRefusalNoPenalty === true &&
        csv().quote.http === 200,
    ],
    [
      'T2-25',
      'owner+carrier+ved',
      () =>
        fields().sourceFieldsAndIncotermPlacePreserved === true &&
        fields().bitrixNumbers === 2 &&
        variants().sourceFieldsPreserved === true &&
        create().publication.bitrixNumbers === 2 &&
        rail('owner', 'finish').dashboardAgrees === true,
    ],
    [
      'T2-26',
      'all eleven roles',
      () => {
        matrix();
        compatibility();
        const x = main('owner', 'alignment');
        return (
          x.alignment.processEditor.reopened === true &&
          x.alignment.processEditor.approvedModelUnchanged === true &&
          x.publicSupport.publicFormSubmitted === true &&
          x.publicSupport.foreignReadsAndWritesDenied === true
        );
      },
    ],
  ];
  const performance = take('isolated-rc/issue99-real-performance.json');
  assert.equal(performance.status, 'PASS');
  assert.equal(performance.mocks, false);
  assert.equal(performance.frontendSha, sourceFrontend('isolated-rc/issue99-real-performance.json'));
  const performanceRuntime=sourceRuntime('isolated-rc/issue99-real-performance.json');
  assert.equal(performance.backendSourceCommit, performanceRuntime.backendSha);
  assert.equal(performance.backendVersion, performanceRuntime.version);
  assert.equal(performance.backendBundle, performanceRuntime.bundle);
  assert.equal(performance.roles.length, 3);
  for (const role of performance.roles) {
    assert.equal(role.samples.length, 15);
    assert.ok(role.samples.every((sample) => sample.status === 200) && role.p95Ms < 5000);
  }

  const scenarios = rules.map(([id, actorRole, check]) => {
    refs = [];
    try {
      assert.ok(check(), 'Required observed behavior did not pass');
      assert.ok(
        refs.some((source) => source.file.includes('browser-results-')),
        'Missing authenticated browser proof',
      );
    } catch (error) {
      throw new Error('LOCKED_E2E_SCENARIO_FAILED:' + id, {cause: error});
    }
    const sources = [...new Map(refs.map((source) => [source.file, source])).values()];
    return {
      id,
      actorRole,
      status: 'PASS',
      mode: 'AUTHENTICATED_QA_API',
      evidence: {
        method: 'HTTP_AND_BROWSER',
        responseVerified: true,
        traceId: digest(JSON.stringify(sources)),
        sources,
      },
    };
  });
  assert.equal(scenarios.length, 37);
  assert.equal(new Set(scenarios.map((scenario) => scenario.id)).size, 37);
  const mixedReceiptRefs=mixed?[...seen.values()].map(({evidence,boundRuntime,...reference})=>reference):null;
  const e2e = {...run, environment: 'isolated-qa', authorized: true, criticalDefects: [], scenarios,
    ...(mixed?{mixedReceiptRefs}:{}), ...(cumulative ? {cumulativeSources:cumulative.provenance,...(cumulative.groupSources?{cumulativeGroupSources:cumulative.groupSources}:{}),...(cumulative.reuse?{cumulativeReuse:cumulative.reuse}:{})} : {})};
  const report = JSON.stringify(e2e) + '\n';
  return {
    report,
    pair: {
      ...run,
      ...(cumulative ? {cumulativeSources:cumulative.provenance,...(cumulative.groupSources?{cumulativeGroupSources:cumulative.groupSources}:{}),...(cumulative.reuse?{cumulativeReuse:cumulative.reuse}:{})} : {}),
      generatedAt: new Date(now).toISOString(),
      servedFrontendSha: lock.frontendSha,
      servedApiVerified: true,
      stagingUrl:runtime.stagingUrl,
      ...(dedicated?{frontendTransport:runtime.frontendTransport,productionAuthorized:false}:{}),
      qaProject,
      apiFunction: runtime.function,
      apiVersion: runtime.version,
      apiBundleSha256: runtime.bundle,
      ...(run.scope === 'isolated-candidate' ? {apiDeploymentId: runtime.activeRuntimePair.apiDeploymentId} : {}),
      qaEntrySha256: runtime.qaEntrySha256,
      ...(runtime.qaInputSha256 === undefined ? {} : {qaInputSha256: runtime.qaInputSha256}),
      servedIndexSha256: runtime.servedHashes['index.html'],
      servedAppSha256: runtime.servedHashes['app.js'],
      e2eReportSha256: digest(report),
    },
  };
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  const [before, after, reports, output] = process.argv.slice(2);
  const lock = readQaStagingLock();
  const weekly=process.env.GITHUB_EVENT_NAME==='schedule';
  const run=weekly?weeklyDiagnosticIdentity(lock):runReceipt(lock,'e2e');
  const runtime = readJson(before);
  assert.match(runtime.qaInputSha256, sha64, 'QA_INPUT_ATTESTATION_REQUIRED');
  const {report, pair} = compileE2e(
    lock,
    runtime,
    readJson(after),
    reports,
    run,
    Date.parse(runtime.observedAt),
    Date.now(),
    candidateRequiresRoleReports(lock.frontendSha),
  );
  mkdirSync(output);
  if (weekly) {
    const verified=JSON.parse(report);
    assert.equal(verified.scenarios.length,37);
    const diagnostic={...run,scope:'WEEKLY_REGRESSION_DIAGNOSTIC',authorized:false,status:'PASS',
      scenarioCount:37,scenarios:verified.scenarios.map(s=>({id:s.id,status:'PASS'}))};
    writeFileSync(join(output,'weekly-diagnostic.json'),JSON.stringify(diagnostic)+'\n',{flag:'wx',mode:0o600});
    console.log('WEEKLY_DIAGNOSTIC_37_OF_37_VERIFIED_NO_RELEASE');
  } else {
  writeFileSync(join(output, 'private-authenticated-e2e.json'), report, {flag: 'wx', mode: 0o600});
  writeFileSync(join(output, 'release-gate-pair.json'), JSON.stringify(pair) + '\n', {
    flag: 'wx',
    mode: 0o600,
  });
  console.log('LOCKED_E2E_37_OF_37_VERIFIED');
  }
}
