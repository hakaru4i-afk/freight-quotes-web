import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {downloadVerifiedArtifact,extractVerifiedReports} from './locked-cumulative-evidence.mjs';
import {requireCheck,sha40,web} from './locked-release.mjs';
import {authorizeInstall,installOwnerDispatchFixture,provisioningOids} from './maintenance-provider-owner-dispatch-fixture.mjs';

const repoId=1437417858,ownerId=349383214,owner='hakaru4i-afk',project='ibclzdkxiozbzmniiygv';
const schema='freight_qa_ownerdispatch20261229';
const installWorkflow='.github/workflows/isolated-owner-receiver-fixture.yml';
const installJob='provider-owner-receiver-fixture-install';
const installStep='Install and independently verify the isolated QA receiver';
const provisionWorkflow='.github/workflows/maintenance-provider-bundle-only.yml';
const provisionJob='provider-owner-receiver-fixture-provision';
const provisionStep='Read back the isolated migration record and schema';
const provisionArtifact='owner-receiver-fixture-provision-proof-attempt-1';
const provisionMode='owner-receiver-fixture-migration-readback';
// Review binds the actual workflow and its local imports, independent of merge SHA.
const provisionSource={
  [provisionWorkflow]:'600bbc367e5821dbc6e74a8b948dc187587a6085',
  'scripts/release/maintenance-provider-owner-dispatch-fixture-provision.mjs':'fc3e67308ecf6db0b4863f3ffa49a3f988c95725',
  'scripts/release/locked-release.mjs':'997994959b6d349922d3011905eb8a47676dbc17',
};
const controlFiles=[installWorkflow,'scripts/release/isolated-owner-receiver-fixture-install.mjs',
  'scripts/release/maintenance-provider-owner-dispatch-fixture.mjs','scripts/release/locked-qa-runtime.mjs',
  'scripts/release/locked-release.mjs','scripts/release/locked-cumulative-evidence.mjs'];
const github='https://api.github.com/repos/'+web+'/actions/';
const positive=value=>Number.isSafeInteger(value)&&value>0;
const git=(...args)=>execFileSync('git',args,{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
const check=(condition,code)=>requireCheck(condition,'OWNER_RECEIVER_FIXTURE_WORKFLOW_'+code);

function exactInventory(response,key,max) {
  const rows=response?.[key];
  check(Array.isArray(rows)&&rows.length<=max&&response.total_count===rows.length&&
    rows.every(row=>positive(row?.id))&&new Set(rows.map(row=>row.id)).size===rows.length,'INVENTORY_INCOMPLETE');
  return rows;
}

function sourceRun(run,workflow) {
  return positive(run?.id)&&positive(run.run_number)&&positive(run.run_attempt)&&sha40.test(run.head_sha??'')&&
    run.path===workflow&&run.head_branch==='main'&&run.event==='workflow_dispatch'&&
    [run.repository,run.head_repository].every(repo=>repo?.id===repoId&&repo.full_name===web)&&
    [run.actor,run.triggering_actor].every(user=>user?.id===ownerId&&user.login===owner);
}

const exactJobIdentity=(job,run)=>job.run_id===run.id&&job.run_attempt===1&&job.head_sha===run.head_sha;
const soleStep=(job,name)=>{
  const steps=job.steps?.filter(step=>step?.name===name);
  return steps?.length===1?steps[0]:null;
};

function trustedSource(kind,previous,current) {
  git('merge-base','--is-ancestor',previous,current);
  if(kind==='install')return controlFiles.every(file=>git('rev-parse',previous+':'+file)===git('rev-parse',current+':'+file));
  return Object.entries(provisionSource).every(([file,blob])=>git('rev-parse',previous+':'+file)===blob);
}

function githubReader(token,fetcher) {
  check(typeof token==='string'&&token.length>0,'GITHUB_READ_TOKEN_MISSING');
  return async path=>{
    const response=await fetcher(github+path,{headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json',
      'X-GitHub-Api-Version':'2022-11-28'},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)});
    check(response.ok&&response.body,'GITHUB_READ_FAILED');
    let length=0;
    const chunks=[];
    for await(const chunk of response.body){
      length+=chunk.byteLength;
      check(length<=2*1024*1024,'GITHUB_RESPONSE_BOUNDED');
      chunks.push(chunk);
    }
    try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
    catch { throw Error('OWNER_RECEIVER_FIXTURE_WORKFLOW_GITHUB_JSON_INVALID'); }
  };
}

const installTitle=id=>'Isolated Owner receiver fixture install / '+id;
const provisionTitle=id=>'Maintenance provider '+provisionMode+' '+id;
const jobPath=id=>'runs/'+id+'/attempts/1/jobs?per_page=100';

async function observeInstallHistory(scope,read,verifySource) {
  const runs=exactInventory(await read('workflows/isolated-owner-receiver-fixture.yml/runs?branch=main&event=workflow_dispatch&per_page=50'),
    'workflow_runs',50);
  check(runs.every(run=>sourceRun(run,installWorkflow)&&run.display_title===installTitle(run.id))&&
    new Set(runs.map(run=>run.run_number)).size===runs.length,'INSTALL_HISTORY_INVALID');
  const current=runs.find(run=>run.id===scope.runId);
  check(current?.head_sha===scope.workflowSha&&current.run_attempt===1&&current.status==='in_progress'&&current.conclusion===null,
    'INSTALL_CURRENT_RUN_UNPROVEN');
  for(const previous of runs.filter(run=>run.id!==current.id)){
    if(previous.run_number>current.run_number){
      check(['requested','pending','queued','waiting'].includes(previous.status),'INSTALL_HISTORY_CONCURRENT_RUN');
      continue;
    }
    const first=await read('runs/'+previous.id+'/attempts/1');
    check(sourceRun(first,installWorkflow)&&first.id===previous.id&&first.run_number===previous.run_number&&
      first.run_attempt===1&&first.display_title===installTitle(first.id)&&first.status==='completed'&&
      verifySource('install',first.head_sha,scope.workflowSha),'INSTALL_PRIOR_ATTEMPT_UNPROVEN');
    const jobs=exactInventory(await read(jobPath(first.id)),'jobs',100);
    const [job]=jobs;
    check(jobs.length===1&&exactJobIdentity(job,first)&&job.name===installJob&&job.status==='completed','INSTALL_PRIOR_JOB_UNPROVEN');
    check((job.conclusion==='skipped'&&job.steps?.every(step=>step.conclusion==='skipped'))||
      soleStep(job,installStep)?.conclusion==='skipped','INSTALL_PRIOR_WRITE_POSSIBLE');
  }
  return current;
}

function verifyProvisionReceipt(receipt,run,job) {
  provisioningOids(receipt);
  const {plan}=receipt;
  check(receipt.runId===run.id&&receipt.jobId===job.id&&receipt.workflowSha===run.head_sha&&
    positive(receipt.observedMs)&&positive(plan.runId)&&plan.runId!==run.id&&positive(plan.jobId)&&positive(plan.artifactId)&&
    plan.workflowSha===run.head_sha&&/^sha256:[a-f0-9]{64}$/.test(plan.artifactDigest??'')&&
    /^[a-f0-9]{64}$/.test(plan.migrationSqlSha256??''),'PROVISION_RECEIPT_IDENTITY');
}

async function observeProvisioning(scope,current,read,verifySource,loadArtifact,now) {
  const windowFrom=new Date(now-7*86400000).toISOString().slice(0,10);
  const query=new URLSearchParams({branch:'main',event:'workflow_dispatch',status:'success',created:'>='+windowFrom,per_page:'100'});
  const runs=exactInventory(await read('workflows/maintenance-provider-bundle-only.yml/runs?'+query),'workflow_runs',100);
  const matches=runs.filter(run=>run.display_title?.startsWith('Maintenance provider '+provisionMode+' '));
  const [run]=matches;
  check(matches.length===1&&sourceRun(run,provisionWorkflow)&&run.display_title===provisionTitle(run.id)&&
    run.run_attempt===1&&run.status==='completed'&&run.conclusion==='success'&&Date.parse(run.created_at)<Date.parse(current.created_at)&&
    verifySource('provision',run.head_sha,scope.workflowSha),'PROVISION_RUN_UNPROVEN');
  const jobs=exactInventory(await read(jobPath(run.id)),'jobs',100);
  const candidates=jobs.filter(job=>job.name===provisionJob);
  const [job]=candidates;
  check(candidates.length===1&&jobs.every(entry=>exactJobIdentity(entry,run)&&entry.status==='completed'&&
    (entry===job?entry.conclusion==='success':entry.conclusion==='skipped'))&&
    soleStep(job,provisionStep)?.conclusion==='success','PROVISION_JOB_UNPROVEN');
  const matchesArtifacts=exactInventory(await read('runs/'+run.id+'/artifacts?per_page=100'),'artifacts',100)
    .filter(artifact=>artifact.name===provisionArtifact);
  const [artifact]=matchesArtifacts;
  const source=artifact?.workflow_run;
  check(matchesArtifacts.length===1&&artifact.expired===false&&/^sha256:[a-f0-9]{64}$/.test(artifact.digest??'')&&
    positive(artifact.size_in_bytes)&&artifact.size_in_bytes<=64*1024&&source?.id===run.id&&source.repository_id===repoId&&
    source.head_repository_id===repoId&&source.head_branch==='main'&&source.head_sha===run.head_sha,'PROVISION_ARTIFACT_UNPROVEN');
  const receipt=await loadArtifact(artifact);
  verifyProvisionReceipt(receipt,run,job);
  return {runId:run.id,workflowSha:run.head_sha,jobId:job.id,artifactId:artifact.id,artifactDigest:artifact.digest,receipt};
}

export async function verifyReceiverFixtureInstallEvidence({env,event,token,dir,fetcher=fetch,verifySource=trustedSource,
  loadArtifact=artifact=>readProvisionArtifact(artifact,token,dir,fetcher),now=Date.now}) {
  const scope=authorizeInstall(env,event);
  const read=githubReader(token,fetcher);
  const current=await observeInstallHistory(scope,read,verifySource);
  const provisioning=await observeProvisioning(scope,current,read,verifySource,loadArtifact,now());
  return {status:'OWNER_RECEIVER_FIXTURE_INSTALL_EVIDENCE_VERIFIED',runId:scope.runId,workflowSha:scope.workflowSha,attempt:1,
    checkedAt:now(),provisioning};
}

async function readProvisionArtifact(artifact,token,dir,fetcher) {
  const zip=await downloadVerifiedArtifact(artifact,token,fetcher);
  const temporary=mkdtempSync(join(dir,'verified-provision-'));
  try{
    extractVerifiedReports(zip,temporary);
    check(JSON.stringify(readdirSync(temporary))==='["proof.json"]','PROVISION_ARTIFACT_LAYOUT');
    return JSON.parse(readFileSync(join(temporary,'proof.json'),'utf8'));
  }finally{rmSync(temporary,{recursive:true,force:true});}
}

export async function installReceiverFixtureWithEvidence({env,event,evidence,proof,entry,catalogueProofSql,fetcher=fetch,now=Date.now()}) {
  const scope=authorizeInstall(env,event);
  const observed=evidence?.provisioning;
  check(evidence?.status==='OWNER_RECEIVER_FIXTURE_INSTALL_EVIDENCE_VERIFIED'&&evidence.runId===scope.runId&&
    evidence.workflowSha===scope.workflowSha&&evidence.attempt===1&&Number.isSafeInteger(evidence.checkedAt)&&
    now>=evidence.checkedAt&&now-evidence.checkedAt<=60000&&positive(observed?.runId)&&positive(observed.jobId)&&
    positive(observed.artifactId)&&sha40.test(observed.workflowSha??'')&&/^sha256:[a-f0-9]{64}$/.test(observed.artifactDigest??''),
    'INSTALL_EVIDENCE_INVALID');
  verifyProvisionReceipt(observed.receipt,{id:observed.runId,head_sha:observed.workflowSha},{id:observed.jobId});
  const installed=await installOwnerDispatchFixture({proof,entry,catalogueProofSql,provisioningReceipt:observed.receipt,env,event,fetcher});
  return {...installed,provisioning:{runId:observed.runId,workflowSha:observed.workflowSha,jobId:observed.jobId,
    artifactId:observed.artifactId,artifactDigest:observed.artifactDigest,databaseOid:observed.receipt.databaseOid,
    migrationVersion:observed.receipt.migrationVersion,migrationSqlSha256:observed.receipt.plan.migrationSqlSha256}};
}

const readJson=path=>JSON.parse(readFileSync(path,'utf8'));
const writeJson=(path,value)=>writeFileSync(path,JSON.stringify(value)+'\n',{flag:'wx',mode:0o600});
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{
    const [mode,evidencePath,packagePath,sqlPath,receiptPath]=process.argv.slice(2);
    const env=process.env,event=readJson(env.GITHUB_EVENT_PATH);
    if(mode==='verify'){
      const evidence=await verifyReceiverFixtureInstallEvidence({env,event,token:env.GITHUB_TOKEN,dir:dirname(evidencePath)});
      writeJson(evidencePath,evidence);
      console.log(evidence.status);
    }else{
      check(mode==='install','MODE_INVALID');
      const receipt=await installReceiverFixtureWithEvidence({env,event,evidence:readJson(evidencePath),
        proof:readJson(join(packagePath,'package-proof.json')),entry:readFileSync(join(packagePath,'index.ts')),
        catalogueProofSql:readFileSync(sqlPath)});
      writeJson(receiptPath,receipt);
      console.log(receipt.status);
    }
  }catch(error){
    console.error(/^OWNER_RECEIVER_FIXTURE_[A-Z0-9_]+$/.test(error?.message??'')?error.message:'OWNER_RECEIVER_FIXTURE_WORKFLOW_FAILED');
    process.exitCode=1;
  }
}
