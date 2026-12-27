import test from 'node:test';
import assert from 'node:assert/strict';
import {expectedFixtureRepair,verifyFixtureRepair,stage12SourceFrontend,sh90StartupFrontend} from '../scripts/release/locked-browser-fixtures.mjs';

const exact='f4a52bcc9e7f77f60701f7446be67f300b7b91b9';
const receipt={revision:'c2f23ee24d17acd159409ed3122f3673e6a6128e',files:{
 'tests/feedback-deadline-issue173.test.mjs':'72b5dfb373dd87f4d12ff0e6654d3bd7b4ed2fa0',
 'tests/issue49-staging-check.test.mjs':'e557e34e55abd0870340473be67d6077f75127ed',
 'tests/lw-carrier-winner-only-sh71.test.mjs':'98ae8de47f528cec4f675bbd7c44f3ab06d44b4d',
 'tests/owner-offer-scoring-r3.test.mjs':'b2e94aab4a0e2737d442aec70cb08685a9f71277',
 'tests/owner-offer-status-clarity-sh70.test.mjs':'b7cca8933b2381b2fab86ba43b92755507ed14c3',
 'tests/portal-contrast-accessibility-browser.test.mjs':'96551cd80738b7d76411b5dc73076b4f8d879360',
 'tests/qa011-role-ui.test.mjs':'8a5b8dd92c16d8e92a0d2c144a7853084d11cf7d',
 'tests/task1-create-form-browser.test.mjs':'39d16be17684bd2225d3b0626a83e1382fb8be31',
 'tests/task12-role-robots.test.mjs':'845f4f0b7704c78824eca0673ff35c86ac4c1adf',
 'tests/task2-execution-robots.test.mjs':'c27e1ee951311b41b49c2f0c5d760c4323812a8f'
}};
test('stage 12 both regression scopes require the identical exact ten-blob receipt',()=>{
 assert.equal(stage12SourceFrontend,exact);
 for(const scope of ['regression','complete-regression']) assert.deepEqual(expectedFixtureRepair(exact,scope),receipt);
 assert.doesNotThrow(()=>verifyFixtureRepair(exact,receipt));
});
test('stage 12 rejects omitted, stale, modified and additional fixture receipts',()=>{
 const path=Object.keys(receipt.files)[0];
 const omitted=structuredClone(receipt);delete omitted.files[path];
 for(const proof of [undefined,null,omitted,{...receipt,revision:'0'.repeat(40)},
  {...receipt,files:{...receipt.files,[path]:'0'.repeat(40)}},
  {...receipt,files:{...receipt.files,'app.js':'0'.repeat(40)}},
  {...receipt,unexpected:true}]) assert.throws(()=>verifyFixtureRepair(exact,proof),/FIXTURE_REPAIR_RECEIPT_MISMATCH/);
});
test('unrelated and historical source scopes remain separate',()=>{
 const unknown='0'.repeat(40);assert.equal(expectedFixtureRepair(unknown),null);
 assert.doesNotThrow(()=>verifyFixtureRepair(unknown,null));
 assert.throws(()=>verifyFixtureRepair(unknown,receipt),/UNEXPECTED_FIXTURE_REPAIR/);
 assert.equal(expectedFixtureRepair(sh90StartupFrontend).revision,'8ea2650f7dee7fbb1d8263c0e3b6b18ee2bf8cf8');
 assert.equal(Object.keys(expectedFixtureRepair(sh90StartupFrontend).files).length,5);
 assert.throws(()=>verifyFixtureRepair(sh90StartupFrontend,receipt),/FIXTURE_REPAIR_RECEIPT_MISMATCH/);
});
