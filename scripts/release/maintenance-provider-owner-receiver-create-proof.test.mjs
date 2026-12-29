import assert from 'node:assert/strict';
import test from 'node:test';
import {rehearseOwnerReceiverCreate} from './maintenance-provider-owner-receiver-create-proof.mjs';

const nonce='a'.repeat(24);
const slug='fq-owner-create-proof-'+nonce;
const marker='owner-receiver-create-'+nonce;
const unrelated={slug:'freight-api-qa-rc20261110',id:'existing',version:98,status:'ACTIVE'};

function provider(mode='collision') {
  let probe,served,posts=0,deletes=0,delayedRead=false;
  const fetcher=async(url,{method,headers,body,redirect})=>{
    assert.equal(redirect,'error');
    const target=new URL(url);
    if(target.hostname==='ibclzdkxiozbzmniiygv.supabase.co'){
      assert.equal(headers,undefined);
      assert.equal(target.pathname,'/functions/v1/'+slug);
      return new Response(served);
    }
    assert.equal(headers.Authorization,'Bearer fixture');
    assert.equal(target.hostname,'api.supabase.com');
    const path='/v1/projects/ibclzdkxiozbzmniiygv/functions';
    if(method==='POST'){
      assert.equal(target.pathname,path);
      assert.equal(target.search,'');
      posts++;
      const request=JSON.parse(body);
      assert.deepEqual(Object.keys(request).sort(),['body','name','slug','verify_jwt']);
      assert.equal(request.name,slug);
      assert.equal(request.slug,slug);
      assert.equal(request.verify_jwt,false);
      assert.ok(request.body.includes(JSON.stringify(posts===1?marker:marker+'-replacement')));
      const duplicateIssue=()=>Response.json({message:'Function with this slug already exists'},{status:409});
      if(posts===2&&['collision','legacy-metadata'].includes(mode))return duplicateIssue();
      if(posts===2&&mode==='legacy-duplicate-message')return Response.json({message:'Duplicated function slug'},{status:400});
      if(posts===2&&mode==='reported-duplicate')return Response.json({message:'Function with this slug already exists'},{status:422});
      if(posts===2&&mode==='duplicate-constraint')return Response.json({message:'duplicate key value violates unique constraint "functions_project_slug_key"'},{status:500});
      if(posts===2&&mode==='unrelated-conflict')return Response.json({message:'A deployment is already in progress'},{status:409});
      if(posts===2&&mode==='unexpected-server-error')return Response.json({message:'Function deployment failed because a backup job already exists'},{status:500});
      if(posts===2&&mode==='drift'){
        probe={...probe,source_sha256:'b'.repeat(64)};
        return duplicateIssue();
      }
      if(posts===2&&mode==='changed-id'){
        probe={...probe,id:'unowned-id'};
        return duplicateIssue();
      }
      probe={slug,name:slug,id:'fixture-id',version:posts,status:'ACTIVE',verify_jwt:false,ezbr_sha256:'a'.repeat(64)};
      if(mode==='legacy-metadata'){
        probe={slug,name:slug,id:'fixture-id',version:0,status:'ACTIVE'};
        delayedRead=true;
      }
      served=posts===1?marker:marker+'-replacement';
      if(mode==='ambiguous')throw Error('response lost');
      return Response.json(probe,{status:201});
    }
    if(method==='DELETE'){
      assert.equal(target.pathname,path+'/'+slug);
      assert.equal(probe.id,'fixture-id');
      deletes++;
      probe=undefined;
      return new Response(null,{status:204});
    }
    assert.equal(method,'GET');
    if(target.pathname===path)return Response.json(probe?[unrelated,probe]:[unrelated]);
    assert.equal(target.pathname,path+'/'+slug);
    if(delayedRead){
      delayedRead=false;
      return new Response(null,{status:404});
    }
    return probe?Response.json(probe):new Response(null,{status:404});
  };
  return {run:()=>rehearseOwnerReceiverCreate({token:'fixture',fetcher,wait:async()=>{},nonce}),
    state:()=>({posts,deletes,probe})};
}

test('proves a collision is refused and removes only the owned temporary QA function',async()=>{
  const mock=provider();
  const result=await mock.run();
  assert.equal(result.status,'OWNER_RECEIVER_CREATE_ONLY_CONFIRMED');
  assert.equal(result.probeSlug,slug);
  assert.equal(result.probeId,'fixture-id');
  assert.equal(result.productionAuthorized,false);
  assert.deepEqual(mock.state(),{posts:2,deletes:1,probe:undefined});
});

test('waits for the created identity and verifies the marker when optional legacy metadata is absent',async()=>{
  const mock=provider('legacy-metadata');
  const result=await mock.run();
  assert.equal(result.status,'OWNER_RECEIVER_CREATE_ONLY_CONFIRMED');
  assert.deepEqual(mock.state(),{posts:2,deletes:1,probe:undefined});
});

test('requires a conflict response or an explicit duplicate, and verifies the intact owned function',async()=>{
  const duplicate=provider('reported-duplicate');
  assert.equal((await duplicate.run()).collisionStatus,422);
  assert.deepEqual(duplicate.state(),{posts:2,deletes:1,probe:undefined});
  const legacy=provider('legacy-duplicate-message');
  assert.equal((await legacy.run()).collisionStatus,400);
  assert.deepEqual(legacy.state(),{posts:2,deletes:1,probe:undefined});
  const constraint=provider('duplicate-constraint');
  assert.equal((await constraint.run()).collisionStatus,500);
  for(const [mode,error] of [['unexpected-server-error',/COLLISION_HTTP_500/],['unrelated-conflict',/COLLISION_HTTP_409/]]){
    const unknown=provider(mode);
    await assert.rejects(unknown.run(),error);
    assert.deepEqual(unknown.state(),{posts:2,deletes:1,probe:undefined});
  }
});

test('an upsert or same-id content drift fails the check and still removes its owned probe',async()=>{
  for(const [mode,error] of [['upsert',/COLLISION_HTTP_201/],['drift',/COLLISION_CHANGED_PROBE/]]){
    const mock=provider(mode);
    await assert.rejects(mock.run(),error);
    assert.deepEqual(mock.state(),{posts:2,deletes:1,probe:undefined});
  }
});

test('an ambiguous first response never gives cleanup authority over an unowned function',async()=>{
  const mock=provider('ambiguous');
  await assert.rejects(mock.run(),/CLEANUP_IDENTITY/);
  const {posts,deletes,probe}=mock.state();
  assert.equal(posts,1);
  assert.equal(deletes,0);
  assert.equal(probe.id,'fixture-id');
});

test('a different provider identity after collision is never deleted',async()=>{
  const mock=provider('changed-id');
  await assert.rejects(mock.run(),/CLEANUP_IDENTITY/);
  const {posts,deletes,probe}=mock.state();
  assert.equal(posts,2);
  assert.equal(deletes,0);
  assert.equal(probe.id,'unowned-id');
});
