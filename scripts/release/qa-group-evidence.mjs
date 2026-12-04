// Reviewed routing of original receipts to the group that actually produced them.
// Unknown files never inherit PASS from a broad filename fallback.
import assert from 'node:assert/strict';
import {qaGroupDependencies,qaReceiptDependencies,planGroupRetry} from './qa-impact-plan.mjs';
export const qaGroups=Object.freeze(Object.keys(qaGroupDependencies));
export function evidenceGroup(file){
 if(/^nov14-(published|ordinary)\/browser-results-[\w-]+\.json$/.test(file))return 'NOV14';
 const exact={
  'isolated-rc/business-api-real.json':'BUSINESS_API',
  'isolated-rc/security-gate-real.json':'SECURITY',
  'isolated-rc/site-audit-real.json':'SITE_AUDIT',
  'isolated-rc/issue99-real-performance.json':'API_PERFORMANCE',
  'isolated-rc/previous-production-ui-compatibility.json':'PREVIOUS_UI_COMPATIBILITY',
  'isolated-rc/browser-results-all-cabinet-read.json':'CABINET_MATRIX',
  'isolated-rc/browser-results-all-cabinet-smoke.json':'CABINET_READ',
  'isolated-rc/browser-results-owner-alignment.json':'OWNER_ALIGNMENT',
  'isolated-rc/browser-results-owner-cabinet-read.json':'TENDER_PDF',
  'isolated-rc/business-fixture-preflight.json':'CARRIER_PREFLIGHT'
 };
 if(Object.hasOwn(exact,file))return exact[file];
 const m=/^isolated-rc\/browser-results-([\w-]+)-(matrix-retry|mode-matrix|create|bid-csv|bid-xlsx|select|accept|tracking|ved-work|logistic-document|ved-verify|logistic-security)\.json$/.exec(file);
 if(m){
  const phases={'matrix-retry':'CABINET_MATRIX','mode-matrix':'MODE_MATRIX',create:'REQUEST_CREATE','bid-csv':'BID_CSV','bid-xlsx':'BID_XLSX',select:'SELECTION',accept:'CARRIER_ACCEPT',tracking:'CARRIER_TRACK','ved-work':'VED_WORK','logistic-document':'LOGISTIC_DOCUMENT','ved-verify':'VED_VERIFY','logistic-security':'LOGISTIC_SECURITY'};
  return phases[m[2]];
 }
 throw Error('UNKNOWN_GROUP_RECEIPT:'+file);
}
export function reconcileGroups(baseOutcomes,retryOutcomes,plan){
 for(const x of [baseOutcomes,retryOutcomes])assert.deepEqual(Object.keys(x).sort(),[...qaGroups].sort(),'QA_GROUP_COVERAGE_MISMATCH');
 const expected=planGroupRetry(baseOutcomes,{samePair:true,sameRuntime:true,sameHarness:true,validationProbe:plan.reason==='explicit-read-only-validation-probe',invalidatedGroups:plan.reuse?.invalidated??[]});
 assert.equal(plan.reason,expected.reason,'QA_RETRY_REASON_CHANGED');
 assert.deepEqual(plan.retry,expected.retry,'QA_RETRY_PLAN_CHANGED');
 assert.deepEqual(plan.carry,expected.carry,'QA_CARRY_PLAN_CHANGED');
 assert.ok(plan.retry.length&&plan.carry.length,'QA_TWO_SOURCE_COVERAGE_REQUIRED');
 for(const name of plan.retry)assert.equal(retryOutcomes[name],'success','QA_RETRY_NOT_PASSED:'+name);
 for(const name of plan.carry){
  assert.equal(baseOutcomes[name],'success','QA_CARRIED_NOT_PASSED:'+name);
  assert.equal(retryOutcomes[name],'skipped','QA_UNEXPECTED_RETRY:'+name);
 }
 return Object.fromEntries(qaGroups.map(name=>[name,plan.retry.includes(name)?'retry':'base']));
}
export function verifyGroupProvenance(sources,groupSources){
 assert.ok(Array.isArray(sources)&&sources.length===2,'QA_SOURCE_COUNT');
 assert.deepEqual(Object.keys(groupSources).sort(),[...qaGroups].sort(),'QA_GROUP_COVERAGE_MISMATCH');
 assert.ok(Object.values(groupSources).every(x=>x==='base'||x==='retry'),'QA_UNKNOWN_GROUP_SOURCE');
 const retry=qaGroups.filter(n=>groupSources[n]==='retry'),carry=qaGroups.filter(n=>groupSources[n]==='base');
 assert.ok(retry.length&&carry.length,'QA_TWO_SOURCE_COVERAGE_REQUIRED');
 // Fixture-dependent evidence must come from the same execution.
 for(const [name,deps] of Object.entries(qaReceiptDependencies))for(const dep of deps)assert.equal(groupSources[name],groupSources[dep],'QA_DEPENDENCY_SOURCE_MISMATCH:'+name);
 for(const source of sources)assert.deepEqual(source.groups,qaGroups.filter(n=>groupSources[n]===source.scope),'QA_SOURCE_GROUP_MISMATCH');
 return true;
}
