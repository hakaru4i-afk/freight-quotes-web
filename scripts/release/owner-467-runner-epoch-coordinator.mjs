import { matchingRepository, owner, positive } from './owner-467-runner-github.mjs';

const repo = 'hakaru4i-afk/freight-quotes-web';
const project = 'ibclzdkxiozbzmniiygv';
const schema = 'freight_qa_rc20261110';
const runtime = 'freight-api-qa-rc20261110';
const adapterSlug = 'freight-owner-467-runner-dispatch-qa';
const scope = Object.freeze({ project, schema, runtime, adapterSlug, issueId: 6864729242 });
const file = 'owner-467-runner-epoch-initialize.yml';
const path = '.github/workflows/' + file;
const jobName = 'initialize-owner-467-runner-epoch';
const sourceStep = 'Verify the reviewed epoch sources';
const writeStep = 'Initialize only the isolated Owner runner epoch';
const mainRef = 'refs/heads/main';
const management = 'https://api.supabase.com/v1/projects/' + project + '/database/query';
const decimal = /^[1-9][0-9]{0,15}$/;
const sha = /^(?!0{40}$)[a-f0-9]{40}$/;
const sha256 = /^[a-f0-9]{64}$/;
const oids = ['databaseOid', 'schemaOid', 'settingsOid', 'runnerOid'];
const reviewFields = [...Object.keys(scope), 'frontendSha', 'backendSha', 'workflowSha', 'runtimeBundleSha256', 'adapterBundleSha256'];
const planFields = ['status', ...Object.keys(scope), 'workflowRunId', 'workflowSha', 'expectedCatalogue', 'request',
  'confirmation', 'productionAuthorized'];
const inputFields = ['installation_run_id', 'installation_artifact_id', 'confirmation'];
const fields = (value, names) => value && typeof value === 'object' && !Array.isArray(value) &&
  Object.keys(value).length === names.length && names.every(key => Object.hasOwn(value, key));
const matches = (value, expected) => Object.entries(expected).every(([key, match]) => value?.[key] === match);
const check = (condition, code) => { if (!condition) throw Error('OWNER_467_RUNNER_EPOCH_' + code); };
const oid = value => typeof value === 'string' && /^[1-9][0-9]{0,9}$/.test(value) && Number(value) <= 4294967295;

function number(value) {
  check(typeof value === 'string' && decimal.test(value) && positive(Number(value)), 'INPUT');
  return Number(value);
}

function protectedContext(env, event, head, install) {
  const inputs = event?.inputs;
  check(matches(env, {
    GITHUB_ACTIONS: 'true', GITHUB_REPOSITORY: repo, GITHUB_REPOSITORY_ID: '1437417858', GITHUB_REF: mainRef,
    GITHUB_REF_PROTECTED: 'true', GITHUB_SHA: head, GITHUB_WORKFLOW_REF: repo + '/' + path + '@' + mainRef,
    GITHUB_WORKFLOW_SHA: head, GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_RUN_ATTEMPT: '1', GITHUB_JOB: jobName,
    GITHUB_ACTOR: 'hakaru4i-afk', GITHUB_ACTOR_ID: '349383214', GITHUB_TRIGGERING_ACTOR: 'hakaru4i-afk', RUNNER_ENVIRONMENT: 'github-hosted'
  }) && ['main', mainRef].includes(event?.ref) && fields(inputs, inputFields) &&
    inputs.confirmation === 'INITIALIZE OWNER 467 RUNNER EPOCH', 'PROTECTED_CONTEXT');
  const runId = number(env.GITHUB_RUN_ID);
  const installRunId = number(inputs.installation_run_id);
  const artifactId = number(inputs.installation_artifact_id);
  check(runId !== installRunId && installRunId === install.runId && artifactId === install.artifactId, 'INSTALL_SELECTION');
  return { runId, evidence: Object.freeze({ runId: installRunId, artifactId }) };
}

async function activeAuthority(readGithub, runId, workflowId, head) {
  const runPath = 'actions/runs/' + runId;
  const [registered, run, inventory, main] = await Promise.all([
    readGithub('actions/workflows/' + file), readGithub(runPath),
    readGithub(runPath + '/attempts/1/jobs?per_page=100'), readGithub('branches/main')
  ]);
  check(main?.name === 'main' && main.protected === true && main.commit?.sha === head &&
    registered?.id === workflowId && registered.path === path && registered.state === 'active' &&
    run?.id === runId && run.workflow_id === workflowId && run.path === path && run.head_sha === head && run.head_branch === 'main' &&
    run.event === 'workflow_dispatch' && run.run_attempt === 1 && run.display_title === 'Owner 467 QA runner epoch / ' + runId &&
    run.status === 'in_progress' && run.conclusion === null &&
    [run.actor, run.triggering_actor].every(principal => owner(principal) && principal.type === 'User') &&
    [run.repository, run.head_repository].every(matchingRepository), 'ACTIVE_AUTHORITY');
  const jobs = inventory?.jobs;
  const job = jobs?.[0];
  const steps = Array.isArray(job?.steps) ? job.steps : [];
  const source = steps.filter(step => step?.name === sourceStep);
  const write = steps.filter(step => step?.name === writeStep);
  check(Array.isArray(jobs) && jobs.length === 1 && inventory.total_count === 1 && positive(job?.id) &&
    job.name === jobName && job.run_id === runId && job.run_attempt === 1 && job.head_sha === head &&
    job.status === 'in_progress' && job.conclusion === null && source.length === 1 && write.length === 1 &&
    source[0].status === 'completed' && source[0].conclusion === 'success' &&
    write[0].status === 'in_progress' && write[0].conclusion === null, 'ACTIVE_JOB');
  return job.id;
}

function verifyProof(proof, review, installRunId) {
  const catalogue = proof?.catalogue;
  check(matches(proof, review) && matches(proof, { status: 'OWNER_467_RUNNER_ADAPTER_READY', workflowRunId: installRunId,
    workflowAttempt: 1, protectedOwnerVerified: true, runtimeReadbackVerified: true, adapterReadbackVerified: true,
    syntheticProbe: false, productionAuthorized: false }) &&
    matches(catalogue, { phase: '1', epoch: null, dispatchEntries: 0, externalIntents: 0 }) &&
    positive(catalogue.observedAtMs) && oids.every(key => oid(catalogue[key])), 'READINESS');
  return Object.freeze({ ...proof, catalogue: Object.freeze({ ...catalogue }) });
}

function contract(plan, proof) {
  const write = plan?.request;
  const read = plan?.confirmation;
  check(fields(plan, planFields) && matches(plan, scope) && plan.status === 'OWNER_467_RUNNER_EPOCH_REQUEST_READY' &&
    plan.workflowRunId === proof.workflowRunId && plan.workflowSha === proof.workflowSha && plan.productionAuthorized === false &&
    fields(plan.expectedCatalogue, oids) && oids.every(key => plan.expectedCatalogue[key] === proof.catalogue[key]) &&
    fields(write, ['method', 'url', 'body']) && write.method === 'POST' && write.url === management &&
    fields(write.body, ['query', 'read_only']) && write.body.read_only === false && typeof write.body.query === 'string' &&
    write.body.query.startsWith('BEGIN;') && write.body.query.endsWith('COMMIT;') && write.body.query.length <= 16384 &&
    fields(read, ['method', 'url', 'body']) && read.method === 'POST' && read.url === management + '/read-only' &&
    fields(read.body, ['query']) && typeof read.body.query === 'string' &&
    read.body.query.startsWith('SELECT') && read.body.query.length <= 4096,
  'PLAN');
  // Take copies before the final asynchronous authority read. Only the trusted
  // checked-out BE planner can provide either body.
  return Object.freeze({ writeBody: JSON.stringify(write.body), readBody: JSON.stringify(read.body) });
}

async function queryResponse(fetcher, url, token, body, failure) {
  try {
    const response = await fetcher(url, { method: 'POST', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(45000),
      headers: { Authorization: 'Bearer ' + token, Accept: 'application/json', 'Content-Type': 'application/json' }, body });
    if (![200, 201].includes(response?.status) || !response.body ||
        !/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type') ?? '')) {
      await response?.body?.cancel();
      throw Error(failure);
    }
    const reader = response.body.getReader();
    const chunks = [];
    let length = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        length += value.byteLength;
        if (length > 4096) throw Error(failure);
        chunks.push(Buffer.from(value));
      }
    } finally {
      void reader.cancel().catch(() => {});
      reader.releaseLock();
    }
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks, length)));
  } catch {
    // An error may follow a committed request. Keep the error opaque and do
    // not use a provider response body, headers, or credentials as diagnostics.
    throw Error('OWNER_467_RUNNER_EPOCH_' + failure);
  }
}

// The future workflow imports the two BE factories from its reviewed immutable
// operations checkout and supplies the existing constrained read-only collectors.
// Neither inputs nor a provider callback choose the write target or SQL.
export function createOwner467RunnerEpochCoordinator({ reviewedAdapter, reviewedInstall, reviewedRuntime, epochWorkflowId,
  createReadinessVerifier, createManagementPlan, readGithub, readInstallArchive, readStageDeployment, readStageCatalogue,
  fetcher, now = Date.now } = {}) {
  check(fields(reviewedAdapter, reviewFields) && matches(reviewedAdapter, scope) &&
    ['frontendSha', 'backendSha', 'workflowSha'].every(key => typeof reviewedAdapter[key] === 'string' && sha.test(reviewedAdapter[key])) &&
    ['runtimeBundleSha256', 'adapterBundleSha256'].every(key => typeof reviewedAdapter[key] === 'string' && sha256.test(reviewedAdapter[key])) &&
    positive(epochWorkflowId) && positive(reviewedInstall?.workflowId) && epochWorkflowId !== reviewedInstall.workflowId &&
    [reviewedInstall.runId, reviewedInstall.artifactId].every(positive) &&
    typeof reviewedInstall.artifactDigest === 'string' && /^sha256:[a-f0-9]{64}$/.test(reviewedInstall.artifactDigest) &&
    [createReadinessVerifier, createManagementPlan, readGithub, readInstallArchive, readStageDeployment, readStageCatalogue,
      fetcher, now].every(callback => typeof callback === 'function'), 'CONFIGURATION');
  const review = Object.freeze({ ...reviewedAdapter });
  const install = Object.freeze({ ...reviewedInstall });
  const github = async route => {
    try { return await readGithub(route); }
    catch { throw Error('OWNER_467_RUNNER_EPOCH_GITHUB_READ'); }
  };
  const verifyReadiness = createReadinessVerifier({ reviewedAdapter: review, reviewedInstall: install, reviewedRuntime,
    readGithub: github, readInstallArchive, readStageDeployment, readStageCatalogue, now });
  check(typeof verifyReadiness === 'function', 'CONFIGURATION');
  let attempted = false;

  return async function initialize({ env, event, managementToken, readOnlyToken } = {}) {
    check(!attempted, 'WRITE_ALREADY_ATTEMPTED');
    const { runId, evidence } = protectedContext(env, event, review.workflowSha, install);
    const tokenFormat = /^[A-Za-z0-9._-]{16,8192}$/;
    check([managementToken, readOnlyToken].every(value => typeof value === 'string' && tokenFormat.test(value)), 'PROVIDER_IDENTITY');
    const jobId = await activeAuthority(github, runId, epochWorkflowId, review.workflowSha);

    let proof;
    try { proof = verifyProof(await verifyReadiness(evidence, review), review, install.runId); }
    catch (error) {
      if (/^OWNER_467_RUNNER_EPOCH_READINESS_[A-Z_]+$/.test(error?.message ?? '')) throw error;
      throw Error('OWNER_467_RUNNER_EPOCH_READINESS_UNCONFIRMED');
    }

    let consumed = false;
    const planEpoch = createManagementPlan({ reviewedAdapter: review, verifyReadiness: (provided, expectedReview) => {
      check(!consumed && provided === evidence && fields(expectedReview, reviewFields) && matches(expectedReview, review), 'PLAN_READINESS');
      consumed = true;
      return proof;
    } });
    check(typeof planEpoch === 'function', 'PLAN');
    const request = contract(await planEpoch(evidence), proof);
    check(consumed, 'PLAN_READINESS');
    check(await activeAuthority(github, runId, epochWorkflowId, review.workflowSha) === jobId, 'AUTHORITY_CHANGED');
    const atSend = now();
    check(positive(atSend) && proof.catalogue.observedAtMs <= atSend + 5000 && atSend - proof.catalogue.observedAtMs <= 60000,
      'READINESS_EXPIRED');
    check(!attempted, 'WRITE_ALREADY_ATTEMPTED');
    attempted = true;
    const ack = await queryResponse(fetcher, management, managementToken, request.writeBody, 'WRITE_OUTCOME_UNKNOWN');
    check(Array.isArray(ack) && ack.length === 0, 'WRITE_OUTCOME_UNKNOWN');

    const confirmed = await queryResponse(fetcher, management + '/read-only', readOnlyToken, request.readBody, 'CONFIRMATION_FAILED');
    const expected = Object.fromEntries(oids.map(key => [key, proof.catalogue[key]]));
    const [row] = Array.isArray(confirmed) ? confirmed : [];
    check(confirmed?.length === 1 && fields(row, ['phase', 'epoch', ...oids]) &&
      matches(row, { phase: '1', epoch: '1', ...expected }), 'CONFIRMATION_FAILED');
    return Object.freeze({ status: 'OWNER_467_RUNNER_QA_EPOCH_CONFIRMED', ...scope, workflowRunId: runId,
      workflowSha: review.workflowSha, installRunId: install.runId, installArtifactId: install.artifactId,
      installArtifactDigest: install.artifactDigest, phase: '1', epoch: '1', ...expected, productionAuthorized: false });
  };
}
