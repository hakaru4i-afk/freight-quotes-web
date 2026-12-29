import {mkdtempSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {downloadVerifiedArtifact,extractVerifiedReports} from './locked-cumulative-evidence.mjs';
import {requireCheck,sha40,web} from './locked-release.mjs';

const workflow='.github/workflows/owner-467-resume.yml';
const api='https://api.github.com/repos/'+web;
const project='ibclzdkxiozbzmniiygv';
const schema='freight_qa_rc20261110';
const catalogue='https://api.supabase.com/v1/projects/'+project+'/database/query/read-only';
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
const pair={frontend:'1f1e84b959ddef51684f522e80f081692888a70b',backend:'c7115d838505feae0421122c97033a9e29df4764'};
const check=(condition,code)=>requireCheck(condition,'OWNER_467_RESUME_'+code);
const owner=user=>user?.id===349383214&&user.login==='hakaru4i-afk';
const repo=value=>value?.id===1437417858&&value.full_name===web;
const positive=value=>Number.isSafeInteger(value)&&value>0;

function context(env,event){
  const runId=Number(env.GITHUB_RUN_ID);
  check(env.GITHUB_ACTIONS==='true'&&env.GITHUB_REPOSITORY===web&&env.GITHUB_REPOSITORY_ID==='1437417858'&&
    env.GITHUB_WORKFLOW_REF===web+'/'+workflow+'@refs/heads/main'&&env.GITHUB_JOB==='restore-owner-467-branch'&&
    env.GITHUB_REF==='refs/heads/main'&&env.GITHUB_REF_PROTECTED==='true'&&env.GITHUB_EVENT_NAME==='workflow_dispatch'&&
    env.GITHUB_ACTOR==='hakaru4i-afk'&&env.GITHUB_ACTOR_ID==='349383214'&&env.GITHUB_TRIGGERING_ACTOR===env.GITHUB_ACTOR&&
    env.RUNNER_ENVIRONMENT==='github-hosted'&&env.GITHUB_RUN_ATTEMPT==='1'&&/^[1-9][0-9]{0,15}$/.test(env.GITHUB_RUN_ID??'')&&
    positive(runId)&&sha40.test(env.GITHUB_SHA??'')&&
    ['main','refs/heads/main'].includes(event?.ref)&&event.inputs?.confirmation==='RESTORE OWNER 467 BRANCH'&&
    Object.keys(event.inputs).length===1&&env.GH_TOKEN&&env.FQ_TASK25_DB_READ_TOKEN,'CONTEXT_DENIED');
  return {runId,base:env.GITHUB_SHA};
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
 EXISTS (SELECT 1 FROM ${schema}.settings j WHERE j.key='owner-dispatch-journal:v1:dispatch:'||e.dispatch_key::text) AS journal_exists
FROM ${schema}.owner_register_execution e
JOIN ${schema}.portal_feedback_requests f ON f.id=e.feedback_id
JOIN ${schema}.settings p ON p.key='task-classification:'||e.source_key
WHERE e.source_key='${sourceKey}' AND e.record_id='${recordId}'`;

async function json(response){
  const bytes=[];
  let length=0;
  for await(const part of response.body){
    length+=part.length;
    check(length<1024*1024,'BODY_LIMIT');
    bytes.push(part);
  }
  return JSON.parse(Buffer.concat(bytes).toString('utf8'));
}

function matchesRun(run,id,path,sha){
  return run?.id===id&&run.path===path&&run.head_sha===sha&&run.head_branch==='main'&&run.event==='workflow_dispatch'&&
    run.run_attempt===1&&owner(run.actor)&&owner(run.triggering_actor)&&repo(run.repository)&&repo(run.head_repository);
}

function verifyRow(rows,now){
  const row=rows?.[0];
  check(Array.isArray(rows)&&rows.length===1&&row.record_id===recordId&&row.source_key===sourceKey&&row.register_name==='developments'&&
    row.deadline===deadline&&deadline>=new Date(now()).toISOString().slice(0,10)&&row.decision==='in_progress'&&
    row.dispatch_status==='pending'&&row.feedback_status==='in_progress'&&row.sender_role==='owner'&&row.last_error===''&&
    row.github_branch===branch&&row.github_base_sha===null&&row.github_run_id===null&&row.journal_exists===false&&
    row.category==='F'&&row.priority==='P1'&&row.technical_minimum==='full_protected_acceptance'&&
    row.canonical_branch===true&&row.identity_digest===identityDigest,'CRM_TASK_CHANGED');
}

export async function restoreOwner467Branch({env,event,lock,fetcher=fetch,loadArtifact,now=Date.now}){
  const {runId,base}=context(env,event);
  check(lock?.frontendSha===pair.frontend&&lock.backendSha===pair.backend,'STAGING_PAIR_CHANGED');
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
    verifyRow(await json(response),now);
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
  const [active,prior,priorJobs,artifacts,pr,compare]=await Promise.all([
    read('/actions/runs/'+runId,'ACTIVE_RUN'),read('/actions/runs/'+original.run,'INTAKE_RUN'),
    read('/actions/runs/'+original.run+'/attempts/1/jobs?per_page=100','INTAKE_JOBS'),
    read('/actions/runs/'+original.run+'/artifacts?per_page=100','INTAKE_ARTIFACTS'),
    read('/pulls/'+previous.pr,'PREVIOUS_PR'),read('/compare/'+previous.merge+'...'+base+'?per_page=1','MAIN_ANCESTRY')
  ]);
  check(matchesRun(active,runId,workflow,base)&&active.status==='in_progress'&&active.conclusion===null,'ACTIVE_RUN_CHANGED');
  check(matchesRun(prior,original.run,'.github/workflows/isolated-qa-oidc-browser.yml',original.base)&&
    prior.status==='completed'&&prior.conclusion==='success','INTAKE_RUN_CHANGED');
  const jobs=priorJobs?.jobs;
  const job=jobs?.find(entry=>entry.id===original.job);
  check(Array.isArray(jobs)&&priorJobs.total_count===jobs.length&&job?.name==='isolated-owner-task-handoff (467)'&&
    job.status==='completed'&&job.conclusion==='success'&&job.run_id===original.run&&job.run_attempt===1&&job.head_sha===original.base,
  'INTAKE_JOB_CHANGED');
  check(pr.number===previous.pr&&pr.merged===true&&pr.state==='closed'&&owner(pr.user)&&
    pr.head?.ref===branch&&pr.head.sha===previous.head&&repo(pr.head.repo)&&pr.merge_commit_sha===previous.merge,
  'PREVIOUS_PR_CHANGED');
  check(['ahead','identical'].includes(compare.status)&&compare.behind_by===0&&compare.base_commit?.sha===previous.merge&&
    compare.merge_base_commit?.sha===previous.merge,'MAIN_ANCESTRY_CHANGED');
  const archive=artifacts?.artifacts?.find(entry=>entry.id===original.id);
  const origin=archive?.workflow_run;
  check(Array.isArray(artifacts?.artifacts)&&artifacts.total_count===artifacts.artifacts.length&&
    archive?.name==='isolated-owner-task-handoff-467-52297025930'&&archive.expired===false&&archive.digest===original.digest&&
    archive.size_in_bytes===459&&origin?.id===original.run&&origin.head_sha===original.base&&origin.head_branch==='main'&&
    origin.repository_id===1437417858&&origin.head_repository_id===1437417858,'INTAKE_ARTIFACT_CHANGED');
  const old=await loadArtifact(archive);
  check(old?.schemaVersion===1&&old.state==='ISOLATED_OWNER_TASK_GITHUB_HANDOFF'&&old.productionAuthorized===false&&
    old.workflowRunId===String(original.run)&&old.issue===467&&old.issueId===issueId&&old.branch===branch&&
    old.baseSha===original.base&&old.nativeIdentityDigest===identityDigest,'INTAKE_RECEIPT_CHANGED');

  const [issueUpdatedAt]=await Promise.all([issue(),catalog(),main()]);
  const branchResponse=await gh('/git/ref/heads/'+branch);
  check(branchResponse.status===404,'EXPECTED_BRANCH_ABSENT');
  const [rereadIssue]=await Promise.all([issue(),catalog(),main()]);
  check(rereadIssue===issueUpdatedAt,'ISSUE_CHANGED');

  let createStatus=null;
  // One create-only request. A lost response is reconciled by reading this ref.
  try { createStatus=(await gh('/git/refs',{method:'POST',body:{ref,sha:base}})).status; } catch {}
  const [actual,afterIssue]=await Promise.all([read('/git/ref/heads/'+branch,'BRANCH_READBACK'),issue(),catalog(),main()]);
  check(actual.ref===ref&&actual.object?.type==='commit'&&actual.object.sha===base&&afterIssue===issueUpdatedAt,
    'BRANCH_RECONCILIATION_REQUIRED');
  return {status:'OWNER_467_BRANCH_RECONCILED',runId,workflowSha:base,branch,baseSha:base,issueNumber:467,issueId,issueUrl,
    nativeIdentityDigest:identityDigest,original,previousPullRequest:previous.pr,createStatus,branchVerified:true,
    crmDispatchVerified:false,productionAuthorized:false};
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{
    const env=process.env;
    const result=await restoreOwner467Branch({env,event:JSON.parse(readFileSync(env.GITHUB_EVENT_PATH,'utf8')),
      lock:JSON.parse(readFileSync('release-lock.json','utf8')),loadArtifact:async artifact=>{
        const bytes=await downloadVerifiedArtifact(artifact,env.GH_TOKEN);
        const dir=mkdtempSync(join(env.RUNNER_TEMP,'owner-467-source-'));
        try {
          extractVerifiedReports(bytes,dir);
          check(JSON.stringify(readdirSync(dir))==='["isolated-owner-task-handoff.json"]','INTAKE_LAYOUT');
          return JSON.parse(readFileSync(join(dir,'isolated-owner-task-handoff.json'),'utf8'));
        } finally { rmSync(dir,{recursive:true,force:true}); }
      }});
    writeFileSync(join(env.RUNNER_TEMP,'owner-467-branch-proof.json'),JSON.stringify(result)+'\n',{flag:'wx',mode:0o600});
    console.log(result.status);
  }catch(error){
    console.error(/^OWNER_467_RESUME_[A-Z0-9_]+$/.test(error?.message??'')?error.message:'OWNER_467_RESUME_FAILED');
    process.exitCode=1;
  }
}
