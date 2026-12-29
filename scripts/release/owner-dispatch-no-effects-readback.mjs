import {createHash} from 'node:crypto';

const repo='hakaru4i-afk/freight-quotes-web';
const repoId=1437417858,ownerId=349383214;
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const commit=/^[a-f0-9]{40}$/;
const positive=value=>Number.isSafeInteger(value)&&value>0;
const requireEvidence=(ok,code)=>{if(!ok)throw Error('OWNER_DISPATCH_NO_EFFECTS_'+code);};
const ownRepo=value=>value?.id===repoId&&value.full_name===repo;
const owner=value=>value?.id===ownerId&&value.login==='hakaru4i-afk';

// Exact workflow bytes on protected FE main 22c52403. Any new executable
// job, reusable claim, or failure breadcrumb requires a new reviewed pin.
const workflows=new Map([
 ['dispatch',{
  path:'.github/workflows/owner-register-task-dispatch.yml',title:'Owner task ',
  sha256:'2a857797df7cd74a261f9bfdcd998f64be0c96aca821a5d5b3a033436a4a408f',
  skipped:['reject-untrusted-ref','register-task','register-existing-native-task']
 }],
 ['codex',{
  path:'.github/workflows/owner-register-codex-exec.yml',title:'Codex task ',
  sha256:'73f86a8e3f4ace14a4163702c657b6dd185e4c85ce25212bb405519a26bae7ee',
  skipped:['reject-untrusted-ref','codex']
 }]
]);

function verifyRun(run,request,workflow,now){
 const begin=Date.parse(run?.run_started_at),end=Date.parse(run?.updated_at);
 requireEvidence(run?.id===request.runId&&run.run_attempt===1&&run.head_sha===request.workflowSha&&
  ownRepo(run.repository)&&ownRepo(run.head_repository)&&owner(run.actor)&&owner(run.triggering_actor)&&
  run.head_branch==='main'&&run.event==='workflow_dispatch'&&run.path===workflow.path&&
  run.display_title===workflow.title+request.dispatchKey&&run.status==='completed'&&run.conclusion==='failure'&&
  Number.isFinite(begin)&&begin<=end&&end<=now,'RUN_MISMATCH');
}

function verifyWorkflow(source,workflow){
 requireEvidence(source?.type==='file'&&source.path===workflow.path&&source.encoding==='base64'&&
  positive(source.size)&&source.size<=64*1024&&typeof source.content==='string'&&
  source.content.length<=96*1024,'WORKFLOW_SOURCE_INVALID');
 const encoded=source.content.replace(/\s/g,''),bytes=Buffer.from(encoded,'base64');
 requireEvidence(bytes.length===source.size&&bytes.toString('base64')===encoded&&
  createHash('sha256').update(bytes).digest('hex')===workflow.sha256,'WORKFLOW_NOT_REVIEWED');
}

function verifyJobs(inventory,runId,workflow){
 const skipped=new Set(workflow.skipped),jobs=inventory?.jobs;
 const expected=skipped.size+1;
 requireEvidence(Array.isArray(jobs)&&inventory.total_count===expected&&jobs.length===expected&&
  new Set(jobs.map(job=>job?.id)).size===expected&&new Set(jobs.map(job=>job?.name)).size===expected&&
  jobs.every(job=>positive(job?.id)&&job.run_id===runId&&job.run_attempt===1&&job.status==='completed'),
 'JOB_INVENTORY_MISMATCH');
 requireEvidence(jobs.every(job=>job.name==='classify-owner-source'
   ?job.conclusion==='failure'&&Array.isArray(job.steps)&&job.steps.some(step=>
    step?.name==='Classify canonical Owner source'&&step.status==='completed'&&step.conclusion==='failure')
   :skipped.has(job.name)&&job.conclusion==='skipped'&&Array.isArray(job.steps)&&
    job.steps.every(step=>step?.status==='completed'&&step.conclusion==='skipped')),
 'JOB_EXECUTION_NOT_EXCLUDED');
}

// The protected collector supplies the repo-scoped GET adapter and reviewed
// run identity. Only the exact currently reviewed classifier-failure layout
// qualifies. It has no receiver epoch claim and cannot settle a generation.
export async function verifyOwnerDispatchNoEffects(request,{gh,now=Date.now()}){
 const workflow=workflows.get(request?.kind);
 requireEvidence(workflow&&positive(request.runId)&&request.attempt===1&&
  typeof request.dispatchKey==='string'&&uuid.test(request.dispatchKey)&&
  typeof request.workflowSha==='string'&&commit.test(request.workflowSha)&&
  Number.isFinite(now)&&typeof gh==='function','REQUEST_INVALID');
 const runPath='actions/runs/'+request.runId;
 const run=await gh(runPath);
 verifyRun(run,request,workflow,now);
 verifyWorkflow(await gh('contents/'+workflow.path+'?ref='+request.workflowSha),workflow);
 verifyJobs(await gh(runPath+'/attempts/1/jobs?per_page=100'),request.runId,workflow);
 const again=await gh(runPath);
 verifyRun(again,request,workflow,now);
 requireEvidence(again.updated_at===run.updated_at,'RUN_CHANGED');
 return Object.freeze({status:'OWNER_DISPATCH_NO_EFFECTS_VERIFIED',kind:request.kind,runId:request.runId,attempt:1,
  dispatchKey:request.dispatchKey,workflowSha:request.workflowSha,workflowDigest:workflow.sha256,
  skippedJobs:[...workflow.skipped],generationSettled:false,productionAuthorized:false});
}
