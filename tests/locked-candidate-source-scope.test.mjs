import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import test from 'node:test';
import {assertCandidateRuntimeScope,assertCandidateSourceScope} from '../scripts/release/locked-candidate-source-scope.mjs';
import {isolatedLegacyQaHealthSource} from '../scripts/release/locked-qa-legacy-schema.mjs';
import {restoreQaApi} from '../scripts/release/locked-qa-rollback.mjs';
import {digest,qaFunction,qaProject,qaRun} from '../scripts/release/locked-release.mjs';
import {deployQa} from '../scripts/release/locked-staging.mjs';

function fixture(t) {
  const root=mkdtempSync(join(tmpdir(),'locked-candidate-source-scope-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const git=(...args)=>execFileSync('git',['-C',root,...args],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
  git('init','-q');
  git('config','user.name','QA fixture');
  git('config','user.email','qa@example.test');
  return {root,commit(files){
    for(const [name,contents] of Object.entries(files)){
      const path=join(root,name);
      mkdirSync(dirname(path),{recursive:true});
      writeFileSync(path,contents);
    }
    git('add','.');
    git('commit','-qm','Synthetic exact candidate');
    return git('rev-parse','HEAD');
  }};
}

test('an exact clean frontend can retain rejected archive evidence, but renamed active panels are blocked',t=>{
  const {root,commit}=fixture(t);
  const clean=commit({
    'test/index.html':'<script src="shell.js"></script>',
    'test/shell.js':'window.currentView = "legacy";',
    'docs/retired-note.md':'assignmentArchive records the old FQ-R01 design',
    'docs/process-history/archive.html':'<p>Old data-t2-assignment-history example</p>',
    'tests/rollback.test.mjs':'// Reject active assignmentHistory',
  });
  assert.match(assertCandidateSourceScope(root,clean,'frontend'),/^[a-f0-9]{40}$/);
  const renamed=commit({'test/shell.js':'const panel="<section data-t2-assignment-history></section>";'});
  assert.throws(()=>assertCandidateSourceScope(root,renamed,'frontend'),/CANDIDATE_RETIRED_SOURCE/);
  assert.match(assertCandidateSourceScope(root,clean,'frontend'),/^[a-f0-9]{40}$/,'Selection reads the exact Git tree, not HEAD');
  const servedHistory=commit({
    'test/shell.js':'window.currentView = "legacy";',
    'test/process-history/archive.html':'<script>renderAssignmentHistory(response)</script>',
  });
  assert.throws(()=>assertCandidateSourceScope(root,servedHistory,'frontend'),/CANDIDATE_RETIRED_SOURCE/);
});

test('renamed schema migrations and executable Fast Release code cannot enter an exact Backend selection',t=>{
  const {root,commit}=fixture(t);
  const clean=commit({
    'src/transport-application/index.ts':'export const enabled = true;',
    'docs/fq-r01-migration.md':'guard_booking_registration_scope history',
  });
  assert.match(assertCandidateSourceScope(root,clean,'backend'),/^[a-f0-9]{40}$/);
  const moved=commit({'staging/adjust-index.sql':'CREATE INDEX shipment_task2_event_award ON shipments (award_id);'});
  assert.throws(()=>assertCandidateSourceScope(root,moved,'backend'),/CANDIDATE_RETIRED_SOURCE/);
  const fast=commit({
    'staging/adjust-index.sql':'SELECT 1;',
    'src/transport-application/ordinary.mjs':'const key = "fast-release-policy:";',
  });
  assert.throws(()=>assertCandidateSourceScope(root,fast,'backend'),/CANDIDATE_RETIRED_SOURCE/);
  assert.throws(()=>assertCandidateSourceScope(root,'f'.repeat(40),'backend'),/CANDIDATE_SCOPE_TREE_UNAVAILABLE/);
});

test('retired workflow filenames are blocked even without identifying text in the file',t=>{
  const {root,commit}=fixture(t);
  const linked=commit({'.github/workflows/ordinary.yml':'jobs:\n  retry:\n    uses: owner/repo/.github/workflows/fast-release-retry.yml@main\n'});
  assert.throws(()=>assertCandidateSourceScope(root,linked,'frontend'),/CANDIDATE_RETIRED_SOURCE/);
  const selection=commit({'.github/workflows/ordinary.yml':'name: Ordinary','.github/workflows/fast-release-retry.yml':'name: Retry'});
  assert.throws(()=>assertCandidateSourceScope(root,selection,'frontend'),/CANDIDATE_RETIRED_SOURCE/);
});

test('an archived retired runtime cannot be restored to the provider',async()=>{
  assert.doesNotThrow(()=>assertCandidateRuntimeScope(Buffer.from('export const status = "legacy";')));
  const files={'index.ts':Buffer.from('const key = "fast-release-policy:";').toString('base64'),
    'deno.json':Buffer.from('{}').toString('base64')};
  const metadata=async()=>{throw Error('Unexpected provider read');};
  await assert.rejects(restoreQaApi({metadata},{files,planned:{}}),/CANDIDATE_RETIRED_SOURCE/);
});

test('a matching package digest cannot authorize retired executable bytes for deployment',async t=>{
  const {root}=fixture(t);
  const entry=Buffer.from('const key = "fast-release-policy:";'),config=Buffer.from('{}');
  writeFileSync(join(root,'index.ts'),entry);
  writeFileSync(join(root,'deno.json'),config);
  const lock={frontendSha:'a'.repeat(40),backendSha:'b'.repeat(40)};
  const proof={sourceCommit:lock.backendSha,entrySha256:digest(entry),configSha256:digest(config)};
  await assert.rejects(deployQa(root,lock,proof,'synthetic',null,undefined),/CANDIDATE_RETIRED_SOURCE/);
});

test('a fresh deployment cannot accept a rollback snapshot containing retired executable bytes',async t=>{
  const {root}=fixture(t);
  const entry=Buffer.from('const mode = "legacy";'),config=Buffer.from('{}');
  writeFileSync(join(root,'index.ts'),entry);
  writeFileSync(join(root,'deno.json'),config);
  const lock={frontendSha:'a'.repeat(40),backendSha:'b'.repeat(40)};
  const proof={sourceCommit:lock.backendSha,entrySha256:digest(entry),configSha256:digest(config)};
  const snapshot={planned:proof,files:{'index.ts':Buffer.from('const key = "fast-release-policy:";').toString('base64')}};
  const fetch=globalThis.fetch;
  try {
    globalThis.fetch=async()=>assert.fail('retired rollback must block before provider access');
    await assert.rejects(deployQa(root,lock,proof,'synthetic',snapshot,undefined),/CANDIDATE_RETIRED_SOURCE/);
  } finally {
    globalThis.fetch=fetch;
  }
});

test('the compiled legacy absence probe is allowed while active FQ-R01 remains blocked',async()=>{
  const legacyProbe=isolatedLegacyQaHealthSource();
  assert.match(legacyProbe,/no_fq_r01_indexes/);
  assert.match(legacyProbe,/guard_booking_registration_scope/);
  assert.doesNotThrow(()=>assertCandidateRuntimeScope(Buffer.from(legacyProbe)));
  for(const active of ['response.assignmentArchive=data;', 'const mode={fqR01SchemaReady:true};', 'renderAssignmentHistory(response);']){
    assert.throws(()=>assertCandidateRuntimeScope(Buffer.from(legacyProbe+active)),/CANDIDATE_RETIRED_SOURCE/);
  }
  const available=new Map([['index.ts',Buffer.from(legacyProbe)],['deno.json',Buffer.from('{}')]]);
  const files=Object.fromEntries([...available].map(([name,bytes])=>[name,bytes.toString('base64')]));
  const previous={slug:qaFunction,name:qaFunction,status:'ACTIVE',verify_jwt:false,id:'a'.repeat(36),
    version:81,ezbr_sha256:'b'.repeat(64),entrypoint_path:'index.ts',import_map_path:'deno.json'};
  const health={backendSha:'c'.repeat(40),qaDataSchema:null,qaStorageBucket:null,
    legacyQaSchemaReady:true,fqR01SchemaReady:null,rfqSchemaReady:null};
  const client={metadata:async()=>previous,files:async()=>available,
    health:async()=>({...health,ok:true,projectRef:qaProject,qaRun,environment:'staging',
      deploymentId:[qaProject,previous.id,previous.version].join('_')}),
    deploy:async()=>assert.fail('matching guarded legacy bytes need no deployment')};
  assert.equal(await restoreQaApi(client,{previous,files,health,planned:{}}),previous);
});

test('normal Staging and Owner intake apply the source scope before provider preflight or credentials',()=>{
  const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
  const source=read('scripts/release/locked-staging.mjs');
  const stage=source.split("if(mode==='preflight')")[1];
  const stageGuard=stage.indexOf("assertCandidateSourceScope(b,lock.frontendSha,'frontend')");
  const backendGuard=stage.indexOf('assertStagingBackend(a,lock)');
  assert.ok(backendGuard>=0&&stageGuard>=backendGuard&&stageGuard<stage.indexOf('await preflightQaSchema'));
  // Only the exact, independently reviewed unchanged P001 backend is eligible
  // for a readback proof. Every other source and actual deployment or restore
  // must still use the original strict retired-source scanner.
  const helper=source.split('function assertStagingBackend(source,lock){')[1].split('\n}')[0];
  assert.match(helper,/if\(isFrontendOnly\(lock\)&&lock\.frontendSha==='e30df3503b8ec6d5c80009e3351059d057d12ca9'\)\s+return assertUnchangedSh92Backend\(source,lock\);\s+return assertCandidateSourceScope\(source,lock\.backendSha,'backend'\);/);
  const deploy=source.split('export async function deployQa(')[1].split('async function planQaRollback')[0];
  assert.match(deploy,/requireCheck\(!isFrontendOnly\(lock\),'FRONTEND_API_REDEPLOY_FORBIDDEN'\)/);
  assert.match(deploy,/assertCandidateRuntimeScope\(entry\)/);
  const restore=read('scripts/release/locked-qa-rollback.mjs').split('export async function restoreQaApi(')[1];
  assert.match(restore,/assertCandidateRuntimeScope\(files\.get\('index.ts'\)\)/);
  const staging=read('.github/workflows/locked-qa-staging.yml');
  assert.match(staging,/locked-staging\.mjs preflight candidate-backend candidate-web/);
  assert.match(staging,/node --test tests\/locked-candidate-source-scope\.test\.mjs/);
  const rollbackPlan=read('scripts/release/locked-staging.mjs').split('async function planQaRollback')[1];
  const fallbackGuard=rollbackPlan.indexOf('assertQaFallbackRuntimeScope(snapshot)');
  const readbackGuard=rollbackPlan.indexOf('assertUnchangedSh92QaReadback(snapshot,lock)');
  assert.ok(readbackGuard>=0&&fallbackGuard>readbackGuard&&fallbackGuard<rollbackPlan.indexOf('await captureQaPages'));
  assert.match(rollbackPlan,/if\(isFrontendOnly\(lock\)&&lock\.frontendSha==='e30df3503b8ec6d5c80009e3351059d057d12ca9'\)\{\s+assertUnchangedSh92QaReadback\(snapshot,lock\);\s+assertUnchangedSh92Backend\(source,lock\);\s+\}else\{\s+assertQaFallbackRuntimeScope\(snapshot\);\s+assertCandidateSourceScope\(source,snapshot\.health\.backendSha,'backend'\);/);
  const intake=read('.github/workflows/isolated-qa-oidc-browser.yml').split('\n  isolated-owner-task-intake:')[1];
  const intakeGuard=intake.indexOf('locked-qa-runtime.mjs select-and-attest');
  assert.ok(intakeGuard>=0&&intakeGuard<intake.indexOf('task12-ci-oidc-bindings.mjs --owner-only'));
  const runtime=read('scripts/release/locked-qa-runtime.mjs').split('async function main()')[1];
  const runtimeGuard=runtime.indexOf("assertCandidateSourceScope(frontend,lock.frontendSha,'frontend')");
  assert.ok(runtimeGuard>=0&&runtimeGuard<runtime.indexOf('findStagingProof('));
  assert.match(runtime,/const single=readOwnerSingleIntakeLock\(\);\n  if\(single\)\{/);
  assert.ok(runtime.includes("assertCandidateSourceScope(backend,lock.backendSha,'backend')"));
});
