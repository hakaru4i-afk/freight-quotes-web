import {execFileSync} from 'node:child_process';
import {existsSync,lstatSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import {digest,qaProject,requireCheck,sha40,web} from './locked-release.mjs';
import {createOwner467RunnerAdapterInstaller} from './owner-467-runner-adapter-install.mjs';
import {invalidWorkflowPush} from './owner-467-runner-github.mjs';

const repoId=1437417858,ownerId=349383214,owner='hakaru4i-afk',schema='freight_qa_rc20261110';
const slug='freight-owner-467-runner-dispatch-qa';
const backendSha='26452864a2310982d33738302b7615aa372619a3';
const registeredSha='9c739bccf086c45072eee5d403f56199a877f4ff';
const reusableSha='dcb9e44cefa702150374fbffc3b9de185a77528a';
const entrypointSha='403b659433707268ef16dccf9bb0e48476da2d8d';
const filename='owner-467-runner-adapter-install.yml',workflow='.github/workflows/'+filename,jobName='install-owner-467-runner-adapter';
const runName=id=>`Owner 467 QA adapter install / ${id}`;
const sourceStep='Verify the exact protected source checkouts';
const toolStep='Prepare the pinned adapter build tool';
const buildStep='Build two isolated Owner runner adapter packages';
const phases={prepare:'Resolve protected Owner runner adapter pins',approve:'Bind approved pins and exact package bytes',
  install:'Create and verify only the isolated Owner runner adapter'};
const prerequisites={prepare:[sourceStep],approve:[sourceStep,phases.prepare,toolStep,buildStep],
  install:[sourceStep,phases.prepare,toolStep,buildStep,phases.approve]};
const controlFiles=[workflow,'scripts/release/owner-467-runner-adapter-install-cli.mjs','scripts/release/owner-467-runner-adapter-install.mjs',
  'scripts/release/owner-467-runner-github.mjs','scripts/release/locked-qa-runtime.mjs','scripts/release/locked-release.mjs',
  'tests/task12-ci-environment-policy.mjs'];
const registered=[
  ['owner-467-runner-dispatch.yml',473918043,'Owner 467 protected QA runner dispatch','41a7b975428d58d67cd307b9220fca1538a1bc9d'],
  ['owner-467-bot-sink.yml',473918038,'Owner 467 protected QA bot handoff','c2f10b6f923b3dad7812506320546e499057d690'],
  ['owner-467-runner-finalize.yml',473918047,'Owner 467 protected QA runner finalization','810b79cfa83655bb7dff5db7adc7bb84b16a3919']
];
const reused=[
  ['owner-467-runner-authority.yml','9cb827bff753795206589f70c1f2b096dfc45789'],
  ['owner-467-runner-finalize-authority.yml','b2181748543c754d6e3b9f272300b9c49623bacb']
];
const adapterSource='src/owner-467-runner-dispatch-qa/';
const backendFiles=[...['deno.json','evidence.mjs','handler.mjs','index.ts'].map(name=>adapterSource+name),
  ...['database-target.mjs','native-owner-dispatch.mjs','owner-467-bot-receipt-readback.mjs','owner-467-external-authorization.mjs',
    'owner-dispatch-journal.mjs','owner-package-approval-transport.mjs','task-classification.mjs'].map(name=>'src/transport-application/'+name),
  'scripts/release/build-edge-package.mjs'];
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
    sha40.test(env.GITHUB_SHA??'')&&['main','refs/heads/main'].includes(event?.ref)&&event.inputs?.mode==='install'&&
    Object.keys(event.inputs).length===1,'CONTEXT_DENIED');
  return {runId,workflowSha:env.GITHUB_SHA};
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
    check(sourceRun(previous,workflowId)&&previous.id===entry.id&&previous.run_number===entry.run_number&&
      previous.head_sha===entry.head_sha&&previous.status==='completed'&&verifyHistoricalSource(previous.head_sha,scope.workflowSha),
    'PRIOR_INSTALL_RUN_UNCONFIRMED');
    const prior=await jobsFor(previous);
    check(prior.status==='completed'&&((prior.conclusion==='skipped'&&prior.steps.every(step=>completed(step,'skipped')))||
      completed(soleStep(prior,phases.install),'skipped')),'PRIOR_CREATE_POSSIBLE');
  }
  return job.id;
}

function gitValue(cwd,args){
  return execFileSync('git',args,{cwd,stdio:['ignore','pipe','pipe'],maxBuffer:4*1024*1024});
}
const gitText=(cwd,...args)=>gitValue(cwd,args).toString('utf8').trim();

export function owner467RunnerInstallGitChecks(frontendDirectory,backendDirectory){
  const fe=(...args)=>gitText(frontendDirectory,...args);
  const be=(...args)=>gitText(backendDirectory,...args);
  return {
    verifySource(workflowSha){
      check(fe('rev-parse','HEAD')===workflowSha&&be('rev-parse','HEAD')===backendSha,'SOURCE_HEAD_CHANGED');
      check(!fe('status','--porcelain','--untracked-files=all','--',...controlFiles)&&
        !be('status','--porcelain','--untracked-files=all','--',adapterSource,'src/transport-application','scripts/release/build-edge-package.mjs'),
      'SOURCE_CHECKOUT_DIRTY');
      fe('merge-base','--is-ancestor',registeredSha,workflowSha);
      fe('merge-base','--is-ancestor',reusableSha,workflowSha);
      fe('merge-base','--is-ancestor',entrypointSha,workflowSha);
      check(registered.every(([name,,,blob])=>fe('rev-parse',`${workflowSha}:.github/workflows/${name}`)===blob)&&
        reused.every(([name,blob])=>fe('rev-parse',`${reusableSha}:.github/workflows/${name}`)===blob&&
          fe('rev-parse',`${workflowSha}:.github/workflows/${name}`)===blob),'REGISTERED_WORKFLOW_CHANGED');
    },
    verifyHistoricalSource(previous,current){
      fe('merge-base','--is-ancestor',previous,current);
      return controlFiles.every(path=>fe('rev-parse',previous+':'+path)===fe('rev-parse',current+':'+path));
    },
    backendFile(path){return gitValue(backendDirectory,['show',backendSha+':'+path]);}
  };
}

async function observeNative({env,event,phase,git,fetcher}){
  const scope=authorize(env,event,phase);
  git.verifySource(scope.workflowSha);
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
  const pins={runnerWorkflowId:workflows[0].id,sinkWorkflowId:workflows[1].id,finalizerWorkflowId:workflows[2].id,
    workflowSha:scope.workflowSha,launcherJobSha:reusableSha,finalizerJobSha:reusableSha};
  return {pins,scope:{...scope,jobId,workflowId:installer.id}};
}

function verifyProtectedMain(branch,sha){
  check(branch?.name==='main'&&branch.protected===true&&branch.commit?.sha===sha,'PROTECTED_MAIN_CHANGED');
}

function reviewedPackage({packageProofBytes,entry,bundle,deno},pins,git){
  let proof;
  try{proof=JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(packageProofBytes));}
  catch{throw Error('OWNER_467_RUNNER_INSTALL_CLI_PACKAGE_JSON_INVALID');}
  const hashes=proof?.sourceHashes;
  check(proof?.sourceCommit===backendSha&&proof.project===qaProject&&proof.function===slug&&proof.qaDataSchema===schema&&
    proof.entrySha256===digest(entry)&&proof.bundleSha256===proof.entrySha256&&proof.uncompressedBytes===entry.length&&entry.equals(bundle)&&
    isDeepStrictEqual(proof.reviewedWorkflows,pins)&&proof.reviewedWorkflowsSha256===digest(JSON.stringify(pins))&&
    deno.equals(git.backendFile(adapterSource+'deno.json'))&&hashes&&Object.keys(hashes).length===backendFiles.length&&
    backendFiles.every(path=>hashes[path]===digest(git.backendFile(path))),'PACKAGE_SOURCE_UNPROVEN');
  return {status:'OWNER_467_RUNNER_INSTALL_APPROVED',project:qaProject,slug,schema,sourceCommit:backendSha,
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

export async function installOwner467RunnerWithApproval({env,event,git,pins,primary,approval,claimWriteAttempt,fetcher=fetch,now=Date.now}){
  check(typeof claimWriteAttempt==='function','WRITE_CLAIM_REQUIRED');
  const observed=await observeNative({env,event,phase:'install',git,fetcher});
  check(isDeepStrictEqual(observed.pins,pins),'REVIEWED_PINS_CHANGED');
  const packageApproval=reviewedPackage(primary,observed.pins,git);
  const current=now();
  check(approval?.status==='OWNER_467_RUNNER_INSTALL_APPROVAL_VERIFIED'&&Object.keys(approval).length===7&&
    Object.entries(observed.scope).every(([key,value])=>approval[key]===value)&&positive(approval.observedMs)&&
    current>=approval.observedMs&&current-approval.observedMs<=60000&&isDeepStrictEqual(approval.packageApproval,packageApproval),'APPROVAL_CHANGED');
  const install=createOwner467RunnerAdapterInstaller({verifyInstallApproval:async submitted=>{
    check(submitted===approval,'APPROVAL_CHANGED');
    await claimWriteAttempt({...observed.scope,packageProofSha256:packageApproval.packageProofSha256});
    return packageApproval;
  },beforeCreate:async()=>{
    const read=githubReader(env.GITHUB_TOKEN,fetcher);
    verifyProtectedMain(await read('branches/main'),observed.scope.workflowSha);
  },fetcher});
  return install({evidence:approval,packageProofBytes:primary.packageProofBytes,entry:primary.entry,token:env.SUPABASE_ACCESS_TOKEN});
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
      const receipt=await installOwner467RunnerWithApproval({env,event,git,pins:readJson(pinsPath),primary:readPackage(packagePath),
        approval:readJson(extraPath),claimWriteAttempt});
      writeJson(receiptPath,receipt);
      console.log(receipt.status);
    }
  }catch(error){
    console.error(/^OWNER_467_RUNNER_INSTALL_[A-Z0-9_]+$/.test(error?.message??'')?error.message:'OWNER_467_RUNNER_INSTALL_CLI_FAILED');
    process.exitCode=1;
  }
}
