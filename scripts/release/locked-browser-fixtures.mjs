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
const repairFor=sha=>sha===sh90StartupFrontend?{revision:sh90StartupRevision,files:sh90StartupFixtures}:sha===repairedFrontend?{revision:fixtureRevision,files:fixtures}:sha===ownerEditorFrontend?{revision:ownerEditorRevision,files:ownerEditorFixtures}:sha===fqR01Frontend?{revision:fqR01Revision,files:fqR01Fixtures}:null;
// The task 2.5 complete suite also checks the historical Owner handoff.
const task25Frontend='57fd98d54f3962551cfa94e00d4089b8187a9ce5';
const task25HistoricalHandoff=Object.freeze({
 revision:'d7038cb9114f5b9931defaaeba65a5dd0e1d8c8d',
 files:Object.freeze({
  'tests/p0-two-button-codex.test.mjs':['e8fa3dd7ede4bcacac7abc3f4dbbaafe5d9facd1','32b5f393e3ffa452aeb1bc40aeead1312a13a118']
 })
});
function scopedRepair(frontendSha,scope){
 if(scope==='complete-regression'&&frontendSha===task25Frontend)return task25HistoricalHandoff;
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
  for(const [path,[oldSha,newSha]] of Object.entries(repair.files)){
   const target=resolve(candidate,path);
   check(lstatSync(target).isFile()&&!lstatSync(target).isSymbolicLink(),'INVALID_FIXTURE_PATH');
   check(git(candidate,'rev-parse','HEAD:'+path)===oldSha,'ORIGINAL_FIXTURE_MISMATCH');
   check(git(trusted,'rev-parse',repair.revision+':'+path)===newSha,'REVIEWED_FIXTURE_MISMATCH');
   const bytes=execFileSync('git',['-C',trusted,'show',repair.revision+':'+path]);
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
