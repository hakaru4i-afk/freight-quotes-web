import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {assertOrdinaryProductionCutover} from '../scripts/release/locked-classification-cutover-admission.mjs';

const locked={backendSha:'f6988c26bd4440d67fad281379c1426783cea611'};
const unrelated={backendSha:'a'.repeat(40)};
const code=/CLASSIFICATION_CONTINUOUS_CUTOVER_NOT_IMPLEMENTED/;

test('known exact classification release fails before source, backup or provider access',()=>{
  assert.throws(()=>assertOrdinaryProductionCutover(locked),code);
  assert.throws(()=>assertOrdinaryProductionCutover({...locked,productionAuthorized:true}),code);
});
test('invalid lock does not permit ordinary production cutover',()=>{
  for(const lock of [undefined,{},null,{backendSha:'main'}])
    assert.throws(()=>assertOrdinaryProductionCutover(lock),/INVALID_BACKEND_RELEASE_LOCK/);
});
test('future candidate with classification protocol blocked; legacy without marker unchanged',()=>{
  const dir=mkdtempSync(join(tmpdir(),'fq-cutover-admission-'));
  try{
    const folder=join(dir,'src/transport-application');
    mkdirSync(folder,{recursive:true});
    const file=join(folder,'owner-register-execution.ts');
    writeFileSync(file,'const legacyPrefix="fast-release-policy:";');
    assert.doesNotThrow(()=>assertOrdinaryProductionCutover(unrelated,dir));
    writeFileSync(file,'const marker="task-classification-storage-version";');
    assert.throws(()=>assertOrdinaryProductionCutover(unrelated,dir),code);
  }finally{rmSync(dir,{recursive:true,force:true});}
});
test('readiness and unrelated lock retain existing behaviour; publish gate precedes backup',()=>{
  assert.doesNotThrow(()=>assertOrdinaryProductionCutover(unrelated));
  const wf=readFileSync(new URL('../.github/workflows/owner-portal-release.yml',import.meta.url),'utf8');
  const call=wf.indexOf('assertOrdinaryProductionCutover(readLock())');
  assert.ok(call>0&&call<wf.indexOf('  backup:\n'));
  assert.match(wf,/Reject classification transition without continuous cutover before backup\n        if: inputs.publish\n/);
  assert.match(wf,/node --test tests\/locked-release.test.mjs tests\/locked-classification-cutover-admission.test.mjs/);
});
test('ordinary publication uses the source-checked backup command and rollback keeps its backup route',()=>{
  const workflow=readFileSync(new URL('../.github/workflows/owner-portal-release.yml',import.meta.url),'utf8');
  const backupJob=workflow.split('\n  backup:\n')[1].split('\n  attest-staging:')[0];
  assert.match(backupJob,/run: node scripts\/release\/locked-release\.mjs publication-backup/);
  const rollback=readFileSync(new URL('../.github/workflows/owner-sh88-rollback.yml',import.meta.url),'utf8');
  assert.match(rollback,/run: node scripts\/release\/locked-release\.mjs backup\s*$/m);
});
test('direct API publish also denies transition before schema or provider effects; prepare unchanged',()=>{
  const source=readFileSync(new URL('../scripts/release/locked-release-api.mjs',import.meta.url),'utf8');
  assert.match(source,/async function publishApi\(source, work, resultPath, lock, releaseVersion, token\) \{\n  assertOrdinaryProductionCutover\(lock,source\);/);
  assert.match(source,/if \(mode === 'prepare'\) \{\n      prepareApi\(source, work, lock, version\);/);
});
