import {execFileSync} from 'node:child_process';
import {appendFileSync,existsSync,lstatSync,readFileSync,writeFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import {digest,qaProject,requireCheck,sha40,web} from './locked-release.mjs';
import {createOwner467RunnerAdapterInstaller,createOwner467RunnerAdapterReplacer,Owner467VerifiedRollbackError} from './owner-467-runner-adapter-install.mjs';
import {invalidWorkflowPush} from './owner-467-runner-github.mjs';
import {decodeOwner467Archive,downloadOwner467VerifiedArchive} from './owner-467-external-authorizer.mjs';

const repoId=1437417858,ownerId=349383214,owner='hakaru4i-afk',schema='freight_qa_rc20261110';
const slug='freight-owner-467-runner-dispatch-qa';
const backendSha='26452864a2310982d33738302b7615aa372619a3';
const recoveryBackendSha='4bff33c231c82370c56ff9c18ecc79ce7e814c11';
const recoveryWorkflow='owner-467-external-dispatch.yml';
const recoveryWorkflowId=473882175;
const recoveryJobSha='754b88a05e948ad903b8abc74945d7abad59edf3';
const recoveryWorkflowBlobs={
  [recoveryWorkflow]:'83f48fcd07a115c05e321d6943cf2ec69b66e4dc',
  'owner-467-reserve-authority.yml':'37fe01cf5a2cb7d381d74529f6a6c0883242d7d8',
  'owner-467-finalize-authority.yml':'d9c2b9988b7e913b36cf1391ad518e9a09c9fae7',
};
const reviewedOriginal=Object.freeze({
  claimSha256:'445b83c656fd645637741747461aa456aa3ef7ff4901bfaa2fd9193aa18e4849',
  intentSha256:'47a685823bc93c90724d5c0e7e11151217ceded99117f0137a16972499568267',
  launcherRunId:52694411412,sinkRunId:52694448080,workflowSha:'2bcceae020f6d3fdf61dfeb4ee2559dc0b2c3dc0',
});
const registeredSha='c7adbacec23a8e362d4b54d8a92bf22aca6016f4';
const reusableSha='1c1f949d8f0fbbcc5cfeda5cf59d8cbe509f373d';
const entrypointSha='05f5825f4dc84cb2878ba7be211014f802bcc1be';
const filename='owner-467-runner-adapter-install.yml',workflow='.github/workflows/'+filename,jobName='install-owner-467-runner-adapter';
const runName=id=>`Owner 467 QA adapter install / ${id}`;
const initialInstallation=Object.freeze({runId:52689341267,runNumber:3,jobId:163062089823,head:'35f42b2fa538d4f1f9a3c7a2255744ab1d3f6036',
  artifactId:18214604555,digest:'sha256:392a2dac27ad98fdb04c1b4652cf5c9353f751b6c6b8735d5af6967bcb0ed8ae',size:580});
const previousRebind=Object.freeze({runId:52690654988,runNumber:4,jobId:163066385405,head:'6ea3cd658ab2dfbe52e7f0413e83d490e8c2b32f',
  artifactId:18216685284,digest:'sha256:080a21005bef52dd6852ecb237a8b197d23f7b80925374b87648c90039b7e01f',size:580});
const branchRecoveryRebind=Object.freeze({runId:52692791431,runNumber:5,jobId:163073330137,head:'1f6017d66a04504534af7449e2c74f1f7790da16',
  artifactId:18217120931,digest:'sha256:fc43d5465adc76bfa929924d1a6791d4726fdab8cd8a36714650877412465d94',size:580});
const currentV4=Object.freeze({runId:52694215306,runNumber:6,jobId:163078006854,head:reviewedOriginal.workflowSha,
  artifactId:18217351279,digest:'sha256:c1fa432f754bc81e4ba2399b10b45544e4f123e4fbafa7b3ad6a511a9552f0c1',size:580});
const reviewedHistory=[initialInstallation,previousRebind,branchRecoveryRebind,currentV4];
const retainedV4=Object.freeze({id:'0caccda2-d4e0-456d-8bd1-59930d59c533',version:4,
  entrySha256:'745a181bdaf6c5162900259460e53c812e0c45a76552da14a3996ead30d00932',
  providerBundleSha256:'8b570d35e43f85636038b71326e9ecaa0cbd7fb66928a5ae6c6b36d97def99c7'});
const sourceStep='Verify the exact protected source checkouts';
const toolStep='Prepare the pinned adapter build tool';
const buildStep='Build two isolated Owner runner adapter packages';
const uploadStep='Run actions/upload-artifact@b7c566a772e6b6bfb58ed0dc250532a479d7789f';
const phases={prepare:'Resolve protected Owner runner adapter pins',approve:'Bind approved pins and exact package bytes',
  install:'Create and verify only the isolated Owner runner adapter'};
const prerequisites={prepare:[sourceStep],approve:[sourceStep,phases.prepare,toolStep,buildStep],
  install:[sourceStep,phases.prepare,toolStep,buildStep,phases.approve]};
const controlFiles=[workflow,'scripts/release/owner-467-runner-adapter-install-cli.mjs','scripts/release/owner-467-runner-adapter-install.mjs',
  'scripts/release/owner-467-runner-github.mjs','scripts/release/locked-qa-runtime.mjs','scripts/release/locked-release.mjs',
  'tests/task12-ci-environment-policy.mjs'];
const registered=[
  ['owner-467-runner-dispatch.yml',473918043,'Owner 467 protected QA runner dispatch','d8c3eda08f3fa60e85a3ac64f43d30249c6d0ce4'],
  ['owner-467-bot-sink.yml',473918038,'Owner 467 protected QA bot handoff','fe8d92910198142dd8cf775112f84c2d2c39930c'],
  ['owner-467-runner-finalize.yml',473918047,'Owner 467 protected QA runner finalization','2a8bc46acd913e76c7332d732fc4e540b937dd0d']
];
const reused=[
  ['owner-467-runner-authority.yml','e146954b907dcf8a634fbc1b26c7e57212db82c6'],
  ['owner-467-runner-finalize-authority.yml','46e0dee89fa83ec84287695770d72493984d3327']
];
const adapterSource='src/owner-467-runner-dispatch-qa/';
const backendFiles=[...['deno.json','evidence.mjs','handler.mjs','index.ts'].map(name=>adapterSource+name),
  ...['database-target.mjs','native-owner-dispatch.mjs','owner-467-bot-receipt-readback.mjs','owner-467-external-authorization.mjs',
    'owner-dispatch-journal.mjs','owner-package-approval-transport.mjs','task-classification.mjs'].map(name=>'src/transport-application/'+name),
  'scripts/release/build-edge-package.mjs'];
const recoveryFiles=[...backendFiles,adapterSource+'recovery-index.ts',adapterSource+'recovery.mjs',
  ...['owner-467-native-readback.mjs','owner-467-recovery-authority.mjs','owner-467-original-outcome-readback.mjs']
    .map(name=>'src/transport-application/'+name)];
const github='https://api.github.com/repos/'+web+'/';
const positive=value=>Number.isSafeInteger(value)&&value>0;
const check=(condition,code)=>requireCheck(condition,'OWNER_467_RUNNER_INSTALL_CLI_'+code);
const isOwner=value=>value?.id===ownerId&&value.login===owner&&value.type==='User';
const isRepo=value=>value?.id===repoId&&value.full_name===web;

function authorize(env,event,phase){
  const runId=Number(env?.GITHUB_RUN_ID);
  check(Object.hasOwn(phases,phase)&&env?.GITHUB_ACTIONS==='true'&&env.GITHUB_REPOSITORY===web&&env.GITHUB_REPOSITORY_ID===String(repoId)&&
    env.GITHUB_WORKFLOW_REF===`${web}/${workflow}@refs/heads/main`&&env.GITHUB_JOB===jobName&&env.GITHUB_REF==='refs/heads/main'&&
    env.GITHUB_REF_PROTECTED==='true'&&env.GITHUB_EVENT_NAME==='workflow_dispatch'&&env.GITHUB_ACTOR===owner&&
    env.GITHUB_ACTOR_ID===String(ownerId)&&env.GITHUB_TRIGGERING_ACTOR===owner&&env.GITHUB_RUN_ATTEMPT==='1'&&
    env.RUNNER_ENVIRONMENT==='github-hosted'&&env.QA_BROKER_WINDOW===''&&/^[1-9][0-9]{0,15}$/.test(env.GITHUB_RUN_ID)&&positive(runId)&&
    sha40.test(env.GITHUB_SHA??'')&&['main','refs/heads/main'].includes(event?.ref)&&['install','rebind'].includes(event.inputs?.mode)&&
    Object.keys(event.inputs).length===1,'CONTEXT_DENIED');
  return {runId,workflowSha:env.GITHUB_SHA,mode:event.inputs.mode};
}

function githubReader(token,fetcher){
  check(typeof token==='string'&&token.length>0&&token.length<=8192&&!/\s/.test(token),'GITHUB_TOKEN_REQUIRED');
  return async path=>{
    const response=await fetcher(github+path,{method:'GET',headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json',
      'X-GitHub-Api-Version':'2022-11-28'},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)});
    check(response.status===200&&response.body,'GITHUB_READ_UNCONFIRMED');
    const reader=response.body.getReader(),chunks=[];
    let length=0;
    try{
      for(;;){
        const {value,done}=await reader.read();
        if(done)break;
        length+=value.byteLength;
        check(length<=2*1024*1024,'GITHUB_RESPONSE_BOUNDED');
        chunks.push(Buffer.from(value));
      }
    }finally{void reader.cancel().catch(()=>{});reader.releaseLock();}
    try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks,length)));}
    catch{throw Error('OWNER_467_RUNNER_INSTALL_CLI_GITHUB_JSON_INVALID');}
  };
}

function exactList(body,key,limit){
  const values=body?.[key];
  check(Array.isArray(values)&&body.total_count===values.length&&values.length<=limit&&values.every(value=>positive(value?.id))&&
    new Set(values.map(value=>value.id)).size===values.length,'GITHUB_INVENTORY_UNCONFIRMED');
  return values;
}

function sourceRun(run,workflowId){
  return positive(run?.id)&&positive(run.run_number)&&run.workflow_id===workflowId&&run.path===workflow&&run.head_branch==='main'&&
    sha40.test(run.head_sha??'')&&run.event==='workflow_dispatch'&&run.run_attempt===1&&run.display_title===runName(run.id)&&
    isOwner(run.actor)&&isOwner(run.triggering_actor)&&isRepo(run.repository)&&isRepo(run.head_repository);
}

const soleStep=(job,name)=>{
  const matches=job.steps?.filter(step=>step?.name===name);
  return matches?.length===1?matches[0]:null;
};
const completed=(step,outcome)=>step?.status==='completed'&&step.conclusion===outcome;

async function observeInstallHistory(read,scope,workflowId,phase,verifyHistoricalSource){
  const catalogue=exactList(await read(`actions/workflows/${workflowId}/runs?per_page=50`),'workflow_runs',50);
  check(catalogue.every(run=>sourceRun(run,workflowId)||invalidWorkflowPush(run,workflowId,workflow))&&
    new Set(catalogue.map(run=>run.run_number)).size===catalogue.length,'HISTORY_UNCONFIRMED');
  const current=await read('actions/runs/'+scope.runId);
  const listed=catalogue.find(run=>run.id===scope.runId);
  check(sourceRun(current,workflowId)&&current.id===scope.runId&&current.head_sha===scope.workflowSha&&current.status==='in_progress'&&
    current.conclusion===null&&listed?.run_number===current.run_number&&listed.head_sha===scope.workflowSha&&listed.status==='in_progress',
  'CURRENT_RUN_UNCONFIRMED');
  check(catalogue.filter(run=>run.run_number<=current.run_number).length===current.run_number,'INSTALL_HISTORY_GAP');
  const jobsFor=async run=>{
    const jobs=exactList(await read(`actions/runs/${run.id}/attempts/1/jobs?per_page=100`),'jobs',100);
    const [job]=jobs;
    check(jobs.length===1&&job.name===jobName&&job.run_id===run.id&&job.run_attempt===1&&job.head_sha===run.head_sha&&
      Array.isArray(job.steps),'INSTALL_JOB_UNCONFIRMED');
    return job;
  };
  const job=await jobsFor(current),active=soleStep(job,phases[phase]);
  check(job.status==='in_progress'&&job.conclusion===null&&active?.status==='in_progress'&&active.conclusion==null&&
    prerequisites[phase].every(name=>completed(soleStep(job,name),'success')),'ACTIVE_INSTALL_JOB_UNCONFIRMED');

  const verifiedHistory=new Set();
  for(const entry of catalogue){
    if(entry.id===current.id)continue;
    if(entry.run_number>current.run_number){
      check(['requested','pending','queued','waiting'].includes(entry.status),'CONCURRENT_INSTALL_RUN');
      continue;
    }
    const previous=await read(`actions/runs/${entry.id}/attempts/1`);
    if(invalidWorkflowPush(previous,workflowId,workflow)){
      const [jobs,artifacts]=await Promise.all([
        read(`actions/runs/${entry.id}/attempts/1/jobs?per_page=100`),read(`actions/runs/${entry.id}/artifacts?per_page=100`)]);
      check(invalidWorkflowPush(entry,workflowId,workflow)&&previous.id===entry.id&&previous.run_number===entry.run_number&&
        previous.head_sha===entry.head_sha&&exactList(jobs,'jobs',100).length===0&&exactList(artifacts,'artifacts',100).length===0,
      'PRIOR_CREATE_POSSIBLE');
      continue;
    }
    const reviewed=scope.mode==='rebind'&&reviewedHistory.find(({runId})=>runId===entry.id);
    if(reviewed){
      check(sourceRun(previous,workflowId)&&sourceRun(entry,workflowId)&&previous.id===reviewed.runId&&
        [previous,entry].every(run=>run.head_sha===reviewed.head&&run.run_number===reviewed.runNumber&&
          run.status==='completed'&&run.conclusion==='success'),'REVIEWED_INSTALL_HISTORY_UNVERIFIED');
      const installed=await jobsFor(previous);
      check(installed.id===reviewed.jobId&&installed.status==='completed'&&installed.conclusion==='success'&&
        [...prerequisites.install,phases.install,uploadStep].every(name=>completed(soleStep(installed,name),'success')),
      'REVIEWED_INSTALL_HISTORY_UNVERIFIED');
      verifiedHistory.add(reviewed.runId);
      continue;
    }
    check(sourceRun(previous,workflowId)&&previous.id===entry.id&&previous.run_number===entry.run_number&&
      previous.head_sha===entry.head_sha&&previous.status==='completed'&&verifyHistoricalSource(previous.head_sha,scope.workflowSha),
    'PRIOR_INSTALL_RUN_UNCONFIRMED');
    const prior=await jobsFor(previous);
    check(prior.status==='completed'&&((prior.conclusion==='skipped'&&prior.steps.every(step=>completed(step,'skipped')))||
      completed(soleStep(prior,phases.install),'skipped')),'PRIOR_CREATE_POSSIBLE');
  }
  check(scope.mode!=='rebind'||reviewedHistory.every(({runId})=>verifiedHistory.has(runId)),'REVIEWED_INSTALL_HISTORY_UNVERIFIED');
  return job.id;
}

function gitValue(cwd,args){
  return execFileSync('git',args,{cwd,stdio:['ignore','pipe','pipe'],maxBuffer:4*1024*1024});
}
const gitText=(cwd,...args)=>gitValue(cwd,args).toString('utf8').trim();

export function owner467RunnerInstallGitChecks(frontendDirectory,backendDirectory){
  const fe=(...args)=>gitText(frontendDirectory,...args);
  const be=(...args)=>gitText(backendDirectory,...args);
  const backendSource=be('rev-parse','HEAD');
  return {
    verifySource(workflowSha,mode){
      check(fe('rev-parse','HEAD')===workflowSha&&backendSource===(mode==='rebind'?recoveryBackendSha:backendSha),
        'SOURCE_HEAD_CHANGED');
      check(!fe('status','--porcelain','--untracked-files=all','--',...controlFiles)&&
        !be('status','--porcelain','--untracked-files=all','--',adapterSource,'src/transport-application','scripts/release/build-edge-package.mjs'),
      'SOURCE_CHECKOUT_DIRTY');
      fe('merge-base','--is-ancestor',registeredSha,workflowSha);
      fe('merge-base','--is-ancestor',reusableSha,workflowSha);
      fe('merge-base','--is-ancestor',entrypointSha,workflowSha);
      if(mode==='rebind'){
        const installedHead=reviewedHistory.at(-1).head;
        check(workflowSha!==installedHead,'SUCCESSOR_SOURCE_UNVERIFIED');
        fe('merge-base','--is-ancestor',installedHead,workflowSha);
        fe('merge-base','--is-ancestor',recoveryJobSha,workflowSha);
        check(Object.entries(recoveryWorkflowBlobs).every(([name,blob])=>
          fe('rev-parse',workflowSha+':.github/workflows/'+name)===blob),'RECOVERY_WORKFLOW_CHANGED');
        check(Object.entries(recoveryWorkflowBlobs).filter(([name])=>name!==recoveryWorkflow).every(([name,blob])=>
          fe('rev-parse',recoveryJobSha+':.github/workflows/'+name)===blob),'RECOVERY_WORKFLOW_CHANGED');
      }
      check(registered.every(([name,,,blob])=>fe('rev-parse',`${workflowSha}:.github/workflows/${name}`)===blob)&&
        reused.every(([name,blob])=>fe('rev-parse',`${reusableSha}:.github/workflows/${name}`)===blob&&
          fe('rev-parse',`${workflowSha}:.github/workflows/${name}`)===blob),'REGISTERED_WORKFLOW_CHANGED');
    },
    verifyHistoricalSource(previous,current){
      fe('merge-base','--is-ancestor',previous,current);
      return controlFiles.every(path=>fe('rev-parse',previous+':'+path)===fe('rev-parse',current+':'+path));
    },
    backendFile(path){return gitValue(backendDirectory,['show',backendSource+':'+path]);}
  };
}

async function observeNative({env,event,phase,git,fetcher}){
  const scope=authorize(env,event,phase);
  git.verifySource(scope.workflowSha,scope.mode);
  const read=githubReader(env.GITHUB_TOKEN,fetcher);
  const [main,installer,...workflows]=await Promise.all([
    read('branches/main'),read('actions/workflows/'+filename),...registered.map(([name])=>read('actions/workflows/'+name))
  ]);
  verifyProtectedMain(main,scope.workflowSha);
  check(positive(installer?.id)&&installer.path===workflow&&installer.name==='Install isolated Owner 467 runner adapter'&&
    installer.state==='active','INSTALL_WORKFLOW_UNREGISTERED');
  check(registered.every(([name,id,title],index)=>workflows[index]?.id===id&&workflows[index].name===title&&
    workflows[index].path==='.github/workflows/'+name&&workflows[index].state==='active'),'REGISTERED_WORKFLOW_CHANGED');
  const jobId=await observeInstallHistory(read,scope,installer.id,phase,git.verifyHistoricalSource);
  const legacy={runnerWorkflowId:workflows[0].id,sinkWorkflowId:workflows[1].id,finalizerWorkflowId:workflows[2].id,
    workflowSha:scope.workflowSha,launcherJobSha:reusableSha,finalizerJobSha:reusableSha};
  let pins=legacy;
  if(scope.mode==='rebind'){
    const registeredRecovery=await read('actions/workflows/'+recoveryWorkflow);
    check(registeredRecovery?.id===recoveryWorkflowId&&registeredRecovery.state==='active'&&
      registeredRecovery.path==='.github/workflows/'+recoveryWorkflow&&
      registeredRecovery.name==='Owner 467 protected QA dispatch','RECOVERY_WORKFLOW_CHANGED');
    pins={legacy,recovery:{execution:{workflowSha:scope.workflowSha,reserveJobSha:recoveryJobSha,
      finalizeJobSha:recoveryJobSha},reviewedOriginal}};
  }
  return {pins,scope:{...scope,jobId,workflowId:installer.id}};
}

function verifyProtectedMain(branch,sha){
  check(branch?.name==='main'&&branch.protected===true&&branch.commit?.sha===sha,'PROTECTED_MAIN_CHANGED');
}

export async function requireIdleOwner467Dispatches(read){
  const workflows=new Set([...registered.map(([,id])=>id),recoveryWorkflowId]);
  const inventories=await Promise.all(['requested','queued','pending','waiting','in_progress'].map(async status=>
    exactList(await read('actions/runs?status='+status+'&per_page=100'),'workflow_runs',100)));
  check(inventories.every(runs=>runs.every(run=>positive(run.workflow_id)&&!workflows.has(run.workflow_id))),
    'OWNER_DISPATCH_NOT_IDLE');
}

function reviewedPackage({packageProofBytes,entry,bundle,deno},pins,git){
  let proof;
  try{proof=JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(packageProofBytes));}
  catch{throw Error('OWNER_467_RUNNER_INSTALL_CLI_PACKAGE_JSON_INVALID');}
  const hashes=proof?.sourceHashes;
  const legacy=pins.legacy??pins;
  const recovery=pins.recovery;
  const sourceCommit=recovery?recoveryBackendSha:backendSha;
  const files=recovery?recoveryFiles:backendFiles;
  check(proof?.sourceCommit===sourceCommit&&proof.project===qaProject&&proof.function===slug&&proof.qaDataSchema===schema&&
    proof.entrySha256===digest(entry)&&proof.bundleSha256===proof.entrySha256&&proof.uncompressedBytes===entry.length&&entry.equals(bundle)&&
    isDeepStrictEqual(proof.reviewedWorkflows,legacy)&&proof.reviewedWorkflowsSha256===digest(JSON.stringify(legacy))&&
    isDeepStrictEqual(proof.recovery,recovery)&&proof.recoverySha256===(recovery?digest(JSON.stringify(recovery)):undefined)&&
    deno.equals(git.backendFile(adapterSource+'deno.json'))&&hashes&&Object.keys(hashes).length===files.length&&
    files.every(path=>hashes[path]===digest(git.backendFile(path))),'PACKAGE_SOURCE_UNPROVEN');
  return {status:'OWNER_467_RUNNER_INSTALL_APPROVED',project:qaProject,slug,schema,sourceCommit,
    packageProofSha256:digest(packageProofBytes),entrySha256:proof.entrySha256,reviewedWorkflowsSha256:proof.reviewedWorkflowsSha256,
    productionAuthorized:false};
}

export async function prepareOwner467RunnerInstallPins({env,event,git,fetcher=fetch}){
  return (await observeNative({env,event,phase:'prepare',git,fetcher})).pins;
}

export async function approveOwner467RunnerInstall({env,event,git,pins,primary,rebuild,fetcher=fetch,now=Date.now}){
  const observed=await observeNative({env,event,phase:'approve',git,fetcher});
  check(isDeepStrictEqual(observed.pins,pins),'REVIEWED_PINS_CHANGED');
  const packageApproval=reviewedPackage(primary,observed.pins,git);
  check(isDeepStrictEqual(packageApproval,reviewedPackage(rebuild,observed.pins,git))&&
    primary.packageProofBytes.equals(rebuild.packageProofBytes)&&primary.entry.equals(rebuild.entry)&&primary.deno.equals(rebuild.deno),
  'INDEPENDENT_BUILD_MISMATCH');
  return {status:'OWNER_467_RUNNER_INSTALL_APPROVAL_VERIFIED',...observed.scope,observedMs:now(),packageApproval};
}

export async function installOwner467RunnerWithApproval({env,event,git,pins,primary,approval,claimWriteAttempt,
  claimRollbackAttempt,fetcher=fetch,now=Date.now}){
  check(typeof claimWriteAttempt==='function','WRITE_CLAIM_REQUIRED');
  const observed=await observeNative({env,event,phase:'install',git,fetcher});
  check(isDeepStrictEqual(observed.pins,pins),'REVIEWED_PINS_CHANGED');
  const packageApproval=reviewedPackage(primary,observed.pins,git);
  const current=now();
  check(approval?.status==='OWNER_467_RUNNER_INSTALL_APPROVAL_VERIFIED'&&Object.keys(approval).length===8&&
    Object.entries(observed.scope).every(([key,value])=>approval[key]===value)&&positive(approval.observedMs)&&
    current>=approval.observedMs&&current-approval.observedMs<=60000&&isDeepStrictEqual(approval.packageApproval,packageApproval),'APPROVAL_CHANGED');
  const claim=async submitted=>{
    check(submitted===approval,'APPROVAL_CHANGED');
    await claimWriteAttempt({...observed.scope,packageProofSha256:packageApproval.packageProofSha256});
  };
  const confirmMain=async()=>{
    const read=githubReader(env.GITHUB_TOKEN,fetcher);
    verifyProtectedMain(await read('branches/main'),observed.scope.workflowSha);
  };
  const candidate={evidence:approval,packageProofBytes:primary.packageProofBytes,entry:primary.entry,token:env.SUPABASE_ACCESS_TOKEN};
  if(observed.scope.mode==='rebind'){
    const previous=await previousAdapter(env.GITHUB_TOKEN,fetcher);
    check(previous.id===retainedV4.id&&previous.version===retainedV4.version&&previous.entrySha256===retainedV4.entrySha256&&
      typeof claimRollbackAttempt==='function','ROLLBACK_BASELINE_UNVERIFIED');
    const replace=createOwner467RunnerAdapterReplacer({verifyReplacementApproval:async submitted=>{
      await claim(submitted);
      return {approval:{...packageApproval,status:'OWNER_467_RUNNER_REPLACEMENT_APPROVED'},previous};
    },beforeReplace:async currentTarget=>{
      check(currentTarget.ezbr_sha256===retainedV4.providerBundleSha256,'ROLLBACK_BASELINE_UNVERIFIED');
      await confirmMain();
      await requireIdleOwner467Dispatches(githubReader(env.GITHUB_TOKEN,fetcher));
    },beforeRollback:async()=>{
      const refreshed=await observeNative({env,event,phase:'install',git,fetcher});
      check(isDeepStrictEqual(refreshed.scope,observed.scope)&&isDeepStrictEqual(refreshed.pins,observed.pins),
        'ROLLBACK_AUTHORIZATION_CHANGED');
      await requireIdleOwner467Dispatches(githubReader(env.GITHUB_TOKEN,fetcher));
      await claimRollbackAttempt({...refreshed.scope,id:previous.id,expectedVersion:previous.version+1,
        restoreEntrySha256:previous.entrySha256,forwardPackageProofSha256:packageApproval.packageProofSha256});
    },fetcher});
    try{
      const {status,previous:replaced,...installation}=await replace(candidate);
      check(status==='OWNER_467_RUNNER_ADAPTER_REPLACED'&&replaced?.id===previous.id&&replaced.version===previous.version,
        'REPLACEMENT_UNVERIFIED');
      return {...installation,status:'OWNER_467_RUNNER_ADAPTER_INSTALLED'};
    }catch(error){
      if(error instanceof Owner467VerifiedRollbackError)
        throw new Owner467VerifiedRollbackError({...error.receipt,runId:observed.scope.runId,
          workflowSha:observed.scope.workflowSha,jobId:observed.scope.jobId},error.cause);
      throw error;
    }
  }
  const install=createOwner467RunnerAdapterInstaller({verifyInstallApproval:async submitted=>{
    await claim(submitted);
    return packageApproval;
  },beforeCreate:confirmMain,fetcher});
  return install(candidate);
}

async function previousAdapter(token,fetcher){
  const read=githubReader(token,fetcher);
  const artifacts=await Promise.all(reviewedHistory.map(prior=>readPriorArtifact(prior,read)));
  const receipts=await Promise.all(artifacts.map(artifact=>readPriorReceipt(artifact,token,fetcher)));
  check(receipts.slice(1).every((next,index)=>{
    const prior=receipts[index];
    return next.id===prior.id&&next.version===prior.version+1&&next.entrySha256!==prior.entrySha256&&
      next.reviewedWorkflowsSha256!==prior.reviewedWorkflowsSha256;
  }),'PRIOR_GENERATION_UNVERIFIED');
  return receipts.at(-1);
}

async function readPriorArtifact(prior,read){
  const [artifact]=exactList(await read(`actions/runs/${prior.runId}/artifacts?per_page=100`),'artifacts',1);
  check(artifact?.id===prior.artifactId&&artifact.name==='owner-467-runner-adapter-install-receipt-attempt-1'&&
    artifact.expired===false&&artifact.digest===prior.digest&&artifact.size_in_bytes===prior.size&&
    artifact.workflow_run?.id===prior.runId&&artifact.workflow_run.head_sha===prior.head&&artifact.workflow_run.head_branch==='main'&&
    artifact.workflow_run.repository_id===repoId&&artifact.workflow_run.head_repository_id===repoId,'PRIOR_ARTIFACT_UNVERIFIED');
  return artifact;
}

async function readPriorReceipt(artifact,token,fetcher){
  const archive=await downloadOwner467VerifiedArchive(artifact,token,fetcher);
  const receipt=decodeOwner467Archive(archive,'install-receipt.json');
  check(receipt?.status==='OWNER_467_RUNNER_ADAPTER_INSTALLED'&&receipt.project===qaProject&&receipt.schema===schema&&
    receipt.slug===slug&&receipt.sourceCommit===backendSha&&receipt.adapterReadbackVerified===true&&receipt.productionAuthorized===false&&
    typeof receipt.id==='string'&&Number.isSafeInteger(receipt.version)&&receipt.version>=0,'PRIOR_ARTIFACT_UNVERIFIED');
  return receipt;
}

function readBoundedFile(path,max){
  const stat=lstatSync(path);
  check(stat.isFile()&&stat.size>0&&stat.size<=max,'INPUT_FILE_INVALID');
  const bytes=readFileSync(path);
  check(bytes.length===stat.size,'INPUT_FILE_CHANGED');
  return bytes;
}
const readJson=(path,max=32768)=>JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(readBoundedFile(path,max)));
const writeJson=(path,value)=>writeFileSync(path,JSON.stringify(value)+'\n',{flag:'wx',mode:0o600});
const readPackage=dir=>({packageProofBytes:readBoundedFile(join(dir,'package-proof.json'),32768),
  entry:readBoundedFile(join(dir,'index.ts'),1048576),bundle:readBoundedFile(join(dir,'bundle.mjs'),1048576),
  deno:readBoundedFile(join(dir,'deno.json'),4096)});

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{
    const [mode,backend,pinsPath,packagePath,extraPath,receiptPath,...extra]=process.argv.slice(2);
    check(backend&&pinsPath&&extra.length===0&&((mode==='prepare'&&!packagePath)||
      (mode==='approve'&&packagePath&&extraPath&&receiptPath)||(mode==='install'&&packagePath&&extraPath&&receiptPath)),'ARGUMENTS_INVALID');
    const env=process.env,event=readJson(env.GITHUB_EVENT_PATH),git=owner467RunnerInstallGitChecks(process.cwd(),backend);
    if(mode==='prepare'){
      writeJson(pinsPath,await prepareOwner467RunnerInstallPins({env,event,git}));
      console.log('OWNER_467_RUNNER_INSTALL_PINS_VERIFIED');
    }else if(mode==='approve'){
      const approval=await approveOwner467RunnerInstall({env,event,git,pins:readJson(pinsPath),primary:readPackage(packagePath),rebuild:readPackage(extraPath)});
      writeJson(receiptPath,approval);
      console.log(approval.status);
    }else{
      check(!existsSync(receiptPath),'RECEIPT_ALREADY_EXISTS');
      const claimWriteAttempt=value=>writeJson(extraPath+'.attempt',value);
      const claimRollbackAttempt=value=>{
        const {id,expectedVersion,restoreEntrySha256,forwardPackageProofSha256,...scope}=value;
        check(isDeepStrictEqual(readJson(extraPath+'.attempt'),{...scope,packageProofSha256:forwardPackageProofSha256}),
          'ROLLBACK_WRITE_CLAIM_UNVERIFIED');
        writeJson(extraPath+'.rollback-attempt',value);
      };
      try{
        const receipt=await installOwner467RunnerWithApproval({env,event,git,pins:readJson(pinsPath),primary:readPackage(packagePath),
          approval:readJson(extraPath),claimWriteAttempt,claimRollbackAttempt});
        writeJson(receiptPath,receipt);
        console.log(receipt.status);
      }catch(error){
        if(error instanceof Owner467VerifiedRollbackError){
          writeJson(join(dirname(receiptPath),'rollback-receipt.json'),error.receipt);
          if(env.GITHUB_OUTPUT)appendFileSync(env.GITHUB_OUTPUT,'rollback_verified=true\n');
          console.log(JSON.stringify(error.receipt));
        }
        throw error;
      }
    }
  }catch(error){
    console.error(/^OWNER_467_RUNNER_INSTALL_[A-Z0-9_]+$/.test(error?.message??'')?error.message:'OWNER_467_RUNNER_INSTALL_CLI_FAILED');
    process.exitCode=1;
  }
}
