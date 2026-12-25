// Read-only diagnosis of one existing failed probe, never a recovery or acceptance receipt.
import {readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {readLock,requireCheck} from '../scripts/release/locked-release.mjs';
import {matchesTask25Pair,task25} from '../scripts/release/locked-qa-task25.mjs';
import {task25ProbeFixture} from '../scripts/release/task25-probe-upload.mjs';
import {inspectTask25Readback,task25CleanupIsExact} from './qa-task25-readback.mjs';

const repository='hakaru4i-afk/freight-quotes-web', owner='hakaru4i-afk', actorId=349383214;
const workflow='.github/workflows/isolated-qa-oidc-browser.yml', sha40=/^[a-f0-9]{40}$/;
const fixed=Object.freeze({
 runId:'48968705667', attempt:'1', workflowId:418947981, jobId:150614345047,
 workflowSha:'e298cc80c4638595accc8acae08b26c08a2bddd9', prepareRunId:'48968054585',
 artifactId:16614557306, artifactName:'task25-probe-intent-attempt-1',
 artifactDigest:'sha256:6253f7c29dd51a2ad25afcba20bf99c3226d5fa60ed8e8a78de0731932b0c316',
 frontendSha:'57fd98d54f3962551cfa94e00d4089b8187a9ce5', backendSha:'b6832573a74429cf3db7e40a269744cebf2e05dd',
});

export function verifyReadbackDiagnosticContext(lock,env,event) {
 const inputs=event?.inputs||{};
 requireCheck(matchesTask25Pair(lock)&&lock.frontendSha===fixed.frontendSha&&lock.backendSha===fixed.backendSha&&
  env.GITHUB_ACTIONS==='true'&&env.GITHUB_REPOSITORY===repository&&
  env.GITHUB_WORKFLOW_REF===repository+'/'+workflow+'@refs/heads/main'&&
  env.GITHUB_JOB==='task25-readback-diagnostic'&&env.GITHUB_REF==='refs/heads/main'&&
  env.GITHUB_EVENT_NAME==='workflow_dispatch'&&event?.ref==='refs/heads/main'&&event?.sender?.id===actorId&&
  env.GITHUB_ACTOR===owner&&env.GITHUB_TRIGGERING_ACTOR===owner&&env.GITHUB_ACTOR_ID===String(actorId)&&
  env.GITHUB_WORKFLOW_SHA===env.GITHUB_SHA&&sha40.test(env.GITHUB_SHA??'')&&
  env.FREIGHT_QA_BROKER_WINDOW==='task25-probe'&&env.GITHUB_RUN_ATTEMPT==='1'&&
  /^[1-9][0-9]{0,17}$/.test(env.GITHUB_RUN_ID??'')&&env.GITHUB_RUN_ID!==fixed.runId&&
  inputs.diagnostic_mode==='task25_readback'&&inputs.source_run_id===fixed.runId&&
  Object.entries(inputs).every(([key,value])=>key==='diagnostic_mode'||key==='source_run_id'||value===''),
  'TASK25_DIAGNOSTIC_CONTEXT_REJECTED');
}

export function verifyReadbackEvidence(run,list,listing) {
 requireCheck(String(run?.id)===fixed.runId&&run.workflow_id===fixed.workflowId&&run.run_attempt===1&&
  run.repository?.full_name===repository&&run.head_repository?.full_name===repository&&run.head_sha===fixed.workflowSha&&
  run.head_branch==='main'&&run.path===workflow&&run.event==='workflow_dispatch'&&run.status==='completed'&&
  run.conclusion==='failure'&&run.actor?.id===actorId&&run.triggering_actor?.id===actorId,
  'TASK25_DIAGNOSTIC_SOURCE_RUN_UNTRUSTED');
 const jobs=list?.jobs;
 requireCheck(Array.isArray(jobs)&&jobs.length===list.total_count&&jobs.every(j=>j.status==='completed'&&j.run_attempt===1&&
  String(j.run_id)===fixed.runId&&j.head_sha===fixed.workflowSha),'TASK25_DIAGNOSTIC_SOURCE_JOBS_UNTRUSTED');
 const failed=jobs.filter(j=>j.name==='task25-probe'&&j.id===fixed.jobId&&j.conclusion==='failure'&&
  j.steps?.some(step=>step.name==='Verify isolated OIDC, one Storage object and session revocation'&&step.conclusion==='failure'));
 requireCheck(failed.length===1&&jobs.every(j=>j===failed[0]||j.conclusion==='skipped'),
  'TASK25_DIAGNOSTIC_SOURCE_JOB_MISMATCH');
 const a=listing?.artifacts?.[0];
 requireCheck(listing?.total_count===1&&listing.artifacts.length===1&&a?.id===fixed.artifactId&&
  a.name===fixed.artifactName&&a.digest===fixed.artifactDigest&&a.expired===false&&
  String(a.workflow_run?.id)===fixed.runId&&a.workflow_run?.head_sha===fixed.workflowSha,
  'TASK25_DIAGNOSTIC_INTENT_ARTIFACT_UNTRUSTED');
}

export async function verifyReadbackSource({token,fetcher=fetch}={}) {
 requireCheck(typeof token==='string'&&token.length>0,'TASK25_DIAGNOSTIC_GITHUB_TOKEN_REQUIRED');
 const base='https://api.github.com/repos/'+repository+'/actions/runs/'+fixed.runId;
 const read=async url=>{
  try{
   const response=await fetcher(url,{headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json'},
    redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)});
   requireCheck(response.ok,'TASK25_DIAGNOSTIC_GITHUB_READ_FAILED');
   return await response.json();
  }catch{throw Error('TASK25_DIAGNOSTIC_GITHUB_READ_FAILED');}
 };
 const [run,jobs,artifacts]=await Promise.all([read(base),read(base+'/attempts/1/jobs?per_page=100'),read(base+'/artifacts?per_page=100')]);
 verifyReadbackEvidence(run,jobs,artifacts);
}

export async function fixedDiagnosticIntent() {
 const fixture=await task25ProbeFixture(fixed.runId);
 return {runId:fixed.runId,attempt:fixed.attempt,workflowSha:fixed.workflowSha,prepareRunId:fixed.prepareRunId,
  order:fixture.order,filename:fixture.filename,project:task25.project,frontendSha:fixed.frontendSha,
  backendSha:fixed.backendSha,productionAuthorized:false,...fixture};
}

export async function diagnoseReadback({lock,env,event,rawIntent,fetcher=fetch}) {
 verifyReadbackDiagnosticContext(lock,env,event);
 const expected=await fixedDiagnosticIntent();
 requireCheck(typeof rawIntent==='string'&&rawIntent===JSON.stringify(expected),'TASK25_DIAGNOSTIC_INTENT_MISMATCH');
 const result=await inspectTask25Readback(expected,expected,{token:env.FQ_TASK25_DB_READ_TOKEN,fetcher});
 return {status:result.error?'READBACK_ERROR':'READBACK_OBSERVED',sourceRunId:fixed.runId,
  ...result.diagnostic,...(result.error?{error:result.error}:{cleanupComplete:task25CleanupIsExact(result.counts,1)}),
  readOnly:true,productionAuthorized:false};
}

async function main(){
 const env=process.env,lock=readLock(),event=JSON.parse(readFileSync(env.GITHUB_EVENT_PATH,'utf8'));
 verifyReadbackDiagnosticContext(lock,env,event);
 if(process.argv[2]==='--verify-source'&&process.argv.length===3){
  await verifyReadbackSource({token:env.GH_TOKEN});
  return;
 }
 requireCheck(process.argv[2]==='--readback'&&process.argv.length===3,'TASK25_DIAGNOSTIC_ARGUMENT_REJECTED');
 const rawIntent=readFileSync(join(env.RUNNER_TEMP,'task25-readback-original','task25-probe-intent.json'),'utf8');
 const summary=await diagnoseReadback({lock,env,event,rawIntent});
 console.log('TASK25_READBACK_DIAGNOSTIC '+JSON.stringify(summary));
 if(summary.status==='READBACK_ERROR'||!summary.cleanupComplete)process.exitCode=1;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 try{await main();}
 catch(error){console.error(/^TASK25_[A-Z0-9_]+$/.test(error?.message)?error.message:'TASK25_DIAGNOSTIC_FAILED');process.exitCode=1;}
}
