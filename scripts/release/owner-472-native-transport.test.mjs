import test from 'node:test';
import {createHmac} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {digest, web} from './locked-release.mjs';
import {nativeDispatchRequestDigest} from './native-owner-dispatch-request.mjs';
import {createOwner472Courier, parseOwner472OriginalAck, runOwner472Transport, waitOwner472Courier, waitOwner472NativeReceipt}
  from './owner-472-native-transport.mjs';

const at = Date.parse('2026-12-30T21:20:00Z');
const now = () => at + 20000;
const head = 'b'.repeat(40);
const reserveRunId = 101, courierRunId = 102, receiverRunId = 103;
const actor = {id:349383214,login:'hakaru4i-afk',type:'User'};
const repo = {id:1437417858,full_name:web};
const sourceWorkflow = '.github/workflows/isolated-qa-oidc-browser.yml';
const macPrehostWorkflowSha = '96953b4db1619f71327be8fec10d0ac24e04b20b';
const macWorkflow = `${web}/.github/workflows/mac-prehost-admission.yml@${macPrehostWorkflowSha}`;
const dispatchKey = '10000000-0000-4000-8000-000000000001';
const feedbackId = '20000000-0000-4000-8000-000000000002';
const nonce = '30000000-0000-4000-8000-000000000003';
const raw = Buffer.from(JSON.stringify({workflow_run_id:receiverRunId,
  run_url:`https://api.github.com/repos/${web}/actions/runs/${receiverRunId}`,
  html_url:`https://github.com/${web}/actions/runs/${receiverRunId}`},null,2)+'\n');
const created = new Date(at+1000).toISOString();
const baseRun = {workflow_id:418947981,path:sourceWorkflow,head_sha:head,head_branch:'main',event:'workflow_dispatch',run_attempt:1,
  actor,triggering_actor:actor,repository:repo,head_repository:repo,created_at:created};
const reserveRun = {...baseRun,id:reserveRunId,display_title:`Isolated Owner single task intake / ${reserveRunId}`,status:'in_progress',conclusion:null};
const courierRun = {...baseRun,id:courierRunId,display_title:`Isolated Owner 472 ACK courier / ${reserveRunId}`,status:'completed',conclusion:'success'};
const receiverRun = {...baseRun,id:receiverRunId,workflow_id:426365717,path:'.github/workflows/owner-register-task-dispatch.yml',
  display_title:'Owner task '+dispatchKey,status:'completed',conclusion:'success'};
const job = (runId,name,steps) => ({name,id:runId*100+steps.length,run_id:runId,head_sha:head,run_attempt:1,status:'completed',conclusion:'success',
  steps:steps.map(name=>({name,conclusion:'success',completed_at:created}))});
const sender = {...job(reserveRunId,'isolated-owner-472-native-send',['Reserve the single native Owner 472 dispatch']),status:'in_progress',conclusion:null};
const upload = 'Run actions/upload-artifact@b7c566a772e6b6bfb58ed0dc250532a479d7789f';
const courier = job(courierRunId,'isolated-owner-472-ack-courier',['Retain only the original GitHub response',upload]);
const lane = 'Confirm the existing private Mac lane';
const sourceMacUpload = 'Upload the exact Owner 472 Mac admission receipt';
const directCourier = {...job(courierRunId,courier.name,[lane,'Retain only the original GitHub response',upload,'Remove the local courier response']),
  runner_id:21,runner_name:'freight-mac-web-qa',labels:['self-hosted','macOS','ARM64','freight-mac-qa']};
for (const step of directCourier.steps) step.status = 'completed';
const nativeJobs = [job(receiverRunId,'classify-owner-source',['Classify canonical Owner source']),
  job(receiverRunId,'register-existing-native-task',['Verify native task branch base on protected main','Verify existing native Owner issue and branch without creation',upload])];
const body = {inputs:{base_sha:head,deadline:'2027-01-04',dispatch_key:dispatchKey,feedback_id:feedbackId,record_id:'GH-FE-472',register:'developments',
  source_key:'github:freight-quotes-web:issue:6867685641',task_description:'Synthetic unit test description',task_title:'Synthetic unit test'},ref:'main'};
const reservation = {project:'ibclzdkxiozbzmniiygv',schema:'freight_qa_rc20261110',nonce,requestDigest:nativeDispatchRequestDigest(body),body,
  phase:'1',epoch:'1',firstDispatchAtMs:at,expiresMs:at+240000,productionAuthorized:false};
const custodyProof = createHmac('sha256', nonce).update(JSON.stringify([
  'freight-owner-472-cloud-custody-v1',reserveRunId,reservation.requestDigest,200,digest(raw)
])).digest('hex');
const capture = Object.freeze({httpStatus:200,responseBase64:raw.toString('base64'),responseSha256:digest(raw),custodyProof});
const originalAck = {status:'OWNER_472_GITHUB_RUN_ACK_RECORDED',runId:receiverRunId,requestDigest:reservation.requestDigest,responseSha256:capture.responseSha256,
  phase:'1',epoch:'1',replayed:false,developmentAdmitted:false,dispatchFinalized:false,productionAuthorized:false};
const receipt = Buffer.from(JSON.stringify({schemaVersion:1,kind:'existing_native_owner_handoff',issueNumber:472,issueId:6867685641,
  recordId:'GH-FE-472',sourceKey:body.inputs.source_key,branch:'owner-task/'+dispatchKey,baseSha:head,branchHead:head,verifiedExisting:true,
  issueUpdatedAt:created,actualAdoptionVerified:false,productionAuthorized:false,githubWrites:0,
  identityDigest:digest(JSON.stringify(['GH-FE-472',body.inputs.source_key,feedbackId,'owner-task/'+dispatchKey])),workflowRunId:String(receiverRunId),
  workflowHead:head,attempt:1,dispatchRequestDigest:reservation.requestDigest})+'\n');
const injectedZip = Buffer.from('synthetic archive bytes for the injected reader');
const artifact = (id, runId, name, bytes) => ({id,name,size_in_bytes:bytes.length,expired:false,digest:'sha256:'+digest(bytes),
  created_at:created,expires_at:new Date(at+3600000).toISOString(),workflow_run:{id:runId,head_sha:head,head_branch:'main',repository_id:repo.id,head_repository_id:repo.id}});
const courierArtifact = artifact(201,courierRunId,`owner-472-original-github-ack-${reserveRunId}-attempt-1`,raw);
const nativeArtifact = artifact(202,receiverRunId,'owner-existing-native-handoff-attempt-1',injectedZip);
const sourceMacArtifact = artifact(203,reserveRunId,'owner-472-mac-admission-attempt-1',injectedZip);
const frontendSha = 'a'.repeat(40), backendSha = 'c'.repeat(40);
const sourceReceipt = {schemaVersion:1,kind:'owner-472-native-mac-admission',issue:472,consumerRunId:reserveRunId,
  headSha:head,frontendSha,backendSha,invocationSha256:'d'.repeat(64),budgetDigest:'e'.repeat(64),
  source:{frontendSha,backendSha,executionTree:'f'.repeat(40),workflowSha256:'b'.repeat(64)},
  staging:{runId:'11',attempt:'1',deploymentId:'ibclzdkxiozbzmniiygv_'+feedbackId+'_99',apiInputSha256:'b'.repeat(64)},
  observedAt:new Date(at).toISOString(),expiresAt:new Date(at+240000).toISOString(),productionAuthorized:false};
function fakeReader({courierRuns=[courierRun],senderJob=sender,receiver=receiverRun,reserve=reserveRun,
  reserveJobs=[senderJob],courierJobs=[courier],courierDetails=courierRun,reserveArtifacts=[sourceMacArtifact]}={}) {
  return async path => {
    if(path.startsWith('/actions/workflows/418947981/runs?')) return {total_count:courierRuns.length,workflow_runs:courierRuns};
    if(path===`/actions/runs/${reserveRunId}`) return reserve;
    if(path===`/actions/runs/${courierRunId}`) return courierDetails;
    if(path===`/actions/runs/${receiverRunId}`) return receiver;
    if(path===`/actions/runs/${reserveRunId}/attempts/1/jobs?per_page=100`) return {total_count:reserveJobs.length,jobs:reserveJobs};
    if(path===`/actions/runs/${courierRunId}/attempts/1/jobs?per_page=100`) return {total_count:courierJobs.length,jobs:courierJobs};
    if(path===`/actions/runs/${receiverRunId}/attempts/1/jobs?per_page=100`) return {total_count:2,jobs:nativeJobs};
    if(path===`/actions/runs/${courierRunId}/artifacts?per_page=100`) return {total_count:1,artifacts:[courierArtifact]};
    if(path===`/actions/runs/${reserveRunId}/artifacts?per_page=100`) return {total_count:reserveArtifacts.length,artifacts:reserveArtifacts};
    if(path===`/actions/runs/${receiverRunId}/artifacts?per_page=100`) return {total_count:1,artifacts:[nativeArtifact]};
    throw Error('unexpected fixture endpoint');
  };
}

test('original response validation preserves exact bytes and rejects altered status, digest, or noncanonical encoding',()=>{
  assert.deepEqual(Buffer.from(parseOwner472OriginalAck(capture).responseBase64,'base64'),raw);
  for(const proof of [{...capture,httpStatus:204},{...capture,responseSha256:'f'.repeat(64)},
    {...capture,responseBase64:capture.responseBase64+'\n'}]) assert.throws(()=>parseOwner472OriginalAck(proof),/ACK_INPUT|ACK_BYTES/);
});

test('courier retains an existing original response only after a genuine live reserve and matching native receiver',async()=>{
  const input = {head,reserveRunId,payload:JSON.stringify(capture),now};
  assert.deepEqual(await createOwner472Courier({...input,read:fakeReader()}),{reserveRunId,...capture});
  await assert.rejects(createOwner472Courier({...input,read:fakeReader({senderJob:{...sender,status:'completed'}})}),/RESERVE_STEP/);
  await assert.rejects(createOwner472Courier({...input,read:fakeReader({receiver:{...receiverRun,actor:{...actor,type:'Bot'}}})}),/RECEIVER_PROVENANCE/);
});

test('original sender rejects ambiguous relay, corrupt binding and wrong protected revision',async()=>{
  const options={head,reserveRunId,reservation,now,archive:async(artifact,name)=>{
    assert.equal(artifact.id,courierArtifact.id);assert.equal(name,'owner-472-original-ack.json');return {reserveRunId,...capture};
  }};
  assert.deepEqual(await waitOwner472Courier({...options,read:fakeReader()}),{...capture,runId:receiverRunId});
  await assert.rejects(waitOwner472Courier({...options,read:fakeReader({courierRuns:[courierRun,{...courierRun,id:1000}]})}),/COURIER_DUPLICATE/);
  await assert.rejects(waitOwner472Courier({...options,read:fakeReader({courierRuns:[{...courierRun,head_sha:'c'.repeat(40)}]})}),/COURIER_RUN/);
  await assert.rejects(waitOwner472Courier({...options,read:fakeReader(),archive:async()=>({reserveRunId:999,...capture})}),/COURIER_ARTIFACT_BINDING/);
  await assert.rejects(waitOwner472Courier({...options,read:fakeReader(),archive:async()=>({reserveRunId,...capture,custodyProof:'c'.repeat(64)})}),/COURIER_CUSTODY/);
});

test('CRM finalization binds exact completed native artifact, digest and private request identity',async()=>{
  const options={head,reservation,ack:originalAck,read:fakeReader(),now,nativeZip:async artifact=>{
    assert.equal(artifact.id,nativeArtifact.id);return injectedZip;
  },extract:(bytes,member)=>{
    assert.deepEqual(bytes,injectedZip);assert.equal(member,'native-owner-handoff.json');return receipt;
  }};
  assert.deepEqual(await waitOwner472NativeReceipt(options),{runId:receiverRunId,artifactId:nativeArtifact.id,artifactSha256:digest(injectedZip),
    artifactBase64:injectedZip.toString('base64'),receiptSha256:digest(receipt),receiptBase64:receipt.toString('base64')});
  await assert.rejects(waitOwner472NativeReceipt({...options,nativeZip:async()=>Buffer.from('forged zip')}),/NATIVE_ZIP_DIGEST/);
  await assert.rejects(waitOwner472NativeReceipt({...options,extract:()=>Buffer.from(receipt.toString().replace(reservation.requestDigest,'a'.repeat(64)))}),/NATIVE_RECEIPT/);
  await assert.rejects(waitOwner472NativeReceipt({...options,now:()=>at+900000}),/NATIVE_RECEIVER_NOT_SUCCESSFUL/);
});

test('protected reserve verifies current Mac source before narrow OIDC and never forwards the workflow token',async()=>{
  const root = mkdtempSync(join(tmpdir(),'fq-owner472-transport-'));
  try {
    const env = {GITHUB_ACTIONS:'true',GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_REPOSITORY:web,GITHUB_REPOSITORY_ID:String(repo.id),
      GITHUB_REF:'refs/heads/main',GITHUB_REF_PROTECTED:'true',GITHUB_WORKFLOW_REF:`${web}/${sourceWorkflow}@refs/heads/main`,
      GITHUB_JOB:'isolated-owner-472-native-send',GITHUB_ACTOR:actor.login,GITHUB_ACTOR_ID:String(actor.id),GITHUB_TRIGGERING_ACTOR:actor.login,
      GITHUB_RUN_ATTEMPT:'1',RUNNER_ENVIRONMENT:'github-hosted',QA_BROKER_WINDOW:'',GITHUB_RUN_ID:String(reserveRunId),GITHUB_SHA:head,
      GITHUB_TOKEN:'read-only-native-fixture',ACTIONS_ID_TOKEN_REQUEST_TOKEN:'oidc-fixture-token',
      ACTIONS_ID_TOKEN_REQUEST_URL:'https://run-actions-1-azure-foo.actions.githubusercontent.com/idtoken',RUNNER_TEMP:root};
    const sourceFixture = reviewedReserveFixture();
    sourceFixture.mac.steps.push({name:sourceMacUpload,status:'completed',conclusion:'success'});
    sourceFixture.jobs.at(-1).steps = [{name:sender.steps[0].name,status:'in_progress',conclusion:null}];
    const sourcePath = join(root,'owner-472-mac-admission.json'), zipPath = join(root,'source.zip');
    writeFileSync(sourcePath,JSON.stringify(sourceReceipt));
    execFileSync('zip',['-j',zipPath,sourcePath]);
    const bytes = readFileSync(zipPath);
    const read = fakeReader({reserve:sourceFixture.run,reserveJobs:sourceFixture.jobs,
      reserveArtifacts:[artifact(sourceMacArtifact.id,reserveRunId,sourceMacArtifact.name,bytes)]});
    const calls = [];
    const api = `https://api.github.com/repos/${web}`;
    const zipUrl = 'https://fixture.blob.core.windows.net/source.zip';
    const resolveReviewed = () => ({lock:{frontendSha,backendSha},pins:{workflowSha:head,macPrehostWorkflowSha}});
    const fetcher=async(url,init)=>{
      calls.push(url);
      const headers=new Headers(init.headers);
      assert.equal(headers.has('cookie'),false);
      assert.equal(headers.has('origin'),false);
      if (url.startsWith(api)) {
        assert.equal(headers.get('authorization'),'Bearer read-only-native-fixture');
        if (url===`${api}/actions/artifacts/${sourceMacArtifact.id}/zip`) {
          assert.equal(init.redirect,'manual');
          return new Response(null,{status:302,headers:{location:zipUrl}});
        }
        assert.equal(init.redirect,'error');
        return Response.json(await read(url.slice(api.length)));
      }
      assert.equal(init.redirect,'error');
      if (url===zipUrl) {
        assert.equal(headers.has('authorization'),false);
        return new Response(bytes);
      }
      if (url.startsWith('https://run-actions-')) {
        assert.ok(calls.includes(zipUrl));
        assert.equal(new URL(url).searchParams.get('audience'),'freight-owner-native-472:v1:reserve');
        assert.equal(headers.get('authorization'),'Bearer oidc-fixture-token');
        return Response.json({value:'fixture.claim.signature'});
      }
      assert.equal(url,'https://ibclzdkxiozbzmniiygv.supabase.co/functions/v1/freight-api-qa-rc20261110/api/owner-register-execution/native-472/reserve');
      assert.equal(init.method,'POST');
      assert.equal(init.body,undefined);
      assert.equal(headers.get('authorization'),'Bearer fixture.claim.signature');
      return Response.json(reservation);
    };
    const options = {env,fetcher,resolveReviewed,now};
    await assert.rejects(runOwner472Transport('reserve',{...options,env:{...env,GITHUB_REF_PROTECTED:'false'}}),/CONTEXT/);
    assert.deepEqual(calls,[]);
    await assert.rejects(runOwner472Transport('reserve',{...options,now:()=>at+240000}),/SOURCE_MAC_RECEIPT/);
    assert.ok(calls.every(url=>url.startsWith(api)||url===zipUrl));
    calls.length=0;
    assert.equal(await runOwner472Transport('reserve',options),'RESERVATION_READY_READ_PRIVATELY');
    assert.deepEqual(JSON.parse(readFileSync(join(root,'owner-472-private-reservation.json'),'utf8')),reservation);
    assert.equal(calls.length,7);
  } finally {rmSync(root,{recursive:true,force:true});}
});

test('workflow keeps the courier outside the original run lease and only the sender receives OIDC authority',()=>{
  const source=readFileSync('.github/workflows/isolated-qa-oidc-browser.yml','utf8');
  assert.match(source,/group:.*owner-472-ack-courier-\{0\}.*owner-portal-production-release/);
  assert.match(source,/inputs\.diagnostic_mode != 'owner_472_native_ack_courier'/);
  const [sender,courier]=source.split('\n  isolated-owner-472-native-send:\n')[1].split('\n  isolated-owner-472-ack-courier:\n');
  assert.match(sender,/needs: \[mac-prehost-admission, isolated-owner-task-intake, isolated-owner-task-handoff\]/);
  assert.match(source,/^    uses: hakaru4i-afk\/freight-quotes-web\/\.github\/workflows\/mac-prehost-admission\.yml@[a-f0-9]{40}$/m);
  const admission=source.split('\n  mac-prehost-admission:\n')[1].split('\n  broker-probe:\n')[0];
  assert.match(admission,/inputs\.diagnostic_mode != 'owner_472_native_ack_courier'/);
  assert.match(sender,/needs\.mac-prehost-admission\.result == 'success' && needs\.mac-prehost-admission\.outputs\.admission-digest != ''/);
  assert.match(sender,/needs\.isolated-owner-task-intake\.outputs\.issues == '\[472\]'/);
  for(const job of [sender,courier]){
    assert.match(job,/github\.ref == 'refs\/heads\/main' && github\.ref_protected/);
    assert.match(job,/github\.actor_id == '349383214'/);
    assert.match(job,/github\.run_attempt == 1/);
    assert.doesNotMatch(job,/secrets\.|contents: write|issues: write/);
  }
  assert.match(sender,/ref: \$\{\{ github\.sha \}\}\n\s+fetch-depth: 0\n\s+persist-credentials: false/);
  assert.match(courier,/ref: refs\/heads\/main\n\s+fetch-depth: 1\n\s+persist-credentials: false/);
  assert.match(courier,/run: test "\$\(git rev-parse HEAD\)" = "\$GITHUB_SHA"[\s\S]*run: node scripts\/release\/owner-472-native-transport\.mjs courier/);
  assert.match(sender,/id-token: write/);
  assert.match(courier,/runs-on: \[self-hosted, macOS, ARM64, freight-mac-qa\]/);
  assert.match(courier,/inputs\.owner_472_budget_evidence == ''/);
  assert.match(courier,/Remove the local courier response\n        if: always\(\)/);
  assert.doesNotMatch(courier,/id-token: write|\/native-472\/|needs:|ubuntu-/);
  assert.match(sender,/mjs reserve[\s\S]*mjs ack[\s\S]*mjs finalize/);
  assert.doesNotMatch(sender,/path: .*private-reservation/);
});

function macEvidence(run) {
  const binding = {run_id:run.id,run_attempt:1,head_sha:run.head_sha,status:'completed'};
  const mac = {...binding,id:run.id*100+90,name:'mac-prehost-admission / Verify the exact candidate before hosted jobs',
    conclusion:'success',runner_id:21,runner_name:'freight-mac-web-qa',labels:['self-hosted','macOS','ARM64','freight-mac-qa'],
    steps:['Confirm the existing private Mac lane','Verify the exact source, readiness and budget evidence']
      .map(name=>({name,status:'completed',conclusion:'success'}))};
  const bootstrap = {...binding,id:run.id*100+91,name:'mac-prehost-admission / Verify the Mac evidence for marked-ready PR 624',
    conclusion:'skipped',runner_name:null,steps:[]};
  const reference = {path:macWorkflow,sha:macPrehostWorkflowSha};
  return {run:{...run,referenced_workflows:[reference]},mac,bootstrap,reference};
}

function reviewedReserveFixture() {
  const evidence = macEvidence(reserveRun);
  const intake = {...job(reserveRunId,'isolated-owner-task-intake',['Verify isolated revocation before releasing the handoff']),id:701};
  const handoff = {...job(reserveRunId,'isolated-owner-task-handoff (472)',['Create and verify the work ref for the existing issue']),id:702};
  return {...evidence,handoff,jobs:[evidence.mac,evidence.bootstrap,intake,handoff,structuredClone(sender)]};
}

test('pinned courier verifies both active sender and finished courier Mac admission while preserving the same original ACK',async()=>{
  const reserve = reviewedReserveFixture();
  const intake = {head,reserveRunId,payload:JSON.stringify(capture),now,macPrehostWorkflowSha};
  assert.deepEqual(await createOwner472Courier({...intake,read:fakeReader({reserve:reserve.run,reserveJobs:reserve.jobs})}),
    {reserveRunId,...capture});
  reserve.handoff.name = 'isolated-owner-task-handoff (467)';
  await assert.rejects(createOwner472Courier({...intake,read:fakeReader({reserve:reserve.run,reserveJobs:reserve.jobs})}),/RESERVE_JOB_SCOPE/);
  const output = {head,reserveRunId,reservation,now,macPrehostWorkflowSha,archive:async()=>({reserveRunId,...capture})};
  const courierGate = macEvidence(courierRun);
  const read = fakeReader({courierRuns:[courierGate.run],courierJobs:[courierGate.mac,courierGate.bootstrap,courier]});
  assert.deepEqual(await waitOwner472Courier({...output,read}),{...capture,runId:receiverRunId});
  await assert.rejects(waitOwner472Courier({...output,read,macPrehostWorkflowSha:undefined}),/MAC_ADMISSION/);
});

test('pinned courier rejects wrong callable, wrong Mac identity, failed evidence, active bootstrap and extra siblings',async()=>{
  const options = {head,reserveRunId,reservation,now,macPrehostWorkflowSha,
    archive:async()=>assert.fail('admission must precede artifact opening')};
  for (const [change,error] of [
    [f=>{ f.reference.sha = 'f'.repeat(40); },/MAC_ADMISSION/],
    [f=>{ f.reference.path = f.reference.path.replace(macPrehostWorkflowSha,'main'); },/MAC_ADMISSION/],
    [f=>{ f.mac.runner_name = 'unreviewed-mac'; },/MAC_ADMISSION/],
    [f=>{ f.mac.runner_id = 22; },/MAC_ADMISSION/],
    [f=>{ f.mac.steps[1].conclusion = 'failure'; },/MAC_ADMISSION/],
    [f=>{ f.bootstrap.conclusion = 'success'; },/MAC_ADMISSION/],
    [f=>{ f.jobs.push({...f.bootstrap,id:703,name:'mac-prehost-admission / extra skipped job'}); },/MAC_ADMISSION/],
    [f=>{ f.jobs.push({...f.mac,id:703,name:'unexpected-successful-job'}); },/COURIER_STEPS/],
    [f=>{ f.mac.head_sha = 'f'.repeat(40); },/JOB_INVENTORY/],
    [f=>{ f.mac.run_attempt = 2; },/JOB_INVENTORY/],
  ]) {
    const evidence = macEvidence(courierRun);
    const f = {...evidence,jobs:[evidence.mac,evidence.bootstrap,courier]};
    change(f);
    await assert.rejects(waitOwner472Courier({...options,read:fakeReader({courierRuns:[f.run],courierJobs:f.jobs})}),error);
  }
});

test('direct courier accepts one exact Mac job and rejects wrong host, step, workflow, or an additional active job',async()=>{
  const skipped = {...job(courierRunId,'mac-prehost-admission',[]),conclusion:'skipped'};
  const seed = {head,reserveRunId,reservation,now,macPrehostWorkflowSha,directMac:true};
  assert.deepEqual(await waitOwner472Courier({...seed,read:fakeReader({courierJobs:[directCourier,skipped]}),
    archive:async()=>({reserveRunId,...capture})}),{...capture,runId:receiverRunId});
  await assert.rejects(waitOwner472Courier({...seed,macPrehostWorkflowSha:undefined}),/MAC_ADMISSION/);
  for (const fixture of [
    {courierJobs:[courier]},
    {courierJobs:[{...directCourier,runner_id:22}]},
    {courierJobs:[{...directCourier,labels:directCourier.labels.slice(1)}]},
    {courierJobs:[{...directCourier,steps:directCourier.steps.filter(step=>step.name!==lane)}]},
    {courierJobs:[{...directCourier,steps:directCourier.steps.map(step=>({...step,status:'queued'}))}]},
    {courierJobs:[directCourier,{...skipped,conclusion:'success'}]},
    {courierJobs:[directCourier],courierDetails:{...courierRun,head_sha:'f'.repeat(40)}},
    {courierJobs:[directCourier],courierDetails:{...courierRun,referenced_workflows:[{path:macWorkflow,sha:'f'.repeat(40)}]}},
  ]) {
    await assert.rejects(waitOwner472Courier({...seed,read:fakeReader(fixture),archive:async()=>assert.fail('invalid courier opened artifact')}),
      /COURIER_PRIVATE_MAC/);
  }
});

test('direct courier authenticates the original reserve Mac admission artifact before retaining the response',async()=>{
  const reserve = reviewedReserveFixture();
  reserve.mac.steps.push({name:sourceMacUpload,status:'completed',conclusion:'success'});
  const options = {head,reserveRunId,payload:JSON.stringify(capture),now,macPrehostWorkflowSha,directMacSource:{frontendSha,backendSha}};
  const read = fakeReader({reserve:reserve.run,reserveJobs:reserve.jobs});
  assert.deepEqual(await createOwner472Courier({...options,read,archive:async(artifact,name)=>{
    assert.equal(artifact.id,sourceMacArtifact.id);
    assert.equal(name,'owner-472-mac-admission.json');
    return sourceReceipt;
  }}),{reserveRunId,...capture});
  for (const proof of [
    {...sourceReceipt,consumerRunId:courierRunId}, {...sourceReceipt,backendSha:head}, {...sourceReceipt,productionAuthorized:true},
    {...sourceReceipt,source:{...sourceReceipt.source,frontendSha:head}}, {...sourceReceipt,expiresAt:sourceReceipt.observedAt},
  ]) await assert.rejects(createOwner472Courier({...options,read,archive:async()=>proof}),/SOURCE_MAC_RECEIPT/);
  const wrongOrigin = fakeReader({reserve:reserve.run,reserveJobs:reserve.jobs,reserveArtifacts:[{...sourceMacArtifact,
    workflow_run:{...sourceMacArtifact.workflow_run,id:courierRunId}}]});
  await assert.rejects(createOwner472Courier({...options,read:wrongOrigin,archive:async()=>assert.fail('untrusted source opened artifact')}),
    /SOURCE_MAC_ARTIFACT/);
  reserve.mac.steps.pop();
  await assert.rejects(createOwner472Courier({...options,read,archive:async()=>assert.fail('unproven uploader opened artifact')}),
    /SOURCE_MAC_RECEIPT_STEP/);
});
