import {execFileSync} from 'node:child_process';
import {readFileSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {decodeOwner467Archive, downloadOwner467VerifiedArchive, readOwner467AuthenticatedJson} from './owner-467-external-authorizer.mjs';
import {createOwner467RunnerGitHub, githubApi, invalidWorkflowPush} from './owner-467-runner-github.mjs';
import {createOwner467RunnerEpochCoordinator} from './owner-467-runner-epoch-coordinator.mjs';
import {createOwner467RunnerEpochStageReaders} from './owner-467-runner-epoch-stage-read.mjs';
import {digest, qaProject, requireCheck} from './locked-release.mjs';

const opsSha = '61bb46b371bf586ad57b41c90ea590bb9e25aa38';
const adapterSha = '26452864a2310982d33738302b7615aa372619a3';
const installFile = 'owner-467-runner-adapter-install.yml';
const epochFile = 'owner-467-runner-epoch-initialize.yml';
const epochPath = '.github/workflows/' + epochFile;
const member = 'install-receipt.json';
const artifactName = 'owner-467-runner-adapter-install-receipt-attempt-1';
const epochTitle = 'Owner 467 QA runner epoch / ';
const nativeJob = 'initialize-owner-467-runner-epoch';
const writeStep = 'Initialize only the isolated Owner runner epoch';
const tokenFormatFailure = Object.freeze({runId:52689439964,jobId:163062417255,head:'35f42b2fa538d4f1f9a3c7a2255744ab1d3f6036'});
const schema = 'freight_qa_rc20261110';
const runtime = 'freight-api-qa-rc20261110';
const slug = 'freight-owner-467-runner-dispatch-qa';
const runtimeIndexSha = '0fc866f11eb12bfd5d5716d24aa7cc37d626a6eb0a4855591a70ab39684f140c';
const reviewedRuntime = Object.freeze({id:'0d4cedaf-3bcd-487b-b820-7b6a0b8d5a82',version:99,verifyJwt:false,importMap:true,
  providerBundleSha256:'7d0d8c5c6bc5a6937a2242f055c8c1d06420e8230000f15f2a790ea7f040c06a'});
const numeric = /^[1-9][0-9]{0,15}$/;
const sha256 = /^[a-f0-9]{64}$/;
const sha40 = /^[a-f0-9]{40}$/;
const positive = value => Number.isSafeInteger(value) && value > 0;
const check = (condition,code) => requireCheck(condition,'OWNER_467_RUNNER_EPOCH_CLI_'+code);

function exactInput(env,event){
  const input=event?.inputs;
  const installationRunId=Number(input?.installation_run_id),artifactId=Number(input?.installation_artifact_id);
  check(env.GITHUB_ACTIONS==='true'&&env.GITHUB_REPOSITORY==='hakaru4i-afk/freight-quotes-web'&&env.GITHUB_REPOSITORY_ID==='1437417858'&&
    env.GITHUB_REF==='refs/heads/main'&&env.GITHUB_REF_PROTECTED==='true'&&env.GITHUB_JOB===nativeJob&&
    env.GITHUB_WORKFLOW_REF==='hakaru4i-afk/freight-quotes-web/.github/workflows/'+epochFile+'@refs/heads/main'&&
    env.GITHUB_EVENT_NAME==='workflow_dispatch'&&env.RUNNER_ENVIRONMENT==='github-hosted'&&env.GITHUB_ACTOR==='hakaru4i-afk'&&
    env.GITHUB_ACTOR_ID==='349383214'&&env.GITHUB_TRIGGERING_ACTOR===env.GITHUB_ACTOR&&env.GITHUB_RUN_ATTEMPT==='1'&&
    env.QA_BROKER_WINDOW===''&&sha40.test(env.GITHUB_SHA??'')&&numeric.test(env.GITHUB_RUN_ID??'')&&
    ['main','refs/heads/main'].includes(event?.ref)&&input&&Object.keys(input).length===3&&
    input.confirmation==='INITIALIZE OWNER 467 RUNNER EPOCH'&&numeric.test(input.installation_run_id??'')&&
    numeric.test(input.installation_artifact_id??'')&&positive(installationRunId)&&positive(artifactId)&&
    installationRunId!==Number(env.GITHUB_RUN_ID),'CONTEXT_UNVERIFIED');
  return {installationRunId,artifactId};
}

async function checkNativeHistory(nativeRead,epoch,env){
  const history=await nativeRead(`actions/workflows/${epoch.id}/runs?per_page=50`);
  const runs=history?.workflow_runs;
  const current=runs?.find(run=>run?.id===Number(env.GITHUB_RUN_ID));
  check(Array.isArray(runs)&&history.total_count===runs.length&&runs.length<=50&&positive(current?.run_number)&&
    new Set(runs.map(run=>run?.run_number)).size===runs.length&&
    runs.filter(run=>run.run_number<=current.run_number).length===current.run_number,'EPOCH_HISTORY_INCOMPLETE');
  for(const previous of runs.filter(run=>run.run_number<current.run_number)){
    check(positive(previous.id),'PRIOR_EPOCH_UNVERIFIED');
    const previousPath=`actions/runs/${previous.id}`;
    const inventoryPath=previousPath+'/attempts/1/jobs?per_page=100';
    if(invalidWorkflowPush(previous,epoch.id,epochPath)){
      const [attempt,inventory,artifacts]=await Promise.all([
        nativeRead(previousPath+'/attempts/1'),nativeRead(inventoryPath),nativeRead(previousPath+'/artifacts?per_page=100')]);
      check(invalidWorkflowPush(attempt,epoch.id,epochPath)&&attempt.id===previous.id&&attempt.run_number===previous.run_number&&
        attempt.head_sha===previous.head_sha&&inventory?.total_count===0&&Array.isArray(inventory.jobs)&&inventory.jobs.length===0&&
        artifacts?.total_count===0&&Array.isArray(artifacts.artifacts)&&artifacts.artifacts.length===0,'PRIOR_EPOCH_WRITE_POSSIBLE');
      continue;
    }
    check(previous.workflow_id===epoch.id&&previous.path===epochPath&&
      previous.display_title===epochTitle+previous.id&&previous.head_branch==='main'&&
      previous.event==='workflow_dispatch'&&previous.run_attempt===1&&previous.status==='completed','PRIOR_EPOCH_UNVERIFIED');
    const inventory=await nativeRead(inventoryPath);
    const jobs=inventory?.jobs;
    const prior=jobs?.[0];
    const writes=prior?.steps?.filter(step=>step.name===writeStep);
    check(Array.isArray(jobs)&&jobs.length===1&&inventory.total_count===1&&prior.name===nativeJob&&
      prior.run_id===previous.id&&prior.run_attempt===1&&prior.head_sha===previous.head_sha&&prior.status==='completed','PRIOR_EPOCH_UNVERIFIED');
    if(previous.id===tokenFormatFailure.runId&&prior.id===tokenFormatFailure.jobId&&previous.head_sha===tokenFormatFailure.head){
      // The exact native log showed GITHUB_CONFIGURATION before any provider client was created.
      // The new run still requires an independent empty epoch and exact, locked database readback.
      const artifacts=await nativeRead(previousPath+'/artifacts?per_page=100');
      check(previous.conclusion==='failure'&&prior.conclusion==='failure'&&writes?.length===1&&writes[0].status==='completed'&&
        writes[0].conclusion==='failure'&&artifacts?.total_count===0&&Array.isArray(artifacts.artifacts)&&artifacts.artifacts.length===0,
      'PRIOR_EPOCH_WRITE_POSSIBLE');
      continue;
    }
    check(previous.head_sha===env.GITHUB_SHA&&(prior.conclusion==='skipped'||(writes?.length===1&&writes[0].conclusion==='skipped')),
      'PRIOR_EPOCH_WRITE_POSSIBLE');
  }
}

export async function initializeOwner467RunnerEpoch({env,event,backend,output,fetcher=fetch}){
  const {installationRunId,artifactId}=exactInput(env,event);
  check(resolve(backend)===join(resolve(env.GITHUB_WORKSPACE),'owner-467-runner-epoch-backend')&&
    resolve(output)===join(resolve(env.RUNNER_TEMP),'owner-467-runner-epoch','epoch-receipt.json'),'LOCAL_PATH_UNVERIFIED');
  const git=(...args)=>execFileSync('git',args,{cwd:backend,encoding:'utf8',env:{PATH:process.env.PATH}}).trim();
  check(git('rev-parse','HEAD')===opsSha&&git('status','--porcelain','--untracked-files=all')==='','BACKEND_SOURCE_UNVERIFIED');
  const moduleUrl=file=>pathToFileURL(join(backend,'scripts/release',file)).href;
  const [{createOwner467RunnerEpochReadinessVerifier},{createOwner467RunnerQaEpochManagementPlan}]=await Promise.all([
    import(moduleUrl('owner-467-runner-epoch-readiness.mjs')),import(moduleUrl('task-classification-transition.mjs'))]);

  const github=createOwner467RunnerGitHub({env,fetcher});
  const installWorkflow='actions/workflows/'+installFile;
  const epochWorkflow='actions/workflows/'+epochFile;
  const installPath='actions/runs/'+installationRunId;
  const artifactPath=installPath+'/artifacts?per_page=100';
  const nativeRead=path=>readOwner467AuthenticatedJson(githubApi+'/'+path,env.GITHUB_TOKEN,fetcher);
  const [pins,installer,epoch,archiveList]=await Promise.all([
    github.reviewPins(env.GITHUB_SHA),nativeRead(installWorkflow),nativeRead(epochWorkflow),nativeRead(artifactPath)]);
  check(installer?.path==='.github/workflows/'+installFile&&installer.state==='active'&&positive(installer.id)&&
    epoch?.path==='.github/workflows/'+epochFile&&epoch.state==='active'&&positive(epoch.id)&&epoch.id!==installer.id,
  'WORKFLOW_REGISTRATION_UNVERIFIED');
  await checkNativeHistory(nativeRead,epoch,env);

  const artifact=archiveList?.artifacts?.[0];
  check(Array.isArray(archiveList?.artifacts)&&archiveList.artifacts.length===1&&archiveList.total_count===1&&
    artifact?.id===artifactId&&artifact.name===artifactName&&artifact.expired===false&&positive(artifact.size_in_bytes)&&
    artifact.size_in_bytes<=65536&&/^sha256:[a-f0-9]{64}$/.test(artifact.digest??'')&&
    artifact.workflow_run?.id===installationRunId&&artifact.workflow_run.head_sha===env.GITHUB_SHA,'INSTALL_ARTIFACT_UNVERIFIED');
  const bytes=new Uint8Array(await downloadOwner467VerifiedArchive(artifact,env.GITHUB_TOKEN,fetcher));
  const receipt=decodeOwner467Archive(bytes,member);
  const workflows={runnerWorkflowId:pins.runnerWorkflowId,sinkWorkflowId:pins.sinkWorkflowId,
    finalizerWorkflowId:pins.finalizerWorkflowId,workflowSha:env.GITHUB_SHA,launcherJobSha:pins.launcherJobSha,finalizerJobSha:pins.finalizerJobSha};
  const reviewedWorkflowsSha256=digest(JSON.stringify(workflows));
  check(receipt?.status==='OWNER_467_RUNNER_ADAPTER_INSTALLED'&&receipt.project===qaProject&&receipt.schema===schema&&receipt.slug===slug&&
    receipt.sourceCommit===adapterSha&&receipt.reviewedWorkflowsSha256===reviewedWorkflowsSha256&&
    sha256.test(receipt.packageProofSha256??'')&&sha256.test(receipt.entrySha256??'')&&
    receipt.adapterReadbackVerified===true&&receipt.productionAuthorized===false,'INSTALL_RECEIPT_UNVERIFIED');

  const reviewedInstall={workflowId:installer.id,runId:installationRunId,artifactId,artifactDigest:artifact.digest,
    packageProofSha256:receipt.packageProofSha256,reviewedWorkflowsSha256};
  const readInstallArchive=reference=>{
    check(reference.runId===installationRunId&&reference.artifactId===artifactId&&reference.artifactDigest===artifact.digest&&
      reference.sizeInBytes===bytes.byteLength,'INSTALL_ARCHIVE_CONTEXT_UNVERIFIED');
    return new Uint8Array(bytes);
  };
  const stage=createOwner467RunnerEpochStageReaders({providerToken:env.SUPABASE_ACCESS_TOKEN,readOnlyToken:env.FQ_TASK25_DB_READ_TOKEN,fetcher});
  const reviewedAdapter={project:qaProject,schema,runtime,adapterSlug:slug,issueId:6864729242,frontendSha:env.GITHUB_SHA,
    backendSha:adapterSha,workflowSha:env.GITHUB_SHA,runtimeBundleSha256:runtimeIndexSha,adapterBundleSha256:receipt.entrySha256};
  const initialize=createOwner467RunnerEpochCoordinator({reviewedAdapter,reviewedInstall,reviewedRuntime,epochWorkflowId:epoch.id,
    createReadinessVerifier:createOwner467RunnerEpochReadinessVerifier,createManagementPlan:createOwner467RunnerQaEpochManagementPlan,
    readGithub:path=>path===installWorkflow?installer:path===artifactPath?archiveList:nativeRead(path),
    readInstallArchive,...stage,fetcher});
  const completed=await initialize({env,event,managementToken:env.SUPABASE_ACCESS_TOKEN,readOnlyToken:env.FQ_TASK25_DB_READ_TOKEN});
  writeFileSync(output,JSON.stringify(completed,null,2)+'\n',{flag:'wx',mode:0o600});
  return completed;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  try {
    const [, , backend,output]=process.argv;
    check(process.argv.length===4,'ARGUMENTS_DENIED');
    const event=JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH,'utf8'));
    const receipt=await initializeOwner467RunnerEpoch({env:process.env,event,backend,output});
    console.log(JSON.stringify({status:receipt.status,phase:receipt.phase,epoch:receipt.epoch,productionAuthorized:false}));
  } catch(error) {
    console.error(/^OWNER_467_[A-Z0-9_]+$/.test(error?.message??'')?error.message:'OWNER_467_RUNNER_EPOCH_CLI_UNCONFIRMED');
    process.exitCode=1;
  }
}
