import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash} from 'node:crypto';
import {createOwner467RunnerAdapterInstaller} from './owner-467-runner-adapter-install.mjs';

const project='ibclzdkxiozbzmniiygv',schema='freight_qa_rc20261110',slug='freight-owner-467-runner-dispatch-qa';
const endpoint=`https://api.supabase.com/v1/projects/${project}/functions`;
const id='11111111-1111-4111-8111-111111111111',priorId='22222222-2222-4222-8222-222222222222';
const workflowSha='a'.repeat(40),sourceCommit='b'.repeat(40),evidence=Object.freeze({testReceiptId:801});
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');

function fixture(mode='valid'){
  const prior={slug:'freight-api-qa-rc20261110',name:'freight-api-qa-rc20261110',id:priorId,version:99,status:'ACTIVE',
    verify_jwt:false,source_sha256:'e'.repeat(64),additional_provider_field:{observed:[1,2],active:true}};
  const active={slug,name:slug,id,version:0,status:'ACTIVE'};
  const source='Deno.serve(() => new Response("synthetic runner fixture"));\n';
  const entry=Buffer.from(source);
  const reviewedWorkflows={runnerWorkflowId:901,sinkWorkflowId:902,finalizerWorkflowId:903,workflowSha,
    launcherJobSha:'c'.repeat(40),finalizerJobSha:'d'.repeat(40)};
  const proof={environment:'isolated-qa-rc20261110',project,function:slug,sourceCommit,
    builder:'esbuild@0.25.12 direct ESM; lazy private archives',bundleSha256:hash(entry),entrySha256:hash(entry),
    uncompressedBytes:entry.length,roundtrip:'PASS',qaDataSchema:schema,reviewedWorkflows,
    reviewedWorkflowsSha256:hash(JSON.stringify(reviewedWorkflows)),verifyJwt:false,productionAuthorized:false};
  const packageProofBytes=Buffer.from(JSON.stringify(proof));
  const approval={status:'OWNER_467_RUNNER_INSTALL_APPROVED',project,slug,schema,sourceCommit,packageProofSha256:hash(packageProofBytes),
    entrySha256:hash(entry),reviewedWorkflowsSha256:proof.reviewedWorkflowsSha256,productionAuthorized:false};
  const input={evidence,packageProofBytes,entry,token:'mock-management-credential'};
  const requests=[];
  let created=false,afterTargets=0;
  const fetcher=async(url,request)=>{
    assert.ok(url===endpoint||url===endpoint+'/'+slug||url===endpoint+'/'+slug+'/body',url);
    assert.equal(request.headers.Authorization,'Bearer mock-management-credential');
    assert.equal(request.redirect,'error');
    assert.equal(request.cache,'no-store');
    assert.ok(request.signal instanceof AbortSignal);
    requests.push(`${request.method} ${url.slice(endpoint.length)}`);
    if(request.method==='POST'){
      assert.equal(url,endpoint);
      assert.deepEqual(JSON.parse(request.body),{slug,name:slug,body:source,verify_jwt:false});
      assert.equal(created,false);
      created=true;
      if(mode==='timeout')throw new Error('test timeout after possible create');
      if(mode==='no-details')return new Response(null,{status:204});
      return Response.json(mode==='wrong-create'?{...active,slug:'wrong'}:active,{status:201});
    }
    assert.equal(request.method,'GET');
    if(url===endpoint){
      const observed=created&&mode==='previous-row-drift'?{...prior,additional_provider_field:{observed:[2,1],active:true}}:prior;
      return Response.json({functions:[observed,...(created||mode==='existing-list'?[active]:[])]});
    }
    if(url===endpoint+'/'+slug){
      if(!created&&mode!=='existing-target')return new Response(null,{status:404});
      if(mode==='unstable-target'&&++afterTargets===2)return Response.json({...active,version:1});
      return Response.json(active);
    }
    assert.equal(request.headers.Accept,'multipart/form-data');
    const form=new FormData();
    form.append('metadata',JSON.stringify({name:slug}));
    form.append('file',new Blob([mode==='changed-source'?source+'// changed':source]),'index.ts');
    if(mode==='extra-file')form.append('file',new Blob(['{}']),'deno.json');
    return new Response(form);
  };
  const install=createOwner467RunnerAdapterInstaller({verifyInstallApproval:async submitted=>{
    assert.equal(submitted,evidence);
    if(mode==='mutating-caller')entry.fill(0);
    return approval;
  },fetcher});
  return {install,input,proof,approval,requests};
}

test('one approved legacy create is independently read back with full prior catalogue preserved',async()=>{
  const f=fixture();
  assert.deepEqual(await f.install(f.input),{
    status:'OWNER_467_RUNNER_ADAPTER_INSTALLED',project,slug,schema,sourceCommit,
    packageProofSha256:f.approval.packageProofSha256,entrySha256:f.approval.entrySha256,
    reviewedWorkflowsSha256:f.approval.reviewedWorkflowsSha256,id,version:0,adapterReadbackVerified:true,productionAuthorized:false
  });
  assert.deepEqual(f.requests,['GET ',`GET /${slug}`,'POST ',`GET /${slug}`,`GET /${slug}/body`,`GET /${slug}`,'GET ']);
  await assert.rejects(f.install(f.input),/CREATE_ALREADY_ATTEMPTED/);
  assert.equal(f.requests.filter(value=>value.startsWith('POST')).length,1);
});

test('requires a trusted callback and exact raw package and immutable workflow digest before provider access',async()=>{
  assert.throws(()=>createOwner467RunnerAdapterInstaller(),/TRUSTED_FACTORY_REQUIRED/);
  for(const [mutate,error] of [
    [f=>{f.approval.productionAuthorized=true;},/APPROVAL_UNVERIFIED/],
    [f=>{f.approval.slug='another-slug';},/APPROVAL_UNVERIFIED/],
    [f=>{f.input.packageProofBytes=Buffer.concat([f.input.packageProofBytes,Buffer.from('\n')]);},/PACKAGE_DIGEST_MISMATCH/],
    [f=>{f.input.entry=Buffer.concat([f.input.entry,Buffer.from(' ')]);},/PACKAGE_DIGEST_MISMATCH/],
    [f=>{f.proof.reviewedWorkflows.sinkWorkflowId=999;f.input.packageProofBytes=Buffer.from(JSON.stringify(f.proof));
      f.approval.packageProofSha256=hash(f.input.packageProofBytes);},/PACKAGE_UNVERIFIED/]
  ]){
    const f=fixture();
    mutate(f);
    await assert.rejects(f.install(f.input),error);
    assert.deepEqual(f.requests,[]);
  }
});

test('existing list entry or a direct target response prevents any write',async()=>{
  for(const [mode,expected] of [['existing-list',['GET ']],['existing-target',['GET ',`GET /${slug}`]]]){
    const f=fixture(mode);
    await assert.rejects(f.install(f.input),/SLUG_ALREADY_EXISTS/);
    assert.deepEqual(f.requests,expected);
  }
});

test('timeout, unacknowledged POST and unexpected create metadata never imply installation or allow retry',async()=>{
  for(const [mode,error] of [['timeout',/CREATE_OUTCOME_UNKNOWN/],['no-details',/CREATE_OUTCOME_UNKNOWN/],['wrong-create',/TARGET_IDENTITY_UNPROVEN/]]){
    const f=fixture(mode);
    await assert.rejects(f.install(f.input),error);
    assert.deepEqual(f.requests,['GET ',`GET /${slug}`,'POST ']);
    await assert.rejects(f.install(f.input),/CREATE_ALREADY_ATTEMPTED/);
    assert.equal(f.requests.filter(value=>value.startsWith('POST')).length,1);
  }
});

test('independent source and stable identity checks reject drift including unknown previous inventory fields',async()=>{
  for(const [mode,error] of [['changed-source',/SOURCE_BYTES_CHANGED/],['extra-file',/SOURCE_PART_INVALID/],
    ['unstable-target',/TARGET_CHANGED/],['previous-row-drift',/CATALOGUE_CHANGED/]]){
    const f=fixture(mode);
    await assert.rejects(f.install(f.input),error);
    assert.equal(f.requests.filter(value=>value.startsWith('POST')).length,1);
    assert.ok(f.requests.includes(`GET /${slug}/body`));
  }
});

test('copies reviewed bytes before approvals and permits only one POST under concurrent calls',async()=>{
  const changed=fixture('mutating-caller');
  assert.equal((await changed.install(changed.input)).adapterReadbackVerified,true);
  assert.equal(changed.input.entry.every(value=>value===0),true);

  const f=fixture(),results=await Promise.allSettled([f.install(f.input),f.install(f.input)]);
  assert.equal(results.filter(result=>result.status==='fulfilled').length,1);
  assert.match(results.find(result=>result.status==='rejected').reason.message,/CREATE_ALREADY_ATTEMPTED|SLUG_ALREADY_EXISTS/);
  assert.equal(f.requests.filter(value=>value.startsWith('POST')).length,1);
});
