import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {claimArtifactMember,collectOwnerDispatchQaClaim} from '../scripts/release/owner-dispatch-receiver-claim.mjs';
import {createQaOwnerDispatchReceiptReader} from '../scripts/release/owner-dispatch-qa-journal-readback.mjs';
import {verifyNativeOwnerEffectReadback,verifyQaClaimedNativeOwnerEffectReadback} from '../scripts/release/owner-native-effect-readback.mjs';
import {verifyNativeDispatchJob} from '../scripts/release/verify-native-owner-task-dispatch.mjs';

const repo='hakaru4i-afk/freight-quotes-web';
const owner={id:349383214,login:'hakaru4i-afk'},repository={id:1437417858,full_name:repo};
const workflow='.github/workflows/owner-register-task-dispatch.yml';
const claimWorkflow='.github/workflows/owner-dispatch-receiver-claim.yml';
const workflowSha='a'.repeat(40),branchHead='b'.repeat(40),baseSha='c'.repeat(40);
const claimWorkflowSha='e'.repeat(40);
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
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const collectorEnv={GITHUB_ACTIONS:'true',GITHUB_REPOSITORY:repo,GITHUB_REPOSITORY_ID:String(repository.id),
 GITHUB_WORKFLOW_REF:repo+'/.github/workflows/isolated-qa-oidc-browser.yml@refs/heads/main',
 GITHUB_JOB:'isolated-owner-receiver-native-readback',GITHUB_REF:'refs/heads/main',GITHUB_REF_PROTECTED:'true',
 GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_ACTOR:owner.login,GITHUB_ACTOR_ID:String(owner.id),
 GITHUB_TRIGGERING_ACTOR:owner.login,RUNNER_ENVIRONMENT:'github-hosted',GITHUB_RUN_ATTEMPT:'1',
 GITHUB_RUN_ID:String(runId+1),GITHUB_SHA:'f'.repeat(40),FQ_TASK25_DB_READ_TOKEN:'synthetic-database-read-token'};
const journalKey='owner-dispatch-journal:v1:dispatch:'+dispatchKey;
const phaseKey='task-classification-storage-version',epochKey='owner-dispatch-receiver-epoch:v1';
const journalRows=({senderPatch={},receiptPatch={},phase=claim.phase,epoch=claim.epoch}={})=>[
 {key:phaseKey,value:phase},{key:epochKey,value:epoch},{key:journalKey,value:JSON.stringify({
  state:'accepted',nonce:feedbackId,digest:claim.requestDigest,generation:{phase:claim.phase,epoch:claim.epoch},runId,
  receiver:{...claim,...receiptPatch},...senderPatch})}];
const runInput={id:runId,run_attempt:1,repository,head_repository:repository,actor:owner,triggering_actor:owner,
 head_branch:'main',head_sha:workflowSha,display_title:'Owner task '+dispatchKey,event:'workflow_dispatch',
 path:workflow,status:'completed',conclusion:'success',run_started_at:'2026-12-29T15:00:00Z',updated_at:'2026-12-29T15:00:30Z'};
const issueInput={id:987,number:123,state:'open',user:owner,repository_url:'https://api.github.com/repos/'+repo,
 html_url:'https://github.com/'+repo+'/issues/123',title:'Native Owner task',body:'Exact brief',updated_at:'2026-12-29T14:50:00Z'};
const roles=[['reject-untrusted-ref','skipped'],['classify-owner-source','success'],
 ['register-task','skipped'],['register-existing-native-task','success']];

async function fixture({qa=false}={}){
 const run=structuredClone(runInput),issue=structuredClone(issueInput);
 let branchRef={ref:'refs/heads/'+branch,object:{type:'commit',sha:branchHead}};
 const jobs=roles.map(([name,conclusion],i)=>({id:900+i,run_id:runId,run_attempt:1,name,status:'completed',conclusion}));
 const zip=Buffer.from('fixture bounded source archive');
 const artifact={id:1234,name:'owner-existing-native-handoff-attempt-1',expired:false,
  digest:'sha256:'+createHash('sha256').update(zip).digest('hex'),size_in_bytes:zip.length,
  workflow_run:{id:runId,repository_id:repository.id,head_repository_id:repository.id,head_branch:'main',head_sha:workflowSha},
  created_at:'2026-12-29T15:00:20Z',expires_at:'2027-01-05T15:00:20Z'};
 const artifacts=[artifact];
 const sources=new Map();
 const fetchRows=async path=>{
  if(path===runPath)return run;
  if(path===runPath+'/attempts/1/jobs?per_page=100')return {jobs,total_count:jobs.length};
  if(path===runPath+'/artifacts?per_page=100')return {artifacts,total_count:artifacts.length};
  if(sources.has(path))return sources.get(path);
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
 const downloads=new Map([[artifact.id,zip]]),decoded=new Map([[member,members]]);
 const adapters={gh:fetchRows,downloadArtifact:async id=>downloads.get(id),
  decodeArchive:async (bytes,name)=>{assert.ok([...downloads.values()].includes(bytes));return decoded.get(name);}};
 const verify=(patch={},overrides={})=>verifyNativeOwnerEffectReadback({claim,body,workflowSha,now,...patch},{...adapters,...overrides});
 const proposal=qa?await addQaProposal({run,jobs,artifacts,downloads,decoded,sources}):{};
 const journalRequests=[];
 const fetchQaJournal=async (url,options)=>{journalRequests.push({url,options});return Response.json(journalRows(),{status:201});};
 const verifyQa=(patch={},overrides={},pins=proposal.review)=>verifyQaClaimedNativeOwnerEffectReadback(
  {claim,body,workflowSha,now,...patch},{...adapters,collectorEnv,fetchQaJournal,...overrides},pins);
 return {run,jobs,artifact,artifacts,issue,receipt,members,verify,verifyQa,journalRequests,...proposal,
  setBranchSha:sha=>{branchRef={...branchRef,object:{type:'commit',sha}};}};
}

async function addQaProposal({run,jobs,artifacts,downloads,decoded,sources}){
 const qaReference={sha:claimWorkflowSha,path:repo+'/'+claimWorkflow+'@'+claimWorkflowSha};
 const claimant={id:904,run_id:runId,run_attempt:1,name:'claim-owner-dispatch / claim',status:'completed',
  conclusion:'success',started_at:'2026-12-29T15:00:01Z',completed_at:'2026-12-29T15:00:10Z'};
 const native=jobs.find(job=>job.name==='register-existing-native-task');
 run.referenced_workflows=[qaReference];
 jobs.push(claimant);
 for(const job of jobs)if(job.conclusion==='skipped')job.steps=[];
 Object.assign(native,{started_at:'2026-12-29T15:00:11Z',completed_at:'2026-12-29T15:00:24Z'});

 const claimZip=Buffer.from('fixture bounded reusable claimant archive');
 const claimArtifact={...structuredClone(artifacts[0]),id:1235,name:'owner-dispatch-receiver-qa-claim-attempt-1',
  digest:'sha256:'+digest(claimZip),size_in_bytes:claimZip.length,created_at:'2026-12-29T15:00:06Z'};
 artifacts.push(claimArtifact);
 downloads.set(claimArtifact.id,claimZip);
 const claimEvidence=await collectOwnerDispatchQaClaim({
  GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_REPOSITORY:repo,GITHUB_REPOSITORY_ID:String(repository.id),
  GITHUB_WORKFLOW_REF:repo+'/'+workflow+'@refs/heads/main',GITHUB_REF:'refs/heads/main',GITHUB_REF_PROTECTED:'true',
  GITHUB_ACTOR:owner.login,GITHUB_ACTOR_ID:String(owner.id),GITHUB_TRIGGERING_ACTOR:owner.login,
  GITHUB_RUN_ATTEMPT:'1',GITHUB_RUN_ID:String(runId),GITHUB_SHA:workflowSha,RUNNER_ENVIRONMENT:'github-hosted',
  ACTIONS_ID_TOKEN_REQUEST_URL:'https://pipelines.actions.githubusercontent.com/token',
  ACTIONS_ID_TOKEN_REQUEST_TOKEN:'synthetic-request-token',
  FREIGHT_OWNER_DISPATCH_RECEIVER_URL:'https://ibclzdkxiozbzmniiygv.supabase.co/functions/v1/freight-owner-dispatch-receiver-qa/claim'
 },body,async url=>new URL(url).hostname==='pipelines.actions.githubusercontent.com'
  ?Response.json({value:'synthetic.receiver.oidc'}):Response.json({admitted:true,receipt:claim}));
 const claimMembers=new Map([[claimArtifactMember,Buffer.from(JSON.stringify(claimEvidence))]]);
 decoded.set(claimArtifactMember,claimMembers);

 // This fixture represents a reviewed QA caller proposal. A current legacy
 // workflow or an isolated probe that excludes the native job cannot pass.
 const load=path=>readFileSync(new URL('../'+path,import.meta.url));
 const callerSource=Buffer.from(load(workflow).toString().replace('jobs:\n',`jobs:
  claim-owner-dispatch:
    uses: ${repo}/${claimWorkflow}@${claimWorkflowSha}
    permissions:
      contents: read
      id-token: write
`).replace('register-existing-native-task:\n    needs: classify-owner-source',
  'register-existing-native-task:\n    needs: [classify-owner-source, claim-owner-dispatch]'));
 const review={claimWorkflowSha,callerWorkflowSha:workflowSha};
 for(const [path,head,bytes,key] of [[workflow,workflowSha,callerSource,'callerWorkflowDigest'],
  [claimWorkflow,claimWorkflowSha,load(claimWorkflow),'claimWorkflowDigest']]){
  sources.set('contents/'+path+'?ref='+head,{type:'file',path,encoding:'base64',size:bytes.length,content:bytes.toString('base64')});
  review[key]=digest(bytes);
 }
 return {review,qaReference,claimant,native,claimArtifact,claimMembers};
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

test('correlates the first isolated QA claim with the exact native attempt, durable journal and fresh GitHub readback',async()=>{
 const f=await fixture({qa:true});
 assert.deepEqual(await f.verifyQa(),{status:'NATIVE_OWNER_QA_CLAIM_AND_HANDOFF_VERIFIED',runId,attempt:1,
  dispatchKey,requestDigest:claim.requestDigest,phase:'1',epoch:'7',workflowSha,
  artifactId:f.artifact.id,artifactDigest:f.artifact.digest,issueId:987,branchHead,
  claimArtifactId:f.claimArtifact.id,claimArtifactDigest:f.claimArtifact.digest,claimWorkflowSha,
  generationSettled:false,productionAuthorized:false});
 assert.equal(f.journalRequests.length,1);
 const [{url,options}]=f.journalRequests;
 assert.equal(url,'https://api.supabase.com/v1/projects/ibclzdkxiozbzmniiygv/database/query/read-only');
 assert.equal(options.headers.Authorization,'Bearer synthetic-database-read-token');
 assert.equal(options.method,'POST');
 assert.equal(options.redirect,'error');
 assert.equal(options.cache,'no-store');
 assert.deepEqual(JSON.parse(options.body),{disable_statement_timeout:false,query:`SELECT key, CASE WHEN pg_catalog.octet_length(value) <= 4096 THEN value END AS value
FROM freight_qa_rc20261110.settings
WHERE key IN ('task-classification-storage-version', 'owner-dispatch-receiver-epoch:v1', '${journalKey}')
LIMIT 4`});
 const legacy=await fixture();
 await assert.rejects(legacy.verifyQa({}, {}, f.review),/JOBS_MISMATCH/);
 await assert.rejects(f.verify(),/JOBS_MISMATCH/);
});

test('requires independent review pins, the exact reusable execution and completed claim before native readback',async()=>{
 const f=await fixture({qa:true});
 await assert.rejects(f.verifyQa({}, {}, {}),/QA_REVIEW_REQUIRED/);
 await assert.rejects(f.verifyQa({}, {}, {...f.review,callerWorkflowSha:'0'.repeat(40)}),/QA_REVIEW_REQUIRED/);
 await assert.rejects(f.verifyQa({}, {collectorEnv:undefined}),/CONTEXT_DENIED/);
 await assert.rejects(f.verifyQa({}, {}, {...f.review,callerWorkflowDigest:'0'.repeat(64)}),/WORKFLOW_NOT_REVIEWED/);
 await assert.rejects(f.verifyQa({}, {}, {...f.review,claimWorkflowDigest:'0'.repeat(64)}),/WORKFLOW_NOT_REVIEWED/);
 f.qaReference.path=repo+'/'+claimWorkflow+'@refs/heads/main';
 await assert.rejects(f.verifyQa(),/CLAIM_WORKFLOW_MISMATCH/);
 f.qaReference.path=repo+'/'+claimWorkflow+'@'+claimWorkflowSha;
 const claimJob=f.claimant.name;
 f.claimant.name='claim-isolated-receiver / claim';
 await assert.rejects(f.verifyQa(),/JOBS_MISMATCH/);
 f.claimant.name=claimJob;
 f.claimant.conclusion='failure';
 await assert.rejects(f.verifyQa(),/JOBS_MISMATCH/);
 f.claimant.conclusion='success';
 f.native.started_at='2026-12-29T15:00:03Z';
 await assert.rejects(f.verifyQa(),/CLAIM_JOB_ORDER_MISMATCH/);
 f.native.started_at='2026-12-29T15:00:11Z';
 f.jobs.find(job=>job.name==='register-task').steps.push({status:'completed',conclusion:'success'});
 await assert.rejects(f.verifyQa(),/SKIPPED_JOB_EFFECT_NOT_EXCLUDED/);
});

test('denies absent, misplaced, drifted or uncommitted claim evidence and current effects',async()=>{
 const f=await fixture({qa:true});
 f.artifacts.pop();
 await assert.rejects(f.verifyQa(),/ARTIFACT_INVENTORY_MISMATCH/);
 f.artifacts.push(f.claimArtifact);
 f.claimArtifact.created_at='2026-12-29T15:00:12Z';
 await assert.rejects(f.verifyQa(),/ARTIFACT_MISMATCH/);
 f.claimArtifact.created_at='2026-12-29T15:00:06Z';
 const original=f.claimMembers.get(claimArtifactMember);
 const recorded=JSON.parse(original);
 for(const change of [{scope:'production'},{receipt:{...claim,epoch:'8'}},{receipt:{...claim,runAttempt:2}}]){
  f.claimMembers.set(claimArtifactMember,Buffer.from(JSON.stringify({...recorded,...change})));
  await assert.rejects(f.verifyQa(),/CLAIM_ARTIFACT_MISMATCH/);
 }
 f.claimMembers.set(claimArtifactMember,original);
 await assert.rejects(f.verifyQa({}, {fetchQaJournal:async()=>Response.json(journalRows().slice(0,2))}),/ROW_INVENTORY_MISMATCH/);
 await assert.rejects(f.verifyQa({}, {fetchQaJournal:async()=>Response.json(journalRows({receiptPatch:{phase:'legacy'}}))}),/RECEIVER_CLAIM_MISMATCH/);
 const otherGeneration=journalRows({epoch:'8',senderPatch:{generation:{phase:claim.phase,epoch:'8'}},receiptPatch:{epoch:'8'}});
 await assert.rejects(f.verifyQa({}, {fetchQaJournal:async()=>Response.json(otherGeneration)}),/DURABLE_CLAIM_MISMATCH/);
 f.setBranchSha('d'.repeat(40));
 await assert.rejects(f.verifyQa(),/RECEIPT_OR_CURRENT_EFFECT_MISMATCH/);
});

test('requires a separate protected collector and rejects arbitrary project, key or SQL selectors before a request',async()=>{
 const noFetch=async()=>assert.fail('unexpected management request');
 for(const change of [{GITHUB_JOB:'register-existing-native-task'}, {GITHUB_REF_PROTECTED:'false'},
  {GITHUB_WORKFLOW_REF:repo+'/'+workflow+'@refs/heads/main'}, {GITHUB_RUN_ATTEMPT:'2'},
  {GITHUB_EVENT_NAME:'pull_request'}, {GITHUB_TRIGGERING_ACTOR:'another-actor'}, {RUNNER_ENVIRONMENT:'self-hosted'}]){
  assert.throws(()=>createQaOwnerDispatchReceiptReader({...collectorEnv,...change},noFetch),/CONTEXT_DENIED/);
 }
 assert.throws(()=>createQaOwnerDispatchReceiptReader({...collectorEnv,FQ_TASK25_DB_READ_TOKEN:'',
  SUPABASE_ACCESS_TOKEN:'synthetic-edge-token'},noFetch),/CREDENTIAL_DENIED/);
 const read=createQaOwnerDispatchReceiptReader(collectorEnv,noFetch);
 const selector={dispatchKey,runId,runAttempt:1,requestDigest:claim.requestDigest};
 for(const change of [{dispatchKey:dispatchKey+"'"},{runId:0},{requestDigest:'a'.repeat(65)},{runAttempt:2},
  {schema:'freight'},{query:'SELECT 1'},{kind:'codex'}]){
  await assert.rejects(read({...selector,...change}),/SELECTOR_INVALID/);
 }
});

test('a provider response must contain one current generation and the exact durable signed claim',async()=>{
 const selector={dispatchKey,runId,runAttempt:1,requestDigest:claim.requestDigest};
 const row=journalRows();
 const cases=[
  [()=>Response.json([row[0],row[0],row[2]]),/ROW_INVENTORY_MISMATCH/],
  [()=>Response.json([...row,row[2]]),/ROW_INVENTORY_MISMATCH/],
  [()=>Response.json([row[0],row[1],{key:journalKey,value:'{'}]),/ROW_INVALID/],
  [()=>Response.json(journalRows({phase:'frozen-legacy'})),/GENERATION_NOT_ACTIVE/],
  [()=>Response.json(journalRows({epoch:'8'})),/SENDER_ACK_MISMATCH/],
  [()=>Response.json(journalRows({senderPatch:{state:'claimed'}})),/SENDER_ACK_MISMATCH/],
  [()=>Response.json(journalRows({senderPatch:{runId:runId+1}})),/SENDER_ACK_MISMATCH/],
  [()=>Response.json(journalRows({senderPatch:{digest:'0'.repeat(64)}})),/SENDER_ACK_MISMATCH/],
  [()=>Response.json(journalRows({receiptPatch:{requestDigest:'0'.repeat(64)}})),/RECEIVER_CLAIM_MISMATCH/],
  [()=>Response.json(journalRows({receiptPatch:{runAttempt:2}})),/RECEIVER_CLAIM_MISMATCH/],
  [()=>Response.json(journalRows({receiptPatch:{kind:'codex'}})),/RECEIVER_CLAIM_MISMATCH/],
  [()=>Response.json({}, {status:403}),/READ_DENIED/],
  [()=>new Response('x'.repeat(8193)),/RESPONSE_INVALID/],
  [()=>{throw Error('private credential must never be reported');},/TRANSPORT$/]
 ];
 for(const [response,error] of cases){
  let requests=0;
  const read=createQaOwnerDispatchReceiptReader(collectorEnv,async()=>{requests++;return response();});
  await assert.rejects(read(selector),error);
  assert.equal(requests,1);
 }
});
