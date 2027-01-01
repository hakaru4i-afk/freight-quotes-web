import {createHmac, timingSafeEqual} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {readOwner467AuthenticatedJson, downloadOwner467VerifiedArchive, decodeOwner467Archive} from './owner-467-external-authorizer.mjs';
import {digest, qaFunction, qaProject, sha40, sha64, web} from './locked-release.mjs';
import {nativeDispatchRequestDigest} from './native-owner-dispatch-request.mjs';
import {readReviewedOwnerIntakeLock, reviewedOwnerIntakeWorkflowPins} from './locked-qa-owner-intake-build.mjs';

const workflow = '.github/workflows/isolated-qa-oidc-browser.yml';
const workflowId = 418947981;
const owner = 'hakaru4i-afk', ownerId = 349383214, repositoryId = 1437417858;
const stage = `https://${qaProject}.supabase.co/functions/v1/${qaFunction}/api/owner-register-execution/native-472/`;
const github = `https://api.github.com/repos/${web}`;
const senderJob = 'isolated-owner-472-native-send';
const courierJob = 'isolated-owner-472-ack-courier';
const reserveStep = 'Reserve the single native Owner 472 dispatch';
const laneStep = 'Confirm the existing private Mac lane';
const retainStep = 'Retain only the original GitHub response';
const cleanupStep = 'Remove the local courier response';
const sourceAdmissionUploadStep = 'Upload the exact Owner 472 Mac admission receipt';
const uploadAction = 'Run actions/upload-artifact@b7c566a772e6b6bfb58ed0dc250532a479d7789f';
const member = 'owner-472-original-ack.json';
const sourceAdmissionMember = 'owner-472-mac-admission.json';
const nativeMember = 'native-owner-handoff.json';
const schema = 'freight_qa_rc20261110';
const purpose = 'freight-owner-native-472:v1:';
const sourceKey = 'github:freight-quotes-web:issue:6867685641';
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const runTitle = id => `Isolated Owner single task intake / ${id}`;
const courierTitle = id => `Isolated Owner 472 ACK courier / ${id}`;
const macAdmissionRef = `${web}/.github/workflows/mac-prehost-admission.yml`;
const macAdmissionJob = 'mac-prehost-admission / Verify the exact candidate before hosted jobs';
const macBootstrapJob = 'mac-prehost-admission / Verify the Mac evidence for marked-ready PR 624';
const macLabels = ['self-hosted', 'macOS', 'ARM64', 'freight-mac-qa'];
const artifactName = id => `owner-472-original-github-ack-${id}-attempt-1`;
const runPath = id => `/actions/runs/${id}`;
const positive = n => Number.isSafeInteger(n) && n > 0;
const epoch = n => typeof n === 'string' && /^[1-9][0-9]{0,15}$/.test(n);
const ownerActor = user => user?.id === ownerId && user.login === owner && user.type === 'User';
const repository = value => value?.id === repositoryId && value.full_name === web;
const check = (valid, reason) => { if (!valid) throw Error(`OWNER_472_TRANSPORT_${reason}`); };
const exact = (value, keys) => value && typeof value === 'object' && !Array.isArray(value) &&
  Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));

function parseJSON(bytes, reason) {
  try { return JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(bytes)); }
  catch { check(false, reason); }
}

export function parseOwner472OriginalAck(value) {
  check(exact(value, ['httpStatus', 'responseBase64', 'responseSha256', 'custodyProof']) && value.httpStatus === 200 &&
    typeof value.custodyProof === 'string' && sha64.test(value.custodyProof) &&
    typeof value.responseBase64 === 'string' && value.responseBase64.length > 0 && value.responseBase64.length <= 5464 &&
    typeof value.responseSha256 === 'string' && sha64.test(value.responseSha256), 'ACK_INPUT');
  const bytes = Buffer.from(value.responseBase64, 'base64');
  check(bytes.length > 0 && bytes.length <= 4096 && bytes.toString('base64') === value.responseBase64 &&
    digest(bytes) === value.responseSha256, 'ACK_BYTES');
  const raw = parseJSON(bytes, 'ACK_JSON');
  const runId = raw?.workflow_run_id;
  check(exact(raw, ['workflow_run_id', 'run_url', 'html_url']) && positive(runId) &&
    raw.run_url === github + runPath(runId) && raw.html_url === `https://github.com/${web}${runPath(runId)}`, 'ACK_RUN');
  return Object.freeze({...value, runId});
}

function trustedRun(run, id, head, title) {
  return run?.id === id && run.workflow_id === workflowId && run.path === workflow && run.head_sha === head &&
    run.head_branch === 'main' && run.event === 'workflow_dispatch' && run.run_attempt === 1 && run.display_title === title &&
    [run.actor, run.triggering_actor].every(ownerActor) && [run.repository, run.head_repository].every(repository);
}

function strictJobs(response, runId, head) {
  const jobs = response?.jobs;
  check(Array.isArray(jobs) && jobs.length > 0 && jobs.length === response.total_count && jobs.length <= 100 &&
    new Set(jobs.map(job => job.name)).size === jobs.length && new Set(jobs.map(job => job.id)).size === jobs.length &&
    jobs.every(job => positive(job.id) && job.run_id === runId && job.run_attempt === 1 && job.head_sha === head), 'JOB_INVENTORY');
  return jobs;
}

function completedStep(job, name) {
  return job?.steps?.filter(step => step.name === name && step.conclusion === 'success').length === 1;
}

function privateMac(job) {
  return job?.runner_id === 21 && job.runner_name === 'freight-mac-web-qa' && Array.isArray(job.labels) &&
    job.labels.length === macLabels.length && macLabels.every(label => job.labels.includes(label));
}

function skippedJob(job) {
  return job.status === 'completed' && job.conclusion === 'skipped';
}

function completedMacStep(job, name) {
  const steps = job?.steps?.filter(step => step.name === name);
  return steps?.length === 1 && steps[0].status === 'completed' && steps[0].conclusion === 'success';
}

function directCourierReference(run, macPrehostWorkflowSha) {
  const references = run?.referenced_workflows;
  // A skipped static reusable call can still be listed in run metadata.
  return references == null || (Array.isArray(references) && (references.length === 0 ||
    (references.length === 1 && references[0]?.path === `${macAdmissionRef}@${macPrehostWorkflowSha}` &&
      references[0].sha === macPrehostWorkflowSha)));
}

function verifiedMacAdmission(run, jobs, macPrehostWorkflowSha) {
  const slots = jobs.filter(job => typeof job.name === 'string' && job.name.startsWith('mac-prehost-admission'));
  const references = run.referenced_workflows;
  if (macPrehostWorkflowSha === undefined) {
    check(slots.length === 0 && !(Array.isArray(references) && references.some(ref =>
      typeof ref?.path === 'string' && ref.path.startsWith(macAdmissionRef + '@'))), 'MAC_ADMISSION');
    return null;
  }
  const [reference] = Array.isArray(references) ? references : [];
  const admission = slots.find(job => job.name === macAdmissionJob);
  const bootstrap = slots.find(job => job.name === macBootstrapJob);
  check(typeof macPrehostWorkflowSha === 'string' && sha40.test(macPrehostWorkflowSha) && references?.length === 1 &&
    reference?.path === `${macAdmissionRef}@${macPrehostWorkflowSha}` && reference.sha === macPrehostWorkflowSha &&
    slots.length === 2 && admission?.status === 'completed' && admission.conclusion === 'success' &&
    privateMac(admission) && completedMacStep(admission, laneStep) &&
    completedMacStep(admission, 'Verify the exact source, readiness and budget evidence') &&
    bootstrap && skippedJob(bootstrap) && bootstrap.runner_name === null &&
    Array.isArray(bootstrap.steps) && bootstrap.steps.length === 0, 'MAC_ADMISSION');
  return admission;
}

async function activeReserve(read, reserveRunId, head, macPrehostWorkflowSha, {beforeReserve = false, requireSourceReceipt = false} = {}) {
  const path = runPath(reserveRunId);
  const [run, data] = await Promise.all([read(path), read(path + '/attempts/1/jobs?per_page=100')]);
  check(trustedRun(run, reserveRunId, head, runTitle(reserveRunId)) && run.status === 'in_progress' && run.conclusion === null, 'ACTIVE_RESERVE');
  const jobs = strictJobs(data, reserveRunId, head);
  const job = jobs.find(item => item.name === senderJob);
  const expectedStep = beforeReserve ? job?.steps?.filter(step => step.name === reserveStep && step.status === 'in_progress').length === 1 :
    completedStep(job, reserveStep);
  check(job?.status === 'in_progress' && job.conclusion === null && expectedStep, 'RESERVE_STEP');
  const mac = verifiedMacAdmission(run, jobs, macPrehostWorkflowSha);
  if (requireSourceReceipt) check(completedMacStep(mac, sourceAdmissionUploadStep), 'SOURCE_MAC_RECEIPT_STEP');
  if (mac) {
    const expected = new Map([
      ['isolated-owner-task-intake', 'Verify isolated revocation before releasing the handoff'],
      ['isolated-owner-task-handoff (472)', 'Create and verify the work ref for the existing issue'],
    ]);
    const completed = jobs.filter(item => expected.has(item.name) && item.status === 'completed' &&
      item.conclusion === 'success' && completedStep(item, expected.get(item.name)));
    check(completed.length === expected.size && jobs.every(item => item === job || item === mac || completed.includes(item) ||
      skippedJob(item)), 'RESERVE_JOB_SCOPE');
  }
  return {job, mac};
}

async function verifyReceiver(read, ack, head, earliest, latest, dispatchKey = null) {
  const run = await read(runPath(ack.runId));
  const created = Date.parse(run?.created_at);
  check(run?.id === ack.runId && run.workflow_id === 426365717 && run.path === '.github/workflows/owner-register-task-dispatch.yml' &&
    run.head_sha === head && run.head_branch === 'main' && run.event === 'workflow_dispatch' && run.run_attempt === 1 &&
    [run.actor, run.triggering_actor].every(ownerActor) && [run.repository, run.head_repository].every(repository) &&
    (dispatchKey ? run.display_title === `Owner task ${dispatchKey}` : /^Owner task [a-f0-9-]{36}$/.test(run.display_title ?? '')) &&
    created >= earliest && created <= latest, 'RECEIVER_PROVENANCE');
  return run;
}

// The relay preserves the Cloud sender's capture; GitHub metadata only corroborates it.
export async function createOwner472Courier({head, reserveRunId, payload, read, archive, macPrehostWorkflowSha, directMacSource, now = Date.now}) {
  check(sha40.test(head) && positive(reserveRunId) && typeof payload === 'string' && payload.length <= 5632, 'COURIER_INPUT');
  const ack = parseOwner472OriginalAck(parseJSON(Buffer.from(payload), 'COURIER_JSON'));
  check(ack.runId !== reserveRunId, 'COURIER_RUN_REUSE');
  const {job} = await activeReserve(read, reserveRunId, head, macPrehostWorkflowSha, {requireSourceReceipt: Boolean(directMacSource)});
  const reserveEnded = Date.parse(job.steps.find(step => step.name === reserveStep)?.completed_at);
  const receiver = verifyReceiver(read, ack, head, reserveEnded - 1000, now() + 1000);
  if (directMacSource) {
    await Promise.all([receiver, verifySourceMacAdmission({read, archive, reserveRunId, head, reserveEnded, ...directMacSource})]);
  } else {
    await receiver;
  }
  return Object.freeze({reserveRunId, httpStatus: ack.httpStatus, responseBase64: ack.responseBase64, responseSha256: ack.responseSha256, custodyProof: ack.custodyProof});
}

async function verifySourceMacAdmission({read, archive, reserveRunId, head, reserveEnded, frontendSha, backendSha}) {
  const {artifacts, total_count: total} = await read(runPath(reserveRunId) + '/artifacts?per_page=100');
  check(Array.isArray(artifacts) && artifacts.length === total && total <= 100 && artifacts.every(artifact => positive(artifact?.id)) &&
    new Set(artifacts.map(artifact => artifact.id)).size === total, 'SOURCE_MAC_ARTIFACTS');
  const matches = artifacts.filter(artifact => artifact.name === 'owner-472-mac-admission-attempt-1');
  const [artifact] = matches;
  const provenance = artifact?.workflow_run;
  const created = Date.parse(artifact?.created_at);
  check(matches.length === 1 && positive(artifact.id) && positive(artifact.size_in_bytes) && artifact.size_in_bytes <= 16384 &&
    artifact.expired === false && Date.parse(artifact.expires_at) >= reserveEnded && /^sha256:[a-f0-9]{64}$/.test(artifact.digest ?? '') &&
    created <= reserveEnded && provenance?.id === reserveRunId && provenance.head_sha === head && provenance.head_branch === 'main' &&
    provenance.repository_id === repositoryId && provenance.head_repository_id === repositoryId, 'SOURCE_MAC_ARTIFACT');
  const receipt = await archive(artifact, sourceAdmissionMember);
  const observed = Date.parse(receipt?.observedAt);
  const expires = Date.parse(receipt?.expiresAt);
  const deploymentParts = typeof receipt?.staging?.deploymentId === 'string' ? receipt.staging.deploymentId.split('_') : [];
  check(exact(receipt, ['schemaVersion','kind','issue','consumerRunId','headSha','frontendSha','backendSha','invocationSha256','source',
    'staging','budgetDigest','observedAt','expiresAt','productionAuthorized']) &&
    receipt.schemaVersion === 1 && receipt.kind === 'owner-472-native-mac-admission' && receipt.issue === 472 &&
    receipt.consumerRunId === reserveRunId && receipt.headSha === head && receipt.frontendSha === frontendSha && receipt.backendSha === backendSha &&
    receipt.source?.frontendSha === frontendSha && receipt.source?.backendSha === backendSha &&
    sha40.test(receipt.source?.executionTree ?? '') && sha64.test(receipt.source?.workflowSha256 ?? '') &&
    sha64.test(receipt.invocationSha256 ?? '') && sha64.test(receipt.budgetDigest ?? '') &&
    exact(receipt.staging, ['runId','attempt','deploymentId','apiInputSha256']) &&
    /^[1-9][0-9]*$/.test(receipt.staging.runId ?? '') && /^[1-9][0-9]*$/.test(receipt.staging.attempt ?? '') &&
    deploymentParts.length === 3 && deploymentParts[0] === qaProject && uuid.test(deploymentParts[1]) &&
    /^[1-9][0-9]*$/.test(deploymentParts[2]) && sha64.test(receipt.staging.apiInputSha256 ?? '') &&
    observed <= created + 1000 && observed <= reserveEnded && reserveEnded < expires && receipt.productionAuthorized === false,
  'SOURCE_MAC_RECEIPT');
  return expires;
}

async function activeDirectCourier({read, head, runId, reserveRunId, macPrehostWorkflowSha}) {
  const path = runPath(runId);
  const [run, data] = await Promise.all([read(path), read(path + '/attempts/1/jobs?per_page=100')]);
  const courier = strictJobs(data, runId, head).find(job => job.name === courierJob);
  check(trustedRun(run, runId, head, courierTitle(reserveRunId)) && run.status === 'in_progress' && run.conclusion === null &&
    directCourierReference(run, macPrehostWorkflowSha) && courier?.status === 'in_progress' && courier.conclusion === null &&
    privateMac(courier) && completedMacStep(courier, laneStep), 'COURIER_PRIVATE_MAC');
}

async function readCourierArtifact({read, archive, run, head, reserveRunId, started, expires, now, macPrehostWorkflowSha, directMac}) {
  const route = runPath(run.id);
  const [jobData, artifactData, details] = await Promise.all([
    read(route + '/attempts/1/jobs?per_page=100'), read(route + '/artifacts?per_page=100'), directMac ? read(route) : run
  ]);
  const jobs = strictJobs(jobData, run.id, head);
  const courier = jobs.find(job => job.name === courierJob);
  check(courier?.status === 'completed' && courier.conclusion === 'success', 'COURIER_STEPS');
  if (directMac) {
    check(trustedRun(details, run.id, head, courierTitle(reserveRunId)) && details.status === 'completed' && details.conclusion === 'success' &&
      directCourierReference(details, macPrehostWorkflowSha) && privateMac(courier) &&
      [laneStep, retainStep, uploadAction, cleanupStep].every(step => completedMacStep(courier, step)) &&
      jobs.every(job => job === courier || skippedJob(job)), 'COURIER_PRIVATE_MAC');
  } else {
    const mac = verifiedMacAdmission(run, jobs, macPrehostWorkflowSha);
    check([retainStep, uploadAction].every(step => completedStep(courier, step)) &&
      jobs.every(job => job === courier || job === mac || skippedJob(job)), 'COURIER_STEPS');
  }
  const artifacts = artifactData?.artifacts;
  check(Array.isArray(artifacts) && artifacts.length === 1 && artifactData.total_count === 1, 'COURIER_ARTIFACT_COUNT');
  const [artifact] = artifacts;
  const provenance = artifact.workflow_run;
  check(positive(artifact.id) && positive(artifact.size_in_bytes) && artifact.size_in_bytes <= 16384 &&
    artifact.name === artifactName(reserveRunId) && artifact.expired === false && Date.parse(artifact.expires_at) > now() &&
    /^sha256:[a-f0-9]{64}$/.test(artifact.digest ?? '') && Date.parse(artifact.created_at) >= started && Date.parse(artifact.created_at) <= expires &&
    provenance?.id === run.id && provenance.head_sha === head && provenance.head_branch === 'main' &&
    provenance.repository_id === repositoryId && provenance.head_repository_id === repositoryId, 'COURIER_ARTIFACT');
  const proof = await archive(artifact, member);
  check(exact(proof, ['reserveRunId', 'httpStatus', 'responseBase64', 'responseSha256', 'custodyProof']) && proof.reserveRunId === reserveRunId, 'COURIER_ARTIFACT_BINDING');
  return parseOwner472OriginalAck({httpStatus: proof.httpStatus, responseBase64: proof.responseBase64,
    responseSha256: proof.responseSha256, custodyProof: proof.custodyProof});
}

export function validateOwner472Reservation(value, head) {
  const input = value?.body?.inputs;
  check(exact(value, ['project', 'schema', 'nonce', 'requestDigest', 'body', 'phase', 'epoch', 'firstDispatchAtMs', 'expiresMs', 'productionAuthorized']) &&
    value.project === qaProject && value.schema === schema && value.productionAuthorized === false && value.phase === '1' && epoch(value.epoch) &&
    uuid.test(value.nonce ?? '') && sha64.test(value.requestDigest ?? '') &&
    exact(value.body, ['inputs', 'ref']) && value.body.ref === 'main' &&
    exact(input, ['base_sha','deadline','dispatch_key','feedback_id','record_id','register','source_key','task_description','task_title']) &&
    input.base_sha === head && input.record_id === 'GH-FE-472' && input.register === 'developments' && input.source_key === sourceKey &&
    uuid.test(input.dispatch_key ?? '') && uuid.test(input.feedback_id ?? '') && input.dispatch_key !== input.feedback_id &&
    positive(value.firstDispatchAtMs) && positive(value.expiresMs) && value.expiresMs > value.firstDispatchAtMs &&
    value.expiresMs - value.firstDispatchAtMs <= 240000, 'RESERVATION');
  check(value.requestDigest === nativeDispatchRequestDigest(value.body), 'RESERVATION_DIGEST');
  return value;
}

export async function waitOwner472Courier({read, archive, head, reserveRunId, reservation, macPrehostWorkflowSha, directMac = false, now = Date.now,
  wait = ms => new Promise(resolve => setTimeout(resolve, ms))}) {
  validateOwner472Reservation(reservation, head);
  check(!directMac || (typeof macPrehostWorkflowSha === 'string' && sha40.test(macPrehostWorkflowSha)), 'MAC_ADMISSION');
  const started = reservation.firstDispatchAtMs;
  const expires = reservation.expiresMs;
  const query = new URLSearchParams({branch: 'main', head_sha: head, event: 'workflow_dispatch', per_page: '100',
    created: '>=' + new Date(started - 1000).toISOString().replace(/\.\d{3}Z$/, 'Z')});
  const path = `/actions/workflows/${workflowId}/runs?${query}`;
  for (let checks = 0; checks < 80 && now() < expires - 8000; checks++) {
    const data = await read(path);
    check(Array.isArray(data?.workflow_runs) && data.workflow_runs.length === data.total_count && data.total_count <= 100, 'COURIER_RUN_INVENTORY');
    const matches = data.workflow_runs.filter(run => run.display_title === courierTitle(reserveRunId));
    check(matches.length <= 1, 'COURIER_DUPLICATE');
    const run = matches[0];
    if (run) {
      check(positive(run.id) && run.id !== reserveRunId && trustedRun(run, run.id, head, courierTitle(reserveRunId)) &&
        Date.parse(run.created_at) >= started && Date.parse(run.created_at) <= expires, 'COURIER_RUN');
      if (run.status === 'completed') {
        check(run.conclusion === 'success', 'COURIER_FAILED');
        const ack = await readCourierArtifact({read, archive, run, head, reserveRunId, started, expires, now, macPrehostWorkflowSha, directMac});
        const expectedCustody = createHmac('sha256', reservation.nonce).update(JSON.stringify([
          'freight-owner-472-cloud-custody-v1', reserveRunId, reservation.requestDigest, ack.httpStatus, ack.responseSha256
        ])).digest();
        check(timingSafeEqual(expectedCustody, Buffer.from(ack.custodyProof, 'hex')), 'COURIER_CUSTODY');
        await verifyReceiver(read, ack, head, started, expires, reservation.body.inputs.dispatch_key);
        check(now() < expires, 'COURIER_EXPIRED');
        return ack;
      }
    }
    await wait(Math.min(3000, Math.max(1, expires - 8000 - now())));
  }
  check(false, 'COURIER_UNAVAILABLE_DO_NOT_RESEND');
}

export function owner472ExactArchiveMember(bytes, name) {
  const directory = mkdtempSync(join(tmpdir(), 'owner-472-native-'));
  try {
    const path = join(directory, 'handoff.zip');
    writeFileSync(path, bytes, {flag: 'wx', mode: 0o600});
    const options = {timeout: 5000, maxBuffer: 16384};
    check(execFileSync('unzip', ['-Z1', path], options).toString('utf8') === name + '\n', 'NATIVE_ARCHIVE_MEMBER');
    return execFileSync('unzip', ['-p', path, name], options);
  } finally {
    rmSync(directory, {recursive: true, force: true});
  }
}

function checkNativeReceipt(receipt, head, runId, reservation) {
  const input = reservation.body.inputs;
  const branch = 'owner-task/' + input.dispatch_key;
  check(receipt?.schemaVersion === 1 && receipt.kind === 'existing_native_owner_handoff' &&
    receipt.issueNumber === 472 && receipt.issueId === 6867685641 && receipt.recordId === input.record_id && receipt.sourceKey === input.source_key &&
    receipt.workflowRunId === String(runId) && receipt.workflowHead === head && receipt.attempt === 1 &&
    receipt.baseSha === head && receipt.branchHead === head && receipt.branch === branch && receipt.verifiedExisting === true &&
    receipt.dispatchRequestDigest === reservation.requestDigest && receipt.githubWrites === 0 && receipt.productionAuthorized === false &&
    receipt.actualAdoptionVerified === false && receipt.identityDigest === digest(JSON.stringify([input.record_id, input.source_key, input.feedback_id, branch])),
  'NATIVE_RECEIPT');
}

export async function waitOwner472NativeReceipt({read, nativeZip, extract = owner472ExactArchiveMember, reservation, ack, head,
  now = Date.now, wait = ms => new Promise(resolve => setTimeout(resolve, ms))}) {
  validateOwner472Reservation(reservation, head);
  check(positive(ack?.runId) && ack.status === 'OWNER_472_GITHUB_RUN_ACK_RECORDED' && ack.requestDigest === reservation.requestDigest &&
    ack.phase === reservation.phase && ack.epoch === reservation.epoch && sha64.test(ack.responseSha256 ?? '') && ack.replayed === false &&
    ack.dispatchFinalized === false && ack.developmentAdmitted === false && ack.productionAuthorized === false, 'ACK_PREREQUISITE');
  const finalDeadline = reservation.firstDispatchAtMs + 899000;
  const runId = ack.runId;
  let run;
  for (let checks = 0; checks < 160 && now() < finalDeadline - 8000; checks++) {
    run = await verifyReceiver(read, ack, head, reservation.firstDispatchAtMs, reservation.expiresMs, reservation.body.inputs.dispatch_key);
    if (run.status === 'completed') break;
    await wait(Math.min(5000, Math.max(1, finalDeadline - 8000 - now())));
  }
  check(run?.status === 'completed' && run.conclusion === 'success' && now() < finalDeadline - 8000, 'NATIVE_RECEIVER_NOT_SUCCESSFUL');
  const route = runPath(runId);
  const [jobData, artifacts] = await Promise.all([read(route + '/attempts/1/jobs?per_page=100'), read(route + '/artifacts?per_page=100')]);
  const jobs = strictJobs(jobData, runId, head);
  const classifier = jobs.find(job => job.name === 'classify-owner-source');
  const native = jobs.find(job => job.name === 'register-existing-native-task');
  check(classifier?.conclusion === 'success' && completedStep(classifier, 'Classify canonical Owner source') && native?.conclusion === 'success' &&
    ['Verify native task branch base on protected main', 'Verify existing native Owner issue and branch without creation', uploadAction]
      .every(step => completedStep(native, step)) && jobs.every(job => job === classifier || job === native ||
      (['reject-untrusted-ref', 'register-task'].includes(job.name) && job.status === 'completed' && job.conclusion === 'skipped')), 'NATIVE_JOB_INVENTORY');
  check(Array.isArray(artifacts?.artifacts) && artifacts.artifacts.length === 1 && artifacts.total_count === 1, 'NATIVE_ARTIFACT_COUNT');
  const [artifact] = artifacts.artifacts;
  const provenance = artifact.workflow_run;
  const created = Date.parse(artifact.created_at);
  check(positive(artifact.id) && positive(artifact.size_in_bytes) && artifact.size_in_bytes <= 32768 && artifact.expired === false &&
    artifact.name === 'owner-existing-native-handoff-attempt-1' && /^sha256:[a-f0-9]{64}$/.test(artifact.digest ?? '') &&
    created >= Date.parse(run.created_at) && created <= finalDeadline && Date.parse(artifact.expires_at) > now() &&
    provenance?.id === runId && provenance.head_sha === head && provenance.head_branch === 'main' &&
    provenance.repository_id === repositoryId && provenance.head_repository_id === repositoryId, 'NATIVE_ARTIFACT');
  const zip = await nativeZip(artifact);
  const artifactSha256 = digest(zip);
  check(zip.length === artifact.size_in_bytes && artifact.digest === 'sha256:' + artifactSha256, 'NATIVE_ZIP_DIGEST');
  const bytes = extract(zip, nativeMember);
  check(Buffer.isBuffer(bytes) && bytes.length > 0 && bytes.length <= 16384, 'NATIVE_RECEIPT_BYTES');
  checkNativeReceipt(parseJSON(bytes, 'NATIVE_RECEIPT_JSON'), head, runId, reservation);
  check(now() < finalDeadline, 'NATIVE_FINALIZE_EXPIRED');
  return {runId, artifactId: artifact.id, artifactSha256, artifactBase64: zip.toString('base64'),
    receiptSha256: digest(bytes), receiptBase64: bytes.toString('base64')};
}

const issuerOrigins = new Set(['https://pipelines.actions.githubusercontent.com', 'https://token.actions.githubusercontent.com']);
const regionalOrigin = /^https:\/\/run-actions-[1-9][0-9]*-azure-[a-z][a-z0-9]*\.actions\.githubusercontent\.com$/;

async function stagePost(action, token, fetcher, payload) {
  const headers = {Authorization: 'Bearer ' + token, Accept: 'application/json'};
  if (payload) headers['Content-Type'] = 'application/json';
  const response = await fetcher(stage + action, {method: 'POST', headers, redirect: 'error', cache: 'no-store',
    signal: AbortSignal.timeout(10000), ...(payload && {body: JSON.stringify(payload)})});
  check(response.status === 200 && response.body, 'STAGE_HTTP');
  const parts = [];
  let size = 0;
  for await (const part of response.body) {
    size += part.byteLength;
    check(size <= 16384, 'STAGE_LENGTH');
    parts.push(part);
  }
  return parseJSON(Buffer.concat(parts, size), 'STAGE_RESPONSE');
}

function context(env, job) {
  const runId = Number(env.GITHUB_RUN_ID);
  const correctRunner = job === courierJob ? env.RUNNER_ENVIRONMENT === 'self-hosted' && env.RUNNER_OS === 'macOS' && env.RUNNER_ARCH === 'ARM64' :
    env.RUNNER_ENVIRONMENT === 'github-hosted';
  check(env.GITHUB_ACTIONS === 'true' && env.GITHUB_EVENT_NAME === 'workflow_dispatch' && env.GITHUB_REPOSITORY === web &&
    env.GITHUB_REPOSITORY_ID === String(repositoryId) && env.GITHUB_REF === 'refs/heads/main' && env.GITHUB_REF_PROTECTED === 'true' &&
    env.GITHUB_WORKFLOW_REF === `${web}/${workflow}@refs/heads/main` && env.GITHUB_JOB === job && env.GITHUB_ACTOR === owner &&
    env.GITHUB_ACTOR_ID === String(ownerId) && env.GITHUB_TRIGGERING_ACTOR === owner && env.GITHUB_RUN_ATTEMPT === '1' &&
    correctRunner && env.QA_BROKER_WINDOW === '' && positive(runId) && String(runId) === env.GITHUB_RUN_ID &&
    sha40.test(env.GITHUB_SHA ?? '') && typeof env.GITHUB_TOKEN === 'string' && env.GITHUB_TOKEN.length > 0 && env.RUNNER_TEMP, 'CONTEXT');
  return {head: env.GITHUB_SHA, runId};
}

function createApis(env, fetcher) {
  return {
    read: path => readOwner467AuthenticatedJson(github + path, env.GITHUB_TOKEN, fetcher),
    archive: async (metadata, name) => decodeOwner467Archive(await downloadOwner467VerifiedArchive(metadata, env.GITHUB_TOKEN, fetcher), name),
    nativeZip: metadata => downloadOwner467VerifiedArchive(metadata, env.GITHUB_TOKEN, fetcher),
    oidc: async purposeSuffix => {
      let url;
      try { url = new URL(env.ACTIONS_ID_TOKEN_REQUEST_URL); } catch { check(false, 'OIDC_ORIGIN'); }
      const requestToken = env.ACTIONS_ID_TOKEN_REQUEST_TOKEN;
      check((issuerOrigins.has(url.origin) || regionalOrigin.test(url.origin)) && !url.username && !url.password && !url.hash &&
        typeof requestToken === 'string' && /^[A-Za-z0-9._~+\/-]+=*$/.test(requestToken) && requestToken.length <= 8192, 'OIDC_ORIGIN');
      url.searchParams.set('audience', purpose + purposeSuffix);
      const response = await readOwner467AuthenticatedJson(url.href, requestToken, fetcher);
      check(typeof response?.value === 'string' && response.value.length <= 16000 && /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(response.value), 'OIDC_TOKEN');
      return response.value;
    }
  };
}

function readReviewedTransport() {
  const lock = readReviewedOwnerIntakeLock();
  return {lock, pins: reviewedOwnerIntakeWorkflowPins(lock)};
}

function courierInputs(inputs, runId) {
  const reserveRunId = Number(inputs?.source_run_id);
  check(positive(reserveRunId) && String(reserveRunId) === inputs.source_run_id && reserveRunId !== runId &&
    inputs.diagnostic_mode === 'owner_472_native_ack_courier' && inputs.owner_task_confirmation === 'CARRY ORIGINAL OWNER 472 ACK' &&
    ['qa_request','second_run_id','broker_proof','owner_task_specs','owner_task_deadline','owner_472_budget_evidence']
      .every(key => inputs[key] === undefined || inputs[key] === '') &&
    ['initialize_standard_owner','owner_472_native_dispatch'].every(key => [undefined, false, 'false'].includes(inputs[key])), 'COURIER_RUN_ID');
  return reserveRunId;
}

export async function runOwner472Transport(mode, {env = process.env, fetcher = fetch, resolveReviewed = readReviewedTransport,
  now = Date.now} = {}) {
  check(['reserve', 'courier', 'ack', 'finalize'].includes(mode), 'MODE');
  const {head, runId} = context(env, mode === 'courier' ? courierJob : senderJob);
  const apis = createApis(env, fetcher);
  const privatePath = join(env.RUNNER_TEMP, 'owner-472-private-reservation.json');
  const save = (name, value) => writeFileSync(join(env.RUNNER_TEMP, name), JSON.stringify(value), {flag: 'wx', mode: 0o600});
  let reviewed;
  if (mode !== 'finalize') {
    reviewed = resolveReviewed();
    check(reviewed?.pins?.workflowSha === head && sha40.test(reviewed.pins.macPrehostWorkflowSha ?? '') &&
      sha40.test(reviewed.lock?.frontendSha ?? '') && sha40.test(reviewed.lock?.backendSha ?? ''), 'REVIEWED_TRANSPORT');
  }
  if (mode === 'courier') {
    const inputs = parseJSON(readFileSync(env.GITHUB_EVENT_PATH), 'COURIER_EVENT')?.inputs;
    const reserveRunId = courierInputs(inputs, runId);
    const macPrehostWorkflowSha = reviewed.pins.macPrehostWorkflowSha;
    const [, result] = await Promise.all([
      activeDirectCourier({head, runId, reserveRunId, macPrehostWorkflowSha, ...apis}),
      createOwner472Courier({head, reserveRunId, payload: inputs.owner_472_ack_payload, macPrehostWorkflowSha,
        directMacSource: {frontendSha: reviewed.lock.frontendSha, backendSha: reviewed.lock.backendSha}, now, ...apis})
    ]);
    save(member, result);
    return 'ORIGINAL_ACK_COURIER_RETAINED';
  }
  if (mode === 'reserve') {
    await activeReserve(apis.read, runId, head, reviewed.pins.macPrehostWorkflowSha, {beforeReserve:true, requireSourceReceipt:true});
    const expires = await verifySourceMacAdmission({reserveRunId:runId, head, reserveEnded:now(),
      frontendSha:reviewed.lock.frontendSha, backendSha:reviewed.lock.backendSha, ...apis});
    const token = await apis.oidc('reserve');
    check(now() < expires, 'SOURCE_MAC_RECEIPT_EXPIRED');
    const reservation = await stagePost('reserve', token, fetcher);
    validateOwner472Reservation(reservation, head);
    save('owner-472-private-reservation.json', reservation);
    return 'RESERVATION_READY_READ_PRIVATELY';
  }
  const reservation = validateOwner472Reservation(JSON.parse(readFileSync(privatePath, 'utf8')), head);
  if (mode === 'finalize') {
    const ack = JSON.parse(readFileSync(join(env.RUNNER_TEMP, 'owner-472-server-ack.json'), 'utf8'));
    const native = await waitOwner472NativeReceipt({head, reservation, ack, ...apis});
    const {receiptSha256, ...handoff} = native;
    const binding = digest(JSON.stringify([reservation.nonce, reservation.requestDigest, native.runId, native.artifactId,
      native.artifactSha256, receiptSha256]));
    const token = await apis.oidc('finalize:' + binding);
    check(Date.now() < reservation.firstDispatchAtMs + 899000, 'NATIVE_FINALIZE_EXPIRED');
    const receipt = await stagePost('finalize', token, fetcher, {nonce: reservation.nonce, requestDigest: reservation.requestDigest, ...handoff});
    check(exact(receipt, ['status', 'recordId', 'runId', 'requestDigest', 'responseSha256', 'artifactId', 'artifactSha256', 'receiptSha256',
      'developmentAdmitted', 'dispatchFinalized', 'productionAuthorized', 'replayed']) &&
      receipt.status === 'OWNER_472_NATIVE_DISPATCH_FINALIZED' && receipt.recordId === 'GH-FE-472' && receipt.runId === ack.runId &&
      receipt.requestDigest === reservation.requestDigest && receipt.responseSha256 === ack.responseSha256 &&
      receipt.artifactId === native.artifactId && receipt.artifactSha256 === native.artifactSha256 && receipt.receiptSha256 === receiptSha256 &&
      receipt.developmentAdmitted === false && receipt.dispatchFinalized === true && receipt.productionAuthorized === false && receipt.replayed === false,
    'SERVER_FINALIZE');
    save('owner-472-crm-dispatch-finalized.json', receipt);
    return 'EXACT_CRM_DISPATCH_FINALIZED';
  }
  const ack = await waitOwner472Courier({head, reserveRunId: runId, reservation,
    macPrehostWorkflowSha: reviewed.pins.macPrehostWorkflowSha, directMac: true, now, ...apis});
  const binding = digest(JSON.stringify([reservation.nonce, reservation.requestDigest, ack.responseSha256]));
  const token = await apis.oidc('ack:' + binding);
  check(Date.now() <= reservation.expiresMs, 'ACK_EXPIRED');
  const receipt = await stagePost('ack', token, fetcher, {nonce: reservation.nonce, requestDigest: reservation.requestDigest,
    httpStatus: ack.httpStatus, responseBase64: ack.responseBase64, custodyProof: ack.custodyProof});
  check(exact(receipt, ['status', 'runId', 'requestDigest', 'responseSha256', 'phase', 'epoch', 'replayed', 'developmentAdmitted', 'dispatchFinalized', 'productionAuthorized']) &&
    receipt.status === 'OWNER_472_GITHUB_RUN_ACK_RECORDED' && receipt.runId === ack.runId && receipt.requestDigest === reservation.requestDigest &&
    receipt.responseSha256 === ack.responseSha256 && receipt.phase === reservation.phase && receipt.epoch === reservation.epoch &&
    receipt.replayed === false && receipt.developmentAdmitted === false && receipt.dispatchFinalized === false && receipt.productionAuthorized === false, 'SERVER_ACK');
  save('owner-472-server-ack.json', receipt);
  return 'EXACT_SERVER_LINKED_ACK_RECORDED';
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { console.log(await runOwner472Transport(process.argv[2])); }
  catch (error) {
    console.error(/^OWNER_472_TRANSPORT_[A-Z_]+$/.test(error?.message ?? '') ? error.message : 'OWNER_472_TRANSPORT_FAILED');
    process.exitCode = 1;
  }
}
