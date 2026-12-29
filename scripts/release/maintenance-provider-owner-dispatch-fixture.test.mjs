import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import test from 'node:test';
import {compileOwnerDispatchFixture} from './maintenance-provider-owner-dispatch-fixture.mjs';

const directory=process.env.OWNER_RECEIVER_FIXTURE_PACKAGE_DIR;
const slug='freight-owner-dispatch-receiver-fixture-qa';
const project='ibclzdkxiozbzmniiygv';
const existing={slug:'freight-api-qa-rc20261110',id:'existing',version:98,status:'ACTIVE'};

test('invalid packages never reach the provider',async()=>{
  const unexpected=async()=>assert.fail('provider request before package verification');
  await assert.rejects(compileOwnerDispatchFixture({proof:null,entry:Buffer.alloc(0),token:'fixture',fetcher:unexpected}),/PACKAGE_MISMATCH/);
  await assert.rejects(compileOwnerDispatchFixture({proof:null,entry:Buffer.alloc(0),token:'',fetcher:unexpected}),/TOKEN_MISSING/);
});

test('the exact private fixture package uses only the QA bundle-only endpoint and preserves the catalogue',
  {skip:!directory},async()=>{
    const proof=JSON.parse(await readFile(join(directory,'package-proof.json'),'utf8'));
    const entry=await readFile(join(directory,'index.ts'));
    for (const drift of [false,true]) {
      const calls=[];
      const compile=compileOwnerDispatchFixture({proof,entry,token:'fixture',fetcher:async(url,request)=>{
        calls.push(request.method);
        assert.equal(request.redirect,'error');
        const requested=new URL(url);
        assert.equal(requested.host,'api.supabase.com');
        assert.ok(requested.pathname.startsWith('/v1/projects/'+project+'/functions'));
        if(request.method==='GET'){
          assert.equal(request.body,undefined);
          return Response.json([drift&&calls.length===3?{...existing,version:99}:existing]);
        }
        assert.equal(request.method,'POST');
        assert.equal(requested.pathname,'/v1/projects/'+project+'/functions/deploy');
        assert.deepEqual([...requested.searchParams],[['slug',slug],['bundleOnly','1']]);
        assert.deepEqual(JSON.parse(request.body.get('metadata')),{name:slug,entrypoint_path:'index.ts',verify_jwt:false});
        assert.deepEqual(Buffer.from(await request.body.get('file').arrayBuffer()),entry);
        return Response.json({slug,name:slug,id:'fixture-bundle',version:1,verify_jwt:false,import_map:false,ezbr_sha256:'b'.repeat(64)});
      }});
      if(drift) await assert.rejects(compile,/CATALOGUE_CHANGED/);
      else {
        const result=await compile;
        assert.equal(result.status,'OWNER_RECEIVER_FIXTURE_COMPILE_ONLY');
        assert.equal(result.productionAuthorized,false);
        assert.equal(result.existingFunctions,1);
      }
      assert.deepEqual(calls,['GET','POST','GET']);
    }
    let reads=0;
    await assert.rejects(compileOwnerDispatchFixture({proof,entry,token:'fixture',fetcher:async(_url,request)=>{
      reads++;
      assert.equal(request.method,'GET');
      return Response.json([{slug,id:'unexpected-existing-function'}]);
    }}),/SLUG_ALREADY_EXISTS/);
    assert.equal(reads,1);
  });
