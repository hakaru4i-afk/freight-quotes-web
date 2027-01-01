// Exact P001 source-review registration only. Never authorizes Staging,
// Production, API, DB or Storage effects. Native Owner declares real dashboard
// observations; not a provider API response, not a fabricated reservation.
import {createHash} from 'node:crypto';
import {inspectProductionSources} from './production-review-inventory.mjs';
import {manifestIdentity,verifyReviewedSource} from './a04-release-contract.mjs';
import {validateFrontendPlan,readCurrentSite} from './locked-release.mjs';
import {tree} from './production-promotion-audit.mjs';
const hash=x=>createHash('sha256').update(x).digest('hex');
const hex=/^(?!0{64}$)[a-f0-9]{64}$/;
const integer=n=>Number.isSafeInteger(n)&&n>=0;
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join(',')===[...keys].sort().join(',');
const check=(ok,reason)=>{if(!ok)throw Error('P001_REGISTRATION_'+reason);};
const age=15*60*1000;
const caps=Object.freeze({'source-witness':65536,'runtime-receipt':65536,'runtime-pages':65536,'source-review-report':4194304+65536});
export const registrationArtifactBytes=Object.values(caps).reduce((a,b)=>a+b,0);
export const p001Lock=Object.freeze({frontendSha:'e30df3503b8ec6d5c80009e3351059d057d12ca9',backendSha:'6cddebe066eebe6d1c07876d7349eae9acf023d2'});
export function verifyRegistrationBudget(raw,subject,now=Date.now()){
 check(typeof raw==='string'&&Buffer.byteLength(raw)<=8192,'BUDGET_INPUT');
 let doc;try{doc=JSON.parse(raw);}catch{check(false,'BUDGET_JSON');}
 const subjectSha256=hash(JSON.stringify(subject));
 check(exact(doc,['schemaVersion','kind','subjectSha256','spendCapMicros','spendCapObservationSha256','meters'])&&
  doc.schemaVersion===1&&doc.kind==='owner-dashboard-observation'&&doc.subjectSha256===subjectSha256&&
  doc.spendCapMicros===0&&hex.test(doc.spendCapObservationSha256??'')&&Array.isArray(doc.meters)&&doc.meters.length===2,'BUDGET_SCOPE');
 const rows=new Map(doc.meters.map(row=>[row?.name,row]));let expires=Infinity;
 const expected={'github-hosted-minutes':0,'github-artifact-bytes':registrationArtifactBytes};
 for(const [name,planned] of Object.entries(expected)){
  const row=rows.get(name);
  check(exact(row,['name','includedRemaining','plannedUpperBound','observedAt','periodEndsAt','observationSha256'])&&integer(row.includedRemaining)&&
   row.plannedUpperBound===planned&&row.includedRemaining>=planned&&hex.test(row.observationSha256??''),'BUDGET_METER');
  const observed=Date.parse(row.observedAt),period=Date.parse(row.periodEndsAt);
  check(Number.isFinite(observed)&&observed<=now&&now-observed<age&&period>now,'BUDGET_STALE');
  expires=Math.min(expires,observed+age,period);
 }
 return {kind:'p001-registration-quota',subjectSha256,expiresAt:expires,caps,spendCapMicros:0,productionAuthorized:false};
}
export function verifyRegistrationAllocation(receipt,kind,bytes,now=Date.now()){
 check(exact(receipt,['kind','subjectSha256','expiresAt','caps','spendCapMicros','productionAuthorized'])&&
  receipt.kind==='p001-registration-quota'&&hex.test(receipt.subjectSha256??'')&&integer(receipt.expiresAt)&&
  receipt.expiresAt-now>=60000&&receipt.spendCapMicros===0&&receipt.productionAuthorized===false&&
  exact(receipt.caps,Object.keys(caps))&&Object.keys(caps).every(k=>receipt.caps[k]===caps[k])&&
  Object.hasOwn(caps,kind)&&integer(bytes)&&bytes>0&&bytes<=caps[kind]-(kind==='source-review-report'?65536:kind==='runtime-pages'?57344:1024),'ALLOCATION');
 return true;
}

export const registrationNames=Object.freeze({'runtime-receipt':'registration-runtime-receipt','runtime-pages':'registration-runtime-pages','source-review-report':'registration-source-report','source-witness':'mac-prehost-evidence'});
export function registrationArtifactInventory(items,run,now,{includeWitness=true}={}){
  const kinds=Object.keys(registrationNames).filter(k=>includeWitness||k!=='source-witness');
  check(Array.isArray(items)&&items.length===kinds.length&&new Set(items.map(x=>x?.id)).size===kinds.length&&
    new Set(items.map(x=>x?.name)).size===kinds.length,'ARTIFACT_INVENTORY');
  const result={};let total=0;
  for(const kind of kinds){
    const a=items.find(x=>x?.name===registrationNames[kind]);const origin=a?.workflow_run;
    check(a&&integer(a.id)&&a.id>0&&a.expired===false&&integer(a.size_in_bytes)&&a.size_in_bytes>0&&a.size_in_bytes<=caps[kind]&&
      /^sha256:[a-f0-9]{64}$/.test(a.digest??'')&&origin?.id===run.id&&origin.head_sha===run.head_sha&&
      origin.head_branch===run.head_branch&&origin.repository_id===1437417858&&origin.head_repository_id===1437417858&&
      Date.parse(a.created_at)>=Date.parse(run.run_started_at)&&Date.parse(a.created_at)<=now&&(run.status!=='completed'||Date.parse(a.created_at)<=Date.parse(run.updated_at))&&
      Date.parse(a.expires_at)>now,'ARTIFACT_IDENTITY');
    total+=a.size_in_bytes;
    result[kind]={id:a.id,name:a.name,digest:a.digest,bytes:a.size_in_bytes,createdAt:a.created_at,expiresAt:a.expires_at};
  }
  check(total<=registrationArtifactBytes,'ARTIFACT_SUM');
  return result;
}
// Run by the immutable reviewed native controller, with source read solely
// through Git tree/blob objects. The accepted registration contract is read
// from the independently pinned subject, not executed as candidate code.
export async function registrationInventoryReport(source,review,evidence,{readSite=readCurrentSite,inspect=inspectProductionSources,treeRead=tree}={}){
  check(Buffer.isBuffer(evidence)&&hash(evidence)===review?.reviewEvidenceSha256,'REPORT_REVIEW_EVIDENCE');
  validateFrontendPlan(p001Lock,review);
  const live=await readSite();
  const report=await inspect({source,lock:p001Lock,readSite});
  check(report.status==='SOURCE_INVENTORY_ONLY'&&report.productionAuthorized===false&&
    report.baseline.manifestSha256===manifestIdentity(live),'REPORT_BASELINE');
  verifyReviewedSource(treeRead(source,review.baseline.frontendSha),treeRead(source,p001Lock.frontendSha),review,live,p001Lock);
  check(manifestIdentity(await readSite())===report.baseline.manifestSha256,'REPORT_DRIFT');
  return Buffer.from(JSON.stringify({...report,registrationSourceOnly:true,stagingAuthorized:false,productionAuthorized:false})+'\n');
}
