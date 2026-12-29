// Narrow, reviewed test-harness correction for one immutable runtime candidate.
// Never modifies runtime assets, release lock, evidence, or business assertions.
import {execFileSync} from 'node:child_process';
import {writeFileSync,lstatSync} from 'node:fs';
import {resolve} from 'node:path';
export const repairedFrontend='d60cf62e63483f36befb0b226b65c3a2d3d458fd';
export const fixtureRevision='3744b4b3b8c1fbfe90d410045428c5c79623e4d9';
export const fixtures=Object.freeze({
 'tests/public-entry-browser.test.mjs':['ba46a424a144506e086b7e1f165b3117f2b02961','5c54dd6a0b4755a38c70eb34fe867b3e42b6e54a'],
 'tests/task1-create-form-browser.test.mjs':['8cdeffb744ee62651ac8a3174d59bd7839b17506','f9279c4e7005da16ff2d5fdcca9fb87c7e4affb6'],
 'tests/task12-role-robots.test.mjs':['dbe049cdada0e24ee031d926ae2128104e14b65f','931557323206b690a8fc5a0f5defd1b905fec8cf']
});
const check=(ok,message)=>{if(!ok)throw Error(message);};
// The second reviewed repair changes a fixture import only. Runtime assets stay immutable.
export const ownerEditorFrontend='2fcce4ad8257e60aa873592a61302c33a16467d8';
const ownerEditorRevision='24f7cd8a91fe25d6bfefac84edff0e651994d777';
const ownerEditorFixtures=Object.freeze({
 'tests/owner-registers-browser.test.mjs':['220c9de3f89f2b5505ed678634dd48dc47c072b5','93fcd204a3ec024f1bea3d9fab336a41abc47aee']
});
// Exact SH89 source-only cache-key assertion repair; no runtime changes.
export const fqR01Frontend='1ea6e81aa2557fe165af13d353891d4c124fdcdf';
const fqR01Revision='44a639c315ba17b65f7faa347584d79bd11a062c';
const fqR01Fixtures=Object.freeze({
 'tests/owner-offer-scoring-r3.test.mjs':['f5f4d7aa239c2c766fa6f278b1863f52958c8ae6','532550c634e03b96d24dfc34a430b74cf0b89a5c']
});
// SH90 #443: exact locked runtime remains unchanged. Align legacy synthetic
// responses with the locked backend /api/session and /api/access contract;
// reuse the reviewed startup assertions and verify the candidate cache key.
export const sh90StartupFrontend='f04b50b74b158707753e28d4e94c23cb560ed943';
const sh90StartupRevision='8ea2650f7dee7fbb1d8263c0e3b6b18ee2bf8cf8';
const sh90StartupFixtures=Object.freeze({
 'tests/issue49-staging-check.test.mjs':['8a552e6748bd6a3c63d426eecf990e9f23b1dab0','2d287eed7854e8603c448ce8c7280a12f9e67ef6'],
 'tests/owner-offer-scoring-r3.test.mjs':['f5f4d7aa239c2c766fa6f278b1863f52958c8ae6','809277be0ab3788f5c2ae54c45d3d8472bbf87e9'],
 'tests/portal-contrast-accessibility-browser.test.mjs':['f01f5a5dd65a030be2db194a6e48851585b904ab','96551cd80738b7d76411b5dc73076b4f8d879360'],
 'tests/task12-role-robots.test.mjs':['931557323206b690a8fc5a0f5defd1b905fec8cf','845f4f0b7704c78824eca0673ff35c86ac4c1adf'],
 'tests/task1-create-form-browser.test.mjs':['f9279c4e7005da16ff2d5fdcca9fb87c7e4affb6','39d16be17684bd2225d3b0626a83e1382fb8be31']
});
// Stage 12 exact immutable pair: only ten reviewed test fixtures are corrected.
// Six historical/semantic repairs are stored outside tests; one timing repair observes actual DOM; three synthetic auth
// responses are the already-reviewed protected main blobs. No runtime changes.
export const stage12SourceFrontend='f4a52bcc9e7f77f60701f7446be67f300b7b91b9';
const stage12FixtureRevision='c2f23ee24d17acd159409ed3122f3673e6a6128e';
const stage12Fixtures=Object.freeze({
 "tests/feedback-deadline-issue173.test.mjs":["4d21fc495ed599cb8ed7a8971bbe07878a80968b","72b5dfb373dd87f4d12ff0e6654d3bd7b4ed2fa0","scripts/release/fixtures/stage12-sh91/feedback-deadline-issue173.test.mjs"],
 "tests/issue49-staging-check.test.mjs":["8a552e6748bd6a3c63d426eecf990e9f23b1dab0","e557e34e55abd0870340473be67d6077f75127ed","scripts/release/fixtures/stage12-sh91/issue49-staging-check.test.mjs"],
 "tests/lw-carrier-winner-only-sh71.test.mjs":["7a518ced5a965a9a503f7e7cf6eda6dd2638c110","98ae8de47f528cec4f675bbd7c44f3ab06d44b4d","scripts/release/fixtures/stage12-sh91/lw-carrier-winner-only-sh71.test.mjs"],
 "tests/owner-offer-scoring-r3.test.mjs":["a2b143be8f41f447068cafc1a541414047715168","b2e94aab4a0e2737d442aec70cb08685a9f71277","scripts/release/fixtures/stage12-sh91/owner-offer-scoring-r3.test.mjs"],
 "tests/owner-offer-status-clarity-sh70.test.mjs":["6e44ff6b4073fe3df4be7312b7800e166d9b7480","b7cca8933b2381b2fab86ba43b92755507ed14c3","scripts/release/fixtures/stage12-sh91/owner-offer-status-clarity-sh70.test.mjs"],
 "tests/portal-contrast-accessibility-browser.test.mjs":["f01f5a5dd65a030be2db194a6e48851585b904ab","96551cd80738b7d76411b5dc73076b4f8d879360"],
 "tests/qa011-role-ui.test.mjs":["75c0a1fc358f94be18c2f3eb5957f6094116759b","8a5b8dd92c16d8e92a0d2c144a7853084d11cf7d","scripts/release/fixtures/stage12-sh91/qa011-role-ui.test.mjs"],
 "tests/task1-create-form-browser.test.mjs":["f9279c4e7005da16ff2d5fdcca9fb87c7e4affb6","39d16be17684bd2225d3b0626a83e1382fb8be31"],
 "tests/task12-role-robots.test.mjs":["931557323206b690a8fc5a0f5defd1b905fec8cf","845f4f0b7704c78824eca0673ff35c86ac4c1adf"],
 "tests/task2-execution-robots.test.mjs":["a538d90dfaf0b93cc1ded4daf6be4a18ab6a6c2e","c27e1ee951311b41b49c2f0c5d760c4323812a8f"]
});
// Exact #467 isolated candidate on v97: historical tests match the reviewed SH91 fixture
// preimages. Only the nine actually failed fixture files plus the VED VM schedule hook
// are repaired. Served Staging byte assertions remain exact and are NOT overlaid.
export const isolated467Frontend='bf27f883c64f3594d1f1ce7545e181a0116e80a1';
// Native material commit: reviewed previous SH91 fixtures plus only the new VED VM fixture.
const isolated467FixtureRevision='1e896aa1710a62a477cd51b5812a169c3a28fcae';
const isolated467Fixtures=Object.freeze({
 "tests/feedback-deadline-issue173.test.mjs":["4d21fc495ed599cb8ed7a8971bbe07878a80968b","72b5dfb373dd87f4d12ff0e6654d3bd7b4ed2fa0","scripts/release/fixtures/stage12-sh91/feedback-deadline-issue173.test.mjs"],
 "tests/issue49-staging-check.test.mjs":["8a552e6748bd6a3c63d426eecf990e9f23b1dab0","e557e34e55abd0870340473be67d6077f75127ed","scripts/release/fixtures/stage12-sh91/issue49-staging-check.test.mjs"],
 "tests/lw-carrier-winner-only-sh71.test.mjs":["7a518ced5a965a9a503f7e7cf6eda6dd2638c110","98ae8de47f528cec4f675bbd7c44f3ab06d44b4d","scripts/release/fixtures/stage12-sh91/lw-carrier-winner-only-sh71.test.mjs"],
 "tests/owner-offer-scoring-r3.test.mjs":["a2b143be8f41f447068cafc1a541414047715168","b2e94aab4a0e2737d442aec70cb08685a9f71277","scripts/release/fixtures/stage12-sh91/owner-offer-scoring-r3.test.mjs"],
 "tests/owner-offer-status-clarity-sh70.test.mjs":["6e44ff6b4073fe3df4be7312b7800e166d9b7480","b7cca8933b2381b2fab86ba43b92755507ed14c3","scripts/release/fixtures/stage12-sh91/owner-offer-status-clarity-sh70.test.mjs"],
 "tests/portal-contrast-accessibility-browser.test.mjs":["f01f5a5dd65a030be2db194a6e48851585b904ab","96551cd80738b7d76411b5dc73076b4f8d879360"],
 "tests/qa011-role-ui.test.mjs":["75c0a1fc358f94be18c2f3eb5957f6094116759b","8a5b8dd92c16d8e92a0d2c144a7853084d11cf7d","scripts/release/fixtures/stage12-sh91/qa011-role-ui.test.mjs"],
 "tests/task1-create-form-browser.test.mjs":["f9279c4e7005da16ff2d5fdcca9fb87c7e4affb6","39d16be17684bd2225d3b0626a83e1382fb8be31"],
 "tests/task12-role-robots.test.mjs":["931557323206b690a8fc5a0f5defd1b905fec8cf","845f4f0b7704c78824eca0673ff35c86ac4c1adf"],
 "tests/ved-chat-list-reuse.test.mjs":["6aec5db541267c280a1a3c1693559c63391f3141","f58574d7a01ce8e82564464038aa6b8a94244339","scripts/release/fixtures/stage12-sh97/ved-chat-list-reuse.test.mjs"]
});
const repairFor=sha=>sha===isolated467Frontend?{revision:isolated467FixtureRevision,files:isolated467Fixtures}:sha===stage12SourceFrontend?{revision:stage12FixtureRevision,files:stage12Fixtures}:sha===sh90StartupFrontend?{revision:sh90StartupRevision,files:sh90StartupFixtures}:sha===repairedFrontend?{revision:fixtureRevision,files:fixtures}:sha===ownerEditorFrontend?{revision:ownerEditorRevision,files:ownerEditorFixtures}:sha===fqR01Frontend?{revision:fqR01Revision,files:fqR01Fixtures}:null;
// The task 2.5 complete suite also checks the historical Owner handoff.
const task25Frontend='57fd98d54f3962551cfa94e00d4089b8187a9ce5';
const task25HistoricalHandoff=Object.freeze({
 revision:'d7038cb9114f5b9931defaaeba65a5dd0e1d8c8d',
 files:Object.freeze({
  'tests/p0-two-button-codex.test.mjs':['e8fa3dd7ede4bcacac7abc3f4dbbaafe5d9facd1','32b5f393e3ffa452aeb1bc40aeead1312a13a118']
 })
});
// The complete suite runs both reviewed tests against the same immutable
// candidate. The contrast test still verifies its exact source and asset digests.
const stage12CompleteFrontend='1f1e84b959ddef51684f522e80f081692888a70b';
const stage12CompleteFixtures=Object.freeze({
 revision:'3ca258837072090be5e5283d2710cd4c801a2c61',
 files:Object.freeze({
  'tests/owner-offer-status-clarity-sh70.test.mjs':['6e44ff6b4073fe3df4be7312b7800e166d9b7480','184d73ee4c6f2decffb056f9e59d1300da9fff70'],
  'tests/portal-cabinet-contrast.test.mjs':['7a7061b07f3fef9c90e6f6727179cdd8133eb02a','45763c2357da3be25efce9bb9f821b55ea59dde9']
 })
});
// Reuse the reviewed session/access mocks for the immutable quota candidate.
// Its complete suite also uses the protected no-polling and contrast assertions.
const sh91QuotaFrontend='fca0c22ea9fa4f630dc72c3e4997a1cba9304e9a';
const sh91QuotaFixtureRevision='19f358f00e0e6a23632cc7b19f1e35e1a18751f2';
const sh91QuotaAuthTest='tests/sh91-quota-access-startup-browser.test.mjs';
const sh91QuotaOwnerPreviewTest='tests/owner-command-center-browser.test.mjs';
const sh91QuotaFixtureSources=Object.freeze({
 [sh91QuotaAuthTest]:'scripts/release/fixtures/sh91-quota/sh91-quota-access-startup-browser.test.mjs',
 [sh91QuotaOwnerPreviewTest]:'scripts/release/fixtures/sh91-quota/owner-command-center-browser.test.mjs'
});
const sh91QuotaCommonFixtures=Object.freeze({
 'tests/issue47-owner-cabinets.test.mjs':['305cc229a1796f8f06da25c0c49dbd58bd6318ea','a9e20041ecd72a9cfa56cba6b0a0b1a03ee1e4c9'],
 'tests/task1-create-form-browser.test.mjs':['f9279c4e7005da16ff2d5fdcca9fb87c7e4affb6','39d16be17684bd2225d3b0626a83e1382fb8be31'],
 'tests/task12-role-robots.test.mjs':['931557323206b690a8fc5a0f5defd1b905fec8cf','845f4f0b7704c78824eca0673ff35c86ac4c1adf']
});
const sh91QuotaRegressionFixtures=Object.freeze({revision:sh91QuotaFixtureRevision,files:sh91QuotaCommonFixtures});
const sh91QuotaCompleteFixtures=Object.freeze({
 revision:sh91QuotaFixtureRevision,
 files:Object.freeze({
  ...sh91QuotaCommonFixtures,
  'tests/issue49-staging-check.test.mjs':['8a552e6748bd6a3c63d426eecf990e9f23b1dab0','796ebc11befd7e2d037cc8f495a4802621358ca7'],
  'tests/lw-carrier-winner-only-sh71.test.mjs':['7a518ced5a965a9a503f7e7cf6eda6dd2638c110','7f2d443a33fdd80356b8709a026943a8e41a742e'],
  [sh91QuotaOwnerPreviewTest]:['19b2db7926f53a3a0db75a4c936107b34cb221d2','01cd146491894ce0b5746b949545cff4c2d263ea',sh91QuotaFixtureSources[sh91QuotaOwnerPreviewTest]],
  'tests/portal-cabinet-contrast.test.mjs':['45763c2357da3be25efce9bb9f821b55ea59dde9','f199ba62091cac415134cedfa536db4721ad6a5f'],
  'tests/portal-contrast-accessibility-browser.test.mjs':['f01f5a5dd65a030be2db194a6e48851585b904ab','96551cd80738b7d76411b5dc73076b4f8d879360'],
  [sh91QuotaAuthTest]:['4c63ebb19aea6bbda42177531e5d2e0e0dd83fec','498e9e4dedba025bf5337e6774e3631c64d80fd4',sh91QuotaFixtureSources[sh91QuotaAuthTest]]
 })
});
function scopedRepair(frontendSha,scope){
 if(scope==='complete-regression'&&frontendSha===task25Frontend)return task25HistoricalHandoff;
 if(scope==='complete-regression'&&frontendSha===stage12CompleteFrontend)return stage12CompleteFixtures;
 if(frontendSha===sh91QuotaFrontend)return scope==='complete-regression'?sh91QuotaCompleteFixtures:sh91QuotaRegressionFixtures;
 return repairFor(frontendSha);
}
export function expectedFixtureRepair(frontendSha,scope='regression'){
 const repair=scopedRepair(frontendSha,scope);return repair?{revision:repair.revision,files:Object.fromEntries(Object.entries(repair.files).map(([p,b])=>[p,b[1]]))}:null;
}
export function verifyFixtureRepair(frontendSha,proof){
 const expected=expectedFixtureRepair(frontendSha);
 if(!expected){check(proof===undefined||proof===null,'UNEXPECTED_FIXTURE_REPAIR');return;}
 check(proof&&Object.keys(proof).sort().join(',')==='files,revision'&&proof.revision===expected.revision&&
  Object.keys(proof.files||{}).sort().join(',')===Object.keys(expected.files).sort().join(',')&&
  Object.entries(expected.files).every(([p,sha])=>proof.files[p]===sha),'FIXTURE_REPAIR_RECEIPT_MISMATCH');
}
export function fixtureRepair(mode,candidate,frontendSha,trusted='.',scope='regression'){
 const git=(dir,...args)=>execFileSync('git',['-C',dir,...args],{encoding:'utf8'}).trim();
 check(['apply','verify'].includes(mode),'INVALID_FIXTURE_REPAIR_MODE');
 check(git(candidate,'rev-parse','HEAD')===frontendSha,'FIXTURE_REPAIR_SOURCE_MISMATCH');
 check(['regression','complete-regression'].includes(scope),'INVALID_FIXTURE_REPAIR_SCOPE');
 const expected=expectedFixtureRepair(frontendSha,scope), repair=scopedRepair(frontendSha,scope);
 const changed=()=>git(candidate,'diff','--name-only','HEAD','--').split('\n').filter(Boolean).sort();
 if(!expected){check(changed().length===0,'REGRESSION_SOURCE_MODIFIED');return null;}
 if(mode==='apply'){
  check(changed().length===0,'FIXTURE_REPAIR_DIRTY_SOURCE');
  git(trusted,'merge-base','--is-ancestor',repair.revision,'HEAD');
  for(const [path,[oldSha,newSha,sourcePath=path]] of Object.entries(repair.files)){
   const target=resolve(candidate,path);
   check(lstatSync(target).isFile()&&!lstatSync(target).isSymbolicLink(),'INVALID_FIXTURE_PATH');
   check(git(candidate,'rev-parse','HEAD:'+path)===oldSha,'ORIGINAL_FIXTURE_MISMATCH');
   check(sourcePath===path||((frontendSha===stage12SourceFrontend||frontendSha===isolated467Frontend)&&sourcePath==='scripts/release/fixtures/stage12-sh91/'+path.slice('tests/'.length))||
    (frontendSha===isolated467Frontend&&path==='tests/ved-chat-list-reuse.test.mjs'&&sourcePath==='scripts/release/fixtures/stage12-sh97/ved-chat-list-reuse.test.mjs')||
    (frontendSha===sh91QuotaFrontend&&sourcePath===sh91QuotaFixtureSources[path]),'UNAPPROVED_FIXTURE_SOURCE_PATH');
   check(git(trusted,'rev-parse',repair.revision+':'+sourcePath)===newSha,'REVIEWED_FIXTURE_MISMATCH');
   const bytes=execFileSync('git',['-C',trusted,'show',repair.revision+':'+sourcePath]);
   writeFileSync(target,bytes);
  }
 }
 check(changed().join(',')===Object.keys(repair.files).sort().join(','),'UNAPPROVED_REGRESSION_SOURCE_CHANGE');
 for(const [path,[,sha]] of Object.entries(repair.files))
  check(git(candidate,'hash-object',path)===sha,'FIXTURE_REPAIR_HASH_MISMATCH');
 return expected;
}
if(process.argv[1]&&resolve(process.argv[1])===resolve(import.meta.filename)){
 const [mode,candidate,frontendSha,trusted,scope]=process.argv.slice(2);
 console.log(JSON.stringify(fixtureRepair(mode,candidate,frontendSha,trusted,scope)));
}
