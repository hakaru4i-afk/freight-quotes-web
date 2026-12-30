import {mkdtempSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {downloadVerifiedArtifact,extractVerifiedReports} from './locked-cumulative-evidence.mjs';
import {digest,qaFunction,qaProject,requireCheck,sha40,stagingUrl,web} from './locked-release.mjs';
import {stagingPairBytes,stagingPairFile} from './locked-qa-runtime.mjs';

const workflow='.github/workflows/owner-467-resume.yml';
const workflowId=473538694;
const workflowTitle='Protected existing Owner 467 branch restoration';
const sourceStep='Verify the exact reviewed sources and exercise the branch guard';
const effectStep='Reconcile the original intake and restore the missing exact ref';
const artifactStep='Record the exact branch and protected base';
const createConfirmation='RESTORE OWNER 467 BRANCH';
const advanceConfirmation='FAST-FORWARD OWNER 467 BRANCH';
const api='https://api.github.com/repos/'+web;
const schema='freight_qa_rc20261110';
const catalogue='https://api.supabase.com/v1/projects/'+qaProject+'/database/query/read-only';
const issueId=6864729242;
const issueUrl='https://github.com/'+web+'/issues/467';
const sourceKey='github:freight-quotes-web:issue:'+issueId;
const recordId='GH-FE-467';
const branch='owner-task/17ae1c47-371f-409a-8fea-3b97b21f3a8b';
const ref='refs/heads/'+branch;
const identityDigest='429f22c30514a0a56e6ed30356102ac6b66a1c92927b6b649d812a3e7ac6bb32';
const deadline='2027-01-04';
const original={run:52297025930,job:161734890643,base:'398e06b8531653f4db42293ac12075da557d01ff',id:18051316815,
  digest:'sha256:33be3681cd97c297bf680028690133fb9be15a4bf55ca0679792fd3c21375be3'};
const previous={pr:563,head:'de2999c56f7ce16fccda77c61349f69943810e7a',merge:'82f1b016817776bb1926ede9b1b8627e10dbbccd'};
const restored={run:52692924323,job:163073766812,base:'1f6017d66a04504534af7449e2c74f1f7790da16',id:18215494327,
  digest:'sha256:6bc263820aec6c6c225ac26bd1faf1f5e58835c7e1e617c68f397e5d8bce4483'};
const intake={job:161734275497,id:18051615996,digest:'sha256:6fb38bfe70d6e581067ae728e5c4f6fdbfdeda956c64ac5bd393083ccd9e2a28',
  frontend:'0f84cf0181ec2cd767b76a5ae111a96a959a662f',backend:'e5249711718ff587e31fbd3b09fafba9f266b79f',
  deployment:'ibclzdkxiozbzmniiygv_0d4cedaf-3bcd-487b-b820-7b6a0b8d5a82_97'};
const staging={run:52632583448,job:162875282288,base:'709b534eb4cdec903dee690a73ca0d0cec630d83',id:18190269188,
  digest:'sha256:7da4dd8af19a3ec018e9115f9a406c8cdfce133be9d9db79e9a7f3f258bdb2a9',
  frontend:'fca0c22ea9fa4f630dc72c3e4997a1cba9304e9a',backend:'6cddebe066eebe6d1c07876d7349eae9acf023d2',
  deployment:'ibclzdkxiozbzmniiygv_0d4cedaf-3bcd-487b-b820-7b6a0b8d5a82_99'};
const check=(condition,code)=>requireCheck(condition,'OWNER_467_RESUME_'+code);
const owner=user=>user?.id===349383214&&user.login==='hakaru4i-afk';
const repo=value=>value?.id===1437417858&&value.full_name===web;
const positive=value=>Number.isSafeInteger(value)&&value>0;

function context(env,event){
  const runId=Number(env.GITHUB_RUN_ID);
  const confirmation=event?.inputs?.confirmation;
  check(env.GITHUB_ACTIONS==='true'&&env.GITHUB_REPOSITORY===web&&env.GITHUB_REPOSITORY_ID==='1437417858'&&
    env.GITHUB_WORKFLOW_REF===web+'/'+workflow+'@refs/heads/main'&&env.GITHUB_JOB==='restore-owner-467-branch'&&
    env.GITHUB_REF==='refs/heads/main'&&env.GITHUB_REF_PROTECTED==='true'&&env.GITHUB_EVENT_NAME==='workflow_dispatch'&&
    env.GITHUB_ACTOR==='hakaru4i-afk'&&env.GITHUB_ACTOR_ID==='349383214'&&env.GITHUB_TRIGGERING_ACTOR===env.GITHUB_ACTOR&&
    env.RUNNER_ENVIRONMENT==='github-hosted'&&env.GITHUB_RUN_ATTEMPT==='1'&&/^[1-9][0-9]{0,15}$/.test(env.GITHUB_RUN_ID??'')&&
    positive(runId)&&sha40.test(env.GITHUB_SHA??'')&&
    ['main','refs/heads/main'].includes(event?.ref)&&[createConfirmation,advanceConfirmation].includes(confirmation)&&
    Object.keys(event.inputs).length===1&&env.GH_TOKEN&&env.FQ_TASK25_DB_READ_TOKEN,'CONTEXT_DENIED');
  return {runId,base:env.GITHUB_SHA,advancing:confirmation===advanceConfirmation};
}

const scopeSql=`SELECT e.record_id,e.source_key,e.register_name,e.deadline::text,e.decision,e.dispatch_status,
 e.github_branch,e.github_base_sha,e.github_run_id::text,e.last_error,
 f.status AS feedback_status,f.sender_role,
 p.value::jsonb->>'category' AS category,p.value::jsonb->>'priority' AS priority,
 p.value::jsonb->>'technicalMinimum' AS technical_minimum,
 e.github_branch='owner-task/'||e.dispatch_key::text AS canonical_branch,
 pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.format('[%s,%s,%s,%s]',
  pg_catalog.to_json(e.record_id),pg_catalog.to_json(e.source_key),pg_catalog.to_json(e.feedback_id::text),pg_catalog.to_json(e.github_branch)),
  'UTF8')),'hex') AS identity_digest,
 EXISTS (SELECT 1 FROM ${schema}.settings j WHERE j.key='owner-dispatch-journal:v1:dispatch:'||e.dispatch_key::text) AS journal_exists,
 EXISTS (SELECT 1 FROM ${schema}.settings j WHERE j.key='owner-dispatch-external-intent:v1:dispatch:'||e.dispatch_key::text) AS intent_exists,
 (SELECT value FROM ${schema}.settings WHERE key='task-classification-storage-version') AS phase,
 (SELECT value FROM ${schema}.settings WHERE key='owner-dispatch-receiver-epoch:v1') AS epoch
FROM ${schema}.owner_register_execution e
JOIN ${schema}.portal_feedback_requests f ON f.id=e.feedback_id
JOIN ${schema}.settings p ON p.key='task-classification:'||e.source_key
WHERE e.source_key='${sourceKey}' AND e.record_id='${recordId}'`;

async function bytes(response){
  const chunks=[];
  let length=0;
  for await(const part of response.body){
    length+=part.length;
    check(length<1024*1024,'BODY_LIMIT');
    chunks.push(part);
  }
  return Buffer.concat(chunks);
}

async function json(response){
  return JSON.parse((await bytes(response)).toString('utf8'));
}

function matchesRun(run,id,path,sha){
  return run?.id===id&&run.path===path&&run.head_sha===sha&&run.head_branch==='main'&&run.event==='workflow_dispatch'&&
    run.run_attempt===1&&owner(run.actor)&&owner(run.triggering_actor)&&repo(run.repository)&&repo(run.head_repository);
}

function completedJob(list,run,id,name){
  const jobs=list?.jobs;
  const job=Array.isArray(jobs)&&jobs.find(entry=>entry.id===id);
  return Array.isArray(jobs)&&list.total_count===jobs.length&&job?.name===name&&job.status==='completed'&&
    job.conclusion==='success'&&job.run_id===run.run&&job.run_attempt===1&&job.head_sha===run.base;
}

function requiredArtifact(list,run,pin,name,size,code){
  const archives=list?.artifacts;
  const archive=Array.isArray(archives)&&archives.find(entry=>entry.id===pin.id);
  const origin=archive?.workflow_run;
  check(Array.isArray(archives)&&list.total_count===archives.length&&archive?.name===name&&archive.expired===false&&
    archive.digest===pin.digest&&archive.size_in_bytes===size&&origin?.id===run.run&&origin.head_sha===run.base&&
    origin.head_branch==='main'&&origin.repository_id===1437417858&&origin.head_repository_id===1437417858,code);
  return archive;
}

function verifyIntake(receipt){
  const tasks=receipt?.tasks;
  const task=Array.isArray(tasks)&&tasks.find(entry=>entry.issue===467);
  check(receipt?.schemaVersion===1&&receipt.state==='ISOLATED_OWNER_TASKS_STARTED'&&receipt.productionAuthorized===false&&
    receipt.project===qaProject&&receipt.apiFunction===qaFunction&&receipt.apiDeploymentId===intake.deployment&&
    receipt.frontendSha===intake.frontend&&receipt.backendSha===intake.backend&&receipt.workflowRunId===String(original.run)&&
    receipt.workflowHead===original.base&&receipt.deadline===deadline&&Array.isArray(tasks)&&tasks.length===2&&
    tasks.filter(entry=>entry.issue===467).length===1&&task.issueId===issueId&&task.identityDigest===identityDigest&&
    task.branch===branch&&task.classification?.category==='F'&&task.classification.effectiveCategory==='F'&&
    task.classification.priority==='P1'&&task.classification.technicalMinimum==='full_protected_acceptance','INTAKE_RECEIPT_CHANGED');
}

function verifiedStagingPair(receipt){
  const pair=receipt?.activeRuntimePair;
  check(receipt?.kind==='qa-staging'&&receipt.runId===String(staging.run)&&receipt.attempt==='1'&&receipt.workflowSha===staging.base&&
    receipt.frontendSha===staging.frontend&&receipt.backendSha===staging.backend&&receipt.sourceCommit===staging.backend&&
    receipt.function===qaFunction&&receipt.stagingUrl===stagingUrl&&receipt.version===99&&
    pair?.schemaVersion===1&&pair.environment==='staging'&&pair.productionAuthorized===false&&
    pair.frontendSha===staging.frontend&&pair.backendSha===staging.backend&&pair.apiProject===qaProject&&
    pair.apiFunction===qaFunction&&pair.apiVersion===99&&pair.apiDeploymentId===staging.deployment,'STAGING_RECEIPT_CHANGED');
  return stagingPairBytes(pair);
}

function verifyRow(rows,now,advancing){
  const row=rows?.[0];
  check(Array.isArray(rows)&&rows.length===1&&row.record_id===recordId&&row.source_key===sourceKey&&row.register_name==='developments'&&
    row.deadline===deadline&&deadline>=new Date(now()).toISOString().slice(0,10)&&row.decision==='in_progress'&&
    row.dispatch_status==='pending'&&row.feedback_status==='in_progress'&&row.sender_role==='owner'&&row.last_error===''&&
    row.github_branch===branch&&row.github_base_sha===null&&row.github_run_id===null&&row.journal_exists===false&&
    row.category==='F'&&row.priority==='P1'&&row.technical_minimum==='full_protected_acceptance'&&
    row.canonical_branch===true&&row.identity_digest===identityDigest,'CRM_TASK_CHANGED');
  if(advancing)check(row.intent_exists===false&&row.phase==='1'&&row.epoch==='1','CRM_DISPATCH_STATE_CHANGED');
}

const branchAt=(value,sha)=>value?.ref===ref&&value.object?.type==='commit'&&value.object.sha===sha;
const comparePath=(from,base)=>'/compare/'+from+'...'+base+'?per_page=1&page=2';

async function verifyPreviousRestoration(read,loadArtifact,base){
  check(base!==restored.base,'RESTORED_BASE_UNCHANGED');
  const path='/actions/runs/'+restored.run;
  const [run,jobs,artifacts,compare]=await Promise.all([
    read(path,'RESTORATION_RUN'),read(path+'/attempts/1/jobs?per_page=100','RESTORATION_JOBS'),
    read(path+'/artifacts?per_page=100','RESTORATION_ARTIFACTS'),read(comparePath(restored.base,base),'RESTORATION_ANCESTRY')
  ]);
  check(compare.status==='ahead'&&compare.behind_by===0&&compare.base_commit?.sha===restored.base&&
    compare.merge_base_commit?.sha===restored.base,'RESTORATION_ANCESTRY_CHANGED');
  check(matchesRun(run,restored.run,workflow,restored.base)&&run.workflow_id===workflowId&&run.display_title===workflowTitle&&
    run.actor.type==='User'&&run.triggering_actor.type==='User'&&run.status==='completed'&&run.conclusion==='success','RESTORATION_RUN_CHANGED');
  check(completedJob(jobs,restored,restored.job,'restore-owner-467-branch')&&jobs.jobs.length===1,'RESTORATION_JOB_CHANGED');
  const steps=jobs.jobs[0].steps;
  check(Array.isArray(steps)&&[effectStep,artifactStep].every(name=>{
    const matches=steps.filter(step=>step.name===name);
    return matches.length===1&&matches[0].status==='completed'&&matches[0].conclusion==='success';
  })&&steps.findIndex(step=>step.name===effectStep)<steps.findIndex(step=>step.name===artifactStep),'RESTORATION_JOB_CHANGED');
  const archive=requiredArtifact(artifacts,restored,restored,'owner-467-branch-proof-attempt-1',773,'RESTORATION_ARTIFACT_CHANGED');
  check(artifacts.artifacts.length===1,'RESTORATION_ARTIFACT_CHANGED');
  const receipt=await loadArtifact(archive,'owner-467-branch-proof.json');
  check(receipt?.status==='OWNER_467_BRANCH_RECONCILED'&&receipt.runId===restored.run&&receipt.workflowSha===restored.base&&
    receipt.baseSha===restored.base&&receipt.branch===branch&&receipt.issueId===issueId&&receipt.issueNumber===467&&
    receipt.issueUrl===issueUrl&&receipt.nativeIdentityDigest===identityDigest&&receipt.branchVerified===true&&
    receipt.crmDispatchVerified===false&&receipt.productionAuthorized===false,'RESTORATION_RECEIPT_CHANGED');
}

export async function restoreOwner467Branch({env,event,fetcher=fetch,loadArtifact,now=Date.now}){
  const {runId,base,advancing}=context(env,event);
  const gh=(path,options={})=>fetcher(api+path,{method:options.method??'GET',redirect:'error',cache:'no-store',
    headers:{authorization:'Bearer '+env.GH_TOKEN,accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28',
      ...(options.body?{'content-type':'application/json'}:{})},body:options.body&&JSON.stringify(options.body),signal:AbortSignal.timeout(15000)});
  const read=async(path,label)=>{
    const response=await gh(path);
    check(response.status===200,label+'_HTTP_'+response.status);
    return json(response);
  };
  const catalog=async()=>{
    const response=await fetcher(catalogue,{method:'POST',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(12000),
      headers:{authorization:'Bearer '+env.FQ_TASK25_DB_READ_TOKEN,'content-type':'application/json'},
      body:JSON.stringify({query:scopeSql,disable_statement_timeout:false})});
    check([200,201].includes(response.status),'CRM_CATALOGUE_HTTP_'+response.status);
    verifyRow(await json(response),now,advancing);
  };
  const main=async()=>{
    const verified=await read('/branches/main','MAIN');
    check(verified.name==='main'&&verified.protected===true&&verified.commit?.sha===base,'MAIN_CHANGED');
  };
  const issue=async()=>{
    const current=await read('/issues/467','ISSUE');
    check(current.id===issueId&&current.number===467&&current.html_url===issueUrl&&current.repository_url===api&&
      current.state==='open'&&!current.pull_request&&owner(current.user),'ISSUE_CHANGED');
    return current.updated_at;
  };
  const stagingRun='/actions/runs/'+staging.run;
  // The comparison exposes ancestry on every page and file patches only on the first.
  const ancestry=comparePath(previous.merge,base);
  const [active,prior,priorJobs,artifacts,stageRun,stageJobs,stageArchives,pr,compare]=await Promise.all([
    read('/actions/runs/'+runId,'ACTIVE_RUN'),read('/actions/runs/'+original.run,'INTAKE_RUN'),
    read('/actions/runs/'+original.run+'/attempts/1/jobs?per_page=100','INTAKE_JOBS'),
    read('/actions/runs/'+original.run+'/artifacts?per_page=100','INTAKE_ARTIFACTS'),
    read(stagingRun,'STAGING_RUN'),read(stagingRun+'/attempts/1/jobs?per_page=100','STAGING_JOBS'),
    read(stagingRun+'/artifacts?per_page=100','STAGING_ARTIFACTS'),
    read('/pulls/'+previous.pr,'PREVIOUS_PR'),read(ancestry,'MAIN_ANCESTRY')
  ]);
  check(matchesRun(active,runId,workflow,base)&&active.status==='in_progress'&&active.conclusion===null,'ACTIVE_RUN_CHANGED');
  if(advancing)check(active.workflow_id===workflowId&&active.display_title===workflowTitle,'ACTIVE_RUN_CHANGED');
  check(matchesRun(prior,original.run,'.github/workflows/isolated-qa-oidc-browser.yml',original.base)&&
    prior.display_title==='Isolated Owner task intake'&&prior.status==='completed'&&prior.conclusion==='success','INTAKE_RUN_CHANGED');
  check(completedJob(priorJobs,original,intake.job,'isolated-owner-task-intake')&&
    completedJob(priorJobs,original,original.job,'isolated-owner-task-handoff (467)'),'INTAKE_JOB_CHANGED');
  check(matchesRun(stageRun,staging.run,'.github/workflows/locked-qa-staging.yml',staging.base)&&
    stageRun.display_title==='Locked QA staging only'&&stageRun.status==='completed'&&stageRun.conclusion==='success'&&
    completedJob(stageJobs,staging,staging.job,'verify'),'STAGING_RUN_CHANGED');
  check(pr.number===previous.pr&&pr.merged===true&&pr.state==='closed'&&owner(pr.user)&&
    pr.head?.ref===branch&&pr.head.sha===previous.head&&repo(pr.head.repo)&&pr.merge_commit_sha===previous.merge,
  'PREVIOUS_PR_CHANGED');
  check(['ahead','identical'].includes(compare.status)&&compare.behind_by===0&&compare.base_commit?.sha===previous.merge&&
    compare.merge_base_commit?.sha===previous.merge,'MAIN_ANCESTRY_CHANGED');
  const originalIntake=requiredArtifact(artifacts,original,intake,'isolated-owner-task-intake-52297025930',795,'INTAKE_ARTIFACT_CHANGED');
  const originalHandoff=requiredArtifact(artifacts,original,original,'isolated-owner-task-handoff-467-52297025930',459,'INTAKE_ARTIFACT_CHANGED');
  const stageArchive=requiredArtifact(stageArchives,staging,staging,'locked-staging-attestation-attempt-1',1674,'STAGING_ARTIFACT_CHANGED');
  const [originalReceipt,old,stagingReceipt]=await Promise.all([
    loadArtifact(originalIntake,'isolated-owner-task-intake.json'),
    loadArtifact(originalHandoff,'isolated-owner-task-handoff.json'),
    loadArtifact(stageArchive,'locked-staging-attestation.json')
  ]);
  verifyIntake(originalReceipt);
  check(old?.schemaVersion===1&&old.state==='ISOLATED_OWNER_TASK_GITHUB_HANDOFF'&&old.productionAuthorized===false&&
    old.workflowRunId===String(original.run)&&old.issue===467&&old.issueId===issueId&&old.branch===branch&&
    old.baseSha===original.base&&old.nativeIdentityDigest===identityDigest,'INTAKE_RECEIPT_CHANGED');

  const attestedPair=verifiedStagingPair(stagingReceipt);
  const verifyPages=async()=>{
    const url=new URL(stagingPairFile,stagingUrl);
    url.searchParams.set('locked-qa',String(now()));
    const response=await fetcher(url.href,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(12000)});
    check(response.status===200&&(await bytes(response)).equals(attestedPair),'SERVED_STAGING_PAIR_CHANGED');
  };

  if(advancing)await verifyPreviousRestoration(read,loadArtifact,base);
  const branchPath='/git/ref/heads/'+branch;
  const verifyPreviousRef=async()=>check(branchAt(await read(branchPath,'EXISTING_BRANCH'),restored.base),'EXISTING_BRANCH_CHANGED');
  const [issueUpdatedAt]=await Promise.all([issue(),catalog(),main(),verifyPages()]);
  if(advancing)await verifyPreviousRef();
  else check((await gh(branchPath)).status===404,'EXPECTED_BRANCH_ABSENT');
  const [rereadIssue]=await Promise.all([issue(),catalog(),main(),verifyPages()]);
  check(rereadIssue===issueUpdatedAt,'ISSUE_CHANGED');

  let operation;
  if(advancing){
    const jobs=await read('/actions/runs/'+runId+'/attempts/1/jobs?per_page=100','ACTIVE_RESTORE_JOBS');
    const [job]=Array.isArray(jobs.jobs)?jobs.jobs:[];
    const effects=job?.steps?.filter(step=>step.name===effectStep);
    const sources=job?.steps?.filter(step=>step.name===sourceStep);
    check(jobs.total_count===1&&jobs.jobs?.length===1&&positive(job?.id)&&job.name==='restore-owner-467-branch'&&
      job.run_id===runId&&job.run_attempt===1&&job.head_sha===base&&job.status==='in_progress'&&job.conclusion===null&&
      sources?.length===1&&sources[0].status==='completed'&&sources[0].conclusion==='success'&&
      effects?.length===1&&effects[0].status==='in_progress'&&effects[0].conclusion===null,'ACTIVE_RESTORE_JOB_CHANGED');
    await verifyPreviousRef();
    let response;
    // GitHub enforces ancestry. The immediately preceding read checks the
    // expected old commit, but update-ref does not offer compare-and-swap.
    try { response=await gh('/git/refs/heads/'+branch,{method:'PATCH',body:{sha:base,force:false}}); }
    catch { throw Error('OWNER_467_RESUME_BRANCH_ADVANCE_OUTCOME_UNKNOWN'); }
    check(response.status===200&&branchAt(await json(response),base),'BRANCH_ADVANCE_ACK_UNVERIFIED');
    operation={refOperation:'fast-forward',previousBaseSha:restored.base,previousRestoreRunId:restored.run,
      previousRestoreArtifactId:restored.id,updateStatus:response.status};
  }else{
    let createStatus=null;
    // One create-only request. A lost response is reconciled by reading this ref.
    try { createStatus=(await gh('/git/refs',{method:'POST',body:{ref,sha:base}})).status; } catch {}
    operation={createStatus};
  }
  const [actual,afterIssue]=await Promise.all([read(branchPath,'BRANCH_READBACK'),issue(),catalog(),main(),verifyPages()]);
  check(branchAt(actual,base)&&afterIssue===issueUpdatedAt,'BRANCH_RECONCILIATION_REQUIRED');
  return {status:'OWNER_467_BRANCH_RECONCILED',runId,workflowSha:base,branch,baseSha:base,issueNumber:467,issueId,issueUrl,
    nativeIdentityDigest:identityDigest,original,intakeArtifactId:intake.id,previousPullRequest:previous.pr,...operation,branchVerified:true,
    stagingPages:{attestationRunId:staging.run,attestationArtifactId:staging.id,servedPairSha256:digest(attestedPair)},
    crmDispatchVerified:false,productionAuthorized:false};
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{
    const env=process.env;
    const result=await restoreOwner467Branch({env,event:JSON.parse(readFileSync(env.GITHUB_EVENT_PATH,'utf8')),
      loadArtifact:async (artifact,filename)=>{
        const bytes=await downloadVerifiedArtifact(artifact,env.GH_TOKEN);
        const dir=mkdtempSync(join(env.RUNNER_TEMP,'owner-467-source-'));
        try {
          extractVerifiedReports(bytes,dir);
          const names=readdirSync(dir);
          check(names.length===1&&names[0]===filename,'ARTIFACT_LAYOUT');
          return JSON.parse(readFileSync(join(dir,filename),'utf8'));
        } finally { rmSync(dir,{recursive:true,force:true}); }
      }});
    writeFileSync(join(env.RUNNER_TEMP,'owner-467-branch-proof.json'),JSON.stringify(result)+'\n',{flag:'wx',mode:0o600});
    console.log(result.status);
  }catch(error){
    console.error(/^OWNER_467_RESUME_[A-Z0-9_]+$/.test(error?.message??'')?error.message:'OWNER_467_RESUME_FAILED');
    process.exitCode=1;
  }
}
