import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {validateInventory,verifyStorage} from '../scripts/release/locked-qa-storage-readback.mjs';

const project='ibclzdkxiozbzmniiygv',shared='freight-documents',isolated='freight-documents-qa-rc20261110';
const md5=v=>createHash('md5').update(v).digest('hex');
const data=new Map([['real docs/a +.txt','abcd'],['qa/one','123'],['qa/two','XYZ']]);
const rows=[...data].map(([name,body],i)=>({id:`00000000-0000-0000-0000-00000000000${i}`,bucket_id:i?isolated:shared,name,version:`v${i}`,updated_at:'2026-12-28 00:00:00+00',size:String(body.length),etag:md5(body)}));
// Deliberately fake token; no real credential in a test, log or artifact.
const fakeKey=['e30',Buffer.from(JSON.stringify({role:'service_role',ref:project,exp:4102444800})).toString('base64url'),'fake_signature'].join('.');
const fakeId='legacy-unit-test-service-role';
const asJson=x=>new Response(JSON.stringify(x),{headers:{'Content-Type':'application/json'}});
const harness=({initial=rows,final=rows,badBody=null,httpFailure=null,key=fakeKey,badScope=false,duplicateKey=false}={})=>{
  const calls=[];let queries=0;
  const fetcher=async(url,options)=>{
    calls.push({url,method:options.method});assert.equal(options.redirect,'error');
    const parsed=new URL(url);
    if(parsed.origin==='https://api.supabase.com'){
      assert.equal(options.headers.Authorization,url.endsWith('/database/query/read-only')?'Bearer unit-catalog-token':'Bearer unit-token');
      assert.ok(url.startsWith(`https://api.supabase.com/v1/projects/${project}/`));
      if(url.endsWith('/database/query/read-only')){assert.equal(options.method,'POST');assert.match(JSON.parse(options.body).query,/FROM storage\.objects/);return httpFailure==='catalog'?new Response('',{status:403}):asJson(queries++===0?initial:final);}
      if(url.endsWith('/api-keys?reveal=false'))return asJson(Array.from({length:duplicateKey?2:1},()=>({id:fakeId,type:'legacy',name:'service_role'})));
      if(url.endsWith(`/api-keys/${fakeId}?reveal=true`))return asJson({id:fakeId,type:'legacy',name:'service_role',api_key:badScope?'e30.'+Buffer.from(JSON.stringify({role:'service_role',ref:'other',exp:4102444800})).toString('base64url')+'.fake':key});
    }
    assert.equal(parsed.origin,`https://${project}.supabase.co`);
    assert.ok(parsed.pathname.startsWith('/storage/v1/object/authenticated/'));
    assert.equal(options.method,'GET');assert.equal(options.headers.apikey,fakeKey);assert.equal(options.headers.Authorization,`Bearer ${fakeKey}`);
    const [bucket,...parts]=url.split('/object/authenticated/')[1].split('/');const name=parts.map(decodeURIComponent).join('/');
    assert.ok(rows.some(r=>r.bucket_id===bucket&&r.name===name));
    if(httpFailure==='object')return new Response('not logged',{status:403});
    return new Response(name===badBody?'000':data.get(name));
  };
  return {calls,run:()=>verifyStorage({token:'unit-token',catalogToken:'unit-catalog-token',fetcher})};
};
test('all physical bytes matched, each unique object GET once; only fixed read-only routes',async()=>{
  const x=harness();const r=await x.run();assert.equal(r.objects,3);assert.equal(r.matchedMd5,3);assert.equal(r.bytes,10);assert.equal(r.writes,0);assert.equal(r.continuousAckVerified,false);assert.equal(r.productionAuthorized,false);
  const objects=x.calls.filter(c=>c.url.includes('/object/authenticated/'));assert.equal(objects.length,3);assert.equal(new Set(objects.map(c=>c.url)).size,3);assert.ok(objects.some(c=>c.url.includes('real%20docs/a%20%2B.txt')));
  assert.equal(x.calls.filter(c=>c.url.endsWith('/database/query/read-only')).length,2);assert.equal(JSON.stringify(r).includes('real docs'),false);
});
test('catalog credential is required and must be distinct; no network',async()=>{for(const catalogToken of [undefined,'','unit-token'])await assert.rejects(verifyStorage({token:'unit-token',catalogToken,fetcher:()=>assert.fail('network')}),/CATALOG_READ_TOKEN_REQUIRED/);});
test('catalog denies before key reveal or object request',async()=>{const x=harness({httpFailure:'catalog'});await assert.rejects(x.run(),/CATALOG_HTTP_403/);assert.equal(x.calls.length,1);});
test('wrong checksum blocks; no second catalog to imply PASS',async()=>{const x=harness({badBody:'qa/one'});await assert.rejects(x.run(),/OBJECT_MD5/);assert.equal(x.calls.filter(c=>c.url.includes('/object/authenticated/')).length,2);});
test('wrong length blocks',async()=>{const x=harness({badBody:'real docs/a +.txt'});await assert.rejects(x.run(),/OBJECT_LENGTH/);});
test('failed first object does not fan out or retry',async()=>{const x=harness({httpFailure:'object'});await assert.rejects(x.run(),/OBJECT_HTTP_403/);assert.equal(x.calls.filter(c=>c.url.includes('/object/authenticated/')).length,1);});
test('catalog drift blocks the snapshot claim',async()=>{const x=harness({final:rows.map((r,i)=>i? r:{...r,version:'changed'})});await assert.rejects(x.run(),/INVENTORY_CHANGED/);});
test('invalid scope or ambiguous credential blocks before object GET',async()=>{
  for(const [opts,code] of [[{badScope:true},/KEY_SCOPE/],[{duplicateKey:true},/KEY_IDENTITY/]]){const x=harness(opts);await assert.rejects(x.run(),code);assert.equal(x.calls.some(c=>c.url.includes('/object/authenticated/')),false);}
});
test('unexpected bucket, traversal, duplicates, unsupported ETag, oversize, missing lane are rejected',()=>{
  for(const [mut,code] of [[{bucket_id:'other'},/INVENTORY_PATH/],[{name:'../x'},/INVENTORY_PATH/],[{id:rows[1].id},/INVENTORY_DUPLICATE/],[{etag:'multipart-2'},/INVENTORY_ETAG/],[{size:999999},/INVENTORY_SIZE/]])assert.throws(()=>validateInventory([{...rows[0],...mut},...rows.slice(1)]),code);
  assert.throws(()=>validateInventory(rows.slice(1)),/INVENTORY_BOUND/);
});
test('workflow is protected owner-only, does not change any deployment jobs, secret not used on PR',()=>{
  const wf=readFileSync(new URL('../.github/workflows/locked-qa-staging.yml',import.meta.url),'utf8');
  const section=wf.split('\n  qa-storage-physical-readback:')[1];assert.ok(section);
  for(const clause of ["github.event_name == 'workflow_dispatch'","github.ref == 'refs/heads/main'","github.ref_protected","github.actor == 'hakaru4i-afk'","github.actor_id == '349383214'","github.triggering_actor == github.actor","github.run_attempt == 1","inputs.confirmation == 'VERIFY STAGING STORAGE BYTES'","inputs.selection_commit == ''","inputs.selection_sha256 == ''","inputs.adopted_pair == ''","inputs.recovery_run == ''","inputs.recovery_attempt == ''","vars.FREIGHT_QA_BROKER_WINDOW == ''"])assert.ok(section.includes(clause),clause);
  assert.match(section,/environment: isolated-qa/);assert.match(section,/persist-credentials: false/);assert.match(section,/SUPABASE_ACCESS_TOKEN: \$\{\{ secrets\.SUPABASE_ACCESS_TOKEN \}\}/);
  assert.match(section,/FQ_TASK25_DB_READ_TOKEN: \$\{\{ secrets.FQ_TASK25_DB_READ_TOKEN \}\}/);
  assert.doesNotMatch(section,/deploy|upload-artifact|permissions:\s*write|id-token:|contents: write/i);assert.match(wf,/node --test .*locked-qa-storage-readback\.test\.mjs/);
});
