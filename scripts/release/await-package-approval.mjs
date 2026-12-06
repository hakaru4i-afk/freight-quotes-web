// Existing Owner release job only. Read-only GitHub API; no approval is created by this script.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {approvalText,checkChallenge,selectApproval,validateChallenge,validatePackage,verifyOwnerComment,repository,ownerId,ownerLogin} from './package-owner-approval.mjs';
const api='https://api.github.com';
export function parseGateReport(log){
 const rows=log.split(/\r?\n/).filter(l=>l.startsWith('A04_FINAL_PACKAGE_PASS '));
 assert.equal(rows.length,1,'PACKAGE_APPROVAL_GATE_REPORT_REQUIRED');
 const report=JSON.parse(rows[0].slice('A04_FINAL_PACKAGE_PASS '.length));
 assert.equal(report.status,'PASS_FINAL_PACKAGE');
 assert.ok(Number.isSafeInteger(report.checked)&&report.checked>0,'PACKAGE_APPROVAL_GATE_COUNT');
 return report;
}
export function requireOwnerRun(env){
 assert.ok(env.GITHUB_REPOSITORY===repository&&env.GITHUB_EVENT_NAME==='workflow_dispatch'&&env.GITHUB_REF==='refs/heads/main'&&env.GITHUB_ACTOR===ownerLogin&&env.GITHUB_TRIGGERING_ACTOR===ownerLogin&&env.GITHUB_ACTOR_ID===String(ownerId),'PACKAGE_APPROVAL_NOT_OWNER_RUN');
}
export function makeChallenge(env,report,manifest,baselineSha256,issuedAt,issue){
 requireOwnerRun(env);
 const c=validateChallenge({repository,runId:env.GITHUB_RUN_ID,attempt:env.GITHUB_RUN_ATTEMPT,issue,workflowSha:env.GITHUB_SHA,frontendSha:report.frontendSha,backendSha:report.backendSha,inventorySha256:report.inventorySha256,version:manifest.businessVersion,baselineSha256,issuedAt});
 assert.equal(report.checked,env.PACKAGE_FILE_COUNT,'PACKAGE_APPROVAL_GATE_COUNT_MISMATCH');
 return c;
}
export async function fetchComments(c,fetcher=fetch,token){
 validateChallenge(c);
 assert.ok(typeof token==='string'&&token.length>0,'PACKAGE_APPROVAL_TOKEN_REQUIRED');
 const all=[];
 for(let page=1;page<=10;page++){
  const url=new URL(`${api}/repos/${repository}/issues/${c.issue}/comments`);
  url.searchParams.set('since',new Date(c.issuedAt).toISOString());url.searchParams.set('per_page','100');url.searchParams.set('page',String(page));
  const response=await fetcher(url,{headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'},redirect:'error',signal:AbortSignal.timeout(10000)});
  assert.ok(response.ok,'PACKAGE_APPROVAL_PROVIDER_HTTP_'+response.status);
  const rows=await response.json();assert.ok(Array.isArray(rows)&&rows.length<=100,'PACKAGE_APPROVAL_INVALID_PROVIDER_DATA');
  all.push(...rows);if(rows.length<100)return all;
 }
 throw Error('PACKAGE_APPROVAL_PROVIDER_PAGINATION_LIMIT');
}
export async function waitForDecision(c,readComments,{clock=Date.now,pause=ms=>new Promise(done=>setTimeout(done,ms)),maxWaitMs=12*60*1000}={}){
 const start=clock();checkChallenge(c,start);
 while(clock()-start<=maxWaitMs){
  const rows=await readComments();const now=clock();checkChallenge(c,now);
  assert.ok(now-start<=maxWaitMs,'PACKAGE_APPROVAL_WAIT_TIMEOUT');
  const approved=selectApproval(c,rows,now);if(approved)return approved;
  await pause(10000);
 }
 throw Error('PACKAGE_APPROVAL_WAIT_TIMEOUT');
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===resolve(process.argv[1])){
 try{
  const [mode,root,rollback,reportPath,statePath]=process.argv.slice(2),env=process.env;
  requireOwnerRun(env);
  assert.ok(['wait','verify'].includes(mode)&&root&&rollback&&reportPath&&statePath,'PACKAGE_APPROVAL_INPUT_REQUIRED');
  const {readPackage,frozenBuildTime}=await import('./a04-package-gate.mjs');
  const {readCurrentSite,readLock}=await import('./locked-release.mjs');
  const {manifestIdentity}=await import('./a04-release-contract.mjs');
  const {live}=await import('./locked-pages-assets.mjs');
  const readJson=p=>JSON.parse(readFileSync(p,'utf8'));
  const files=readPackage(root),manifest=readJson(join(root,'production-release-manifest.json'));
  const baseline=readJson(join(rollback,'production-release-manifest.json'));
  const report=parseGateReport(readFileSync(reportPath,'utf8'));
  const lock=readLock();assert.equal(report.frontendSha,lock.frontendSha);assert.equal(report.backendSha,lock.backendSha);
  const baselineSha=manifestIdentity(baseline);
  const issue=env.PACKAGE_APPROVAL_ISSUE;
  const context={...env,PACKAGE_FILE_COUNT:files.size};
  const c=mode==='wait'?makeChallenge(context,report,manifest,baselineSha,Date.now(),issue):readJson(statePath).challenge;
  const expected=makeChallenge(context,report,manifest,baselineSha,c.issuedAt,issue);
  assert.deepEqual(c,expected,'PACKAGE_APPROVAL_CONTEXT_CHANGED');
  const verifyLive=async()=>{
   const observed=manifestIdentity(await readCurrentSite());
   frozenBuildTime(env.RELEASE_PACKAGE_TIME);
   assert.equal(manifest.publishedAt,env.RELEASE_PACKAGE_TIME,'PACKAGE_APPROVAL_PACKAGE_TIME_CHANGED');
   const actual=readPackage(root);
   assert.ok((await live('test/active-runtime-pair.json')).equals(actual.get('test/active-runtime-pair.json')),'PACKAGE_APPROVAL_STAGING_CHANGED');
   validatePackage(c,actual,manifest,observed,Date.now());
  };
  await verifyLive();
  const read=()=>fetchComments(c,fetch,env.GH_TOKEN);
  if(mode==='wait'){
   const instructions='Exact package approval required. Add this exact line as a new comment (do not edit an old comment):\n'+approvalText(c)+'\nhttps://github.com/'+repository+'/issues/'+c.issue+'\n';
   console.log(instructions);if(env.GITHUB_STEP_SUMMARY){const {appendFileSync}=await import('node:fs');appendFileSync(env.GITHUB_STEP_SUMMARY,instructions);}
   const decision=await waitForDecision(c,read);
   await verifyLive();
   writeFileSync(statePath,JSON.stringify({challenge:c,commentId:decision.id})+'\n',{flag:'wx',mode:0o600});
  }else{
   const decision=readJson(statePath);assert.deepEqual(decision.challenge,c);
   const comment=selectApproval(c,await read(),Date.now());
   assert.ok(comment&&comment.id===decision.commentId&&verifyOwnerComment(c,comment,Date.now()),'PACKAGE_APPROVAL_MISSING_OR_REVOKED');
   await verifyLive();
  }
  console.log('OWNER_EXACT_PACKAGE_APPROVAL_PASS',JSON.stringify({runId:c.runId,attempt:c.attempt,inventorySha256:c.inventorySha256,issue:c.issue}));
 }catch(error){console.error(error.message);process.exitCode=1;}
}
