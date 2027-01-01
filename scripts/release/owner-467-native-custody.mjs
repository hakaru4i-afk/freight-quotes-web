import {createHmac, timingSafeEqual} from 'node:crypto';
import {appendFileSync, readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';
import {digest, qaFunction, qaProject, sha40, sha64, web} from './locked-release.mjs';
import {stagingArtifact, verifyExpectedDeployment, verifyStagingProof, verifyStagingRun} from './locked-qa-provenance.mjs';
import {decodeOwner467Archive, downloadOwner467VerifiedArchive, readOwner467AuthenticatedJson,
  verifyOwner467RecoverySource} from './owner-467-external-authorizer.mjs';
import {parseOwner472OriginalAck} from './owner-472-native-transport.mjs';
import {owner467CustodyPinsDigest, readReviewedOwner467CustodyLock, reviewedOwner467CustodyBudget, reviewedOwner467CustodyPins} from './locked-qa-owner467-build.mjs';
import {owner467CustodyScope} from './locked-qa-owner-staging-lock.mjs';

const repositoryId = 1437417858;
const ownerId = 349383214;
const owner = 'hakaru4i-afk';
const workflow = '.github/workflows/owner-467-external-dispatch.yml';
const workflowId = 473882175;
const sourceRunId = 52694311396;
const sourceArtifactId = 18216453688;
const sourceArchiveDigest = '314b7bb79d94964911a8c27905a977b095b2b54704b9252d5610ba08849dc6d9';
const priorRunIds = new Set([52694411412,52694448080,53129616528]);
const api = `https://api.github.com/repos/${web}`;
const ownerBranch = 'owner-task/17ae1c47-371f-409a-8fea-3b97b21f3a8b';
const nativeTitle = `Owner task ${ownerBranch.split('/')[1]}`;
const stageApi = `https://${qaProject}.supabase.co/functions/v1/${qaFunction}/api/owner-register-execution/native-467-recovery/`;
const reserveStep = 'Reserve one isolated Owner 467 recovery';
const ackStep = 'Verify and persist the original Owner 467 ACK';
const finalizeStep = 'Finalize the reconciled Owner 467 dispatch';
const preflightStep = 'Verify reviewed isolated Owner 467 custody source';
const macStep = 'Confirm the existing private Mac lane';
const relayStep = 'Retain only the original Owner 467 GitHub response';
const issuerOrigins = new Set(['https://pipelines.actions.githubusercontent.com', 'https://token.actions.githubusercontent.com']);
const regionalIssuer = /^https:\/\/run-actions-[1-9][0-9]*-azure-[a-z][a-z0-9]*\.actions\.githubusercontent\.com$/;
const positive = number => Number.isSafeInteger(number) && number > 0;
const decimal = /^[1-9][0-9]{0,15}$/;
const noncePattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const exact = (value, keys) => value && typeof value === 'object' && !Array.isArray(value) &&
  Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
const check = (condition, code) => { if (!condition) throw Error(`OWNER_467_CUSTODY_${code}`); };
const main = 'refs/heads/main';
const paths = id => `/actions/runs/${id}`;
const labels = ['self-hosted', 'macOS', 'ARM64', 'freight-mac-qa'];
const isMac = job => job?.runner_id === 21 && job.runner_name === 'freight-mac-web-qa' &&
  job.labels?.length === labels.length && labels.every(label => job.labels.includes(label));
const isOwner = user => user?.id === ownerId && user.login === owner && user.type === 'User';
const isRepo = repo => repo?.id === repositoryId && repo.full_name === web;
const succeeded = (job, step) => job?.steps?.filter(value => value.name === step && value.status === 'completed' && value.conclusion === 'success').length === 1;
const inProgress = (job, step) => job?.steps?.filter(value => value.name === step && value.status === 'in_progress' && value.conclusion === null).length === 1;
const skipped = job => job.status === 'completed' && job.conclusion === 'skipped';
const relayName = id => `owner-467-original-github-ack-${id}-attempt-1`;
const relayFile = 'owner-467-original-github-ack.json';
const reserveFile = 'owner-467-private-reservation.json';
const ackFile = 'owner-467-recovery-server-ack.json';
const finalizedFile = 'owner-467-recovery-finalized.json';

function parse(text, max, code) {
  check(typeof text === 'string' && Buffer.byteLength(text) > 0 && Buffer.byteLength(text) <= max, code);
  try { return JSON.parse(text); } catch { check(false, code); }
}

export function owner467CustodyInputs(mode, inputs) {
  check(exact(inputs, ['action', 'source_run_id', 'artifact_id', 'confirmation']) && decimal.test(inputs.source_run_id) &&
    positive(Number(inputs.source_run_id)), 'INPUT');
  const source = Number(inputs.source_run_id);
  if (mode === 'courier') {
    check(inputs.action === 'courier' && inputs.confirmation === 'CARRY ORIGINAL OWNER 467 ACK', 'COURIER_INPUT');
    const ack = parseOwner472OriginalAck(parse(inputs.artifact_id, 5632, 'COURIER_INPUT'));
    check(ack.runId !== source && !priorRunIds.has(ack.runId), 'COURIER_INPUT');
    return {source, ack};
  }
  check(inputs.action === 'recover' && inputs.confirmation === 'RECOVER OWNER 467 IN QA' && source === sourceRunId, 'RECOVER_INPUT');
  const selector = parse(inputs.artifact_id, 8192, 'RECOVER_INPUT');
  check(exact(selector, ['restorationArtifactId', 'stagingRunId', 'budget']) && selector.restorationArtifactId === sourceArtifactId &&
    positive(selector.stagingRunId) && selector.stagingRunId !== source, 'RECOVER_INPUT');
  return {source, ...selector};
}

function context(mode, env, event) {
  const local = mode === 'preflight' || mode === 'courier';
  const job = mode === 'preflight' ? 'preflight-owner-467' : mode === 'courier' ? 'courier-owner-467' : 'recover-owner-467';
  const runId = Number(env.GITHUB_RUN_ID);
  check(env.GITHUB_ACTIONS === 'true' && env.GITHUB_EVENT_NAME === 'workflow_dispatch' &&
    env.GITHUB_REPOSITORY === web && env.GITHUB_REPOSITORY_ID === String(repositoryId) && env.GITHUB_REF === main &&
    env.GITHUB_REF_PROTECTED === 'true' && env.GITHUB_WORKFLOW_REF === `${web}/${workflow}@${main}` && env.GITHUB_JOB === job &&
    env.GITHUB_ACTOR === owner && env.GITHUB_ACTOR_ID === String(ownerId) && env.GITHUB_TRIGGERING_ACTOR === owner &&
    env.GITHUB_RUN_ATTEMPT === '1' && env.QA_BROKER_WINDOW === '' && ['main', main].includes(event?.ref) &&
    decimal.test(env.GITHUB_RUN_ID) && positive(runId) && sha40.test(env.GITHUB_SHA) &&
    typeof env.GITHUB_TOKEN === 'string' && env.GITHUB_TOKEN.length > 0 && env.RUNNER_TEMP &&
    (local ? env.RUNNER_ENVIRONMENT === 'self-hosted' && env.RUNNER_OS === 'macOS' && env.RUNNER_ARCH === 'ARM64' &&
      process.platform === 'darwin' && process.arch === 'arm64' && process.env.HOME === '/Users/freight-qa' :
      env.RUNNER_ENVIRONMENT === 'github-hosted'), 'CONTEXT');
  const selector = owner467CustodyInputs(mode, event.inputs);
  check(selector.source !== runId && selector.stagingRunId !== runId && selector.ack?.runId !== runId, 'RUN_REUSE');
  return {runId, head: env.GITHUB_SHA, ...selector};
}

function matchesRun(run, id, head, identity) {
  return run?.id === id && run.workflow_id === identity.workflowId && run.path === identity.path && run.head_sha === head &&
    run.head_branch === 'main' && run.event === 'workflow_dispatch' && run.run_attempt === 1 &&
    [run.actor, run.triggering_actor].every(isOwner) && [run.repository, run.head_repository].every(isRepo) &&
    (identity.title === undefined || run.display_title === identity.title);
}

function inventory(response, key, max) {
  const entries = response?.[key];
  check(Array.isArray(entries) && response.total_count === entries.length && entries.length <= max &&
    entries.every(entry => positive(entry?.id)) && new Set(entries.map(entry => entry.id)).size === entries.length, 'INVENTORY');
  return entries;
}

async function runJobs(read, run) {
  const jobs = inventory(await read(`${paths(run.id)}/attempts/1/jobs?per_page=100`), 'jobs', 100);
  check(jobs.every(job => job.run_id === run.id && job.head_sha === run.head_sha && job.run_attempt === 1) &&
    new Set(jobs.map(job => job.name)).size === jobs.length, 'JOBS_SCOPE');
  return jobs;
}

async function activeRecovery(read, id, head, step) {
  const run = await read(paths(id));
  check(matchesRun(run, id, head, {workflowId, path: workflow, title: `Owner 467 external dispatch / recover / ${id}`}) &&
    run.status === 'in_progress' && run.conclusion === null, 'RECOVERY_RUN');
  const jobs = await runJobs(read, run);
  const preflight = jobs.find(job => job.name === 'preflight-owner-467');
  const active = jobs.find(job => job.name === 'recover-owner-467');
  check(isMac(preflight) && preflight.status === 'completed' && preflight.conclusion === 'success' &&
    succeeded(preflight, macStep) && succeeded(preflight, preflightStep) &&
    active?.status === 'in_progress' && active.conclusion === null && inProgress(active, step) &&
    (step === reserveStep || succeeded(active, reserveStep)) &&
    (step !== finalizeStep || succeeded(active, ackStep)) &&
    jobs.every(job => job === preflight || job === active || skipped(job)), 'RECOVERY_JOB');
  return active;
}

async function receiver(read, runId, head, earliest, latest) {
  const run = await read(paths(runId));
  const created = Date.parse(run?.created_at);
  check(matchesRun(run, runId, head, {workflowId: 426365717, path: '.github/workflows/owner-register-task-dispatch.yml', title: nativeTitle}) &&
    created >= earliest && created <= latest, 'RECEIVER');
  return run;
}

function requireArtifact(artifact, run, name, latest, now) {
  const created = Date.parse(artifact?.created_at);
  const origin = artifact?.workflow_run;
  check(artifact?.name === name && positive(artifact.size_in_bytes) && artifact.size_in_bytes <= 65536 &&
    artifact.expired === false && Date.parse(artifact.expires_at) > now && /^sha256:[a-f0-9]{64}$/.test(artifact.digest ?? '') &&
    created >= Date.parse(run.run_started_at) && created <= latest && isRepo(run.repository) &&
    origin?.id === run.id && origin.head_sha === run.head_sha && origin.head_branch === 'main' &&
    origin.repository_id === repositoryId && origin.head_repository_id === repositoryId, 'ARTIFACT');
  return artifact;
}

async function verifiedStage(selection, lock, reviewedPins, read, archive, now) {
  const id = selection.stagingRunId;
  const run = await read(paths(id));
  check(matchesRun(run, id, selection.head, {workflowId: 430050506, path: '.github/workflows/locked-qa-staging.yml'}), 'STAGING_RUN');
  const [jobs, artifacts] = await Promise.all([runJobs(read,run),
    read(`${paths(id)}/artifacts?name=${stagingArtifact(1)}&per_page=100`)]);
  const [artifact] = inventory(artifacts,'artifacts',1);
  requireArtifact(artifact, run, stagingArtifact(1), Date.parse(run.updated_at), now());
  verifyStagingRun(run,{jobs,total_count:jobs.length},artifact,now());
  check(/^Protected single Owner Staging \/ 467:[1-9][0-9]*:[1-9][0-9]*:[a-f0-9]{64}$/.test(run.display_title??'') &&
    jobs.filter(job => job.name === 'mac-prehost-admission / Verify the exact candidate before hosted jobs' &&
      isMac(job) && job.status === 'completed' && job.conclusion === 'success').length === 1,'STAGING_MAC_ADMISSION');
  const proof = verifyStagingProof(await archive(artifact, 'locked-staging-attestation.json'), run);
  check(proof.frontendSha === lock.frontendSha && proof.backendSha === lock.backendSha && proof.productionAuthorized === false &&
    proof.scope === owner467CustodyScope &&
    proof.package?.owner467CustodyPinsSha256 === owner467CustodyPinsDigest(reviewedPins) &&
    proof.package.fqR01SchemaRequired === false, 'STAGING_PAIR');
  return {artifactDigest: artifact.digest, deployment: proof.deployment};
}

async function boundedJson(response, limit) {
  check(response?.status === 200 && response.body && /^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(response.headers.get('content-type') ?? ''), 'HTTP_RESPONSE');
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    check(size <= limit, 'HTTP_SIZE');
    chunks.push(chunk);
  }
  return parse(new TextDecoder('utf-8', {fatal:true}).decode(Buffer.concat(chunks, size)), limit, 'HTTP_JSON');
}

async function verifyServedStage(lock, deployment, fetcher) {
  const health = await boundedJson(await fetcher(
    'https://' + qaProject + '.supabase.co/functions/v1/' + qaFunction + '/health',
    {method:'GET',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(10000),headers:{Accept:'application/json'}}
  ),16384);
  check(health.ok === true && health.environment === 'staging' && health.projectRef === qaProject &&
    health.qaRun === 'rc20261110' && health.backendSha === lock.backendSha &&
    health.deploymentId === [qaProject,deployment.id,deployment.version].join('_'),'STAGING_SERVED_IDENTITY');
}

async function liveStage(deployment, token, fetcher) {
  check(typeof token === 'string' && token.length > 0 && token.length <= 8192 && !/\s/.test(token), 'STAGING_ACCESS');
  const url = `https://api.supabase.com/v1/projects/${qaProject}/functions/${qaFunction}`;
  const metadata = await boundedJson(await fetcher(url, {method:'GET', redirect:'error', cache:'no-store', signal:AbortSignal.timeout(10000),
    headers:{Authorization:`Bearer ${token}`, Accept:'application/json'}}), 65536);
  check(metadata.slug === qaFunction && metadata.status === 'ACTIVE', 'STAGING_PROVIDER');
  verifyExpectedDeployment(deployment, metadata);
}

async function purposeToken(audience, env, fetcher) {
  let url;
  try { url = new URL(env.ACTIONS_ID_TOKEN_REQUEST_URL); } catch { check(false, 'OIDC_URL'); }
  const credential = env.ACTIONS_ID_TOKEN_REQUEST_TOKEN;
  check((issuerOrigins.has(url.origin) || regionalIssuer.test(url.origin)) && !url.username && !url.password && !url.hash &&
    typeof credential === 'string' && /^[A-Za-z0-9._~+\/-]+=*$/.test(credential) && credential.length <= 8192, 'OIDC_URL');
  url.searchParams.set('audience', audience);
  const signed = await readOwner467AuthenticatedJson(url.href, credential, fetcher);
  check(typeof signed?.value === 'string' && signed.value.length <= 16000 && /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(signed.value), 'OIDC_TOKEN');
  return signed.value;
}

async function postStage(action, token, body, extraHeaders, fetcher) {
  let response;
  try {
    response = await fetcher(stageApi + action, {method:'POST', redirect:'error', cache:'no-store', signal:AbortSignal.timeout(75000),
      headers:{Authorization:`Bearer ${token}`, Accept:'application/json', ...extraHeaders},body});
  } catch { check(false, 'STAGING_OUTCOME_UNVERIFIED'); }
  return boundedJson(response, 4096);
}

function archiveRequest(sourceRunId, artifactId) {
  return {'Content-Type':'application/zip','X-FQ-Source-Run-Id':String(sourceRunId),'X-FQ-Artifact-Id':String(artifactId)};
}

export function verifyOwner467CustodyProof(ack, reserve) {
  const expected = createHmac('sha256',reserve.nonce).update(JSON.stringify([
    'freight-owner-467-mac-custody-v1',reserve.reserveRunId,reserve.requestDigest,200,ack.responseSha256
  ])).digest();
  return typeof ack.custodyProof === 'string' && sha64.test(ack.custodyProof) && timingSafeEqual(expected,Buffer.from(ack.custodyProof,'hex'));
}

function verifyReservation(reservation, selection) {
  check(exact(reservation, ['status','reserveRunId','nonce','requestDigest','expiresAtMs','phase','epoch','productionAuthorized']) &&
    reservation.status === 'OWNER_467_MAC_RECOVERY_ISSUED' && reservation.reserveRunId === selection.runId && noncePattern.test(reservation.nonce) &&
    sha64.test(reservation.requestDigest) && positive(reservation.expiresAtMs) && reservation.phase === '1' &&
    reservation.epoch === '1' && reservation.productionAuthorized === false, 'RESERVATION');
  return reservation;
}

function verifyServerReceipt(receipt, reserve, finalized, expectedRunId) {
  const status = finalized ? 'OWNER_467_EXTERNAL_DISPATCH_FINALIZED' : 'OWNER_467_EXTERNAL_DISPATCH_ACK_RECORDED';
  check(exact(receipt, ['status','runId','requestDigest','phase','epoch','dispatchFinalized','productionAuthorized']) &&
    receipt.status === status && receipt.runId === expectedRunId && receipt.requestDigest === reserve.requestDigest &&
    receipt.phase === reserve.phase && receipt.epoch === reserve.epoch && receipt.dispatchFinalized === finalized &&
    receipt.productionAuthorized === false, 'STAGING_RECEIPT');
  return receipt;
}

async function waitCourier(selection, reserve, read, archive, now, wait) {
  const title = `Owner 467 recovery courier / ${reserve.reserveRunId}`;
  const query = new URLSearchParams({branch:'main',event:'workflow_dispatch',head_sha:selection.head,per_page:'100',
    created:'>=' + new Date(reserve.expiresAtMs - 250000).toISOString()});
  const recoverJob = await activeRecovery(read, reserve.reserveRunId, selection.head, ackStep);
  const started = Date.parse(recoverJob.steps.find(step => step.name === reserveStep)?.completed_at);
  check(Number.isFinite(started) && started <= now(), 'RESERVE_TIME');
  for (let count = 0; count < 80 && now() < reserve.expiresAtMs; count++) {
    const listing = inventory(await read(`/actions/workflows/${workflowId}/runs?${query}`),'workflow_runs',100);
    const matches = listing.filter(run => run.display_title === title);
    check(matches.length <= 1, 'COURIER_DUPLICATE');
    if (matches.length === 1) {
      const run = await read(paths(matches[0].id));
      check(matchesRun(run,run.id,selection.head,{workflowId,path:workflow,title}) &&
        Date.parse(run.created_at) >= started - 1000 && Date.parse(run.created_at) <= reserve.expiresAtMs, 'COURIER_RUN');
      if (run.status === 'completed') {
        check(run.conclusion === 'success', 'COURIER_FAILED');
        const jobs = await runJobs(read,run);
        const courier = jobs.find(job => job.name === 'courier-owner-467');
        check(isMac(courier) && courier.status === 'completed' && courier.conclusion === 'success' &&
          [macStep,relayStep,'Upload the original Owner 467 response','Remove the local Owner 467 response'].every(step => succeeded(courier,step)) &&
          jobs.every(job => job === courier || skipped(job)), 'COURIER_LANE');
        const [artifact] = inventory(await read(`${paths(run.id)}/artifacts?per_page=100`),'artifacts',1);
        requireArtifact(artifact,run,relayName(reserve.reserveRunId),Math.min(Date.parse(run.updated_at),reserve.expiresAtMs),now());
        const proof = await archive(artifact,relayFile);
        check(exact(proof,['reserveRunId','ack']) && proof.reserveRunId === reserve.reserveRunId,'COURIER_RECEIPT');
        const ack = parseOwner472OriginalAck(proof.ack);
        check(ack.runId !== run.id && ack.runId !== reserve.reserveRunId && !priorRunIds.has(ack.runId) &&
          verifyOwner467CustodyProof(ack,reserve),'COURIER_BINDING');
        await receiver(read,ack.runId,selection.head,started - 1000,reserve.expiresAtMs);
        return ack;
      }
    }
    await wait(Math.min(3500,Math.max(1,reserve.expiresAtMs - now())));
  }
  check(false,'COURIER_EXPIRED');
}

export async function runOwner467NativeCustody({mode,env=process.env,event,root=process.cwd(),fetcher=fetch,now=Date.now,wait=delay}) {
  check(['preflight','reserve','courier','ack','finalize'].includes(mode),'MODE');
  const selection = context(mode,env,event);
  const lock = readReviewedOwner467CustodyLock(root);
  const reviewedPins = reviewedOwner467CustodyPins(lock,root);
  check(reviewedPins?.workflowSha === selection.head,'REVIEWED_LOCK');
  const read = path => readOwner467AuthenticatedJson(api + path,env.GITHUB_TOKEN,fetcher);
  const archive = async (artifact,member) => decodeOwner467Archive(await downloadOwner467VerifiedArchive(artifact,env.GITHUB_TOKEN,fetcher),member);
  const file = name => join(env.RUNNER_TEMP,name);
  const save = (name,value) => writeFileSync(file(name),JSON.stringify(value) + '\n',{flag:'wx',mode:0o600});
  const branch = await read('/branches/main');
  check(branch.name === 'main' && branch.protected === true && branch.commit?.sha === selection.head,'MAIN_CHANGED');
  if (mode === 'courier') {
    const source = await activeRecovery(read,selection.source,selection.head,ackStep);
    const since = Date.parse(source.steps.find(step => step.name === reserveStep)?.completed_at);
    const run = await read(paths(selection.runId));
    check(matchesRun(run,selection.runId,selection.head,{workflowId,path:workflow,title:`Owner 467 recovery courier / ${selection.source}`}) &&
      run.status === 'in_progress' && run.conclusion === null,'COURIER_RUN');
    const jobs = await runJobs(read,run);
    const active = jobs.find(job => job.name === 'courier-owner-467');
    check(isMac(active) && active?.status === 'in_progress' && active.conclusion === null && succeeded(active,macStep) &&
      inProgress(active,relayStep) && jobs.every(job => job === active || skipped(job)),'COURIER_LANE');
    const {runId,httpStatus,responseBase64,responseSha256,custodyProof} = selection.ack;
    await receiver(read,runId,selection.head,since - 1000,now() + 1000);
    save(relayFile,{reserveRunId:selection.source,ack:{httpStatus,responseBase64,responseSha256,custodyProof}});
    return 'OWNER_467_ORIGINAL_ACK_RETAINED';
  }
  const budget = reviewedOwner467CustodyBudget(selection.budget,lock,now());
  if (mode === 'preflight' || mode === 'reserve') {
    const [stage,restored] = await Promise.all([
      verifiedStage(selection,lock,reviewedPins,read,archive,now),
      verifyOwner467RecoverySource({action:'reserve',head:selection.head,sourceRunId:selection.source,
        artifactId:selection.restorationArtifactId,token:env.GITHUB_TOKEN,fetcher,now})
    ]);
    check(restored.archiveBytes.length === 848 && digest(restored.archiveBytes) === sourceArchiveDigest,'RESTORATION_ARCHIVE');
    if (mode === 'preflight') {
      await verifyServedStage(lock,stage.deployment,fetcher);
      check(budget.expiresAt - now() >= 315000,'BUDGET_WINDOW_TOO_SHORT');
      appendFileSync(env.GITHUB_OUTPUT,`reviewed-sha=${selection.head}\nstaging-digest=${stage.artifactDigest}\n`);
      return 'OWNER_467_MAC_PREFLIGHT_VERIFIED';
    }
    check(env.MAC_STAGING_DIGEST === stage.artifactDigest && env.MAC_REVIEWED_SHA === selection.head,'PREFLIGHT_MISMATCH');
    await Promise.all([liveStage(stage.deployment,env.SUPABASE_ACCESS_TOKEN,fetcher),activeRecovery(read,selection.runId,selection.head,reserveStep)]);
    const token = await purposeToken('freight-owner-467-custody-reserve',env,fetcher);
    // Cover the existing 75-second reserve request and the full four-minute send window.
    check(budget.expiresAt - now() >= 315000,'BUDGET_WINDOW_TOO_SHORT');
    const reservation = verifyReservation(await postStage('reserve',token,restored.archiveBytes,
      archiveRequest(selection.source,selection.restorationArtifactId),fetcher),selection);
    check(reservation.expiresAtMs > now() && reservation.expiresAtMs - now() <= 240000,'RESERVATION_TIME');
    save(reserveFile,reservation);
    return 'OWNER_467_RESERVATION_READY_READ_PRIVATELY';
  }
  const reserve = verifyReservation(parse(readFileSync(file(reserveFile),'utf8'),4096,'RESERVATION'),selection);
  if (mode === 'ack') {
    const ack = await waitCourier(selection,reserve,read,archive,now,wait);
    const binding = digest(JSON.stringify([reserve.nonce,reserve.requestDigest,ack.responseSha256]));
    const token = await purposeToken(`freight-owner-467-custody-ack:${binding}`,env,fetcher);
    check(now() < Math.min(reserve.expiresAtMs,budget.expiresAt),'ACK_EXPIRED');
    const receipt = verifyServerReceipt(await postStage('ack',token,JSON.stringify({reserveRunId:reserve.reserveRunId,nonce:reserve.nonce,
      requestDigest:reserve.requestDigest,responseBase64:ack.responseBase64,custodyProof:ack.custodyProof}),
    {'Content-Type':'application/json'},fetcher),reserve,false,ack.runId);
    save(ackFile,receipt);
    return receipt.status;
  }
  const previous = parse(readFileSync(file(ackFile),'utf8'),4096,'ACK');
  check(positive(previous.runId) && previous.runId !== reserve.reserveRunId,'ACK');
  verifyServerReceipt(previous,reserve,false,previous.runId);
  await activeRecovery(read,selection.runId,selection.head,finalizeStep);
  const end = Math.min(reserve.expiresAtMs + 660000,budget.expiresAt);
  let native;
  for (let count = 0; count < 155 && now() < end - 8000; count++) {
    const run = await receiver(read,previous.runId,selection.head,reserve.expiresAtMs - 241000,reserve.expiresAtMs);
    if (run.status === 'completed') { native = run; break; }
    await wait(Math.min(4500,Math.max(1,end - 8000 - now())));
  }
  check(native?.conclusion === 'success' && now() < end - 8000,'RECEIVER_UNCONFIRMED');
  const proof = await verifyOwner467RecoverySource({action:'finalize',head:selection.head,sourceRunId:previous.runId,
    token:env.GITHUB_TOKEN,fetcher,now});
  check(proof.proof.dispatchRequestDigest === reserve.requestDigest,'RECEIVER_REQUEST');
  const binding = digest(JSON.stringify([previous.runId,proof.artifact.id,digest(proof.archiveBytes)]));
  const token = await purposeToken(`freight-owner-467-custody-finalize:${binding}`,env,fetcher);
  check(now() < end,'FINALIZE_EXPIRED');
  const receipt = verifyServerReceipt(await postStage('finalize',token,proof.archiveBytes,
    archiveRequest(previous.runId,proof.artifact.id),fetcher),reserve,true,previous.runId);
  save(finalizedFile,receipt);
  return receipt.status;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    console.log(await runOwner467NativeCustody({mode:process.argv[2],event:JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH,'utf8'))}));
  } catch (error) {
    console.error(/^OWNER_467_[A-Z0-9_]+$/.test(error?.message ?? '') ? error.message : 'OWNER_467_CUSTODY_FAILED');
    process.exitCode = 1;
  }
}
