import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {validateInventory,verifyStorage} from '../scripts/release/locked-qa-storage-readback.mjs';

const project='ibclzdkxiozbzmniiygv',shared='freight-documents',isolated='freight-documents-qa-rc20261110';
const md5=v=>createHash('md5').update(v).digest('hex');
const data=new Map([['real docs/a +.txt','abcd'],['qa/one','123'],['qa/two','XYZ']]);
const rows=[...data].map(([name,body],i)=>({id:`00000000-0000-0000-0000-00000000000${i}`,bucket_id:i?isolated:shared,name,size:String(body.length),etag:md5(body)}));
const fakeKey='sb_secret_unit_test_only',fakeId='default-unit-test-key';
const expected=validateInventory(rows).digest;
const asJson=x=>new Response(JSON.stringify(x),{headers:{'Content-Type':'application/json'}});
const harness=({initial=rows,final=rows,badBody=null,httpFailure=null,key=fakeKey,badScope=false,duplicateKey=false,expectedDigest=expected,malformedList=null,paginate=true}={})=>{
  const calls=[];const lists=new Map();
  const fetcher=async(url,options)=>{
    calls.push({url,method:options.method,body:options.body});assert.equal(options.redirect,'error');
    const parsed=new URL(url);
    if(parsed.origin==='https://api.supabase.com'){
      assert.equal(options.headers.Authorization,'Bearer unit-token');
      assert.ok(url.startsWith(`https://api.supabase.com/v1/projects/${project}/`));assert.equal(options.method,'GET');
      if(url.endsWith('/api-keys?reveal=false'))return httpFailure==='key_metadata'?new Response('',{status:403}):asJson([...Array.from({length:duplicateKey?2:1},()=>({id:fakeId,type:'secret',name:'default'})),{id:null,type:'legacy',name:'service_role'}]);
      if(url.endsWith(`/api-keys/${fakeId}?reveal=true`))return httpFailure==='key_read'?new Response('',{status:403}):asJson({id:fakeId,type:'secret',name:badScope?'other':'default',api_key:key});
      assert.fail('unexpected Management path');
    }
    assert.equal(parsed.origin,`https://${project}.supabase.co`);
    assert.equal(options.headers.apikey,fakeKey);assert.equal(options.headers.Authorization,undefined);
    if(parsed.pathname.startsWith('/storage/v1/object/list-v2/')){
      assert.equal(options.method,'POST'); const bucket=parsed.pathname.split('/').at(-1);
      const query=JSON.parse(options.body);
      assert.deepEqual({...query,cursor:undefined},{prefix:'',limit:1000,with_delimiter:false,sortBy:{column:'name',order:'asc'},cursor:undefined});
      const callsInBucket=lists.get(bucket)||0;
      if(!query.cursor)lists.set(bucket,callsInBucket+1);
      const source=(query.cursor?callsInBucket>1:callsInBucket>0)?final:initial;
      const entries=source.filter(r=>r.bucket_id===bucket).map(r=>({name:r.name,id:r.id,metadata:{size:Number(r.size),eTag:'"'+r.etag+'"'}}));
      if(httpFailure==='list')return new Response('',{status:403});
      if(malformedList)return asJson(malformedList);
      if(paginate&&bucket===isolated&&entries.length>1&&!query.cursor)return asJson({objects:entries.slice(0,1),folders:[],hasNext:true,nextCursor:'continuation-1'});
      if(query.cursor){assert.equal(query.cursor,'continuation-1');return asJson({objects:entries.slice(1),folders:[],hasNext:false});}
      return asJson({objects:entries,folders:[],hasNext:false});
    }
    assert.ok(parsed.pathname.startsWith('/storage/v1/object/authenticated/'));
    assert.equal(options.method,'GET');
    const [bucket,...parts]=url.split('/object/authenticated/')[1].split('/');const name=parts.map(decodeURIComponent).join('/');
    assert.ok(rows.some(r=>r.bucket_id===bucket&&r.name===name));
    if(httpFailure==='object')return new Response('not logged',{status:403});
    return new Response(name===badBody?'000':data.get(name));
  };
  return {calls,run:()=>verifyStorage({token:'unit-token',expectedCatalogSha256:expectedDigest,fetcher})};
};
const objectCalls=x=>x.calls.filter(c=>c.url.includes('/object/authenticated/'));
test('independent catalog digest canonical bytes agree with native length-prefix definition',()=>{
  const canonical=rows.map(r=>[r.bucket_id,r.name,r.id,r.size,r.etag].map(v=>Buffer.byteLength(v)+':'+v).join('')).join('\n');
  assert.equal(expected,createHash('sha256').update(canonical).digest('hex'));
  assert.equal(validateInventory([...rows].reverse()).digest,expected);
  const unicode={...rows[0],name:'документы/中é.pdf'};
  const sample=[unicode,...rows.slice(1)];
  const utf8=sample.map(r=>[r.bucket_id,r.name,r.id,r.size,r.etag].map(v=>Buffer.byteLength(v,'utf8')+':'+v).join('')).join('\n');
  assert.equal(validateInventory(sample).digest,createHash('sha256').update(utf8).digest('hex'));
});
test('all physical bytes matched and each unique object GET once; list pagination covers both buckets before/after',async()=>{
  const x=harness();const r=await x.run();assert.equal(r.objects,3);assert.equal(r.matchedMd5,3);assert.equal(r.bytes,10);assert.equal(r.writes,0);assert.equal(r.continuousAckVerified,false);assert.equal(r.productionAuthorized,false);assert.equal(r.independentCatalogMatched,true);
  const objects=objectCalls(x);assert.equal(objects.length,3);assert.equal(new Set(objects.map(c=>c.url)).size,3);assert.ok(objects.some(c=>c.url.includes('real%20docs/a%20%2B.txt')));
  assert.equal(x.calls.filter(c=>c.url.includes('/object/list-v2/')).length,6);assert.equal(JSON.stringify(r).includes('real docs'),false);assert.equal(x.calls.some(c=>c.url.includes('/database/query')),false);
});
test('missing or invalid independent native pin fails before any call',async()=>{
  for(const expectedCatalogSha256 of [undefined,'','not-a-sha'])await assert.rejects(verifyStorage({token:'unit-token',expectedCatalogSha256,fetcher:()=>assert.fail('network')}),/INDEPENDENT_CATALOG_DIGEST_REQUIRED/);
});
test('separate key authorization fails closed, no list or key fallback',async()=>{
  for(const [httpFailure,code,count] of [['key_metadata',/KEY_METADATA_HTTP_403/,1],['key_read',/KEY_READ_HTTP_403/,2],['list',/LIST_HTTP_403/,3]]){
    const x=harness({httpFailure});await assert.rejects(x.run(),code);assert.equal(x.calls.length,count);assert.equal(objectCalls(x).length,0);
  }
});
test('mismatch with independently pinned catalog blocks before all object reads',async()=>{
  const x=harness({expectedDigest:'0'.repeat(64)});await assert.rejects(x.run(),/INDEPENDENT_CATALOG_MISMATCH/);assert.equal(objectCalls(x).length,0);
});
test('wrong checksum blocks; no second list to imply PASS',async()=>{const x=harness({badBody:'qa/one'});await assert.rejects(x.run(),/OBJECT_MD5/);assert.equal(objectCalls(x).length,2);});
test('wrong length blocks',async()=>{const x=harness({badBody:'real docs/a +.txt'});await assert.rejects(x.run(),/OBJECT_LENGTH/);});
test('failed first object does not fan out or retry',async()=>{const x=harness({httpFailure:'object'});await assert.rejects(x.run(),/OBJECT_HTTP_403/);assert.equal(objectCalls(x).length,1);});
test('catalog drift blocks the snapshot claim',async()=>{const x=harness({final:rows.map((r,i)=>i?r:{...r,etag:'0'.repeat(32)})});await assert.rejects(x.run(),/INVENTORY_CHANGED/);});
test('unexpected or legacy credential denial blocks before Storage calls',async()=>{
  for(const [opts,code] of [[{badScope:true},/KEY_RESPONSE/],[{duplicateKey:true},/KEY_IDENTITY/],[{key:'legacy.jwt.fake'},/KEY_RESPONSE/]]){const x=harness(opts);await assert.rejects(x.run(),code);assert.equal(x.calls.some(c=>c.url.includes('/storage/v1/')),false);}
});
test('folder, malformed response or missing next page cursor blocks',async()=>{
  for(const [malformedList,code] of [[{objects:[],folders:['x'],hasNext:false},/LIST_SHAPE/],[{objects:[],folders:[],hasNext:true},/LIST_CURSOR/],[{objects:[{name:'x'}],folders:[],hasNext:false},/LIST_OBJECT_METADATA/]]){const x=harness({malformedList});await assert.rejects(x.run(),code);assert.equal(objectCalls(x).length,0);}
});
test('unexpected bucket, traversal, duplicates, unsupported ETag, oversize, missing lane are rejected',()=>{
  for(const [mut,code] of [[{bucket_id:'other'},/INVENTORY_PATH/],[{name:'../x'},/INVENTORY_PATH/],[{id:rows[1].id},/INVENTORY_DUPLICATE/],[{etag:'multipart-2'},/INVENTORY_ETAG/],[{size:999999},/INVENTORY_SIZE/]])assert.throws(()=>validateInventory([{...rows[0],...mut},...rows.slice(1)]),code);
  assert.throws(()=>validateInventory(rows.slice(1)),/INVENTORY_BOUND/);
});
test('workflow is protected owner-only; diagnostic input not interpolated into shell and no DB credential',()=>{
  const wf=readFileSync(new URL('../.github/workflows/locked-qa-staging.yml',import.meta.url),'utf8');
  const section=wf.match(/^  qa-storage-physical-readback:\n([\s\S]*?)(?=^  [a-z0-9-]+:|(?![\s\S]))/m)?.[1];assert.ok(section);
  for(const clause of ["github.event_name == 'workflow_dispatch'","github.ref == 'refs/heads/main'","github.ref_protected","github.actor == 'hakaru4i-afk'","github.actor_id == '349383214'","github.triggering_actor == github.actor","github.run_attempt == 1","inputs.confirmation == 'VERIFY STAGING STORAGE BYTES'","inputs.selection_commit == ''","inputs.selection_sha256 == ''","inputs.adopted_pair == ''","inputs.recovery_run == ''","inputs.recovery_attempt == ''","vars.FREIGHT_QA_BROKER_WINDOW == ''"])assert.ok(section.includes(clause),clause);
  assert.match(section,/environment: isolated-qa/);assert.match(section,/persist-credentials: false/);assert.match(section,/SUPABASE_ACCESS_TOKEN: \$\{\{ secrets\.SUPABASE_ACCESS_TOKEN \}\}/);
  assert.match(section,/FQ_STORAGE_INVENTORY_SHA256: \$\{\{ inputs\.storage_inventory_sha256 \}\}/);assert.doesNotMatch(section,/FQ_TASK25_DB_READ_TOKEN|deploy|upload-artifact|permissions:\s*write|id-token:|contents: write/i);assert.match(wf,/node --test .*locked-qa-storage-readback\.test\.mjs/);
});
