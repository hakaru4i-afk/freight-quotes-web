// Protected source review. The review document is read from the immutable
// workflow checkout, never from the proposed publishable candidate.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {realpathSync} from 'node:fs';
import {auditFullSource,sourceInventory,isPublishedSource,isUnclassifiedSource} from './a04-inventory.mjs';
import {readFiles} from './locked-pages-assets.mjs';
import {validateLock} from './locked-release.mjs';
const sha40=/^[a-f0-9]{40}$/;
const sha64=/^[a-f0-9]{64}$/;
const identity=/^100644:[a-f0-9]{40}$/;
const sha256=b=>createHash('sha256').update(b).digest('hex');
const canonical=value=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonical(value[k])])):value;
export const manifestIdentity=manifest=>sha256(JSON.stringify(canonical(manifest)));
const gitBlob=bytes=>'100644:'+createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
const checkIdentity=value=>value===null||typeof value==='string'&&identity.test(value);
const evidence=value=>typeof value==='string'&&value.trim()===value&&value.length>=8;
function uniqueRules(rows,kind){
 assert.ok(Array.isArray(rows),'A04_CONTRACT_RULES_REQUIRED:'+kind);
 const result=new Map();
 for(const row of rows){
  assert.ok(row&&(kind==='pairs'?!row.path?.startsWith('test/')&&(isPublishedSource(row.path)||isPublishedSource('test/'+row.path)):kind==='excluded'?isUnclassifiedSource(row.path):isPublishedSource(row.path))&&!result.has(row.path),'A04_INVALID_OR_DUPLICATE_RULE:'+kind);
  assert.ok(evidence(row.evidence),'A04_RULE_EVIDENCE_REQUIRED:'+row.path);
  const fields=kind==='pairs'?['root','stage']:['before','after'];
  assert.ok(fields.every(k=>Object.hasOwn(row,k)&&checkIdentity(row[k])),'A04_RULE_IDENTITY_INVALID:'+row.path);
  if(kind==='excluded')assert.ok(row.before!==null||row.after!==null,'A04_REDUNDANT_RULE:'+row.path);
  else assert.notEqual(row[fields[0]],row[fields[1]],'A04_REDUNDANT_RULE:'+row.path);
  if(kind==='pairs')assert.ok(!row.path.startsWith('test/'),'A04_INVALID_LOGICAL_PATH:'+row.path);
  result.set(row.path,row);
 }
 return result;
}
export function bindReviewedContract(document,manifest,lock){
 assert.ok(document?.schemaVersion===1&&evidence(document.reviewRef)&&sha64.test(document.reviewEvidenceSha256||''),'A04_REVIEW_DOCUMENT_REQUIRED');
 assert.ok(sha40.test(manifest?.frontendSourceCommit||'')&&sha40.test(manifest?.backendSourceCommit||'')&&manifest?.environment==='production'&&manifest?.publicationState==='PUBLISHED','A04_BASELINE_IDENTITY_REQUIRED');
 assert.ok(sha40.test(lock?.frontendSha||'')&&sha40.test(lock?.backendSha||''),'A04_CANDIDATE_IDENTITY_REQUIRED');
 assert.deepEqual(document.baseline,{frontendSha:manifest.frontendSourceCommit,backendSha:manifest.backendSourceCommit,manifestSha256:manifestIdentity(manifest)},'A04_REVIEW_BASELINE_CHANGED');
 assert.deepEqual(document.candidate,{frontendSha:lock.frontendSha,backendSha:lock.backendSha},'A04_REVIEW_CANDIDATE_CHANGED');
 return {changes:uniqueRules(document.changes,'changes'),pairs:uniqueRules(document.pairs,'pairs'),excluded:uniqueRules(document.excluded??[],'excluded')};
}
export function verifyReviewedSource(before,after,document,manifest,lock){
 const report=auditFullSource(before,after,bindReviewedContract(document,manifest,lock));
 if(report.status!=='PASS_INVENTORY_ONLY')throw Object.assign(Error('A04_UNREVIEWED_SOURCE:'+JSON.stringify(report.failures)),{code:'A04_UNREVIEWED_SOURCE',report});
 return report;
}
export function verifyBuilderInput(after,files){
 const expected=sourceInventory(after);
 assert.deepEqual([...files.keys()].sort(),[...expected.keys()].sort(),'A04_BUILDER_INVENTORY_MISMATCH');
 for(const [path,bytes] of files){
  assert.ok(Buffer.isBuffer(bytes)&&expected.get(path)===gitBlob(bytes),'A04_BUILDER_SOURCE_MISMATCH:'+path);
 }
 return expected.size;
}
export function productionReviewPaths(lock){
 const {frontendSha,backendSha}=validateLock(lock);
 const directory=`release/production-reviews/${frontendSha}/${backendSha}`;
 return {contract:`${directory}/contract.json`,evidence:`${directory}/evidence.md`,draft:`${directory}/draft.json`};
}
// Select only the locked pair's review from the trusted workflow commit.
export function readProtectedReview(workflowRoot,workflowSha,lock){
 assert.ok(sha40.test(workflowSha||''),'A04_WORKFLOW_IDENTITY_REQUIRED');
 const git=(...args)=>execFileSync('git',['-C',workflowRoot,...args],{encoding:'utf8',maxBuffer:32*1024*1024,stdio:['ignore','pipe','pipe']});
 assert.equal(git('rev-parse','HEAD').trim(),workflowSha,'A04_WORKFLOW_CHECKOUT_MISMATCH');
 const paths=productionReviewPaths(lock);
 let doc,proof;
 try{
  doc=JSON.parse(git('show',`${workflowSha}:${paths.contract}`));
  proof=execFileSync('git',['-C',workflowRoot,'show',`${workflowSha}:${paths.evidence}`],{maxBuffer:32*1024*1024,stdio:['ignore','pipe','pipe']});
 }catch{throw Error('PRODUCTION_REVIEW_MISSING_OR_INVALID_FOR_PAIR');}
 assert.ok(proof.length>0&&sha256(proof)===doc.reviewEvidenceSha256,'A04_REVIEW_EVIDENCE_DIGEST_MISMATCH');
 return doc;
}
export function requireReviewedBuilderInput({workflowRoot,workflowSha,source,before,after,manifest,lock}){
 assert.notEqual(realpathSync(workflowRoot),realpathSync(source),'A04_REVIEW_MUST_BE_OUTSIDE_CANDIDATE');
 const doc=readProtectedReview(workflowRoot,workflowSha,lock);
 const report=verifyReviewedSource(before,after,doc,manifest,lock);
 return {...report,builderAssets:verifyBuilderInput(after,readFiles(source)),reviewRef:doc.reviewRef,
  ...(Object.hasOwn(doc,'pairedApplication')?{pairedApplication:doc.pairedApplication}:{})};
}
