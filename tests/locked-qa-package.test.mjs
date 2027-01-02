import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {ordinaryControlFixture} from './helpers/ordinary-control-fixture.mjs';
import {isolateQaTransactions, qaInputSha256, verifyQaPackageProof} from '../scripts/release/locked-qa-package.mjs';
import {stagingArtifact, verifyExpectedDeployment, verifyStagingProof, verifyStagingRun} from '../scripts/release/locked-qa-provenance.mjs';
import {preflightQaSchema, attestQaApi, verifyDownloadedHashes} from '../scripts/release/locked-qa-runtime.mjs';
import {digest, qaFunction, qaProject, qaRun, web} from '../scripts/release/locked-release.mjs';

const lock = {frontendSha: 'a'.repeat(40), backendSha: 'b'.repeat(40)};
const input = 'c'.repeat(64);
const entry = 'const isolated = true;';
const config = '{"nodeModulesDir":"none"}';
const proof = {sourceCommit: lock.backendSha, qaInputSha256: input, entrySha256: digest(entry), configSha256: digest(config)};
const deployment = {project: qaProject, function: qaFunction, id: '498a5488-0363-4920-87ad-91f348ba6481', version: 48, bundle: 'd'.repeat(64)};

test('candidate dispatch needs a separate protected pin and cannot authorize production', t => {
  const directory = mkdtempSync(join(tmpdir(), 'isolated-candidate-'));
  t.after(() => rmSync(directory, {recursive: true, force: true}));
  const original = {frontendSha: 'e'.repeat(40), backendSha: 'f'.repeat(40)};
  writeFileSync(join(directory, 'release-lock.json'), JSON.stringify(original));
  mkdirSync(join(directory, 'release'));
  const configPath = join(directory, 'release', 'isolated-candidate-lock.json');
  const moduleUrl = new URL('../scripts/release/locked-qa-owner-staging-lock.mjs', import.meta.url);
  const evidenceUrl = new URL('../scripts/release/locked-evidence-run.mjs', import.meta.url);
  const releaseUrl = new URL('../scripts/release/locked-release.mjs', import.meta.url);
  const run = overrides => execFileSync(process.execPath, ['--input-type=module', '-e', `
    import {readQaStagingLock} from '${moduleUrl}';
    import {runReceipt} from '${evidenceUrl}';
    import {verifyRunReceipt} from '${releaseUrl}';
    const lock = readQaStagingLock();
    const receipt = runReceipt(lock, 'e2e');
    if (receipt.scope) {
      try { verifyRunReceipt(lock, 'e2e', receipt, {}); } catch(error) { receipt.rejected = error.message; }
    }
    console.log(JSON.stringify(receipt));
  `], {cwd: directory, stdio: 'pipe', encoding: 'utf8', env: {...process.env,
    GITHUB_ACTIONS: 'true', GITHUB_REPOSITORY: web, GITHUB_REF: 'refs/heads/main',
    GITHUB_REF_PROTECTED: 'true', GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_ACTOR: 'hakaru4i-afk',
    GITHUB_TRIGGERING_ACTOR: 'hakaru4i-afk', GITHUB_ACTOR_ID: '349383214', GITHUB_SHA: 'c'.repeat(40),
    GITHUB_WORKFLOW_REF: web + '/.github/workflows/isolated-qa-oidc-browser.yml@refs/heads/main',
    GITHUB_RUN_ID: '123', GITHUB_RUN_ATTEMPT: '1', FREIGHT_ISOLATED_CANDIDATE_LOCK: 'true', FREIGHT_OWNER_TASK_STAGING_LOCK: 'false', ...overrides}});
  assert.throws(() => run(), /isolated-candidate-lock\.json/);
  writeFileSync(configPath, JSON.stringify({...lock, taskIdentity: 'GH-FE-1', dispatchDigest: input}));
  const receipt = JSON.parse(run());
  assert.equal(receipt.frontendSha, lock.frontendSha);
  assert.equal(receipt.backendSha, lock.backendSha);
  assert.equal(receipt.taskIdentity, 'GH-FE-1');
  assert.equal(receipt.dispatchDigest, input);
  assert.equal(receipt.productionAuthorized, false);
  assert.equal(receipt.rejected, 'ISOLATED_CANDIDATE_CANNOT_AUTHORIZE_RELEASE');
  assert.throws(() => run({GITHUB_REF_PROTECTED: 'false'}), /ISOLATED_CANDIDATE_LOCK_REQUIRES_PROTECTED_WORKFLOW/);
  assert.throws(() => run({FREIGHT_OWNER_TASK_STAGING_LOCK: 'true'}), /ISOLATED_CANDIDATE_LOCK_REQUIRES_PROTECTED_WORKFLOW/);
  const ordinary = JSON.parse(run({FREIGHT_ISOLATED_CANDIDATE_LOCK: 'false'}));
  assert.equal(ordinary.frontendSha, original.frontendSha);
  assert.equal(ordinary.scope, undefined);
});

test('fingerprint binds immutable private source, build recipe and isolation, independently of frontend changes', t => {
  const work = mkdtempSync(join(tmpdir(), 'qa-input-test-'));
  t.after(() => rmSync(work, {recursive: true, force: true}));
  const git = (...args) => execFileSync('git', ['-C', work, ...args], {encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']}).trim();
  git('init', '-q');
  const source = join(work, 'src', 'transport-application');
  mkdirSync(source, {recursive: true});
  writeFileSync(join(source, 'index.ts'), entry);
  writeFileSync(join(source, 'deno.json'), config);
  git('add', '.');
  git('-c', 'user.name=QA', '-c', 'user.email=qa@example.test', 'commit', '-qm', 'Fixture');
  const first = git('rev-parse', 'HEAD');
  git('update-ref', 'refs/remotes/origin/main', first);
  const firstInput = qaInputSha256(work, {...lock, backendSha: first});
  assert.match(firstInput, /^[a-f0-9]{64}$/);
  assert.equal(firstInput, qaInputSha256(work, {frontendSha: 'e'.repeat(40), backendSha: first}));
  writeFileSync(join(source, 'deno.json'), '{}');
  assert.throws(() => qaInputSha256(work, {...lock, backendSha: first}), /EVIDENCE_SOURCE_FILES_MODIFIED/);
  git('add', '.');
  git('-c', 'user.name=QA', '-c', 'user.email=qa@example.test', 'commit', '-qm', 'Update configuration');
  const second = git('rev-parse', 'HEAD');
  git('update-ref', 'refs/remotes/origin/main', second);
  assert.notEqual(qaInputSha256(work, {...lock, backendSha: second}), firstInput);
  assert.throws(() => qaInputSha256(work, {...lock, backendSha: first}), /EVIDENCE_CHECKOUT_MISMATCH/);
});

test('receipt binds the current successful protected staging attempt', () => {
  const now = Date.parse('2026-11-25T15:00:00Z');
  const past = (seconds) => new Date(now - seconds * 1000).toISOString();
  const run = {
    id: 123, run_attempt: 2, repository: {full_name: web}, head_repository: {full_name: web},
    path: '.github/workflows/locked-qa-staging.yml', head_branch: 'main', head_sha: 'e'.repeat(40),
    event: 'workflow_dispatch', actor: {login: 'hakaru4i-afk'}, triggering_actor: {login: 'hakaru4i-afk'},
    status: 'completed', conclusion: 'success', run_started_at: past(120), updated_at: past(2)
  };
  const jobs = {total_count: 3, jobs: ['prepare', 'deploy', 'verify'].map(name => ({
    name, run_id: run.id, run_attempt: run.run_attempt, status: 'completed', conclusion: 'success'
  }))};
  const artifact = {id: 777, name: stagingArtifact(2), expired: false, created_at: past(5), expires_at: past(-60)};
  const receipt = {...lock, kind: 'qa-staging', runId: '123', attempt: '2', workflowSha: run.head_sha,
    generatedAt: past(8), package: proof, deployment};
  verifyStagingRun(run, jobs, artifact, now);
  assert.equal(verifyStagingProof(receipt, run), receipt);
  assert.throws(() => verifyStagingRun({...run, head_repository: {full_name: 'fork/freight-quotes-web'}}, jobs, artifact, now),
    /UNTRUSTED_QA_STAGING_RUN/);
  assert.throws(() => verifyStagingRun(run, {...jobs, jobs: jobs.jobs.map(job => ({...job, run_attempt: 1}))}, artifact, now),
    /UNTRUSTED_QA_STAGING_RUN/);
  assert.throws(() => verifyStagingRun(run, jobs, {...artifact, expired: true}, now), /UNTRUSTED_QA_STAGING_ARTIFACT/);
  assert.throws(() => verifyStagingProof({...receipt, attempt: '1'}, run), /QA_STAGING_RECEIPT_IDENTITY_MISMATCH/);
  assert.throws(() => verifyStagingProof({...receipt, deployment: {...deployment, project: 'production'}}, run),
    /QA_STAGING_RECEIPT_DEPLOYMENT_MISSING/);
  assert.throws(() => verifyQaPackageProof({...proof, qaInputSha256: 'f'.repeat(64)}, lock, input), /LOCKED_QA_PACKAGE_MISMATCH/);
});

test('independent provider readback rejects cache drift, missing files and mode changes', async () => {
  const metadata = {id: deployment.id, version: deployment.version, ezbr_sha256: deployment.bundle};
  const form = new FormData();
  form.append('source', new Blob([entry]), 'index.ts');
  form.append('source', new Blob([config]), 'deno.json');
  verifyExpectedDeployment(deployment, metadata);
  await verifyDownloadedHashes(form, proof, metadata);
  assert.throws(() => verifyExpectedDeployment(deployment, {...metadata, version: metadata.version + 1}),
    /SERVED_QA_API_DEPLOYMENT_DRIFT/);
  form.delete('source');
  form.append('source', new Blob([entry]), 'index.ts');
  await assert.rejects(verifyDownloadedHashes(form, proof, metadata), /SERVED_QA_API_SOURCE_MISMATCH/);
  form.append('source', new Blob(['{}']), 'deno.json');
  await assert.rejects(verifyDownloadedHashes(form, proof, metadata), /SERVED_QA_API_SOURCE_MISMATCH/);
  form.append('source', new Blob([entry]), 'index.ts');
  await assert.rejects(verifyDownloadedHashes(form, proof, metadata), /UNEXPECTED_QA_API_DOWNLOAD_PART/);
});

test('staging can reuse verified package bytes after redeploy while E2E requires the exact deployment', async () => {
  const renewed = {...deployment, version: deployment.version + 1, bundle: 'f'.repeat(64)};
  const metadata = {slug: qaFunction, status: 'ACTIVE', verify_jwt: false, id: renewed.id, version: renewed.version,
    ezbr_sha256: renewed.bundle};
  const read = async url => {
    if (url.endsWith('/health')) return Response.json({ok: true, projectRef: qaProject, environment: 'staging', qaRun,
      backendSha: lock.backendSha, deploymentId: [qaProject, renewed.id, renewed.version].join('_')});
    if (url.endsWith('/body')) {
      const form = new FormData();
      form.append('source', new Blob([entry]), 'index.ts');
      form.append('source', new Blob([config]), 'deno.json');
      return new Response(form);
    }
    return Response.json(metadata);
  };
  assert.deepEqual(await attestQaApi(lock, proof, 'synthetic', undefined, read), renewed);
  await assert.rejects(attestQaApi(lock, proof, 'synthetic', deployment, read), /SERVED_QA_API_DEPLOYMENT_DRIFT/);
});

test('browser and backend evidence reuse staged package bytes without compiling or deploying them', () => {
  const read = name => readFileSync(new URL('../.github/workflows/' + name, import.meta.url), 'utf8');
  const e2e = read('isolated-qa-oidc-browser.yml');
  assert.match(e2e, /select-and-attest candidate-web candidate-backend/);
  assert.match(e2e, /attest candidate-web candidate-backend/);
  assert.doesNotMatch(e2e, /esbuild|locked-qa-runtime\.mjs build|prepare-api/);
  assert.doesNotMatch(read('locked-backend-regression.yml'), /locked-qa-runtime\.mjs build|prepare-api/);
  const staging = read('locked-qa-staging.yml');
  assert.match(staging, /QA_GH_UNAVAILABLE/);
  assert.match(staging, /locked-staging-attestation-attempt-/);
  assert.match(staging, /path: locked-staging-attestation\.json/);
  assert.match(e2e, /name: isolated-qa-redacted-evidence-attempt-\$\{\{ github\.run_attempt \}\}/);
  assert.doesNotMatch(staging, /path:.*\/api/);
});

// Import-only tests cannot reproduce Node's unsettled top-level await in the real CLI.
test('backend receipt CLI terminates successfully and binds a fresh report without rebuilding', t => {
  const work = mkdtempSync(join(tmpdir(), 'qa-receipt-cli-'));
  t.after(() => rmSync(work, {recursive: true, force: true}));
  const candidate = join(work, 'candidate');
  mkdirSync(join(candidate, 'src', 'transport-application'), {recursive: true});
  const git = (...args) => execFileSync('git', ['-C', candidate, ...args], {encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']}).trim();
  git('init', '-q');
  writeFileSync(join(candidate, 'src', 'transport-application', 'index.ts'), entry);
  writeFileSync(join(candidate, 'src', 'transport-application', 'deno.json'), config);
  git('add', '.');
  git('-c', 'user.name=QA', '-c', 'user.email=qa@example.test', 'commit', '-qm', 'Fixture');
  const backendSha = git('rev-parse', 'HEAD');
  git('update-ref', 'refs/remotes/origin/main', backendSha);
  const pair = {...lock, backendSha};
  const controlSha=ordinaryControlFixture(work,pair);
  const report = join(work, 'report.json'), output = join(work, 'receipt.json');
  writeFileSync(report, '{"status":"PASS"}');
  // The receipt fixture creates only a canonical lock: never inherit the real staging mode.
  const env = {...process.env, FREIGHT_ISOLATED_CANDIDATE_LOCK:'false', FREIGHT_OWNER_TASK_STAGING_LOCK:'false', GITHUB_ACTIONS:'true', GITHUB_REPOSITORY:web, GITHUB_REF:'refs/heads/main', GITHUB_EVENT_NAME:'workflow_dispatch', GITHUB_ACTOR:'hakaru4i-afk', GITHUB_TRIGGERING_ACTOR:'hakaru4i-afk', GITHUB_RUN_ID:'123', GITHUB_RUN_ATTEMPT:'1', GITHUB_SHA:controlSha, TESTED_BACKUP_CONTROL_SHA:backendSha};
  execFileSync(process.execPath, [new URL('../scripts/release/locked-evidence-run.mjs', import.meta.url).pathname, 'backend', candidate, report, output], {cwd:work, env, timeout:15000, stdio:'pipe'});
  const receipt = JSON.parse(readFileSync(output,'utf8'));
  assert.equal(receipt.frontendSha, pair.frontendSha);
  assert.equal(receipt.backendSha, pair.backendSha);
  assert.equal(receipt.scope, undefined);
  assert.equal(receipt.productionAuthorized, undefined);
  assert.equal(receipt.qaInputSha256, qaInputSha256(candidate,pair));
  assert.equal(receipt.reportSha256, digest(readFileSync(report)));
  assert.equal(receipt.sourceSha, backendSha);
  assert.equal(receipt.backupControlSha, backendSha);
  assert.equal(receipt.workflowSha,controlSha);
  assert.equal(receipt.runId,'123');
  assert.equal(receipt.attempt,'1');
  assert.throws(() => execFileSync(process.execPath, [new URL('../scripts/release/locked-evidence-run.mjs', import.meta.url).pathname, 'backend', candidate, report, output], {cwd:work, env:{...env,GITHUB_ACTOR:'not-owner'}, timeout:15000, stdio:'pipe'}), /PROTECTED_MAIN_EVIDENCE_REQUIRED/);
});


test('locked staging and portable evidence use independent hosted Linux runners without relaxing release proof',()=>{
 const read=name=>readFileSync(new URL('../.github/workflows/'+name,import.meta.url),'utf8');
 const staging=read('locked-qa-staging.yml'), backend=read('locked-backend-regression.yml'), frontend=read('release-stabilization.yml');
 const pair=staging.match(/^  prepare-owner467-selection:\n([\s\S]*?)(?=^  checkpoint-lease:)/m);
 assert.ok(pair,'Git-only source selection is present');
 assert.match(pair[1],/runs-on: \[self-hosted, macOS, ARM64, freight-mac-qa\]/);
 assert.match(pair[1],/github\.ref == 'refs\/heads\/main' && github\.ref_protected/);
 assert.match(pair[1],/inputs\.confirmation == 'PREPARE SELECTION'/);
 assert.match(pair[1],/inputs\.selection_commit == '5ea7f1904880d9a92403bd22b23412d1862e28ed'/);
 assert.match(pair[1],/deployment: false/);
 assert.match(pair[1],/Verify exact protected Git-only pair/);
 assert.doesNotMatch(pair[1],/contents: write|pages: write|id-token: write|deploy-pages|SUPABASE_ACCESS_TOKEN/);
 const sourceGate=staging.match(/^  mac-prehost-admission:\n([\s\S]*?)(?=^  source-tests:)/m)?.[1]||'';
 assert.match(sourceGate,/!\(github\.event_name == 'pull_request' && github\.event\.pull_request\.number != 624 &&\s*github\.event\.pull_request\.head\.repo\.id == 1437417858 && github\.head_ref == 'draft\/owner-intake-existing-broker-v2'\)/);
 const quick=read('pr-quick-checks.yml');
 assert.match(quick,/Verify remaining locked Staging source contracts for Owner 467 source-only admission[\s\S]*tests\/locked-qa-checkpoint-lease\.test\.mjs[\s\S]*tests\/mac-owner-single-staging\.test\.mjs/);
 // The five guarded baseline jobs intentionally use this exact private Mac.
 // Exempt jobs only by their explicit identity; every other job must remain hosted.
 const jobs=staging.slice(staging.indexOf('\njobs:\n')+1);
 const jobBlock=name=>{
  const blocks=jobs.match(new RegExp('^  '+name+':\\n[\\s\\S]*?(?=^  [a-z][a-z0-9-]*:\\n|(?![\\s\\S]))','gm'));
  assert.equal(blocks?.length,1,'one exact guarded job: '+name);
  return blocks[0];
 };
 const guarded=['plan-guarded-baseline','reserve-guarded-baseline-pages','apply-guarded-baseline','publish-guarded-baseline-pages','verify-guarded-baseline'];
 const guardedBlocks=guarded.map(jobBlock);
 for(const block of guardedBlocks){
  assert.deepEqual(block.match(/^    runs-on:.*$/gm),['    runs-on: [self-hosted, macOS, ARM64, freight-mac-qa]']);
  assert.match(block,/^    timeout-minutes: [1-9][0-9]*$/m);
  assert.doesNotMatch(block,/continue-on-error:/);
  assert.doesNotMatch(block.split('\n    steps:')[0],/\balways\(\)|\bfailure\(\)|\bcancelled\(\)/);
 }
 assert.match(guardedBlocks[0],/name: Require the existing private Mac before reading evidence[\s\S]*set -euo pipefail[\s\S]*test "\$RUNNER_ENVIRONMENT" = self-hosted[\s\S]*test "\$RUNNER_OS" = macOS[\s\S]*test "\$RUNNER_ARCH" = ARM64[\s\S]*test "\$\(id -un\)" = freight-qa/);
 for(const block of guardedBlocks.slice(1)) assert.match(block,/^      - \*guarded-baseline-runner$/m);
 const condition=block=>block.match(/^    if: >-\n([\s\S]*?)(?=^    runs-on:)/m)?.[1].trim().replace(/\s+/g,' ');
 const protectedDispatch="github.event_name == 'workflow_dispatch' && github.repository == 'hakaru4i-afk/freight-quotes-web' && github.repository_id == '1437417858' && github.ref == 'refs/heads/main' && github.ref_protected && github.actor == 'hakaru4i-afk' && github.actor_id == '349383214' && github.triggering_actor == github.actor && github.run_attempt == 1 && inputs.confirmation == 'STAGING ONLY' && inputs.guarded_baseline_receipt != '' && ";
 assert.equal(condition(guardedBlocks[0]),protectedDispatch+"!inputs.guarded_baseline_apply && inputs.selection_commit == '' && inputs.selection_sha256 == '' && inputs.adopted_pair == '' && inputs.recovery_run == '' && inputs.recovery_attempt == '' && inputs.storage_inventory_sha256 == '' && inputs.task_dispatch_digests == '' && inputs.owner_single_stage_receipt == '' && !inputs.owner_task_staging && !inputs.owner_single_task_staging && !inputs.isolated_candidate && vars.FREIGHT_QA_BROKER_WINDOW == ''");
 const applyCondition=protectedDispatch+"inputs.guarded_baseline_apply && vars.FREIGHT_QA_BROKER_WINDOW == ''";
 assert.equal(condition(guardedBlocks[1]),applyCondition);
 assert.match(guardedBlocks[2],/^    needs: reserve-guarded-baseline-pages$/m);
 assert.equal(condition(guardedBlocks[2]),"needs.reserve-guarded-baseline-pages.result == 'success' && "+applyCondition);
 assert.match(guardedBlocks[3],/^    needs: apply-guarded-baseline$/m);
 assert.match(guardedBlocks[3],/^    if: needs\.apply-guarded-baseline\.result == 'success' && needs\.apply-guarded-baseline\.outputs\.state != '' && github\.run_attempt == 1$/m);
 assert.match(guardedBlocks[4],/^    needs: \[apply-guarded-baseline, publish-guarded-baseline-pages\]$/m);
 assert.match(guardedBlocks[4],/^    if: needs\.publish-guarded-baseline-pages\.result == 'success' && github\.run_attempt == 1$/m);
 const sourceTests=jobBlock('source-tests');
 assert.match(sourceGate,/surface: \$\{\{ github.event_name == 'pull_request' && 'quick-pr' \|\| 'staging' \}\}/);
 assert.match(sourceTests,/^    needs: mac-prehost-admission$/m);
 assert.match(sourceTests,/needs\.mac-prehost-admission\.result == 'success' && needs\.mac-prehost-admission\.outputs\.admission-digest != '' && \(github.event_name == 'pull_request'/);
 assert.match(sourceTests,/^    runs-on: \$\{\{ needs\.mac-prehost-admission\.outputs\.ordinary-source-only == 'true' && fromJSON\('\["self-hosted","macOS","ARM64","freight-mac-qa"\]'\) \|\| 'ubuntu-24\.04' \}\}$/m);
 assert.doesNotMatch(sourceTests,/environment:|secrets\.|deploy-pages|id-token: write|upload-artifact/);
 const withoutInterfaceAdmission=(source,readsPages)=>{
  const direct=source.match(/^  mac-interface-admission:\n[\s\S]*?(?=^  mac-prehost-admission:)/m)?.[0];
  assert.ok(direct);
  assert.match(direct,/github\.ref == 'refs\/heads\/main' && github\.ref_protected && github\.run_attempt == 1/);
  assert.match(direct,/github\.event_name == 'workflow_dispatch' && inputs\.ordinary_ui_mode == 'INTERFACE ONLY'/);
  assert.match(direct,/^    environment: isolated-qa$/m);
  assert.match(direct,/^    runs-on: \[self-hosted, macOS, ARM64, freight-mac-qa\]$/m);
  const permissions=direct.split('    permissions:\n')[1].split('\n    outputs:')[0];
  assert.equal(permissions,'      actions: read\n      contents: read'+
    (readsPages?'\n      deployments: read\n      pages: read':''));
  assert.doesNotMatch(direct,/continue-on-error|: write|secrets: inherit|deployment: false/);
  const order=['Verify isolated QA credentials before checkout','Read the trusted control revision',
    'Resolve independently verified evidence for this invocation','Verify isolated QA credentials for the locked interface before private checkout',
    'Read the exact Backend source as data','Read the exact Frontend source as data','Verify the exact source, readiness and budget evidence',
    'Upload the native ordinary UI-only receipt'];
  let previous=-1;
  for (const name of order){
   const index=direct.indexOf('name: '+name);
   assert.ok(index>previous,name);
   previous=index;
  }
  assert.match(direct,/^      admission-digest: \$\{\{ steps\.gate\.outputs\.admission-digest \}\}$/m);
  const gate=source.split('\n  mac-prehost-admission:\n')[1].split(/\n  [a-z-]+:\n/)[0];
  assert.match(gate,/needs: mac-interface-admission/);
  assert.match(gate,/needs\.mac-interface-admission\.result == 'success' && needs\.mac-interface-admission\.outputs\.admission-digest != ''/);
  assert.match(gate,/needs\.mac-interface-admission\.result == 'skipped'/);
  assert.match(gate,/interface-digest: \$\{\{ needs\.mac-interface-admission\.outputs\.admission-digest \|\| '' \}\}/);
  assert.doesNotMatch(gate,/secrets\.|secrets: inherit/);
  return source.replace(direct,'');
 };
 const hostedStaging=guardedBlocks.reduce((source,block)=>source.replace(block,''),staging.replace(pair[0],'').replace(sourceTests,''));
 withoutInterfaceAdmission(read('owner-portal-release.yml'),true);
 for(const source of [withoutInterfaceAdmission(hostedStaging,true),withoutInterfaceAdmission(backend,false),frontend]){
  assert.doesNotMatch(source,/runs-on:.*(?:self-hosted|macOS)/);
  assert.match(source,/runs-on: ubuntu-24\.04/);
 }
 assert.match(staging,/inputs\.confirmation == 'STAGING ONLY'/);
 assert.match(staging,/owner-portal-production-release/);
 assert.match(staging,/verify-root/);
 assert.match(staging,/verify-api/);
 assert.match(backend,/schema-transition:[\s\S]*?runs-on: ubuntu-24\.04-arm/);
 assert.match(backend,/test "\$\(uname -m\)" = aarch64/);
 assert.match(backend,/docker pull postgres@sha256:/);
 assert.match(backend,/python3 tests\/schema-transition-rehearsal\.py/);
 assert.match(backend,/python3 -m unittest discover/);
 assert.match(frontend,/npx playwright install --with-deps chromium/);
 assert.match(frontend,/node --test --test-concurrency=3/);
});


test('mobile staging dispatch requires an explicit selection and defaults to no deployment',()=>{
 const workflow=readFileSync(new URL('../.github/workflows/locked-qa-staging.yml',import.meta.url),'utf8');
 assert.match(workflow,/options: \['CANCEL', 'STAGING ONLY', 'PREPARE SELECTION', 'RECOVER STAGING', 'PREPARE ISOLATED 2\.5', 'RECONCILE QA CHECKPOINT', 'PROBE QA LOCK SESSION', 'PROBE OWNER INIT LOCK', 'VERIFY STAGING STORAGE BYTES', 'PREPARE STAGING TASK HANDOFF', 'VERIFY MANUAL STAGING'\]/);
 assert.match(workflow,/default: 'CANCEL'/);
 assert.match(workflow,/inputs\.confirmation == 'STAGING ONLY'/);
 assert.doesNotMatch(workflow,/inputs\.confirmation == 'CANCEL'/);
 const selection=workflow.match(/^  prepare-selection:\n([\s\S]*?)(?=^  checkpoint-lease:)/m)?.[1]||'';
 const staging=workflow.match(/^  prepare:\n([\s\S]*?)(?=^  checkpoint-before-pages:)/m)?.[1]||'';
 const deployment=workflow.match(/^  deploy:\n([\s\S]*?)(?=^  verify:)/m)?.[1]||'';
 assert.match(selection,/github\.ref == 'refs\/heads\/main'/);
 assert.match(selection,/github\.actor == 'hakaru4i-afk'/);
 assert.match(selection,/github\.triggering_actor == 'hakaru4i-afk'/);
 assert.match(selection,/inputs\.confirmation == 'PREPARE SELECTION'/);
 assert.match(selection,/contents: read/);
 assert.doesNotMatch(selection,/contents: write|pages: write|id-token: write|deploy-pages|SUPABASE_ACCESS_TOKEN/);
 assert.match(staging,/inputs\.confirmation == 'STAGING ONLY'/);
 assert.match(staging,/SELECTION_INPUTS_REQUIRE_PREPARE_SELECTION/);
 assert.match(staging,/^    needs: mac-prehost-admission$/m);
 const dispatchGate=staging.match(/^\s+if: ([^\n]+)/m)?.[1]||'';
 assert.match(dispatchGate,/^needs\.mac-prehost-admission\.result == 'success' && needs\.mac-prehost-admission\.outputs\.admission-digest != '' && \(/);
 for(const required of ["github.event_name == 'workflow_dispatch'", "github.repository == 'hakaru4i-afk/freight-quotes-web'", "github.ref == 'refs/heads/main'", "github.actor == 'hakaru4i-afk'", "github.triggering_actor == 'hakaru4i-afk'", "(inputs.confirmation == 'STAGING ONLY' && vars.FREIGHT_QA_BROKER_WINDOW == '')", "(inputs.confirmation == 'RECONCILE QA CHECKPOINT' && github.actor_id == '349383214' && vars.FREIGHT_QA_BROKER_WINDOW == 'task25-shared-recovery')"]){
  assert.ok(dispatchGate.includes(required), required);
 }
 assert.match(deployment,/^    needs: \[mac-prehost-admission, prepare, checkpoint-before-pages\]$/m);
 assert.match(deployment,/^    if: always\(\) && !cancelled\(\) && needs\.mac-prehost-admission\.result == 'success' && needs\.mac-prehost-admission\.outputs\.admission-digest != '' && needs\.prepare\.result == 'success' && /m);
 assert.match(deployment,/inputs\.confirmation == 'STAGING ONLY' && needs\.checkpoint-before-pages\.result == 'skipped'/);
 assert.match(deployment,/inputs\.confirmation == 'RECONCILE QA CHECKPOINT' && needs\.checkpoint-before-pages\.result == 'success' && needs\.checkpoint-before-pages\.outputs\.lease_artifact != ''/);
 assert.match(deployment,/needs\.prepare\.result == 'success'/);
 const lockProbe=workflow.match(/^  qa-lock-session-probe:\n([\s\S]*?)(?=^  task25-route:)/m)?.[1]||'';
 for (const required of ["github.event_name == 'workflow_dispatch'", "github.ref == 'refs/heads/main'", "github.actor_id == '349383214'", "inputs.confirmation == 'PROBE QA LOCK SESSION'", "environment: isolated-qa", "permissions: {}", "PGSSLMODE: verify-full", "ON_ERROR_STOP=1", "objsubid = 2", "QA_LOCK_SESSION_PROBE_PASS"]) assert.ok(lockProbe.includes(required), required);
 assert.match(workflow,/^          PGHOST: &fq_staging_pooler aws-1-eu-central-1\.pooler\.supabase\.com$/m);
 assert.match(lockProbe,/^          PGHOST: \*fq_staging_pooler$/m);
 assert.match(workflow,/^          PGPORT: &fq_staging_pooler_port '5432'$/m);
 assert.match(lockProbe,/^          PGPORT: \*fq_staging_pooler_port$/m);
 assert.match(lockProbe,/FQ_STAGING_CA_PEM: \*fq_staging_ca/);
 assert.match(lockProbe,/sha256sum --check --status[\s\S]*export PGSSLROOTCERT/);
 assert.match(workflow,/-verify_hostname "\$PGHOST" -verify_return_error -CAfile "\$ca_file"/);
 assert.match(lockProbe,/^          PGUSER: fq_staging_qa_lock\.ibclzdkxiozbzmniiygv$/m);
 assert.match(lockProbe,/current_user = 'fq_staging_qa_lock'/);
 assert.doesNotMatch(lockProbe,/deploy-pages|SUPABASE_ACCESS_TOKEN|pages: write|id-token: write|freight:backup:maintenance/);
 const task25=workflow.match(/^  task25-route:\n([\s\S]*)/m)?.[1]||'';
 assert.match(task25,/if: [^\n]*github\.event_name == 'workflow_dispatch'/);
 assert.match(task25,/if: [^\n]*github\.ref == 'refs\/heads\/main'/);
 assert.match(task25,/if: [^\n]*github\.actor == 'hakaru4i-afk'/);
 assert.match(task25,/if: [^\n]*github\.triggering_actor == 'hakaru4i-afk'/);
 assert.match(task25,/if: [^\n]*inputs\.confirmation == 'PREPARE ISOLATED 2\.5'/);
 assert.match(task25,/environment: isolated-qa/);
 assert.doesNotMatch(task25,/deploy-pages|pages: write/);
});

test('SH78 isolated package sets restricted role before all three transaction search paths',()=>{
 const search='await tx.unsafe(searchPathStatement(DATA_SCHEMA));';
 const role='await tx.unsafe("SET LOCAL ROLE freight_qa_'+qaRun+'_runner");';
 const normal='await sql.begin(async (tx) => {\n      '+search+'\n      return await dispatch(req, tx, cleanup, postCommit);\n    });';
 const pending='await sql.begin(async tx=>{\n        '+search+'\n        await auditDetachedResponse(tx,req,pending,requestId,{phase:"post_commit_pending"});\n      });';
 const rollback='await sql.begin(async tx=>{\n        '+search+'\n        await auditDetachedResponse(tx,req,errorResponse,requestId,{phase:"transaction_rollback"});\n      });';
 const source=[normal,pending,rollback].join('\n');
 const transformed=isolateQaTransactions(source);
 assert.equal(transformed.split(role).length-1,3);
 const begins=[...transformed.matchAll(/sql\.begin\(async\s*(?:\(tx\)|tx)\s*=>\s*\{\s*await tx\.unsafe\("SET LOCAL ROLE ([a-z0-9_]+)"\);\s*await tx\.unsafe\(searchPathStatement\(DATA_SCHEMA\)\);/g)];
 assert.equal(begins.length,3);
 assert.ok(begins.every(m=>m[1]==='freight_qa_'+qaRun+'_runner'));
 for(const invalid of [source+'\nawait sql.begin(async tx=>{});',source.replace(pending,''),source.replace(search,'await tx.unsafe("SELECT 1"); '+search),source+'\n'+search,source.replace('req,pending,','req,unknown,')]){
   assert.throws(()=>isolateQaTransactions(invalid),/UNREVIEWED_ISOLATED_API_TRANSFORMATION/);
 }
 const legacy=normal+'\nawait sql.begin(async (tx) => {\n        const token = "fixture";\n      });';
 assert.equal(isolateQaTransactions(legacy).split(role).length-1,2);
});


test('RFQ staging readiness is bound to the exact candidate and rejects false or absent live schema proof',async()=>{
 const {attachIsolatedRfqHealth}=await import('../scripts/release/locked-rfq-schema.mjs');
 const required={...proof,rfqSchemaRequired:true};
 assert.throws(()=>verifyQaPackageProof(proof,lock,input,true),/RFQ_QA_PROOF_REQUIREMENT_MISMATCH/);
 assert.equal(verifyQaPackageProof(required,lock,input,true),required);
 const transformed=attachIsolatedRfqHealth('Deno.serve(async (incoming) => { return {service: "freight-quotes", release: SOURCE_BUILD, other:true}; });');
 assert.match(transformed,/sql\.begin\('read only'/);
 assert.match(transformed,/SET LOCAL ROLE freight_qa_rc20261110_runner/);
 assert.match(transformed,/SET LOCAL search_path = pg_catalog/);
 assert.match(transformed,/rfqSchemaReady: await qaRfqSchemaReady\(\)/);
 assert.throws(()=>attachIsolatedRfqHealth(transformed),/RFQ_UNREVIEWED_QA_HEALTH_TRANSFORMATION/);
 const metadata={slug:qaFunction,status:'ACTIVE',verify_jwt:false,id:deployment.id,version:deployment.version,ezbr_sha256:deployment.bundle};
 const read=value=>async url=>{
  if(url.endsWith('/health'))return Response.json({ok:true,projectRef:qaProject,environment:'staging',qaRun,backendSha:lock.backendSha,deploymentId:[qaProject,deployment.id,deployment.version].join('_'),rfqSchemaReady:value});
  if(url.endsWith('/body')){const form=new FormData();form.append('source',new Blob([entry]),'index.ts');form.append('source',new Blob([config]),'deno.json');return new Response(form);}
  return Response.json(metadata);
 };
 await assert.rejects(attestQaApi(lock,required,'synthetic',undefined,read(false)),/RFQ_QA_SCHEMA_RUNTIME_NOT_READY/);
 await assert.rejects(attestQaApi(lock,required,'synthetic',undefined,read(undefined)),/RFQ_QA_SCHEMA_RUNTIME_NOT_READY/);
 assert.deepEqual(await attestQaApi(lock,required,'synthetic',undefined,read(true)),deployment);
});

test('FQ-R01 migration is required only by the award-scoped API and live schema evidence fails closed',async t=>{
 const {requiresFqR01Schema,reviewedFqR01Sql,attachIsolatedFqR01Health,fqR01Catalog,validateFqR01Staging}=await import('../scripts/release/locked-qa-fq-r01-schema.mjs');
 const work=mkdtempSync(join(tmpdir(),'fq-r01-qa-'));t.after(()=>rmSync(work,{recursive:true,force:true}));
 const dir=join(work,'src','transport-application');mkdirSync(dir,{recursive:true});
 assert.equal(requiresFqR01Schema(work),false);
 writeFileSync(join(dir,'task2-snapshot-read.mjs'),'assignmentArchive');
 assert.throws(()=>requiresFqR01Schema(work),/FQ_R01_MIGRATION_MISSING/);
 mkdirSync(join(work,'staging','fq-r01'),{recursive:true});
 writeFileSync(join(work,'staging','fq-r01','migration.sql'),'unreviewed');
 assert.equal(requiresFqR01Schema(work),true);
 assert.throws(()=>reviewedFqR01Sql(work),/FQ_R01_MIGRATION_NOT_REVIEWED/);
 assert.throws(()=>validateFqR01Staging(work,lock,{}),/RFQ_PROTECTED_STAGING_REQUIRED/);
 const query=fqR01Catalog();assert.match(query,/freight_qa_rc20261110/);assert.doesNotMatch(query,/freight\./);
 for(const token of ['shipment_bookings_legacy_number_uidx','shipment_bookings_registration_round_uidx','guard_booking_registration_scope','booking_ready','NOT p.prosecdef'])assert.ok(query.includes(token),token);
 const transformed=attachIsolatedFqR01Health('Deno.serve(async (incoming) => { return {service: "freight-quotes", release: SOURCE_BUILD, other:true}; });');
 assert.match(transformed,/SET LOCAL ROLE freight_qa_rc20261110_runner/);
 assert.match(transformed,/fqR01SchemaReady: await qaFqR01SchemaReady/);
 assert.match(transformed,/r.booking_ready===true/);
 assert.throws(()=>attachIsolatedFqR01Health(transformed),/FQ_R01_UNREVIEWED_HEALTH_TRANSFORM/);
 const required={...proof,fqR01SchemaRequired:true};
 assert.throws(()=>verifyQaPackageProof(proof,lock,input,undefined,true),/FQ_R01_QA_PROOF_REQUIREMENT_MISMATCH/);
 assert.equal(verifyQaPackageProof(required,lock,input,undefined,true),required);
 const metadata={slug:qaFunction,status:'ACTIVE',verify_jwt:false,id:deployment.id,version:deployment.version,ezbr_sha256:deployment.bundle};
 const read=value=>async url=>{
  if(url.endsWith('/health'))return Response.json({ok:true,projectRef:qaProject,environment:'staging',qaRun,backendSha:lock.backendSha,deploymentId:[qaProject,deployment.id,deployment.version].join('_'),fqR01SchemaReady:value});
  if(url.endsWith('/body')){const form=new FormData();form.append('source',new Blob([entry]),'index.ts');form.append('source',new Blob([config]),'deno.json');return new Response(form);}
  return Response.json(metadata);
 };
 await assert.rejects(attestQaApi(lock,required,'synthetic',undefined,read(false)),/FQ_R01_QA_SCHEMA_RUNTIME_NOT_READY/);
 await assert.rejects(attestQaApi(lock,required,'synthetic',undefined,read(undefined)),/FQ_R01_QA_SCHEMA_RUNTIME_NOT_READY/);
 assert.deepEqual(await attestQaApi(lock,required,'synthetic',undefined,read(true)),deployment);
});

test('legacy candidate cannot enter protected QA with FQ-R01 schema, absent readiness or ambiguous package mode',async()=>{
 const required={...proof,fqR01SchemaRequired:false};
 assert.throws(()=>verifyQaPackageProof(proof,lock,input,undefined,false),/FQ_R01_QA_PROOF_REQUIREMENT_MISMATCH/);
 assert.equal(verifyQaPackageProof(required,lock,input,undefined,false),required);
 const metadata={slug:qaFunction,status:'ACTIVE',verify_jwt:false,id:deployment.id,version:deployment.version,ezbr_sha256:deployment.bundle};
 const read=value=>async url=>{
  if(url.endsWith('/health'))return Response.json({ok:true,projectRef:qaProject,environment:'staging',qaRun,backendSha:lock.backendSha,deploymentId:[qaProject,deployment.id,deployment.version].join('_'),legacyQaSchemaReady:value});
  if(url.endsWith('/body')){const form=new FormData();form.append('source',new Blob([entry]),'index.ts');form.append('source',new Blob([config]),'deno.json');return new Response(form);}
  return Response.json(metadata);
 };
 await assert.rejects(attestQaApi(lock,required,'synthetic',undefined,read(false)),/QA_LEGACY_SCHEMA_RUNTIME_NOT_READY/);
 await assert.rejects(attestQaApi(lock,required,'synthetic',undefined,read(undefined)),/QA_LEGACY_SCHEMA_RUNTIME_NOT_READY/);
 assert.deepEqual(await attestQaApi(lock,required,'synthetic',undefined,read(true)),deployment);
});

test('staging preflight stops incompatible legacy schema before any deployment; missing proof uses read-only catalog only',async t=>{
 const work=mkdtempSync(join(tmpdir(),'qa-schema-preflight-'));t.after(()=>rmSync(work,{recursive:true,force:true}));
 const meta={slug:qaFunction,status:'ACTIVE',verify_jwt:false,id:deployment.id,version:deployment.version,ezbr_sha256:deployment.bundle};
 const health={ok:true,projectRef:qaProject,environment:'staging',qaRun,backendSha:lock.backendSha,deploymentId:[qaProject,deployment.id,deployment.version].join('_')};
 const read=(extra,wrong=false)=>async url=>Response.json(new URL(url).pathname.endsWith('/health')?{...health,...extra,...(wrong?{projectRef:'production'}:{})}:meta);
 const noPost=async()=>assert.fail('no query/deploy permitted when runtime proof is present');
 await assert.rejects(preflightQaSchema(work,'synthetic',{read:read({legacyQaSchemaReady:false}),post:noPost}),/QA_SCHEMA_PREFLIGHT_NOT_READY:legacyQaSchemaReady/);
 await assert.rejects(preflightQaSchema(work,'synthetic',{read:read({legacyQaSchemaReady:true},true),post:noPost}),/QA_SCHEMA_PREFLIGHT_RUNTIME_IDENTITY_INVALID/);
 assert.deepEqual(await preflightQaSchema(work,'synthetic',{read:read({legacyQaSchemaReady:true}),post:noPost}),{mode:'legacy',rfq:false,productionAuthorized:false});
 const row={keys_ready:true,legacy_columns:true,container_ready:true,no_fq_r01_indexes:true,legacy_guard:true,legacy_booking_guard:true,legacy_booking_index:true,private_ready:true};
 const post=async(url,opts)=>{
   assert.equal(url,'https://api.supabase.com/v1/projects/'+qaProject+'/database/query/read-only');
   assert.equal(opts.method,'POST');
   const {query}=JSON.parse(opts.body);assert.match(query,/^SELECT/);assert.match(query,/freight_qa_rc20261110/);assert.doesNotMatch(query,/freight\./);
   return Response.json([row]);
 };
 assert.deepEqual(await preflightQaSchema(work,'synthetic',{read:read({}),post}),{mode:'legacy',rfq:false,productionAuthorized:false});
 const separatedRead=async(url,headers)=>{
   if(!new URL(url).pathname.endsWith('/health'))assert.equal(headers.Authorization,'Bearer edge-read');
   return read({})(url);
 };
 const separatedPost=async(url,options)=>{
   assert.equal(options.headers.Authorization,'Bearer catalog-read');
   return post(url,options);
 };
 assert.deepEqual(await preflightQaSchema(work,'edge-read',{
   read:separatedRead,post:separatedPost,catalogToken:'catalog-read'
 }),{mode:'legacy',rfq:false,productionAuthorized:false});
 await assert.rejects(preflightQaSchema(work,'edge-read',{
   read:separatedRead,post:noPost,catalogToken:''
 }),/QA_SCHEMA_PREFLIGHT_DATABASE_READ_CREDENTIAL_REQUIRED/);
 await assert.rejects(preflightQaSchema(work,'synthetic',{
   read:read({qaDataSchema:'freight_qa_task25dec10',legacyQaSchemaReady:false}),post:noPost
 }),/QA_SCHEMA_PREFLIGHT_TARGET_MISMATCH/);
 await assert.rejects(preflightQaSchema(work,'synthetic',{read:read({}),post:async()=>new Response('',{status:403})}),/QA_SCHEMA_PREFLIGHT_READ_ONLY_HTTP_403/);
 await assert.rejects(preflightQaSchema(work,'synthetic',{read:read({}),post:async()=>Response.json([{...row,keys_ready:false}])}),/QA_SCHEMA_PREFLIGHT_NOT_READY/);
 const exactPair={frontendSha:'57fd98d54f3962551cfa94e00d4089b8187a9ce5',backendSha:'b6832573a74429cf3db7e40a269744cebf2e05dd'};
 assert.deepEqual(await preflightQaSchema(work,'synthetic',{
   lock:exactPair,read:read({}),post
 }),{mode:'legacy',rfq:false,productionAuthorized:false});
 await assert.rejects(preflightQaSchema(work,'synthetic',{
   lock:exactPair,read:read({qaDataSchema:'freight_qa_task25dec10',qaStorageBucket:'freight-documents-qa-task25dec10',legacyQaSchemaReady:true}),post:noPost
 }),/QA_SCHEMA_PREFLIGHT_TARGET_MISMATCH/);
 const dir=join(work,'src','transport-application');mkdirSync(dir,{recursive:true});
 writeFileSync(join(dir,'task2-snapshot-read.mjs'),'assignmentArchive');mkdirSync(join(work,'staging','fq-r01'),{recursive:true});writeFileSync(join(work,'staging','fq-r01','migration.sql'),'fixture');
 await assert.rejects(preflightQaSchema(work,'synthetic',{read:read({fqR01SchemaReady:false}),post:noPost}),/QA_SCHEMA_PREFLIGHT_NOT_READY:fqR01SchemaReady/);
 assert.deepEqual(await preflightQaSchema(work,'synthetic',{read:read({fqR01SchemaReady:true}),post:noPost}),{mode:'fqR01',rfq:false,productionAuthorized:false});
 writeFileSync(join(dir,'supplier-rfq.mjs'),'fixture');
 await assert.rejects(preflightQaSchema(work,'synthetic',{read:read({fqR01SchemaReady:true,rfqSchemaReady:false}),post:noPost}),/QA_SCHEMA_PREFLIGHT_NOT_READY:rfqSchemaReady/);
 assert.deepEqual(await preflightQaSchema(work,'synthetic',{read:read({fqR01SchemaReady:true,rfqSchemaReady:true}),post:noPost}),{mode:'fqR01',rfq:true,productionAuthorized:false});
});

test('protected staging preflight runs before assembly, API deployment and Pages publication',()=>{
 const wf=readFileSync(new URL('../.github/workflows/locked-qa-staging.yml',import.meta.url),'utf8');
 const pre=wf.indexOf('node scripts/release/locked-staging.mjs preflight candidate-backend');
 const assemble=wf.indexOf('node scripts/release/locked-staging.mjs package candidate-web');
 const deploy=wf.indexOf('node scripts/release/locked-staging.mjs prepare-api candidate-backend');
 assert.ok(pre>=0&&pre<assemble&&assemble<deploy);
 assert.match(wf.slice(pre,assemble),/Assemble staging assets/);
});

test('one-shot Owner init lock proof is isolated, protected and checks distinct PIDs',()=>{
 const workflow=readFileSync('.github/workflows/locked-qa-staging.yml','utf8');
 const probe=workflow.match(/^  qa-owner-init-lock-probe:\n([\s\S]*?)(?=^  [a-z0-9-]+:|(?![\s\S]))/m)?.[0]||'';
 assert.ok(probe,'Owner init lock proof job is required');
 for(const required of ["inputs.confirmation == 'PROBE OWNER INIT LOCK'","github.ref_protected","github.run_attempt == 1","vars.FREIGHT_QA_BROKER_WINDOW == ''","permissions: {}","environment: isolated-qa","PGUSER: fq_staging_qa_lock.ibclzdkxiozbzmniiygv","PGSSLMODE: verify-full","secrets.FQ_STAGING_QA_LOCK_PASSWORD","lock_probe('holder')","lock_probe('challenger')","55P03","$observed\" != \"$challenger","OWNER_INIT_ADMIN_CONFLICT_PASS"]) assert.ok(probe.includes(required),required);
 assert.doesNotMatch(probe,/SUPABASE_ACCESS_TOKEN|deploy-pages|pages: write/);
 const sql=readFileSync('scripts/release/locked-qa-owner-lock-probe.sql','utf8');
 for(const required of ["SESSION_USER".toLowerCase()+" <> 'fq_staging_qa_lock'","SECURITY DEFINER SET search_path=pg_catalog","LOCK TABLE freight_qa_rc20261110.settings IN SHARE ROW EXCLUSIVE MODE NOWAIT","LOCK TABLE freight_qa_rc20261110.settings IN ROW EXCLUSIVE MODE NOWAIT","EXCEPTION WHEN lock_not_available","REVOKE ALL ON FUNCTION","GRANT EXECUTE ON FUNCTION"]) assert.ok(sql.includes(required),required);
 assert.doesNotMatch(sql,/GRANT\s+(INSERT|UPDATE|DELETE|ALL)|EXECUTE\s+format\(|INSERT INTO|DELETE FROM|UPDATE freight_/i);
});

test('Owner467 source transport uses blobless graph and a fresh exact ref without weakening the admission checks', async () => {
  const {readSubject}=await import('../scripts/release/mac-owner467-source-admission.mjs');
  const repo={id:1437417858,full_name:'hakaru4i-afk/freight-quotes-web'}, owner={id:349383214,login:'hakaru4i-afk',type:'User'};
  const branch='draft/owner-intake-existing-broker-v2', ref='refs/pull/625/merge', base='1'.repeat(40), head='2'.repeat(40), merge='3'.repeat(40), tree='4'.repeat(40);
  const rules=['deletion','non_fast_forward','update'].map(type=>({type}));
  const policy={id:30958260,enforcement:'active',source:repo.full_name,source_type:'Repository',target:'branch',updated_at:'2027-01-01T08:00:00Z',bypass_actors:[],conditions:{ref_name:{include:['refs/heads/'+branch],exclude:[]}},rules};
  const native={number:625,state:'open',merged:false,draft:true,user:owner,base:{repo,ref:'main',sha:base},head:{repo,ref:branch,sha:head},merge_commit_sha:merge};
  const calls=[], reads=[];
  let current=native, rule=policy, live=merge+'\t'+ref, parents=base+' '+head, headTree=tree;
  const read=async route=>{
    reads.push(route);
    if(route.startsWith('/pulls?'))return [{number:625}];
    if(route==='/pulls/625')return current;
    if(route==='/branches/main')return {name:'main',protected:true,commit:{sha:base}};
    if(route==='/branches/'+encodeURIComponent(branch))return {name:branch,protected:true,commit:{sha:head}};
    if(route==='/rulesets/30958260')return rule;
    if(route==='/rules/branches/'+encodeURIComponent(branch))return rules.map(x=>({...x,ruleset_id:30958260,ruleset_source:repo.full_name,ruleset_source_type:'Repository'}));
    throw Error('unexpected read');
  };
  const gitRead=(_directory,...args)=>{
    calls.push(args);
    switch(args.join(' ')){
      case 'remote get-url origin':return 'https://github.com/'+repo.full_name+'.git';
      case 'fetch --no-tags --no-recurse-submodules --depth=32 --filter=blob:none origin '+ref:return '';
      case 'rev-parse FETCH_HEAD':return merge;
      case 'ls-remote --exit-code --refs origin '+ref:return live;
      case 'show -s --format=%P '+merge:return parents;
      case 'rev-parse '+merge+'^{tree}':return tree;
      case 'rev-parse '+head+'^{tree}':return headTree;
      default:throw Error('unexpected git read');
    }
  };
  const args={directory:'.',token:'fixture',draft:true,read,gitRead,explicit:true};
  const subject=await readSubject(args);
  assert.equal(subject.merge,merge);assert.equal(subject.tree,tree);
  assert.equal(calls.filter(x=>x[0]==='fetch').length,1);
  calls.length=0;reads.length=0;
  assert.deepEqual(await readSubject({...args,prior:subject}),subject);
  assert.ok(calls.some(x=>x[0]==='ls-remote'));assert.ok(!calls.some(x=>x[0]==='fetch'));assert.equal(reads.length,6);
  for(const wrong of ['','5'.repeat(40)+'\t'+ref,live+'\n'+live,merge+'\trefs/pull/626/merge']){
    live=wrong;await assert.rejects(readSubject({...args,prior:subject}),/OWNER467_SOURCE_MERGE_LIVE_REF/);
  }
  live=merge+'\t'+ref; parents=head+' '+base;
  await assert.rejects(readSubject({...args,prior:subject}),/OWNER467_SOURCE_MERGE_REF/);parents=base+' '+head;
  headTree='6'.repeat(40);await assert.rejects(readSubject({...args,prior:subject}),/OWNER467_SOURCE_MERGE_TREE/);headTree=tree;
  current={...native,merge_commit_sha:'7'.repeat(40)};await assert.rejects(readSubject({...args,prior:subject}),/OWNER467_SOURCE_MERGE_REF_DRIFT/);current=native;
  rule={...policy,enforcement:'disabled'};await assert.rejects(readSubject({...args,prior:subject}),/OWNER467_SOURCE_FREEZE/);
});

test('Owner467 exact Ready PR queues every existing check without cancelling or sharing unrelated lanes', () => {
  const names=['actions-runtime-policy','controlled-sh59-publish','issue47-staging-check','owner-three-registers-stage1','pr-quick-checks','qa-publication-security'];
  for(const name of names){
    const workflow=readFileSync(new URL('../.github/workflows/'+name+'.yml',import.meta.url),'utf8');
    const jobs=workflow.slice(workflow.indexOf('\njobs:\n')).split(/^  ([A-Za-z0-9_-]+):\n/m);
    assert.ok(jobs.length>2,name);
    for(let i=1;i<jobs.length;i+=2){
      const [job,body]=[jobs[i],jobs[i+1]], block=body.match(/^    concurrency:\n([\s\S]*?)(?=^    \S)/m)?.[1]||'';
      assert.match(block,/queue: max/,name+'/'+job);
      assert.doesNotMatch(block,/cancel-in-progress/);
      assert.ok(block.includes("github.event.action == 'ready_for_review'")&&block.includes("github.event.pull_request.number != 624")&&block.includes("github.repository_id == '1437417858'")&&block.includes('github.event.pull_request.head.repo.id == 1437417858')&&block.includes("github.head_ref == 'draft/owner-intake-existing-broker-v2'"));
      assert.ok(block.includes("format('fq-owner467-sequential-{0}', github.sha)")&&block.includes('github.run_id, github.run_attempt')&&block.includes("'"+job+"'"));
      assert.equal(block.includes('matrix.group'),job==='fast-parallel');
    }
  }
});

test('Owner467 sparse evidence checkout is isolated and all substantive Mac Quick jobs enforce complete exact files', () => {
  const inspector=readFileSync(new URL('../.github/workflows/inspect-qa-evidence.yml',import.meta.url),'utf8');
  assert.match(inspector,/ref: \$\{\{ inputs\.bootstrap_selection_binding \}\}\n          path: owner467-source-witness\n          sparse-checkout: \/scripts\/release\//);
  assert.match(inspector,/node "\$GITHUB_WORKSPACE\/owner467-source-witness\/scripts\/release\/mac-owner467-source-admission\.mjs" issue "\$GITHUB_WORKSPACE\/owner467-source-witness"/);
  const quick=readFileSync(new URL('../.github/workflows/pr-quick-checks.yml',import.meta.url),'utf8');
  const jobs=quick.slice(quick.indexOf('\njobs:\n')).split(/^  ([A-Za-z0-9_-]+):\n/m);
  for(const jobName of ['qa-orchestrator-preflight','fast-parallel','browser-fixture-regression']){
    const i=jobs.indexOf(jobName);assert.ok(i>0);const body=jobs[i+1];
    const guard=body.match(/- name: Ensure exact complete Mac test working tree\n([\s\S]*?)(?=^      - |(?![\s\S]))/m)?.[1]||'';
    assert.ok(body.indexOf('actions/checkout@')<body.indexOf('Ensure exact complete Mac test working tree'));
    assert.match(guard,/test "\$\(git rev-parse HEAD\)" = "\$EXPECTED_MERGE"/);
    assert.match(guard,/git sparse-checkout disable/);assert.match(guard,/git config --local core\.sparseCheckout false/);
    assert.match(guard,/git restore --source=HEAD --worktree --ignore-skip-worktree-bits -- \./);
    assert.match(guard,/git ls-files -z \| git update-index --no-skip-worktree -z --stdin/);
    assert.match(guard,/git diff --quiet --ignore-submodules -- \./);
  }
});
