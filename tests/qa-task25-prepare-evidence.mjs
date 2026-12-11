import {isDeepStrictEqual} from 'node:util';
import {resolve} from 'node:path';
import {requireCheck,sha40} from '../scripts/release/locked-release.mjs';
import {matchesTask25Pair,task25} from '../scripts/release/locked-qa-task25.mjs';

const repo='hakaru4i-afk/freight-quotes-web',owner=349383214;
const prepareWorkflow='.github/workflows/locked-qa-staging.yml';
const maxAge=24*60*60*1000;
export const prepareRunId=(id,current)=>typeof id==='string'&&/^[1-9][0-9]{0,17}$/.test(id)&&id!==current;

export function verifyPrepareRun(run,list,env,now=Date.now()){
 const started=Date.parse(run?.run_started_at),completed=Date.parse(run?.updated_at);
 requireCheck(prepareRunId(env.PREPARE_RUN,env.GITHUB_RUN_ID)&&sha40.test(env.GITHUB_SHA??'')&&
  String(run?.id)===env.PREPARE_RUN&&run.run_attempt===1&&run.repository?.full_name===repo&&
  run.head_repository?.full_name===repo&&run.head_sha===env.GITHUB_SHA&&run.head_branch==='main'&&
  run.path===prepareWorkflow&&run.event==='workflow_dispatch'&&run.status==='completed'&&run.conclusion==='success'&&
  run.actor?.id===owner&&run.triggering_actor?.id===owner&&started<=completed&&started>=now-maxAge&&completed<=now,
  'TASK25_PREPARE_RUN_NOT_TRUSTED');
 const jobs=list?.jobs;
 requireCheck(Array.isArray(jobs)&&jobs.length===list.total_count&&jobs.every(j=>j.status==='completed'&&
  j.run_attempt===1&&String(j.run_id)===env.PREPARE_RUN&&j.head_sha===env.GITHUB_SHA),
  'TASK25_PREPARE_JOB_LIST_INVALID');
 const route=jobs.filter(j=>j.name==='task25-route');
 requireCheck(route.length===1&&route[0].conclusion==='success'&&
  jobs.every(j=>j===route[0]||j.conclusion==='skipped'),'TASK25_PREPARE_JOB_NOT_PASSED');
}

export function verifyPrepareReceipt(receipt,live,intent){
 requireCheck(matchesTask25Pair(receipt)&&matchesTask25Pair(intent)&&
  prepareRunId(intent.prepareRunId,intent.runId)&&sha40.test(intent.workflowSha??'')&&
  receipt.kind==='task25-route-prepare'&&receipt.productionAuthorized===false&&
  receipt.runId===intent.prepareRunId&&receipt.attempt==='1'&&receipt.workflowSha===intent.workflowSha&&
  live?.route?.project===task25.project&&live.route.function===task25.api&&
  live.route.qaDataSchema===task25.schema&&live.route.qaStorageBucket===task25.bucket&&
  live.broker?.project===task25.project&&live.broker.slug===task25.broker,
  'TASK25_PREPARE_RECEIPT_NOT_TRUSTED');
 const expected={frontendSha:intent.frontendSha,backendSha:intent.backendSha,
  kind:'task25-route-prepare',runId:intent.prepareRunId,attempt:'1',workflowSha:intent.workflowSha,
  productionAuthorized:false,...live.route,broker:live.broker};
 requireCheck(isDeepStrictEqual(receipt,expected),'TASK25_PREPARE_RECEIPT_RUNTIME_MISMATCH');
}

if(process.argv[1]&&resolve(process.argv[1])===import.meta.filename){
 const env=process.env;
 requireCheck(prepareRunId(env.PREPARE_RUN,env.GITHUB_RUN_ID)&&env.GH_TOKEN,'TASK25_PREPARE_RUN_ID_INVALID');
 const endpoint='https://api.github.com/repos/'+repo+'/actions/runs/'+env.PREPARE_RUN;
 const read=async url=>{
  const response=await fetch(url,{headers:{Authorization:'Bearer '+env.GH_TOKEN,Accept:'application/vnd.github+json'},
   redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)});
  requireCheck(response.ok,'TASK25_PREPARE_RUN_HTTP_'+response.status);
  return response.json();
 };
 const [run,jobs]=await Promise.all([read(endpoint),read(endpoint+'/attempts/1/jobs?per_page=100')]);
 verifyPrepareRun(run,jobs,env);
}
