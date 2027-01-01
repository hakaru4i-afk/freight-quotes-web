import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {createOwner467RunnerAdapterReplacer,Owner467VerifiedRollbackError} from './owner-467-runner-adapter-install.mjs';

const project='ibclzdkxiozbzmniiygv',schema='freight_qa_rc20261110',slug='freight-owner-467-runner-dispatch-qa';
const endpoint=`https://api.supabase.com/v1/projects/${project}/functions`;
const id='11111111-1111-4111-8111-111111111111',otherId='22222222-2222-4222-8222-222222222222';
const wrongId='33333333-3333-4333-8333-333333333333';
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');

function fixture(mode='valid'){
  const sourceCommit='a'.repeat(40),originalSource='Deno.serve(() => new Response("first approved isolated adapter"));\n';
  const nextSource='Deno.serve(() => new Response("rebound isolated adapter"));\n',entry=Buffer.from(nextSource);
  const reviewedWorkflows={runnerWorkflowId:901,sinkWorkflowId:902,finalizerWorkflowId:903,workflowSha:'b'.repeat(40),
    launcherJobSha:'c'.repeat(40),finalizerJobSha:'d'.repeat(40)};
  const proof={environment:'isolated-qa-rc20261110',project,function:slug,sourceCommit,
    builder:'esbuild@0.25.12 direct ESM; lazy private archives',bundleSha256:hash(entry),entrySha256:hash(entry),
    uncompressedBytes:entry.length,roundtrip:'PASS',qaDataSchema:schema,reviewedWorkflows,reviewedWorkflowsSha256:hash(JSON.stringify(reviewedWorkflows)),
    verifyJwt:false,productionAuthorized:false};
  const packageProofBytes=Buffer.from(JSON.stringify(proof));
  const approval={status:'OWNER_467_RUNNER_REPLACEMENT_APPROVED',project,slug,schema,sourceCommit,packageProofSha256:hash(packageProofBytes),
    entrySha256:hash(entry),reviewedWorkflowsSha256:proof.reviewedWorkflowsSha256,productionAuthorized:false};
  const previous={status:'OWNER_467_RUNNER_ADAPTER_INSTALLED',project,slug,schema,sourceCommit,packageProofSha256:'e'.repeat(64),
    entrySha256:hash(originalSource),reviewedWorkflowsSha256:'f'.repeat(64),id,version:0,adapterReadbackVerified:true,productionAuthorized:false};
  const evidence=Object.freeze({fixture:true});
  const other={slug:'freight-api-qa-rc20261110',name:'freight-api-qa-rc20261110',id:otherId,version:99,status:'ACTIVE',opaque:{v:1}};
  const initial={slug,name:slug,id,version:0,status:'ACTIVE'};
  let updated=false,held=false,sourceChanged=false;
  const after={...initial,version:1,verify_jwt:false,import_map:false};
  const output={evidence,packageProofBytes,entry,token:'synthetic-provider-only-token'};
  const calls=[];
  const fetcher=async(url,request)=>{
    const path=url.slice(endpoint.length);
    assert.ok(url.startsWith(endpoint));
    assert.equal(request.headers.Authorization,'Bearer synthetic-provider-only-token');
    assert.equal(request.redirect,'error');
    assert.equal(request.cache,'no-store');
    calls.push(`${request.method} ${path}`);
    if(request.method==='POST'){
      assert.equal(path,'/deploy?slug='+slug);
      assert.ok(held);
      assert.equal(updated,false);
      assert.equal(Object.hasOwn(request.headers,'Content-Type'),false);
      assert.deepEqual([...request.body.keys()],['metadata','file']);
      assert.deepEqual(JSON.parse(request.body.get('metadata')),{name:slug,entrypoint_path:'index.ts',verify_jwt:false});
      assert.equal(request.body.get('file').name,'index.ts');
      assert.equal(await request.body.get('file').text(),nextSource);
      updated=true;
      if(mode==='timeout')throw Error('test response lost after possible provider write');
      if(mode==='wrong-id')return Response.json({...after,id:wrongId});
      if(mode==='wrong-version')return Response.json({...after,version:2});
      return Response.json(after);
    }
    assert.equal(request.method,'GET');
    if(path===''){
      return Response.json([updated?after:initial,updated&&mode==='other-drift'?{...other,opaque:{v:2}}:other]);
    }
    if(path==='/'+slug){
      if(held&&!updated&&mode==='prior-generation-drift')return Response.json({...initial,version:1});
      return Response.json(updated?after:initial);
    }
    assert.equal(path,'/'+slug+'/body');
    const form=new FormData();
    const body=updated?mode==='new-body-drift'?nextSource+'// changed':nextSource:sourceChanged?originalSource+'// changed':originalSource;
    form.append('file',new Blob([body]),'index.ts');
    return new Response(form);
  };
  const replace=createOwner467RunnerAdapterReplacer({
    verifyReplacementApproval:async submitted=>{assert.equal(submitted,evidence);return {approval,previous};},
    beforeReplace:async()=>{
      if(mode==='native-denied')throw Error('synthetic native preflight refused');
      if(mode==='prior-body-drift')sourceChanged=true;
      held=true;
    },fetcher
  });
  return {replace,output,calls,previous,approval};
}

test('one scoped multipart POST advances the exact legacy generation and independently confirms the new package',async()=>{
  const f=fixture();
  assert.deepEqual(await f.replace(f.output),{status:'OWNER_467_RUNNER_ADAPTER_REPLACED',project,slug,schema,
    sourceCommit:f.approval.sourceCommit,packageProofSha256:f.approval.packageProofSha256,entrySha256:f.approval.entrySha256,
    reviewedWorkflowsSha256:f.approval.reviewedWorkflowsSha256,id,version:1,adapterReadbackVerified:true,productionAuthorized:false,
    previous:{id,version:0,entrySha256:f.previous.entrySha256,packageProofSha256:f.previous.packageProofSha256,
      reviewedWorkflowsSha256:f.previous.reviewedWorkflowsSha256}});
  assert.deepEqual(f.calls,['GET ',`GET /${slug}`,`GET /${slug}/body`,`GET /${slug}`,`POST /deploy?slug=${slug}`,
    `GET /${slug}`,`GET /${slug}/body`,`GET /${slug}`,'GET ']);
  await assert.rejects(f.replace(f.output),/REPLACEMENT_ALREADY_ATTEMPTED/);
  assert.equal(f.calls.filter(call=>call.startsWith('POST')).length,1);
});

test('requires exact new approval and the authenticated original receipt before provider access',async()=>{
  assert.throws(()=>createOwner467RunnerAdapterReplacer({verifyReplacementApproval:()=>{}}),/TRUSTED_REPLACEMENT_FACTORY_REQUIRED/);
  for(const [mutate,error] of [
    [f=>{f.approval.status='OWNER_467_RUNNER_INSTALL_APPROVED';},/APPROVAL_UNVERIFIED/],
    [f=>{f.output.entry=Buffer.from('different source');},/PACKAGE_DIGEST_MISMATCH/],
    [f=>{f.previous.status='OWNER_467_RUNNER_ADAPTER_REPLACED';},/PREVIOUS_RECEIPT_UNVERIFIED/],
    [f=>{f.previous.adapterReadbackVerified=false;},/PREVIOUS_RECEIPT_UNVERIFIED/],
    [f=>{f.previous.reviewedWorkflowsSha256=f.approval.reviewedWorkflowsSha256;},/REPLACEMENT_PIN_UNCHANGED/]
  ]){
    const f=fixture();mutate(f);
    await assert.rejects(f.replace(f.output),error);
    assert.deepEqual(f.calls,[]);
  }
});

test('original ID, generation, bytes and native preflight are each required before the one write',async()=>{
  for(const [mode,error] of [['prior-generation-drift',/PREVIOUS_TARGET_CHANGED/],['prior-body-drift',/PREVIOUS_SOURCE_CHANGED/],
    ['native-denied',/native preflight refused/]]){
    const f=fixture(mode);
    await assert.rejects(f.replace(f.output),error);
    assert.equal(f.calls.filter(call=>call.startsWith('POST')).length,0);
  }
  const changed=fixture();
  changed.previous.id=wrongId;
  await assert.rejects(changed.replace(changed.output),/PREVIOUS_TARGET_CHANGED/);
  assert.deepEqual(changed.calls,['GET ']);
});

test('uncertain or unexpected write acknowledgement never triggers a retry or a second write',async()=>{
  for(const [mode,error] of [['timeout',/REPLACEMENT_OUTCOME_UNKNOWN/],['wrong-id',/REPLACEMENT_IDENTITY_UNPROVEN/],
    ['wrong-version',/REPLACEMENT_IDENTITY_UNPROVEN/]]){
    const f=fixture(mode);
    await assert.rejects(f.replace(f.output),error);
    assert.equal(f.calls.at(-1),`POST /deploy?slug=${slug}`);
    await assert.rejects(f.replace(f.output),/REPLACEMENT_ALREADY_ATTEMPTED/);
    assert.equal(f.calls.filter(call=>call.startsWith('POST')).length,1);
  }
});

test('failed independent source or other-function readback never claims replacement',async()=>{
  for(const [mode,error] of [['new-body-drift',/SOURCE_BYTES_CHANGED/],['other-drift',/CATALOGUE_CHANGED/]]){
    const f=fixture(mode);
    await assert.rejects(f.replace(f.output),error);
    assert.equal(f.calls.filter(call=>call.startsWith('POST')).length,1);
    assert.equal(f.calls.filter(call=>call===`GET /${slug}/body`).length,2);
  }
});

test('simultaneous calls cannot make two replacement writes',async()=>{
  const f=fixture(),results=await Promise.allSettled([f.replace(f.output),f.replace(f.output)]);
  assert.equal(results.filter(result=>result.status==='fulfilled').length,1);
  assert.match(results.find(result=>result.status==='rejected').reason.message,/REPLACEMENT_ALREADY_ATTEMPTED|PREVIOUS_TARGET_CHANGED/);
  assert.equal(f.calls.filter(call=>call.startsWith('POST')).length,1);
});

function rollbackFixture(mode, oldEntry=Buffer.from('exact original v4 source\n')){
  const {output,approval,previous:base}=fixture();
  const previous={...base,entrySha256:hash(oldEntry),version:4};
  const meta=(version,extra)=>({slug,name:slug,id,version,status:'ACTIVE',verify_jwt:false,import_map:false,
    entrypoint_path:`file:///tmp/user_fn_${project}_${id}_${version}/source/index.ts`,
    ezbr_sha256:hash('package:'+version),...extra});
  const other={slug:'freight-api-qa-rc20261110',id:otherId,version:99};
  const writes=[],order=[];
  let version=4,transient=false;
  const fetcher=async(url,request)=>{
    const path=url.slice(endpoint.length);
    assert.ok(url.startsWith(endpoint));
    if(request.method==='POST'){
      assert.equal(path,'/deploy?slug='+slug);
      assert.deepEqual([...request.body.keys()],['metadata','file']);
      assert.deepEqual(JSON.parse(request.body.get('metadata')),{name:slug,entrypoint_path:'index.ts',verify_jwt:false});
      const bytes=Buffer.from(await request.body.get('file').arrayBuffer());
      assert.equal(request.body.get('file').name,'index.ts');
      assert.ok(bytes.equals(version===4?output.entry:oldEntry));
      writes.push(bytes);
      order.push('post-'+version);
      version++;
      if(mode==='unknown-forward'||(mode==='unknown-restore'&&version===6))throw Error('fixture transport timeout');
      return Response.json(meta(version,mode==='wrong-ack'&&version===5?{id:wrongId}:{}));
    }
    if(path===''){
      const target=mode==='projected-catalogue'?{slug,name:slug,id,version,status:'ACTIVE'}:meta(version);
      return Response.json([target,mode==='catalogue-drift'&&version===5?{...other,version:100}:other]);
    }
    if(path==='/'+slug){
      return Response.json(meta(version,mode==='identity-drift'&&version===5?{verify_jwt:true}:{}));
    }
    assert.equal(path,'/'+slug+'/body');
    if(version===5&&mode!=='normal'&&mode!=='wrong-source'&&!transient){
      transient=true;
      return new Response(null,{status:503});
    }
    const form=new FormData();
    const drift=version===5&&['wrong-source','reconcile-source-drift'].includes(mode)||version===6&&mode==='restore-source-drift';
    form.append('file',new Blob([drift?'unknown source':version===5?output.entry:oldEntry]),'index.ts');
    return new Response(form);
  };
  const replace=createOwner467RunnerAdapterReplacer({
    verifyReplacementApproval:async submitted=>{assert.equal(submitted,output.evidence);return {approval,previous};},
    beforeReplace:async()=>{order.push('authorized-rebind');},
    beforeRollback:async()=>{
      order.push('authorized-rollback');
      if(mode==='native-rollback-denied')throw Error('fresh native protection failed');
    },fetcher
  });
  return {replace,output,writes,order,previous};
}

test('one acknowledged v5 and a read failure restore the exact v4 source as v6 with failure status',async()=>{
  const f=rollbackFixture('readback-unavailable');
  await assert.rejects(f.replace(f.output),error=>{
    assert.ok(error instanceof Owner467VerifiedRollbackError);
    assert.equal(error.receipt.status,'OWNER_467_RUNNER_ADAPTER_ROLLBACK_VERIFIED');
    assert.equal(error.receipt.id,id);
    assert.equal(error.receipt.version,6);
    assert.equal(error.receipt.originalVersion,4);
    assert.equal(error.receipt.rebindVersion,5);
    assert.equal(error.receipt.entrySha256,f.previous.entrySha256);
    assert.equal(error.receipt.productionAuthorized,false);
    assert.equal(error.receipt.providerBundleMatchesOriginal,false);
    return true;
  });
  assert.deepEqual(f.order,['authorized-rebind','post-4','authorized-rollback','post-5']);
  assert.equal(hash(f.writes[1]),f.previous.entrySha256);
  await assert.rejects(f.replace(f.output),/REPLACEMENT_ALREADY_ATTEMPTED/);
  assert.equal(f.writes.length,2);
  const projected=rollbackFixture('projected-catalogue');
  await assert.rejects(projected.replace(projected.output),Owner467VerifiedRollbackError);
  assert.equal(projected.writes.length,2);
});

test('a successful v5 needs no restore and an unproven target never receives it',async()=>{
  const ok=rollbackFixture('normal');
  assert.equal((await ok.replace(ok.output)).version,5);
  assert.equal(ok.writes.length,1);
  for(const [mode,error] of [
    ['unknown-forward',/REPLACEMENT_OUTCOME_UNKNOWN/],
    ['wrong-ack',/REPLACEMENT_IDENTITY_UNPROVEN/],
    ['identity-drift',/TARGET_IDENTITY_UNPROVEN/],
    ['wrong-source',/SOURCE_BYTES_CHANGED/],
    ['reconcile-source-drift',/SOURCE_BYTES_CHANGED/],
    ['catalogue-drift',/CATALOGUE_CHANGED/],
    ['native-rollback-denied',/fresh native protection failed/],
  ]){
    const f=rollbackFixture(mode);
    await assert.rejects(f.replace(f.output),error);
    assert.equal(f.writes.length,1,mode);
  }
});

test('an unconfirmed restore remains unknown and cannot be retried within the invocation',async()=>{
  for(const mode of ['unknown-restore','restore-source-drift']){
    const f=rollbackFixture(mode);
    await assert.rejects(f.replace(f.output),/ROLLBACK_OUTCOME_UNKNOWN/);
    await assert.rejects(f.replace(f.output),/REPLACEMENT_ALREADY_ATTEMPTED/);
    assert.equal(f.writes.length,2,mode);
  }
});
