import {createHmac, timingSafeEqual} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {readOwner467AuthenticatedJson, downloadOwner467VerifiedArchive, decodeOwner467Archive} from './owner-467-external-authorizer.mjs';
import {digest, qaFunction, qaProject, sha40, sha64, web} from './locked-release.mjs';
import {nativeDispatchRequestDigest} from './native-owner-dispatch-request.mjs';

const workflow = '.github/workflows/isolated-qa-oidc-browser.yml';
const workflowId = 418947981;
const owner = 'hakaru4i-afk', ownerId = 349383214, repositoryId = 1437417858;
const stage = `https://${qaProject}.supabase.co/functions/v1/${qaFunction}/api/owner-register-execution/native-472/`;
const github = `https://api.github.com/repos/${web}`;
const senderJob = 'isolated-owner-472-native-send';
const courierJob = 'isolated-owner-472-ack-courier';
const reserveStep = 'Reserve the single native Owner 472 dispatch';
const retainStep = 'Retain only the original GitHub response';
const uploadAction = 'Run actions/upload-artifact@b7c566a772e6b6bfb58ed0dc250532a479d7789f';
const member = 'owner-472-original-ack.json';
const nativeMember = 'native-owner-handoff.json';
const schema = 'freight_qa_rc20261110';
const purpose = 'freight-owner-native-472:v1:';
const sourceKey = 'github:freight-quotes-web:issue:6867685641';
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const runTitle = id => `Isolated Owner single task intake / ${id}`;
const courierTitle = id => `Isolated Owner 472 ACK courier / ${id}`;
const reviewedMacPrehostWorkflowSha = '96953b4db1619f71327be8fec10d0ac24e04b20b';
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
  const succeeded = name => {
    const steps = admission?.steps?.filter(step => step.name === name);
    return steps?.length === 1 && steps[0].status === 'completed' && steps[0].conclusion === 'success';
  };
  check(typeof macPrehostWorkflowSha === 'string' && sha40.test(macPrehostWorkflowSha) && references?.length === 1 &&
    reference?.path === `${macAdmissionRef}@${macPrehostWorkflowSha}` && reference.sha === macPrehostWorkflowSha &&
    slots.length === 2 && admission?.status === 'completed' && admission.conclusion === 'success' &&
    admission.runner_id === 21 && admission.runner_name === 'freight-mac-web-qa' && Array.isArray(admission.labels) &&
    admission.labels.length === macLabels.length && macLabels.every(label => admission.labels.includes(label)) &&
    succeeded('Confirm the existing private Mac lane') && succeeded('Verify the exact source, readiness and budget evidence') &&
    bootstrap?.status === 'completed' && bootstrap.conclusion === 'skipped' && bootstrap.runner_name === null &&
    Array.isArray(bootstrap.steps) && bootstrap.steps.length === 0, 'MAC_ADMISSION');
  return admission;
}

async function activeReserve(read, reserveRunId, head, macPrehostWorkflowSha) {
  const path = runPath(reserveRunId);
  const [run, data] = await Promise.all([read(path), read(path + '/attempts/1/jobs?per_page=100')]);
  check(trustedRun(run, reserveRunId, head, runTitle(reserveRunId)) && run.status === 'in_progress' && run.conclusion === null, 'ACTIVE_RESERVE');
  const jobs = strictJobs(data, reserveRunId, head);
  const job = jobs.find(item => item.name === senderJob);
  check(job?.status === 'in_progress' && job.conclusion === null && completedStep(job, reserveStep), 'RESERVE_STEP');
  const mac = verifiedMacAdmission(run, jobs, macPrehostWorkflowSha);
  if (mac) {
    const expected = new Map([
      ['isolated-owner-task-intake', 'Verify isolated revocation before releasing the handoff'],
      ['isolated-owner-task-handoff (472)', 'Create and verify the work ref for the existing issue'],
    ]);
    const completed = jobs.filter(item => expected.has(item.name) && item.status === 'completed' &&
      item.conclusion === 'success' && completedStep(item, expected.get(item.name)));
    check(completed.length === expected.size && jobs.every(item => item === job || item === mac || completed.includes(item) ||
      (item.status === 'completed' && item.conclusion === 'skipped')), 'RESERVE_JOB_SCOPE');
  }
  return job;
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
export async function createOwner472Courier({head, reserveRunId, payload, read, macPrehostWorkflowSha, now = Date.now}) {
  check(sha40.test(head) && positive(reserveRunId) && typeof payload === 'string' && payload.length <= 5632, 'COURIER_INPUT');
  const ack = parseOwner472OriginalAck(parseJSON(Buffer.from(payload), 'COURIER_JSON'));
  check(ack.runId !== reserveRunId, 'COURIER_RUN_REUSE');
  const sending = await activeReserve(read, reserveRunId, head, macPrehostWorkflowSha);
  const reserveEnded = Date.parse(sending.steps.find(step => step.name === reserveStep)?.completed_at);
  await verifyReceiver(read, ack, head, reserveEnded - 1000, now() + 1000);
  return Object.freeze({reserveRunId, httpStatus: ack.httpStatus, responseBase64: ack.responseBase64, responseSha256: ack.responseSha256, custodyProof: ack.custodyProof});
}

async function readCourierArtifact({read, archive, run, head, reserveRunId, started, expires, now, macPrehostWorkflowSha}) {
  const route = runPath(run.id);
  const [jobData, artifactData] = await Promise.all([read(route + '/attempts/1/jobs?per_page=100'), read(route + '/artifacts?per_page=100')]);
  const jobs = strictJobs(jobData, run.id, head);
  const mac = verifiedMacAdmission(run, jobs, macPrehostWorkflowSha);
  const courier = jobs.find(job => job.name === courierJob);
  check(courier?.status === 'completed' && courier.conclusion === 'success' &&
    [retainStep, uploadAction].every(step => completedStep(courier, step)) && jobs.every(job => job === courier || job === mac ||
      (job.status === 'completed' && job.conclusion === 'skipped')), 'COURIER_STEPS');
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

export async function waitOwner472Courier({read, archive, head, reserveRunId, reservation, macPrehostWorkflowSha, now = Date.now,
  wait = ms => new Promise(resolve => setTimeout(resolve, ms))}) {
  validateOwner472Reservation(reservation, head);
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
        const ack = await readCourierArtifact({read, archive, run, head, reserveRunId, started, expires, now, macPrehostWorkflowSha});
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
  check(env.GITHUB_ACTIONS === 'true' && env.GITHUB_EVENT_NAME === 'workflow_dispatch' && env.GITHUB_REPOSITORY === web &&
    env.GITHUB_REPOSITORY_ID === String(repositoryId) && env.GITHUB_REF === 'refs/heads/main' && env.GITHUB_REF_PROTECTED === 'true' &&
    env.GITHUB_WORKFLOW_REF === `${web}/${workflow}@refs/heads/main` && env.GITHUB_JOB === job && env.GITHUB_ACTOR === owner &&
    env.GITHUB_ACTOR_ID === String(ownerId) && env.GITHUB_TRIGGERING_ACTOR === owner && env.GITHUB_RUN_ATTEMPT === '1' &&
    env.RUNNER_ENVIRONMENT === 'github-hosted' && env.QA_BROKER_WINDOW === '' && positive(runId) && String(runId) === env.GITHUB_RUN_ID &&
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

export async function runOwner472Transport(mode, {env = process.env, fetcher = fetch} = {}) {
  check(['reserve', 'courier', 'ack', 'finalize'].includes(mode), 'MODE');
  const {head, runId} = context(env, mode === 'courier' ? courierJob : senderJob);
  const apis = createApis(env, fetcher);
  const privatePath = join(env.RUNNER_TEMP, 'owner-472-private-reservation.json');
  const save = (name, value) => writeFileSync(join(env.RUNNER_TEMP, name), JSON.stringify(value), {flag: 'wx', mode: 0o600});
  if (mode === 'courier') {
    const inputs = parseJSON(readFileSync(env.GITHUB_EVENT_PATH), 'COURIER_EVENT')?.inputs;
    const reserveRunId = Number(inputs?.source_run_id);
    check(inputs?.diagnostic_mode === 'owner_472_native_ack_courier' && inputs.owner_task_confirmation === 'CARRY ORIGINAL OWNER 472 ACK' &&
      String(reserveRunId) === inputs.source_run_id && reserveRunId !== runId, 'COURIER_RUN_ID');
    const result = await createOwner472Courier({head, reserveRunId, payload: inputs.owner_472_ack_payload,
      macPrehostWorkflowSha: reviewedMacPrehostWorkflowSha, ...apis});
    save(member, result);
    return 'ORIGINAL_ACK_COURIER_RETAINED';
  }
  if (mode === 'reserve') {
    const reservation = await stagePost('reserve', await apis.oidc('reserve'), fetcher);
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
    macPrehostWorkflowSha: reviewedMacPrehostWorkflowSha, ...apis});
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
