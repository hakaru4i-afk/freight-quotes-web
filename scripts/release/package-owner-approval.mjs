// Verify an explicit, fresh Owner decision for the immutable package already checked by A-04.
// No network write, new credential, publication or self-approval.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const sha40=/^[a-f0-9]{40}$/;
const sha64=/^[a-f0-9]{64}$/;
const id=/^[1-9][0-9]{0,15}$/;
export const ownerId=349383214;
export const ownerLogin='hakaru4i-afk';
export const repository='hakaru4i-afk/freight-quotes-web';
export const digest=b=>createHash('sha256').update(b).digest('hex');
export function inventoryDigest(files){
 assert.ok(files instanceof Map&&files.size>0,'PACKAGE_APPROVAL_EMPTY_INVENTORY');
 const entries=[...files].map(([p,b])=>{
  assert.ok(typeof p==='string'&&p&&p.split('/').every(x=>x&&x!=='.'&&x!=='..')&&Buffer.isBuffer(b),'PACKAGE_APPROVAL_INVALID_ENTRY');
  return [p,digest(b)];
 });
 return digest(JSON.stringify(entries.sort(([a],[b])=>a.localeCompare(b))));
}
export function validateChallenge(c){
 assert.ok(c?.repository===repository&&id.test(c.runId||'')&&id.test(c.attempt||'')&&id.test(c.issue||''),'PACKAGE_APPROVAL_CONTEXT');
 for(const key of ['workflowSha','frontendSha','backendSha'])assert.match(c[key]||'',sha40,'PACKAGE_APPROVAL_SHA:'+key);
 for(const key of ['inventorySha256','baselineSha256'])assert.match(c[key]||'',sha64,'PACKAGE_APPROVAL_DIGEST:'+key);
 assert.match(c.version||'',/^SH-\d{2}\.\d{2}\.\d+ v$/,'PACKAGE_APPROVAL_VERSION');
 assert.ok(Number.isSafeInteger(c.issuedAt)&&c.issuedAt>0,'PACKAGE_APPROVAL_ISSUED_AT');
 return c;
}
export function approvalText(c){
 validateChallenge(c);
 return `APPROVE PACKAGE ${c.version} RUN=${c.runId}/${c.attempt} ISSUE=${c.issue} WORKFLOW=${c.workflowSha} FRONTEND=${c.frontendSha} BACKEND=${c.backendSha} BASELINE=${c.baselineSha256} SHA256=${c.inventorySha256}`;
}
export function checkChallenge(c,now){
 validateChallenge(c);
 assert.ok(Number.isSafeInteger(now)&&now>=c.issuedAt&&now-c.issuedAt<=20*60*1000,'PACKAGE_APPROVAL_EXPIRED');
}
export function validatePackage(c,files,manifest,liveBaselineSha,now){
 checkChallenge(c,now);
 assert.equal(liveBaselineSha,c.baselineSha256,'PACKAGE_APPROVAL_BASELINE_CHANGED');
 assert.equal(inventoryDigest(files),c.inventorySha256,'PACKAGE_APPROVAL_BYTES_CHANGED');
 const served=JSON.parse(files.get('production-release-manifest.json').toString('utf8'));
 assert.deepEqual(served,manifest,'PACKAGE_APPROVAL_MANIFEST_MISMATCH');
 assert.equal(manifest.environment,'production');
 assert.equal(manifest.publicationState,'PUBLISHED');
 assert.equal(manifest.businessVersion,c.version,'PACKAGE_APPROVAL_VERSION_CHANGED');
 assert.equal(manifest.frontendSourceCommit,c.frontendSha,'PACKAGE_APPROVAL_FRONTEND_CHANGED');
 assert.equal(manifest.backendSourceCommit,c.backendSha,'PACKAGE_APPROVAL_BACKEND_CHANGED');
 assert.deepEqual(manifest.actions,{runId:c.runId,attempt:c.attempt,workflowSha:c.workflowSha},'PACKAGE_APPROVAL_RUN_CHANGED');
 return true;
}
export function verifyOwnerComment(c,comment,now){
 checkChallenge(c,now);
 if(!comment||comment.user?.id!==ownerId||comment.user?.login!==ownerLogin||comment.user?.type!=='User'||comment.performed_via_github_app!=null)return false;
 if(!Number.isSafeInteger(comment.id)||comment.id<=0||comment.author_association!=='OWNER')return false;
 if(comment.issue_url!==`https://api.github.com/repos/${repository}/issues/${c.issue}`||comment.body!==approvalText(c))return false;
 const created=Date.parse(comment.created_at||'');
 if(!Number.isFinite(created)||created<=c.issuedAt||created>now||comment.updated_at!==comment.created_at)return false;
 return true;
}
export function selectApproval(c,comments,now){
 assert.ok(Array.isArray(comments),'PACKAGE_APPROVAL_INVALID_PROVIDER_DATA');
 const matches=comments.filter(x=>verifyOwnerComment(c,x,now));
 assert.ok(matches.length<=1,'PACKAGE_APPROVAL_DUPLICATE_DECISION');
 return matches[0]??null;
}
