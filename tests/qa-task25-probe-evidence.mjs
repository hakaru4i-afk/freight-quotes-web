import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {requireCheck} from '../scripts/release/locked-release.mjs';
import {task25, matchesTask25Pair} from '../scripts/release/locked-qa-task25.mjs';

import {prepareRunId} from './qa-task25-prepare-evidence.mjs';
import {task25ProbeFixture} from '../scripts/release/task25-probe-upload.mjs';

const repo='hakaru4i-afk/freight-quotes-web';
const workflow='.github/workflows/isolated-qa-oidc-browser.yml';
const clean=['upload','download','deletedAndUnreadable','sessionRevoked','leaseClosed','staleDeploymentRejected'];

export function verifyProbeRun(run,jobs,env,now=Date.now()){
 const age=now-Date.parse(run.updated_at);
 requireCheck(String(run.id)===env.PROBE_RUN&&run.run_attempt===1&&run.repository?.full_name===repo&&run.head_sha===env.GITHUB_SHA&&
  run.head_branch==='main'&&run.path===workflow&&run.event==='workflow_dispatch'&&run.status==='completed'&&run.conclusion==='success'&&
  run.actor?.id===349383214&&run.triggering_actor?.id===349383214&&age>=0&&age<=86400000,'TASK25_PROBE_RUN_NOT_TRUSTED');
 const done=jobs.filter(j=>j.name==='task25-probe'&&j.status==='completed'&&j.conclusion==='success');
 requireCheck(done.length===1&&String(done[0].run_id)===env.PROBE_RUN&&done[0].head_sha===env.GITHUB_SHA,
  'TASK25_PROBE_JOB_NOT_PASSED');
}

export async function verifyProbeReceipt(proof,runtime,runId,workflowSha) {
 const fixture=await task25ProbeFixture(runId);
 const cleanup=proof?.cleanup;
 const sha64=/^[a-f0-9]{64}$/;
 const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
 requireCheck(matchesTask25Pair(proof)&&matchesTask25Pair(runtime)&&proof.project===task25.project&&proof.runId===runId&&
  proof.attempt==='1'&&prepareRunId(proof.prepareRunId,proof.runId)&&proof.workflowSha===workflowSha&&/^[a-f0-9]{40}$/.test(workflowSha??'')&&proof.productionAuthorized===false&&clean.every(key=>proof[key]===true)&&
  proof.order===fixture.order&&sha64.test(proof.contentSha256)&&cleanup?.version===1&&cleanup.objectKey===fixture.objectKey&&
  cleanup.storageMissing===true&&cleanup.lease===1&&['access','documents','pendingProbe','sessions','storage'].every(k=>cleanup[k]===0)&&
  proof.apiDeploymentId===runtime.activeRuntimePair?.apiDeploymentId&&typeof proof.apiDeploymentId==='string'&&
  proof.apiBundle===runtime.deployment?.bundle&&sha64.test(proof.apiBundle)&&
  proof.brokerId===runtime.broker?.id&&uuid.test(proof.brokerId)&&
  proof.brokerDeploymentId===[task25.project,proof.brokerId,proof.brokerVersion].join('_')&&
  proof.brokerVersion===runtime.broker?.version&&Number.isSafeInteger(proof.brokerVersion)&&
  proof.brokerBundle===runtime.broker?.bundle&&/^[a-f0-9]{64}$/.test(proof.brokerBundle),
  'TASK25_PROBE_RECEIPT_MISMATCH');
}

if(process.argv[1]&&resolve(process.argv[1])===import.meta.filename){
 const env=process.env;
 requireCheck(/^[1-9][0-9]{0,18}$/.test(env.PROBE_RUN??'')&&env.PROBE_RUN!==env.GITHUB_RUN_ID,'TASK25_PROBE_RUN_ID_INVALID');
 if(process.argv[2]==='--run'){
  const endpoint='https://api.github.com/repos/'+repo+'/actions/runs/'+env.PROBE_RUN;
  const read=async url=>{
   const r=await fetch(url,{headers:{Authorization:'Bearer '+env.GH_TOKEN,Accept:'application/vnd.github+json'},
    cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)});
   requireCheck(r.ok,'TASK25_PROBE_RUN_HTTP_'+r.status);
   return r.json();
  };
  const [run,list]=await Promise.all([read(endpoint),read(endpoint+'/attempts/1/jobs?per_page=100')]);
  verifyProbeRun(run,list.jobs,env);
 }else if(process.argv[2]==='--receipt'){
  const read=p=>JSON.parse(readFileSync(p,'utf8'));
  await verifyProbeReceipt(read(env.PROBE_FILE),read(env.QA_BROWSER_BACKEND_PROOF_FILE),env.PROBE_RUN,env.GITHUB_SHA);
 }else throw Error('TASK25_PROBE_MODE_INVALID');
}
