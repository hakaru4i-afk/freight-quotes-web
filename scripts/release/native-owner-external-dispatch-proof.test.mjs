import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {nativeDispatchRequestDigest as digestRequest} from './native-owner-dispatch-request.mjs';
import {verifyNativeExternalDispatch as verify} from './native-owner-external-dispatch-proof.mjs';

const repo='hakaru4i-afk/freight-quotes-web',api='https://api.github.com/repos/'+repo;
const head='a'.repeat(40),runId=52_000_000_001;
const dispatchKey='11111111-1111-4111-8111-111111111111',feedbackId='22222222-2222-4222-8222-222222222222';
const nonce='33333333-3333-4333-8333-333333333333',branchName='owner-task/'+dispatchKey;
const source='github:freight-quotes-web:issue:6864729242',record='GH-FE-467';
const owner={id:349383214,login:'hakaru4i-afk'},repository={id:1437417858,full_name:repo};
const at=seconds=>new Date(Date.parse('2026-12-29T20:00:00Z')+seconds*1000).toISOString();
const hash=value=>createHash('sha256').update(value).digest('hex');

function fixture(patchReceipt={}){
  const body={ref:'main',inputs:{dispatch_key:dispatchKey,register:'developments',record_id:record,source_key:source,
    deadline:'2027-01-04',feedback_id:feedbackId,base_sha:head,task_title:'Exact Owner brief',task_description:'Approved\nexact scope'}};
  const generation={phase:'1',epoch:'9'},requestDigest=digestRequest(body);
  const intent={project:'ibclzdkxiozbzmniiygv',schema:'freight_qa_rc20261110',kind:'dispatch',workflowSha:head,body,nonce,
    generation,requestDigest,reservedMs:Date.parse(at(0)),expiresMs:Date.parse(at(60))};
  const reservation={state:'claimed',nonce,digest:requestDigest,generation:{...generation}};
  const current={generation:{...generation},execution:{source_key:source,record_id:record,register_name:'developments',
    dispatch_key:dispatchKey,feedback_id:feedbackId,github_branch:branchName,decision:'in_progress',dispatch_status:'pending',
    github_base_sha:null,github_run_id:null,deadline:'2027-01-04',category:'F',priority:'P1'}};
  const run={id:runId,workflow_id:426365717,path:'.github/workflows/owner-register-task-dispatch.yml',head_sha:head,
    head_branch:'main',event:'workflow_dispatch',run_attempt:1,display_title:'Owner task '+dispatchKey,actor:owner,
    triggering_actor:owner,repository,head_repository:repository,status:'completed',conclusion:'success',created_at:at(2),
    run_started_at:at(3),updated_at:at(120)};
  const ack={workflow_run_id:runId,run_url:api+'/actions/runs/'+runId,html_url:'https://github.com/'+repo+'/actions/runs/'+runId};
  const runInventory={total_count:1,workflow_runs:[run]};
  const job=(name,id,conclusion,names=[])=>({id,name,run_id:runId,head_sha:head,run_attempt:1,status:'completed',conclusion,
    steps:names.map(name=>({name,conclusion:'success'})),started_at:at(10),completed_at:at(90)});
  const jobs={total_count:4,jobs:[job('classify-owner-source',11,'success',['Classify canonical Owner source']),
    job('register-existing-native-task',12,'success',['Verify native task branch base on protected main',
      'Verify existing native Owner issue and branch without creation','Run actions/upload-artifact@b7c566a772e6b6bfb58ed0dc250532a479d7789f']),
    job('register-task',13,'skipped'),job('reject-untrusted-ref',14,'skipped')]};
  const issue={id:6864729242,number:467,state:'open',user:owner,repository_url:api,
    html_url:'https://github.com/'+repo+'/issues/467',updated_at:at(-180)};
  const branch={ref:'refs/heads/'+branchName,object:{type:'commit',sha:head}};
  const receipt={schemaVersion:1,kind:'existing_native_owner_handoff',verifiedExisting:true,githubWrites:0,
    actualAdoptionVerified:false,productionAuthorized:false,workflowRunId:String(runId),workflowHead:head,attempt:1,
    issueId:6864729242,issueNumber:467,sourceKey:source,recordId:record,branch:branchName,branchHead:head,
    issueUpdatedAt:issue.updated_at,baseSha:head,dispatchRequestDigest:requestDigest,
    identityDigest:hash(JSON.stringify([record,source,feedbackId,branchName])),...patchReceipt};
  const artifactBytes=Buffer.from('bounded archive from focused test adapter');
  const artifactInventory={total_count:1,artifacts:[{id:14,name:'owner-existing-native-handoff-attempt-1',expired:false,
    created_at:at(85),expires_at:at(600),size_in_bytes:artifactBytes.length,digest:'sha256:'+hash(artifactBytes),
    workflow_run:{id:runId,head_sha:head,head_branch:'main',repository_id:repository.id,head_repository_id:repository.id}}]};
  const decodeArchive=async(bytes,name)=>{
    assert.equal(bytes,artifactBytes);
    assert.equal(name,'native-owner-handoff.json');
    return new Map([[name,Buffer.from(JSON.stringify(receipt))]]);
  };
  return {intent,reservation,current,ack,run,runInventory,jobs,artifactInventory,artifactBytes,decodeArchive,issue,branch,now:Date.parse(at(125))};
}

test('canonical digests preserve the exact nine event fields and reject transport fields',()=>{
  const f=fixture();
  const backwards={ref:'main',inputs:Object.fromEntries(Object.entries(f.intent.body.inputs).reverse())};
  assert.equal(digestRequest(backwards),f.intent.requestDigest);
  backwards.inputs.task_description+=' ';
  assert.notEqual(digestRequest(backwards),f.intent.requestDigest);
  assert.throws(()=>digestRequest({...backwards,return_run_details:true}),/REQUEST_INVALID/);
});

test('proves the exact Owner run with prior reservation, archive and zero external effects',async()=>{
  const f=fixture();
  assert.deepEqual(await verify(f),{status:'NATIVE_OWNER_EXTERNAL_DISPATCH_READBACK_VERIFIED',project:f.intent.project,
    schema:f.intent.schema,runId,runCreatedMs:Date.parse(at(2)),attempt:1,workflowSha:head,baseSha:head,nonce,requestDigest:f.intent.requestDigest,
    phase:'1',epoch:'9',dispatchKey,issueId:6864729242,artifactId:14,artifactDigest:f.artifactInventory.artifacts[0].digest,
    dispatchFinalized:false,productionAuthorized:false});
});

test('rejects unknown sends, changes of scope, unbound legacy receipts and duplicate runs',async()=>{
  for(const [patch,error] of [
    [f=>{f.ack={};},/ACK_INVALID/],
    [f=>{f.intent.body.inputs.task_description+='x';},/INTENT_DIGEST/],
    [f=>{f.current.generation.epoch='10';},/RESERVATION_CHANGED/],
    [f=>{f.reservation.nonce='44444444-4444-4444-8444-444444444444';},/RESERVATION_CHANGED/],
    [f=>{f.current.execution.github_base_sha=head;},/EXECUTION_CHANGED/],
    [f=>{f.intent.reservedMs=Date.parse(at(2))+1;},/RUN_UNVERIFIED/],
    [f=>{f.run.created_at=at(61);},/RUN_UNVERIFIED/],
    [f=>{f.runInventory.workflow_runs.push({...f.run,id:99});f.runInventory.total_count++;},/RUN_INVENTORY_UNVERIFIED/],
    [f=>{f.jobs.jobs[2].conclusion='success';},/NATIVE_JOB_UNVERIFIED/],
    [f=>{f.artifactBytes=Buffer.from('replaced');},/ARTIFACT_UNVERIFIED/],
    [f=>{f.issue.state='closed';},/CURRENT_GITHUB_STATE_CHANGED/]
  ]){
    const f=fixture();
    patch(f);
    await assert.rejects(verify(f),error);
  }
  await assert.rejects(verify(fixture({dispatchRequestDigest:undefined})),/RECEIPT_MISMATCH/);
  await assert.rejects(verify(fixture({dispatchRequestDigest:'b'.repeat(64)})),/RECEIPT_MISMATCH/);
});
