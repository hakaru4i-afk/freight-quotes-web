import assert from 'node:assert/strict';
import {task25} from './locked-qa-task25.mjs';

// Input/entry digests from rebuilding the unchanged pinned Backend with the
// reviewed QA-only transformation. Old entry reproduced the deployed source.
export const seedUpgrade = Object.freeze({
  id:'38fc05a6-19ab-4326-9738-e851fdd8a856',
  before:Object.freeze({version:1,bundle:'40df1319bee1a9d1246df200f98145de3e269d77ef36f9277b35e08a53a37d9c',
    entry:'91d82f0851da0bb8ff0ef203450eeca2196052996beb0324687d535bdb2bcc1b',
    input:'6cdc0775b8dfe006ab00ff2ab0ecce4ed89fd52216f856f8b5242d6975899705'}),
  after:Object.freeze({version:2,
    entry:'bcc7939ca0f773d95affba438caeda49bb8492e5977d2035a15b43f83d5bc62b',
    input:'4fa3da6248db8ff9dbad5850cafdaea34a3212360253f128a83748d6b8a9b2e3'}),
  config:'c763bbdc70830ca35a00587d5a4d6486f5b137445812d4e349ce3f5604d1729c'
});
export const followupUpgrade=Object.freeze({
  id:seedUpgrade.id,
  before:Object.freeze({...seedUpgrade.after,bundle:'5e4becb57031bd24d4b09a9e22caf1929b73e3181f77b3ea1219c58eec158dfe'}),
  after:Object.freeze({version:3,
    entry:'8b34a790147335539512c39c38d0e02f38647aa712051683fb87fa8767d0db2a',
    input:'95dc188ce6496edc081f5c13b096b18df95e4884e1f1fd6418ba0cbc49544e5d'}),
  config:seedUpgrade.config
});
const sha=/^[a-f0-9]{64}$/;
export function task25UpgradeForProof(p) {
  return [seedUpgrade,followupUpgrade].find(x=>p?.sourceCommit===task25.backendSha &&
    p.qaInputSha256===x.after.input && p.entrySha256===x.after.entry && p.configSha256===x.config);
}
export function upgradeBaseline(m,transition) {
  return m?.slug===task25.api && m.id===transition.id && m.version===transition.before.version &&
    m.status==='ACTIVE' && m.verify_jwt===false && m.ezbr_sha256===transition.before.bundle;
}
export function isSeedUpgradeProof(p) {
  return task25UpgradeForProof(p)===seedUpgrade;
}
export function isSeedBaseline(m) {
  return upgradeBaseline(m,seedUpgrade);
}
function identity(r, phase, bundle) {
  const d={project:task25.project,function:task25.api,id:seedUpgrade.id,version:phase.version,bundle};
  assert.deepEqual(r.deployment,d,'TASK25_SEED_TRANSITION_DEPLOYMENT_MISMATCH');
  const p=r.activeRuntimePair;
  assert.deepEqual([r.version,r.bundle,r.qaInputSha256,r.qaEntrySha256,p.apiVersion,p.apiBundleSha256,p.apiDeploymentId],
    [phase.version,bundle,phase.input,phase.entry,phase.version,bundle,[task25.project,seedUpgrade.id,phase.version].join('_')],
    'TASK25_SEED_TRANSITION_IDENTITY_MISMATCH');
}
function upgradeReceipt(original,next,bundle,observedAt) {
  return {...original,observedAt,version:next.version,bundle,qaInputSha256:next.input,qaEntrySha256:next.entry,
    deployment:{...original.deployment,version:next.version,bundle},
    activeRuntimePair:{...original.activeRuntimePair,apiVersion:next.version,apiBundleSha256:bundle,
      apiDeploymentId:[task25.project,seedUpgrade.id,next.version].join('_')}};
}
export function reconstructSeedV2Runtime(original) {
  const {before,after}=seedUpgrade;
  identity(original,before,before.bundle);
  return upgradeReceipt(original,after,followupUpgrade.before.bundle,original.observedAt);
}
export function verifySeedUpgradeRuntime(original,current) {
  const useFollowup=current.version===followupUpgrade.after.version;
  const {before,after}=useFollowup?followupUpgrade:seedUpgrade;
  const from=useFollowup?reconstructSeedV2Runtime(original):original;
  assert.ok(sha.test(current.bundle) && current.bundle!==before.bundle &&
    (!useFollowup||current.bundle!==seedUpgrade.before.bundle),'TASK25_SEED_TRANSITION_BUNDLE_REQUIRED');
  identity(from,before,before.bundle);
  identity(current,after,current.bundle);
  // Only duplicated deployment fields may differ; other bindings stay exact.
  assert.deepEqual(current,upgradeReceipt(from,after,current.bundle,current.observedAt),'TASK25_SEED_TRANSITION_UNRELATED_CHANGE');
}
