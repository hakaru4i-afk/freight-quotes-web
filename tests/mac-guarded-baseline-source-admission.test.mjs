import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {after, before, test} from 'node:test';
import {fileURLToPath} from 'node:url';

import {qaFunction, qaProject, qaRun} from '../scripts/release/locked-release.mjs';
import {custodyRuntimeBindings, sourceScope} from '../scripts/release/mac-owner467-source-admission.mjs';

const base = '70df6c1638996ab9641771ce1da8b4df8d0975c2';
const reviewedPayload = '1ef2343e7bfb35ed052ea10839b2f51de071c818';
const controllerPath = 'scripts/release/mac-owner467-source-admission.mjs';
const testPath = 'tests/mac-guarded-baseline-source-admission.test.mjs';
const stagingWorkflow = '.github/workflows/locked-qa-staging.yml';
const planPath = 'scripts/release/staging-guarded-baseline-plan.mjs';
const runtimeCaller = '.github/workflows/pr-quick-checks.yml';
const source = fileURLToPath(new URL('../', import.meta.url));
const payloadPaths = [stagingWorkflow, 'scripts/release/mac-prehost-admission.mjs', planPath,
  '.github/workflows/owner-portal-release.yml', '.github/workflows/owner-sh88-rollback.yml',
  '.github/workflows/sh59-staging-only-pages.yml', '.github/workflows/sh73-restore-previous-pages.yml',
  'scripts/release/staging-pages-window.mjs', 'scripts/release/staging-pages-window-inventory.mjs',
  'scripts/release/staging-qa-pat-window.mjs', 'tests/staging-qa-pat-window.test.mjs',
  'tests/staging-guarded-baseline-plan.test.mjs', 'tests/staging-pages-window.test.mjs',
  'tests/staging-pages-window-inventory.test.mjs', 'tests/locked-qa-package.test.mjs'];
const gitEnv = {...process.env, GIT_NO_LAZY_FETCH: '1'};
let temporary;
let repository;
let controller;
let subject;

function git(args, {cwd = repository, input, env = gitEnv} = {}) {
  return execFileSync('git', args, {cwd, input, env, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe']}).trim();
}

function commit(treeish, parents, files) {
  const env = {...gitEnv, GIT_INDEX_FILE: join(temporary, 'scratch-index'),
    GIT_AUTHOR_NAME: 'Offline fixture', GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
    GIT_COMMITTER_NAME: 'Offline fixture', GIT_COMMITTER_EMAIL: 'fixture@example.invalid'};
  git(['read-tree', treeish], {env});
  for (const [path, bytes] of Object.entries(files)) {
    const blob = git(['hash-object', '-w', '--stdin'], {input: bytes});
    git(['update-index', '--add', '--cacheinfo', '100644', blob, path], {env});
  }
  return git(['commit-tree', git(['write-tree'], {env}), ...parents.flatMap(parent => ['-p', parent])],
    {input: 'Offline fixture\n', env});
}

const readSource = path => readFileSync(join(source, path));
const assemble = (head, treeish = head) => ({base, head, merge: commit(treeish, [base, head], {})});

before(() => {
  temporary = mkdtempSync(join(tmpdir(), 'fq-guarded-baseline-scope-'));
  repository = join(temporary, 'fixture.git');
  git(['init', '--bare', repository], {cwd: temporary});
  const objects = resolve(source, git(['rev-parse', '--git-path', 'objects'], {cwd: source}));
  writeFileSync(join(repository, 'objects', 'info', 'alternates'), objects + '\n');
  controller = commit(base, [base], {[controllerPath]: readSource(controllerPath), [testPath]: readSource(testPath)});
  const bindings = custodyRuntimeBindings(repository, controller);
  // Reconstruct the historical guarded baseline from its reviewed bytes.
  const payload = Object.fromEntries(payloadPaths.map(path => [
    path, execFileSync('git', ['show', reviewedPayload + ':' + path], {cwd: repository, env: gitEnv})
  ]));
  const head = commit(controller, [controller], {...bindings, ...payload});
  subject = assemble(head);
});

after(() => {
  if (temporary) rmSync(temporary, {recursive: true, force: true});
});

test('exact immutable controller, payload and native merge admit the guarded baseline source only', () => {
  assert.equal(sourceScope(repository, subject, controller), 'guarded-baseline-source');
  assert.equal(sourceScope(repository, {...subject, merge: subject.head}, controller), 'guarded-baseline-source');
});

test('a new review file or changed protected release pair is outside this exact source scope', () => {
  for (const path of ['release/guarded-baseline-bootstrap-review.v1.json', 'release-lock.json']) {
    const head = commit(subject.head, [subject.head], {[path]: '{}\n'});
    assert.throws(() => sourceScope(repository, assemble(head), controller), /GUARDED_BASELINE_SCOPE/);
  }
});

test('scope refuses changes to the pinned plan implementation and immutable controller test', () => {
  const modifiedPlan = commit(subject.head, [subject.head], {[planPath]: 'export default false;\n'});
  assert.throws(() => sourceScope(repository, assemble(modifiedPlan), controller), /GUARDED_BASELINE_PAYLOAD_FILE/);
  const modifiedTest = commit(subject.head, [subject.head], {[testPath]: 'export default false;\n'});
  assert.throws(() => sourceScope(repository, assemble(modifiedTest), controller), /GUARDED_BASELINE_CONTROLLER_FILE/);
  const modifiedRunnerPolicy = commit(subject.head, [subject.head], {'tests/locked-qa-package.test.mjs': 'export default false;\n'});
  assert.throws(() => sourceScope(repository, assemble(modifiedRunnerPolicy), controller), /GUARDED_BASELINE_PAYLOAD_FILE/);
});

test('caller rebinding cannot change any other byte or preserve the old executor', () => {
  const boundCaller = custodyRuntimeBindings(repository, controller)[runtimeCaller];
  const modified = commit(subject.head, [subject.head], {[runtimeCaller]: boundCaller + '# unexpected\n'});
  assert.throws(() => sourceScope(repository, assemble(modified), controller), /GUARDED_BASELINE_RUNTIME_FILE/);
  const staleCaller = execFileSync('git', ['show', base + ':' + runtimeCaller], {cwd: repository, env: gitEnv});
  const stale = commit(subject.head, [subject.head], {[runtimeCaller]: staleCaller});
  assert.throws(() => sourceScope(repository, assemble(stale), controller), /GUARDED_BASELINE_SCOPE/);
});

test('wrong native merge parentage or tree, and an advanced protected base, fail closed', () => {
  const wrongParents = commit(subject.head, [subject.head], {});
  assert.throws(() => sourceScope(repository, {...subject, merge: wrongParents}, controller), /GUARDED_BASELINE_MERGE/);
  const wrongTree = assemble(subject.head, controller);
  assert.throws(() => sourceScope(repository, wrongTree, controller), /GUARDED_BASELINE_MERGE/);
  const unrelated = {'unrelated.txt': 'advanced protected base\n'};
  const advancedBase = commit(base, [base], unrelated);
  const advancedHead = commit(subject.head, [advancedBase, subject.head], unrelated);
  const advancedMerge = commit(advancedHead, [advancedBase, advancedHead], {});
  assert.throws(() => sourceScope(repository, {base: advancedBase, head: advancedHead, merge: advancedMerge}, controller),
    /GUARDED_BASELINE_BASE/);
});

test('an immutable controller cannot carry even a matching payload blob', () => {
  const overlyBroad = commit(base, [base], {
    [controllerPath]: readSource(controllerPath), [testPath]: readSource(testPath), [stagingWorkflow]: readSource(stagingWorkflow),
  });
  assert.throws(() => custodyRuntimeBindings(repository, overlyBroad), /GUARDED_BASELINE_CONTROLLER_DELTA/);
});

const bootstrapPath = 'release/guarded-baseline-bootstrap-review.v1.json';
const policyPath = 'release/reviewed-mac-prehost-admission.v1.json';
const rollbackPath = 'release/isolated-storage-rollback-review.v1.json';
const issuer = {workflowId: 12, workflowPath: '.github/workflows/canonical-staging-alignment.yml',
  workflowSha: '1'.repeat(40), workflowBlob: '2'.repeat(40), jobName: 'canonical',
  proofStep: 'Verify isolated Staging write window and issue receipt', runner: {id: 12, name: 'mac-fixture'}};
const channels = ['auth','background','edge_functions','external_effects','management_sql','pg_cron','pg_net',
  'postgres_direct','postgres_pooler','postgrest','storage_http_rest','storage_http_signed_tus','storage_http_tus','storage_s3'];
const jsonFile = value => JSON.stringify(value) + '\n';

function followOn(base, files, parents = [base]) {
  const head = commit(base, parents, files);
  return {base, head, merge:commit(head, [base, head], {})};
}

function reviews() {
  const release = JSON.parse(git(['show', base + ':release-lock.json']));
  const custody = JSON.parse(git(['show', base + ':release/owner-467-custody-build-review.v1.json']));
  const {frontendSha,backendSha}=custody;
  const frontendTree=git(['rev-parse',frontendSha+'^{tree}']);
  const target={frontendSha,frontendTree,backendSha,backendTree:'3a58d6c8a3a68eea661e4fc329fd4a0ec68ae858'};
  const id=qaProject+'_b3c806fc-41aa-4f22-8151-294af613bc3a_';
  const baseline={schemaVersion:1,scope:'isolated-storage-legacy-predecessor',project:qaProject,apiFunction:qaFunction,
    qaRun,...release,apiDeploymentId:id+'99',apiBundleSha256:'1'.repeat(64),entrySha256:'2'.repeat(64),configSha256:'3'.repeat(64)};
  const cutoffIssuer={workflowId:13,workflowPath:'.github/workflows/canonical-staging-alignment.yml',
    workflowBlob:'3'.repeat(40),jobName:'Offline fixture',proofStep:'Read fixture cutoff',runner:issuer.runner,
    bootstrapControlId:'fixture-install',sourceFiles:[{path:'scripts/release/staging-write-window-evidence.mjs',blob:'4'.repeat(40)}],
    controls:Object.fromEntries(channels.map(channel=>[channel,{id:'fixture-'+channel,mode:'provider_fence'}]))};
  const bootstrap={schemaVersion:1,issuerCommit:'4'.repeat(40),issuer:cutoffIssuer,baseline,target};
  const rollback={...baseline,scope:'isolated-storage-all-application-write-rollback',frontendSha,backendSha,
    apiDeploymentId:id+'100',apiBundleSha256:'4'.repeat(64),entrySha256:'5'.repeat(64),configSha256:'6'.repeat(64)};
  const before=JSON.parse(git(['show', subject.merge+':'+policyPath]));
  const registry={...before,surfaces:{...before.surfaces,'staging-owner-single':issuer}};
  return {bootstrap,rollback,registry};
}

test('follow-on source scope admits only separate bootstrap, rollback and registry reviews in that order', () => {
  const {bootstrap,rollback,registry}=reviews();
  const boot=followOn(subject.merge,{[bootstrapPath]:jsonFile(bootstrap)});
  assert.equal(sourceScope(repository,boot,controller),'guarded-baseline-bootstrap-review');
  const restore=followOn(boot.merge,{[rollbackPath]:jsonFile(rollback)});
  assert.equal(sourceScope(repository,restore,controller),'guarded-baseline-rollback-review');
  const register=followOn(restore.merge,{[policyPath]:jsonFile(registry)});
  assert.equal(sourceScope(repository,register,controller),'guarded-baseline-stage-registry');
});

test('follow-on reviews refuse changed target or issuer, altered rollback and old registry surfaces', () => {
  const {bootstrap,rollback,registry}=reviews();
  const wrongTarget={...bootstrap,target:{...bootstrap.target,backendTree:'5'.repeat(40)}};
  assert.throws(()=>sourceScope(repository,followOn(subject.merge,{[bootstrapPath]:jsonFile(wrongTarget)}),controller),
    /GUARDED_BOOTSTRAP_PAIR/);
  const wrongIssuer=structuredClone(bootstrap);
  delete wrongIssuer.issuer.controls.storage_s3;
  assert.throws(()=>sourceScope(repository,followOn(subject.merge,{[bootstrapPath]:jsonFile(wrongIssuer)}),controller),
    /GUARDED_BOOTSTRAP_ISSUER/);
  const boot=followOn(subject.merge,{[bootstrapPath]:jsonFile(bootstrap)});
  const rewritten=followOn(boot.merge,{[bootstrapPath]:jsonFile({...bootstrap,issuerCommit:'5'.repeat(40)})});
  assert.throws(()=>sourceScope(repository,rewritten,controller),/GUARDED_BOOTSTRAP_ALREADY_REVIEWED/);
  const wrongRollback={...rollback,backendSha:'7'.repeat(40)};
  assert.throws(()=>sourceScope(repository,followOn(boot.merge,{[rollbackPath]:jsonFile(wrongRollback)}),controller),
    /GUARDED_ROLLBACK_TARGET/);
  const restore=followOn(boot.merge,{[rollbackPath]:jsonFile(rollback)});
  const rewrittenRollback=followOn(restore.merge,{[rollbackPath]:jsonFile({...rollback,apiBundleSha256:'7'.repeat(64)})});
  assert.throws(()=>sourceScope(repository,rewrittenRollback,controller),/GUARDED_ROLLBACK_ALREADY_REVIEWED/);
  const altered=structuredClone(registry);
  delete altered.surfaces['quick-pr-source'];
  assert.throws(()=>sourceScope(repository,followOn(restore.merge,{[policyPath]:jsonFile(altered)}),controller),
    /GUARDED_STAGE_REGISTRY/);
});

test('follow-on reviews refuse combined files, skipped stages and an extra commit parent', () => {
  const {bootstrap,rollback,registry}=reviews();
  const boot=followOn(subject.merge,{[bootstrapPath]:jsonFile(bootstrap)});
  const grouped=followOn(boot.merge,{[rollbackPath]:jsonFile(rollback),[policyPath]:jsonFile(registry)});
  assert.throws(()=>sourceScope(repository,grouped,controller),/GUARDED_REVIEW_SCOPE/);
  assert.throws(()=>sourceScope(repository,followOn(boot.merge,{[policyPath]:jsonFile(registry)}),controller),/FILE_MODE/);
  const grafted=followOn(subject.merge,{[bootstrapPath]:jsonFile(bootstrap)},[subject.merge,controller]);
  assert.throws(()=>sourceScope(repository,grafted,controller),/GUARDED_REVIEW_PARENT/);
});


test('postmerge smoke repair admits only the exact source-test and runtime rebinding delta, retaining follow-on checks', () => {
  const smokeBase='c0756bf7badff36c8d28ceb7babebe15636203ed';
  const smokeTest='tests/owner-portal-one-click-release.test.mjs';
  const successor=commit(smokeBase,[smokeBase],{
    [controllerPath]:readSource(controllerPath),[testPath]:readSource(testPath),[smokeTest]:readSource(smokeTest),
  });
  const head=commit(successor,[successor],custodyRuntimeBindings(repository,successor));
  const smokeSubject={base:smokeBase,head,merge:commit(head,[smokeBase,head],{})};
  assert.equal(sourceScope(repository,smokeSubject,successor),'guarded-baseline-source');
  const altered=followOn(head,{[smokeTest]:'export default false;\n'});
  assert.throws(()=>sourceScope(repository,{base:smokeBase,head:altered.head,merge:altered.head},successor),
    /GUARDED_BASELINE_CONTROLLER_FILE/);
  const outside=followOn(head,{[stagingWorkflow]:'name: unexpected\n'});
  assert.throws(()=>sourceScope(repository,{base:smokeBase,head:outside.head,merge:outside.head},successor),
    /GUARDED_SMOKE_SCOPE/);
  const broad=commit(successor,[smokeBase],{[stagingWorkflow]:'name: unexpected\n'});
  assert.throws(()=>custodyRuntimeBindings(repository,broad),/GUARDED_SMOKE_CONTROLLER_DELTA/);
  const {bootstrap}=reviews();
  const boot=followOn(smokeSubject.merge,{[bootstrapPath]:jsonFile(bootstrap)});
  assert.equal(sourceScope(repository,boot,successor),'guarded-baseline-bootstrap-review');
});
