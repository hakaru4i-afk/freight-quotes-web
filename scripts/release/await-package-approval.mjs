// Existing Owner release job only. Read-only GitHub API; no approval is created by this script.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,appendFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {approvalText,checkChallenge,selectApproval,validateChallenge,validatePackage,repository,ownerId,ownerLogin} from './package-owner-approval.mjs';
import {packagePasskeyRequest,pinnedCredentialDigest,selectPasskeyApproval,validatePinnedOwnerCredential} from './package-owner-passkey.mjs';
const api='https://api.github.com';
const pinPath='release/owner-package-passkey.json';
export function readApprovedPasskeyPin(env,git=execFileSync){
 requireOwnerRun(env);
 assert.match(env.GITHUB_SHA||'',/^[a-f0-9]{40}$/,'PACKAGE_PASSKEY_WORKFLOW_SHA');
 const get=args=>git('git',args,{encoding:'utf8',timeout:10000,maxBuffer:16384});
 // An absent pin leaves the old, direct Owner route unchanged. A broken Git
 // lookup or invalid pinned credential must NEVER fall back to direct approval.
 const entry=get(['ls-tree',env.GITHUB_SHA,'--',pinPath]);
 if(!entry.trim())return null;
 const pattern=/^100644 blob ([a-f0-9]{40})\t([^\r\n]+)\n$/;
 const match=pattern.exec(entry);
 assert.ok(match&&match[2]===pinPath,'PACKAGE_PASSKEY_PIN_TREE');
 return validatePinnedOwnerCredential(JSON.parse(get(['cat-file','blob',match[1]])));
}
// This is still the legacy publication workflow. Its historical runs can
// predate the new device policy. Do not activate a credential here until a
// separately reviewed, provider-enforced route migration has been completed.
// No pin preserves the existing direct Owner approval; invalid pins fail closed.
export function requireLegacyPublicationAdmission(env,git=execFileSync){
 const pin=readApprovedPasskeyPin(env,git);
 assert.ok(pin===null,'PACKAGE_PASSKEY_PROTECTED_ROUTE_MIGRATION_REQUIRED');
}
export async function verifyCurrentPasskeyWorkflow(env,fetcher=fetch,token){
 requireOwnerRun(env);
 assert.match(env.GITHUB_SHA||'',/^[a-f0-9]{40}$/,'PACKAGE_PASSKEY_WORKFLOW_SHA');
 assert.ok(typeof token==='string'&&token.length>0,'PACKAGE_APPROVAL_TOKEN_REQUIRED');
 const response=await fetcher(new URL(`${api}/repos/${repository}/git/ref/heads/main`),{
  headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'},
  redirect:'error',signal:AbortSignal.timeout(10000)});
 assert.ok(response.ok,'PACKAGE_PASSKEY_MAIN_READ_FAILED');
 const ref=await response.json();
 assert.ok(ref?.ref==='refs/heads/main'&&ref.object?.type==='commit'&&ref.object.sha===env.GITHUB_SHA,
  'PACKAGE_PASSKEY_WORKFLOW_NOT_CURRENT_MAIN');
}
export function selectPackageApproval(c,comments,now,pin=null){
 return pin===null?selectApproval(c,comments,now):selectPasskeyApproval(c,pin,comments,now);
}
const policyId=pin=>pin===null?'direct-owner-comment-v1':pinnedCredentialDigest(pin);
export function pendingPackageApproval(c,pin,now){
 return {challenge:c,policy:policyId(pin),request:pin===null?null:packagePasskeyRequest(c,pin,now)};
}
export function checkPendingPackageApproval(saved,c,pin,now){
 assert.deepEqual(saved,pendingPackageApproval(c,pin,now),'PACKAGE_APPROVAL_PENDING_CHANGED');
}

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
export async function waitForDecision(c,readComments,{clock=Date.now,pause=ms=>new Promise(done=>setTimeout(done,ms)),maxWaitMs=12*60*1000,pin=null}={}){
 const start=clock();checkChallenge(c,start);
 while(clock()-start<=maxWaitMs){
  const rows=await readComments();const now=clock();checkChallenge(c,now);
  assert.ok(now-start<=maxWaitMs,'PACKAGE_APPROVAL_WAIT_TIMEOUT');
  const approved=selectPackageApproval(c,rows,now,pin);if(approved)return approved;
  await pause(10000);
 }
 throw Error('PACKAGE_APPROVAL_WAIT_TIMEOUT');
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===resolve(process.argv[1])){
 try{
  const [mode,root,rollback,reportPath,statePath]=process.argv.slice(2),env=process.env;
  requireOwnerRun(env);
  if(mode==='preflight'){
   assert.equal(process.argv.length,3,'PACKAGE_APPROVAL_INPUT_REQUIRED');
   requireLegacyPublicationAdmission(env);
   console.log('OWNER_PACKAGE_LEGACY_ROUTE_ADMISSION_PASS');
   process.exit(0);
  }
  assert.ok(['prepare','wait','verify'].includes(mode)&&root&&rollback&&reportPath&&statePath,'PACKAGE_APPROVAL_INPUT_REQUIRED');
  const pin=readApprovedPasskeyPin(env);
  assert.ok(pin===null,'PACKAGE_PASSKEY_PROTECTED_ROUTE_MIGRATION_REQUIRED');
  if(mode==='prepare'&&pin===null){
   if(env.GITHUB_OUTPUT)appendFileSync(env.GITHUB_OUTPUT,'device_approval=false\n');
   process.exit(0);
  }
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
  const pendingPath=statePath+'.challenge.json';
  const c=mode==='prepare'||(mode==='wait'&&pin===null)
   ?{...makeChallenge(context,report,manifest,baselineSha,Date.now(),issue),
      ...(pin===null?{}:{deviceNonce:randomBytes(32).toString('base64url')})}
   :readJson(mode==='wait'?pendingPath:statePath).challenge;
  const expected={...makeChallenge(context,report,manifest,baselineSha,c.issuedAt,issue),
   ...(pin===null?{}:{deviceNonce:c.deviceNonce})};
  assert.deepEqual(c,expected,'PACKAGE_APPROVAL_CONTEXT_CHANGED');
  const verifyLive=async()=>{
   if(pin!==null)await verifyCurrentPasskeyWorkflow(env,fetch,env.GH_TOKEN);
   const observed=manifestIdentity(await readCurrentSite());
   frozenBuildTime(env.RELEASE_PACKAGE_TIME);
   assert.equal(manifest.publishedAt,env.RELEASE_PACKAGE_TIME,'PACKAGE_APPROVAL_PACKAGE_TIME_CHANGED');
   const actual=readPackage(root);
   assert.ok((await live('test/active-runtime-pair.json')).equals(actual.get('test/active-runtime-pair.json')),'PACKAGE_APPROVAL_STAGING_CHANGED');
   validatePackage(c,actual,manifest,observed,Date.now());
  };
  await verifyLive();
  if(mode==='prepare'){
   // Small private Actions artifact; no key, credential secret, file bytes or
   // business data. Browser-facing transport STILL needs owner-only readback.
   writeFileSync(pendingPath,JSON.stringify(pendingPackageApproval(c,pin,Date.now()))+'\n',{flag:'wx',mode:0o600});
   if(env.GITHUB_OUTPUT)appendFileSync(env.GITHUB_OUTPUT,'device_approval=true\nchallenge_path='+pendingPath+'\n');
   process.exit(0);
  }
  const read=()=>fetchComments(c,fetch,env.GH_TOKEN);
  if(mode==='wait'){
   if(pin!==null)checkPendingPackageApproval(readJson(pendingPath),c,pin,Date.now());
   const instructions=pin!==null
   ?'Exact Owner device signature required; the private run-bound challenge artifact is ready. Direct comments cannot approve this package.\n'
   :'Exact package approval required. Add this exact line as a new comment (do not edit an old comment):\n'+approvalText(c)+'\nhttps://github.com/'+repository+'/issues/'+c.issue+'\n';
   console.log(instructions);if(env.GITHUB_STEP_SUMMARY){appendFileSync(env.GITHUB_STEP_SUMMARY,instructions);}
   const decision=await waitForDecision(c,read,{pin});
   await verifyLive();
   writeFileSync(statePath,JSON.stringify({challenge:c,policy:policyId(pin),commentId:decision.id})+'\n',{flag:'wx',mode:0o600});
  }else{
   const decision=readJson(statePath);assert.deepEqual(decision.challenge,c);
   assert.equal(decision.policy,policyId(pin),'PACKAGE_APPROVAL_POLICY_CHANGED');
   const comment=selectPackageApproval(c,await read(),Date.now(),pin);
   assert.ok(comment&&comment.id===decision.commentId,'PACKAGE_APPROVAL_MISSING_OR_REVOKED');
   await verifyLive();
  }
  console.log('OWNER_EXACT_PACKAGE_APPROVAL_PASS',JSON.stringify({runId:c.runId,attempt:c.attempt,inventorySha256:c.inventorySha256,issue:c.issue}));
 }catch(error){console.error(error.message);process.exitCode=1;}
}
