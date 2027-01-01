// Exact P001 source-only registration. GitHub-native log evidence has no artifact
// allocation. No provider quota observation, live write, or release authority.
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {readOwner467AuthenticatedJson} from './owner-467-external-authorizer.mjs';
import {inspectProductionSources} from './production-review-inventory.mjs';
import {manifestIdentity,verifyReviewedSource} from './a04-release-contract.mjs';
import {validateFrontendPlan,readCurrentSite} from './locked-release.mjs';
import {tree} from './production-promotion-audit.mjs';
const hash=x=>createHash('sha256').update(x).digest('hex');
const check=(ok,reason)=>{if(!ok)throw Error('P001_REGISTRATION_'+reason);};
export const p001Lock=Object.freeze({frontendSha:'e30df3503b8ec6d5c80009e3351059d057d12ca9',backendSha:'6cddebe066eebe6d1c07876d7349eae9acf023d2'});
export const receiptPrefix=['FQ','P001','NATIVE','SOURCE','RECEIPT'].join('_')+':';
const repoPath='/repos/hakaru4i-afk/freight-quotes-web',api='https://api.github.com'+repoPath;
const limit=256*1024;
export function decodeNativeSourceLog(log){
  check(typeof log==='string'&&Buffer.byteLength(log)<=limit,'LOG_SIZE');
  const entries=log.split(/\r?\n/).filter(line=>line.includes(receiptPrefix));
  check(entries.length===1,'LOG_RECEIPT_UNIQUE');
  const match=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{1,9}Z ([A-Z0-9_]+:)([A-Za-z0-9_-]{1,16384})$/.exec(entries[0]);
  check(match?.[1]===receiptPrefix,'LOG_RECEIPT_FORMAT');
  const bytes=Buffer.from(match[2],'base64url');
  check(bytes.toString('base64url')===match[2]&&bytes.length<=12288,'LOG_RECEIPT_FORMAT');
  return {receipt:JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)),digest:hash(bytes)};
}
export async function readNativeJobLog(jobId,token,fetcher=fetch){
  check(Number.isSafeInteger(jobId)&&jobId>0&&typeof token==='string'&&token.length>0,'LOG_REQUEST');
  const initial=await fetcher(api+'/actions/jobs/'+jobId+'/logs',{redirect:'manual',cache:'no-store',
    signal:AbortSignal.timeout(15000),headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json'}});
  check(initial.status===302,'LOG_REDIRECT');
  const url=new URL(initial.headers.get('location'));
  check(url.protocol==='https:'&&!url.username&&!url.password&&!url.port&&!url.hash&&
    (url.hostname.endsWith('.blob.core.windows.net')||url.hostname.endsWith('.actions.githubusercontent.com')),'LOG_REDIRECT');
  const res=await fetcher(url.href,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(30000)});
  check(res.status===200&&res.body,'LOG_READ');
  let n=0;const chunks=[];
  for await(const chunk of res.body){n+=chunk.length;check(n<=limit,'LOG_SIZE');chunks.push(Buffer.from(chunk));}
  return new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks));
}
export const carriedProvider=Object.freeze({runId:53158534147,jobId:164615193540,head:'6028456efed115b8a51407e3567156d43b685d12',workflowBlob:'536e37e82c0f2d7696c38683e778ca853b496e60',runner:'ubuntu-24.04'});
const providerSteps=['Create isolated samples','Run actions/upload-artifact@b7c566a772e6b6bfb58ed0dc250532a479d7789f','Run actions/upload-pages-artifact@fc324d3547104276b827a68afc52ff2a11cc49c9','Download exact workflow receipt','Download exact Pages archive','Verify receipt and Pages archive bytes'];
export function verifyCarriedProviderMetadata(run,job,log,workflowBlob){
  const p=carriedProvider;
  check(workflowBlob===p.workflowBlob&&run?.id===p.runId&&run.workflow_id===432621338&&run.path==='.github/workflows/actions-runtime-policy.yml'&&
    run.head_sha===p.head&&run.head_branch==='draft/owner-intake-existing-broker-v2'&&run.event==='pull_request'&&run.run_attempt===1&&run.status==='completed'&&run.conclusion==='success'&&
    run.repository?.id===1437417858&&run.head_repository?.id===1437417858&&run.actor?.id===349383214&&run.triggering_actor?.id===349383214&&
    job?.id===p.jobId&&job.run_id===p.runId&&job.run_attempt===1&&job.head_sha===run.head_sha&&
    job.name==='Round-trip workflow and Pages artifacts'&&job.status==='completed'&&job.conclusion==='success'&&
    job.runner_id===1000043986&&job.runner_name==='GitHub Actions 1000043986'&&job.runner_group_name==='GitHub Actions'&&
    job.started_at==='2027-01-01T15:35:53Z'&&job.completed_at==='2027-01-01T15:36:01Z'&&job.labels?.length===1&&job.labels[0]===p.runner&&providerSteps.every(name=>job.steps?.filter(x=>x.name===name&&x.conclusion==='success').length===1),'CARRIED_PROVIDER_METADATA');
  check(log.split(/\r?\n/).filter(x=>/^\d{4}-\d{2}-\d{2}T.*Z Workflow and Pages artifact bytes verified$/.test(x)).length===1&&
    /Z Hosted Compute Agent\r?\n/.test(log)&&/Z Image: ubuntu-24\.04\r?\n/.test(log),'CARRIED_PROVIDER_LOG');
  return {kind:'genuine-earlier-linux-provider-capability',...p,logSha256:hash(log),newProviderUpload:false,currentMacRoundtripClaimed:false,productionAuthorized:false};
}
export async function verifyCarriedProvider({source='.',token,fetcher=fetch}){
  const p=carriedProvider;
  const workflowBlob=execFileSync('git',['--no-replace-objects','-C',source,'rev-parse',p.head+':.github/workflows/actions-runtime-policy.yml'],{encoding:'utf8',timeout:15000}).trim();
  const read=path=>readOwner467AuthenticatedJson(api+path,token,fetcher);
  const [run,job,log]=await Promise.all([read('/actions/runs/'+p.runId),read('/actions/jobs/'+p.jobId),readNativeJobLog(p.jobId,token,fetcher)]);
  return verifyCarriedProviderMetadata(run,job,log,workflowBlob);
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
