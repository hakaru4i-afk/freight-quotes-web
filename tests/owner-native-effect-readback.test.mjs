import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {verifyNativeOwnerEffectReadback} from '../scripts/release/owner-native-effect-readback.mjs';
import {verifyNativeDispatchJob} from '../scripts/release/verify-native-owner-task-dispatch.mjs';

const repo='hakaru4i-afk/freight-quotes-web';
const owner={id:349383214,login:'hakaru4i-afk'},repository={id:1437417858,full_name:repo};
const workflow='.github/workflows/owner-register-task-dispatch.yml';
const workflowSha='a'.repeat(40),branchHead='b'.repeat(40),baseSha='c'.repeat(40);
const dispatchKey='11111111-1111-4111-8111-111111111111';
const feedbackId='22222222-2222-4222-8222-222222222222';
const branch='owner-task/'+dispatchKey,runId=12345678;
const body={ref:'main',inputs:{base_sha:baseSha,deadline:'2026-12-30',dispatch_key:dispatchKey,feedback_id:feedbackId,
 record_id:'GH-FE-123',register:'developments',source_key:'github:freight-quotes-web:issue:987',
 task_description:'The approved native task brief',task_title:'The approved native task'}};
const claim={kind:'dispatch',dispatchKey,runId,runAttempt:1,phase:'1',epoch:'7',
 requestDigest:createHash('sha256').update(JSON.stringify({inputs:body.inputs,ref:body.ref})).digest('hex')};
const now=Date.parse('2026-12-29T15:10:00Z'),runPath='actions/runs/'+runId;
const member='native-owner-handoff.json';
const runInput={id:runId,run_attempt:1,repository,head_repository:repository,actor:owner,triggering_actor:owner,
 head_branch:'main',head_sha:workflowSha,display_title:'Owner task '+dispatchKey,event:'workflow_dispatch',
 path:workflow,status:'completed',conclusion:'success',run_started_at:'2026-12-29T15:00:00Z',updated_at:'2026-12-29T15:00:30Z'};
const issueInput={id:987,number:123,state:'open',user:owner,repository_url:'https://api.github.com/repos/'+repo,
 html_url:'https://github.com/'+repo+'/issues/123',title:'Native Owner task',body:'Exact brief',updated_at:'2026-12-29T14:50:00Z'};
const roles=[['reject-untrusted-ref','skipped'],['classify-owner-source','success'],
 ['register-task','skipped'],['register-existing-native-task','success']];

async function fixture(){
 const run=structuredClone(runInput),issue=structuredClone(issueInput);
 let branchRef={ref:'refs/heads/'+branch,object:{type:'commit',sha:branchHead}};
 const jobs=roles.map(([name,conclusion],i)=>({id:900+i,run_id:runId,run_attempt:1,name,status:'completed',conclusion}));
 const zip=Buffer.from('fixture bounded source archive');
 const artifact={id:1234,name:'owner-existing-native-handoff-attempt-1',expired:false,
  digest:'sha256:'+createHash('sha256').update(zip).digest('hex'),size_in_bytes:zip.length,
  workflow_run:{id:runId,repository_id:repository.id,head_repository_id:repository.id,head_branch:'main',head_sha:workflowSha},
  created_at:'2026-12-29T15:00:20Z',expires_at:'2027-01-05T15:00:20Z'};
 const fetchRows=async path=>{
  if(path===runPath)return run;
  if(path===runPath+'/attempts/1/jobs?per_page=100')return {jobs,total_count:jobs.length};
  if(path===runPath+'/artifacts?per_page=100')return {artifacts:[artifact],total_count:1};
  if(path==='issues/123')return issue;
  if(path===('git/ref/heads/'+branch))return branchRef;
  if(path===('compare/'+baseSha+'...'+branchRef.object.sha))return {status:'ahead',base_commit:{sha:baseSha},merge_base_commit:{sha:baseSha},behind_by:0};
  if(path==='issues?state=all&per_page=100&sort=created&direction=asc&page=1')return [issue];
  assert.fail('Unexpected GitHub read '+path);
 };
 // Use the same producer currently called by the protected native job.
 const receipt=await verifyNativeDispatchJob({
  GITHUB_ACTIONS:'true',GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_REPOSITORY:repo,
  GITHUB_REPOSITORY_ID:String(repository.id),GITHUB_WORKFLOW_REF:repo+'/'+workflow+'@refs/heads/main',
  GITHUB_REF:'refs/heads/main',GITHUB_REF_PROTECTED:'true',GITHUB_ACTOR:owner.login,GITHUB_ACTOR_ID:String(owner.id),
  GITHUB_TRIGGERING_ACTOR:owner.login,GITHUB_RUN_ATTEMPT:'1',GITHUB_RUN_ID:String(runId),GITHUB_SHA:workflowSha,
  GH_TOKEN:'synthetic-read-only-token',TASK_DEADLINE:body.inputs.deadline,TASK_TITLE:body.inputs.task_title,
  TASK_DESCRIPTION:body.inputs.task_description,TASK_REGISTER:body.inputs.register,TASK_RECORD_ID:body.inputs.record_id,
  TASK_SOURCE:body.inputs.source_key,TASK_FEEDBACK_ID:feedbackId,TASK_UUID:dispatchKey,TASK_BASE_SHA:baseSha
 },async url=>Response.json(await fetchRows(url.replace('https://api.github.com/repos/'+repo+'/',''))));
 const members=new Map([[member,Buffer.from(JSON.stringify(receipt))]]);
 const adapters={gh:fetchRows,downloadArtifact:async id=>{assert.equal(id,artifact.id);return zip;},
  decodeArchive:async (bytes,name)=>{assert.equal(bytes,zip);assert.equal(name,member);return members;}};
 const verify=(patch={},overrides={})=>verifyNativeOwnerEffectReadback({claim,body,workflowSha,now,...patch},{...adapters,...overrides});
 return {run,jobs,artifact,issue,receipt,members,verify,setBranchSha:sha=>{branchRef={...branchRef,object:{type:'commit',sha}};}};
}

test('reads the exact native artifact, protected job attempt and current issue and branch without settling generation',async()=>{
 const f=await fixture(),result=await f.verify();
 assert.deepEqual(result,{status:'NATIVE_OWNER_HANDOFF_READBACK_VERIFIED',runId,attempt:1,
  dispatchKey,requestDigest:claim.requestDigest,phase:'1',epoch:'7',workflowSha,
  artifactId:f.artifact.id,artifactDigest:f.artifact.digest,issueId:987,branchHead,
  generationSettled:false,productionAuthorized:false});
});

test('requires a valid scoped claim and exact canonical receiver request before any GitHub reads',async()=>{
 const f=await fixture(),overrides={gh:async()=>assert.fail('unexpected GitHub read')};
 for(const [patch,error] of [
  [{claim:{...claim,runAttempt:2}},/INVALID_CLAIM/],
  [{claim:{...claim,requestDigest:'0'.repeat(64)}},/REQUEST_DIGEST_MISMATCH/],
  [{body:{...body,inputs:{...body.inputs,task_description:'Different brief'}}},/REQUEST_DIGEST_MISMATCH/],
  [{body:{...body,inputs:{...body.inputs,hidden_override:'extra'}}},/REQUEST_MISMATCH/]
 ])await assert.rejects(f.verify(patch,overrides),error);
});

test('a different run, mutating job or incomplete inventory cannot stand in for the native read-only job',async()=>{
 const f=await fixture();
 f.run.run_attempt=2;
 await assert.rejects(f.verify(),/RUN_MISMATCH/);
 f.run.run_attempt=1;
 f.jobs.find(job=>job.name==='register-task').conclusion='success';
 await assert.rejects(f.verify(),/JOBS_MISMATCH/);
 f.jobs.find(job=>job.name==='register-task').conclusion='skipped';
 f.jobs.pop();
 await assert.rejects(f.verify(),/JOBS_MISMATCH/);
});

test('rejects stale artifact metadata, substituted bytes, unexpected members and changed GitHub effects',async()=>{
 const f=await fixture();
 f.artifact.workflow_run.head_sha='0'.repeat(40);
 await assert.rejects(f.verify(),/ARTIFACT_MISMATCH/);
 f.artifact.workflow_run.head_sha=workflowSha;
 await assert.rejects(f.verify({}, {downloadArtifact:async()=>Buffer.alloc(f.artifact.size_in_bytes)}),/ARCHIVE_DIGEST_MISMATCH/);
 f.members.set('other.json',Buffer.from('{}'));
 await assert.rejects(f.verify(),/ARCHIVE_MEMBER_MISMATCH/);
 f.members.delete('other.json');
 f.members.set(member,Buffer.from(JSON.stringify({...f.receipt,workflowRunId:String(runId+1)})));
 await assert.rejects(f.verify(),/RECEIPT_OR_CURRENT_EFFECT_MISMATCH/);
 f.members.set(member,Buffer.from(JSON.stringify(f.receipt)));
 f.setBranchSha('d'.repeat(40));
 await assert.rejects(f.verify(),/RECEIPT_OR_CURRENT_EFFECT_MISMATCH/);
});
