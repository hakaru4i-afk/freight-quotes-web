import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {rehearse} from './maintenance-provider-staging.mjs';

function provider(mode='success') {
  const calls=[], live=new Map(), codes=new Map();
  let puts=0;
  const keep={slug:'existing-qa',id:'existing',version:7,ezbr_sha256:'e'.repeat(64),status:'ACTIVE'};
  live.set(keep.slug,keep);
  const json=(data,status=200)=>Response.json(data,{status});
  return {calls,live,async fetcher(url,options) {
    const u=new URL(url), {method,body}=options;
    calls.push([method,u.href]);
    assert.match(u.hostname,/^(api\.supabase\.com|ibclzdkxiozbzmniiygv\.supabase\.co)$/);
    if(u.hostname==='api.supabase.com')assert.match(u.pathname,/^\/v1\/projects\/ibclzdkxiozbzmniiygv\/functions(?:\/|$)/);
    const slug=u.pathname.split('/').at(-1);
    if(u.hostname!=='api.supabase.com')return new Response(codes.get(live.get(slug)?.ezbr_sha256),{status:live.has(slug)?200:404});
    if(method==='POST'){
      const name=u.searchParams.get('slug');
      const code=await body.get('file').text();
      const ezbr_sha256=createHash('sha256').update(code).digest('hex');
      codes.set(ezbr_sha256,JSON.parse(code.match(/Response\(("[^"]+")/)[1]));
      const value={id:name,slug:name,name,version:(live.get(name)?.version??0)+1,
        status:'ACTIVE',verify_jwt:false,import_map:false,entrypoint_path:'index.ts',ezbr_sha256};
      if(!u.searchParams.has('bundleOnly'))live.set(name,value);
      return json(value);
    }
    if(method==='GET')return slug==='functions'?json([...live.values()]):json(live.get(slug)??{},live.has(slug)?200:404);
    if(method==='PUT'){
      puts++;
      if(mode==='reject' && puts===1)return json({},403);
      for(const row of JSON.parse(body))live.set(row.slug,row);
      if(mode==='lost-response' && puts===1)throw Error('response lost after apply');
      return json({functions:[...live.values()]});
    }
    if(method==='DELETE'){
      assert.notEqual(slug,keep.slug);
      if(mode==='cleanup-failure')return json({},403);
      live.delete(slug);return new Response(null,{status:204});
    }
    throw Error('unexpected request');
  }};
}
const run=p=>rehearse({token:'fake',fetcher:p.fetcher,wait:async()=>{},suffix:'1234567890abcdef'});
test('creates two probes, applies and rolls back in two bulk writes, and cleans both',async()=>{
  const p=provider(), out=await run(p);
  assert.equal(out.status,'QA_PROVIDER_BULK_INSTALL_ROLLBACK_PASS');
  assert.equal(out.productionAuthorized,false);
  assert.equal(p.calls.filter(x=>x[0]==='PUT').length,2);
  assert.deepEqual([...p.live.keys()],['existing-qa']);
});
test('reconciles an accepted write whose response was lost without repeating the PUT',async()=>{
  const p=provider('lost-response');
  assert.equal((await run(p)).verifiedCleanup,true);
  assert.equal(p.calls.filter(x=>x[0]==='PUT').length,2);
});
test('rejects a provider denial without retrying and still cleans both probes',async()=>{
  const p=provider('reject');
  await assert.rejects(run(p), /QA_PROVIDER_BULK_APPLY_HTTP_403/);
  assert.equal(p.calls.filter(x=>x[0]==='PUT').length,1);
  assert.deepEqual([...p.live.keys()],['existing-qa']);
});
test('cannot return success if a temporary function was not cleaned',async()=>{
  await assert.rejects(run(provider('cleanup-failure')), /QA_PROVIDER_CLEANUP_FAILED/);
});

test('staging-scale sends exactly 17 dedicated functions in each atomic operation',async()=>{
  const p=provider(), out=await rehearse({token:'fake',fetcher:p.fetcher,wait:async()=>{},suffix:'1234567890abcdef',count:17});
  assert.equal(out.probes,17);
  assert.equal(out.existingFunctionsUnchanged,1);
  assert.equal(out.verifiedCleanup,true);
  assert.equal(p.calls.filter(x=>x[0]==='PUT').length,2);
  assert.equal(p.calls.filter(x=>x[0]==='POST').length,51);
  assert.equal(p.calls.filter(x=>x[0]==='DELETE').length,17);
  assert.deepEqual([...p.live.keys()],['existing-qa']);
});
test('refuses arbitrary counts before provider contact',async()=>{
  const p=provider();
  await assert.rejects(rehearse({token:'fake',fetcher:p.fetcher,count:99}),/QA_PROVIDER_PROBE_COUNT_INVALID/);
  assert.deepEqual(p.calls,[]);
});
