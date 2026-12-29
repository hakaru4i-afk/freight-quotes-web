import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import test from 'node:test';
import {verifyOwnerDispatchNoEffects} from '../scripts/release/owner-dispatch-no-effects-readback.mjs';

const repo={id:1437417858,full_name:'hakaru4i-afk/freight-quotes-web'};
const owner={id:349383214,login:'hakaru4i-afk'};
const workflowSha='22c524034adc3b786805198660bb3e80b373d766';
const dispatchKey='11111111-1111-4111-8111-111111111111',runId=12345678;
const now=Date.parse('2026-12-29T15:10:00Z');
const runPath='actions/runs/'+runId;
const watched={
 dispatch:{path:'.github/workflows/owner-register-task-dispatch.yml',title:'Owner task ',
  skipped:['reject-untrusted-ref','register-task','register-existing-native-task']},
 codex:{path:'.github/workflows/owner-register-codex-exec.yml',title:'Codex task ',
  skipped:['reject-untrusted-ref','codex']}
};

function fixture(kind){
 const expected=watched[kind];
 const request={kind,runId,attempt:1,dispatchKey,workflowSha};
 const run={id:runId,run_attempt:1,head_sha:workflowSha,repository:repo,head_repository:repo,actor:owner,triggering_actor:owner,
  head_branch:'main',event:'workflow_dispatch',path:expected.path,display_title:expected.title+dispatchKey,status:'completed',conclusion:'failure',
  run_started_at:'2026-12-29T15:00:00Z',updated_at:'2026-12-29T15:00:06Z'};
 const source=execFileSync('git',['show',workflowSha+':'+expected.path]);
 const entry={path:expected.path,type:'file',encoding:'base64',size:source.length,content:source.toString('base64')};
 const jobs=expected.skipped.map((name,index)=>({id:900+index,name,run_id:runId,run_attempt:1,status:'completed',conclusion:'skipped',steps:[]}));
 jobs.push({id:999,name:'classify-owner-source',run_id:runId,run_attempt:1,status:'completed',conclusion:'failure',
  steps:[{name:'Classify canonical Owner source',status:'completed',conclusion:'failure'}]});
 const paths=[];
 const gh=async path=>{
  paths.push(path);
  if(path===runPath)return run;
  if(path==='contents/'+expected.path+'?ref='+workflowSha)return entry;
  if(path===runPath+'/attempts/1/jobs?per_page=100')return {jobs,total_count:jobs.length};
  assert.fail('Unexpected GitHub read '+path);
 };
 return {run,jobs,entry,paths,request,gh,verify:(change={},read=gh)=>verifyOwnerDispatchNoEffects({...request,...change},{gh:read,now})};
}

for(const kind of ['dispatch','codex']){
 test(kind+' proves no jobs with effects ran on the exact protected workflow and attempt',async()=>{
  const f=fixture(kind),proof=await f.verify();
  assert.deepEqual(proof.skippedJobs,watched[kind].skipped);
  assert.equal(proof.status,'OWNER_DISPATCH_NO_EFFECTS_VERIFIED');
  assert.equal(proof.generationSettled,false);
  assert.equal(proof.productionAuthorized,false);
  assert.deepEqual(f.paths,[runPath,'contents/'+watched[kind].path+'?ref='+workflowSha,runPath+'/attempts/1/jobs?per_page=100',runPath]);
 });
}

test('a pinned run cannot substitute repo, actors, branch, head, event, attempt or terminal conclusion',async()=>{
 const f=fixture('dispatch');
 for(const change of [
  {repository:{...repo,id:44}},{actor:{...owner,id:44}},{triggering_actor:{...owner,id:44}},
  {head_sha:'b'.repeat(40)},{head_branch:'other'},{event:'push'},{run_attempt:2},
  {display_title:'Owner task other'},{conclusion:'success'}
 ]){
  await assert.rejects(f.verify({},async path=>{assert.equal(path,runPath);return {...f.run,...change};}),/RUN_MISMATCH/);
 }
});

test('the immutable workflow bytes must match its reviewed layout before interpreting jobs',async()=>{
 const f=fixture('codex');
 const content=Buffer.from(f.entry.content,'base64');
 const modified=Buffer.concat([content,Buffer.from('\n# changed workflow\n')]);
 f.entry.content=modified.toString('base64');f.entry.size=modified.length;
 await assert.rejects(f.verify(),/WORKFLOW_NOT_REVIEWED/);
 assert.equal(f.paths.some(path=>path.includes('/jobs')),false);
});

test('missing or successful mutating jobs and active failure breadcrumbs deny the no-effect observation',async()=>{
 const f=fixture('codex'),codex=f.jobs.find(job=>job.name==='codex');
 codex.conclusion='failure';
 await assert.rejects(f.verify(),/JOB_EXECUTION_NOT_EXCLUDED/);
 codex.conclusion='skipped';
 codex.steps.push({name:'Publish concise Codex failure to GitHub Issue for CRM UI',status:'completed',conclusion:'success'});
 await assert.rejects(f.verify(),/JOB_EXECUTION_NOT_EXCLUDED/);
 f.jobs.splice(f.jobs.indexOf(codex),1);
 await assert.rejects(f.verify(),/JOB_INVENTORY_MISMATCH/);
 f.jobs.push({...codex,name:'future-claim-job'});
 await assert.rejects(f.verify(),/JOB_EXECUTION_NOT_EXCLUDED/);
});

test('a run that changes after the observation is discarded',async()=>{
 const f=fixture('dispatch');let reads=0;
 await assert.rejects(f.verify({},async path=>{
  const source=await f.gh(path);
  return path===runPath&&++reads===2?{...source,updated_at:'2026-12-29T15:00:07Z'}:source;
 }),/RUN_CHANGED/);
});
