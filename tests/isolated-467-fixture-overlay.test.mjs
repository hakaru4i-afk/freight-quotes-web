import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {isolated467Frontend,expectedFixtureRepair,verifyFixtureRepair,fixtureRepair,stage12SourceFrontend} from '../scripts/release/locked-browser-fixtures.mjs';
const exact='bf27f883c64f3594d1f1ce7545e181a0116e80a1';
const expected={revision:'1e896aa1710a62a477cd51b5812a169c3a28fcae',files:{
 'tests/feedback-deadline-issue173.test.mjs':'72b5dfb373dd87f4d12ff0e6654d3bd7b4ed2fa0',
 'tests/issue49-staging-check.test.mjs':'e557e34e55abd0870340473be67d6077f75127ed',
 'tests/lw-carrier-winner-only-sh71.test.mjs':'98ae8de47f528cec4f675bbd7c44f3ab06d44b4d',
 'tests/owner-offer-scoring-r3.test.mjs':'b2e94aab4a0e2737d442aec70cb08685a9f71277',
 'tests/owner-offer-status-clarity-sh70.test.mjs':'b7cca8933b2381b2fab86ba43b92755507ed14c3',
 'tests/portal-contrast-accessibility-browser.test.mjs':'96551cd80738b7d76411b5dc73076b4f8d879360',
 'tests/qa011-role-ui.test.mjs':'8a5b8dd92c16d8e92a0d2c144a7853084d11cf7d',
 'tests/task1-create-form-browser.test.mjs':'39d16be17684bd2225d3b0626a83e1382fb8be31',
 'tests/task12-role-robots.test.mjs':'845f4f0b7704c78824eca0673ff35c86ac4c1adf',
 'tests/ved-chat-list-reuse.test.mjs':'f58574d7a01ce8e82564464038aa6b8a94244339'
}};
test('isolated #467 owns the exact ten fixture hashes in both existing scopes, never served Staging tests',()=>{
 assert.equal(isolated467Frontend,exact);
 assert.deepEqual(expectedFixtureRepair(exact),expected);
 assert.deepEqual(expectedFixtureRepair(exact,'complete-regression'),expected);
 assert.doesNotThrow(()=>verifyFixtureRepair(exact,expected));
 assert.ok(Object.keys(expected.files).every(path=>path.startsWith('tests/')));
 // The three served Staging assertions and already-passing task2 execution are absent.
 for(const path of ['tests/issue28-served-staging.test.mjs','tests/issue47-live-served.test.mjs','tests/issue47-served-pages.test.mjs','tests/task2-execution-robots.test.mjs'])assert.ok(!(path in expected.files));
 const prior=expectedFixtureRepair(stage12SourceFrontend);
 assert.equal(prior.revision,'c2f23ee24d17acd159409ed3122f3673e6a6128e');
 assert.equal(Object.keys(prior.files).length,10);
 assert.equal(prior.files['tests/task2-execution-robots.test.mjs'],'c27e1ee951311b41b49c2f0c5d760c4323812a8f');
 assert.equal(prior.files['tests/ved-chat-list-reuse.test.mjs'],undefined);
});
test('isolated #467 receipt denies stale revision, wrong or missing blob, and an unrelated pair',()=>{
 const p='tests/ved-chat-list-reuse.test.mjs';
 const bad={...expected,files:{...expected.files,[p]:'0'.repeat(40)}};
 const absent={...expected,files:{...expected.files}};delete absent.files[p];
 const extra={...expected,files:{...expected.files,'tests/served-proof.test.mjs':'1'.repeat(40)}};
 for(const proof of [bad,absent,extra,{...expected,revision:'2'.repeat(40)},null])assert.throws(()=>verifyFixtureRepair(exact,proof),/FIXTURE_REPAIR_RECEIPT_MISMATCH/);
 assert.equal(expectedFixtureRepair('3'.repeat(40)),null);
 assert.throws(()=>verifyFixtureRepair('3'.repeat(40),expected),/UNEXPECTED_FIXTURE_REPAIR/);
});
test('fixture apply/verify fail closed on wrong checked-out candidate SHA, with unchanged tracked files',()=>{
 const dir=mkdtempSync(join(tmpdir(),'fq-467-fixture-negative-'));const git=(...args)=>execFileSync('git',['-C',dir,...args],{encoding:'utf8'}).trim();
 try{
  git('init','-q');git('config','user.name','Synthetic QA');git('config','user.email','qa@example.invalid');writeFileSync(join(dir,'sentinel'),'unmodified\n');git('add','sentinel');git('commit','-qm','synthetic unrelated runtime');
  for(const mode of ['apply','verify'])assert.throws(()=>fixtureRepair(mode,dir,exact,dir),/FIXTURE_REPAIR_SOURCE_MISMATCH/);
  assert.equal(git('diff','--name-only','HEAD','--'),'');
  const other=git('rev-parse','HEAD');assert.equal(fixtureRepair('apply',dir,other,dir),null);
  writeFileSync(join(dir,'sentinel'),'modified\n');assert.throws(()=>fixtureRepair('verify',dir,other,dir),/REGRESSION_SOURCE_MODIFIED/);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
