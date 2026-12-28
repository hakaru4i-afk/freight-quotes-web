import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {
 PROJECT,EXPECTED,REPO,WORKFLOW,ISSUER,BUCKETS,hash,pathHash,normalizeInventory,validateConfig,
 batchPlan,bit,validateBitmap,verifyClaims,audience,makeEdgeHandler,readBatch,aggregate
} from '../scripts/release/locked-qa-storage-oidc-core.mjs';
import {seal,cleanProvider,verifyBatchProof,canStartBatch} from '../scripts/release/locked-qa-storage-oidc.mjs';
import {parseAccepted,resume,catalogRows,mergeProof,partialProof,openEnvelope} from '../scripts/release/locked-qa-storage-oidc-local.mjs';
const NOW=1000, SHA='a'.repeat(40), SLUG='fq-storage-proof-'+'a'.repeat(32), RUN='1234', DEP=PROJECT+'_11111111-1111-1111-1111-111111111111_1';
const raw=Array.from({length:2298},(_,i)=>[hash('path'+i),46+(i<2258?1:0),hash('x','md5')]);
const rows=catalogRows(raw.map(r=>JSON.stringify(r)).join('\n'));
const accepted=Object.fromEntries(rows.slice(0,280).map(r=>[r[0],hash('accepted:'+r[0])]));
const prior=resume(rows,accepted);
const config={slug:SLUG,runId:RUN,sha:SHA,issuedAt:NOW,deadline:NOW+540,...prior};
const plan=validateConfig(config);
const claims=()=>({iss:ISSUER,aud:audience(config,0),repository:REPO,repository_id:'1437417858',repository_owner_id:'349383214',
 repository_visibility:'public',ref:'refs/heads/main',ref_type:'branch',environment:'isolated-qa',
 sub:'repo:hakaru4i-afk@349383214/freight-quotes-web@1437417858:environment:isolated-qa',workflow_ref:WORKFLOW,workflow_sha:SHA,sha:SHA,
 event_name:'workflow_dispatch',actor:'hakaru4i-afk',actor_id:'349383214',run_id:RUN,run_attempt:'1',runner_environment:'github-hosted',
 iat:NOW-10,nbf:NOW-10,exp:NOW+300,jti:'synthetic-test-token'});
function jwt(c){return 'eyJhbGciOiJSUzI1NiJ9.'+Buffer.from(JSON.stringify(c)).toString('base64url')+'.dummy'}
function req(c=claims(),batch=0,dep=DEP){return new Request('https://example.invalid/?batch='+batch+'&deployment='+dep,
 {method:'POST',headers:{Authorization:'Bearer '+jwt(c)}})}
function fixture({c=claims(),signature=true,now=NOW,verified=null,environment=null}={}){
  const hits={signature:0,env:0,batch:0};
  const handler=makeEdgeHandler({config,now:()=>now,verifyJwt:async(token,options)=>{
    hits.signature++;assert.equal(options.issuer,ISSUER);assert.deepEqual(options.algorithms,['RS256']);assert.equal(options.audience,audience(config,0));
    assert.equal(options.maxTokenAge,'90s');if(!signature)throw Error('invalid signature');return {payload:verified||c};
  },readEnv:name=>{hits.env++;return environment?environment(name):({DENO_DEPLOYMENT_ID:DEP,SUPABASE_URL:'https://'+PROJECT+'.supabase.co',SUPABASE_SECRET_KEYS:'{"default":"sb_secret_synthetic"}'})[name]},
    verifyBatch:async({config,batch,headers})=>{hits.batch++;assert.equal(headers.apikey,'sb_secret_synthetic');return {status:'synthetic-only'}}});
  return {handler,hits};
}

test('accepted bitmap exact count, no overlaps, deterministic ASCII path ordering',()=>{
 assert.equal(rows.length,EXPECTED.objects);assert.equal(plan.accepted.length,280);assert.equal(plan.missing.length,2018);
 assert.equal(plan.batches.flat().length,2018);assert.equal(new Set(plan.batches.flat()).size,2018);
 assert.deepEqual(plan.accepted,Array.from({length:280},(_,i)=>i));
 const bytes=validateBitmap(config.bitmap);assert.equal(bit(bytes,279),true);assert.equal(bit(bytes,280),false);
 assert.throws(()=>resume(rows,{...accepted,[hash('unknown')]:hash('content')}),/LOCAL_ACCEPTED_UNKNOWN/);
 assert.throws(()=>parseAccepted('{"'+rows[0][0]+'":"'+hash('1')+'","'+rows[0][0]+'":"'+hash('2')+'"}'),/LOCAL_ACCEPTED_ENCODING/);
 const malformed=Buffer.from(config.bitmap,'base64url');malformed[malformed.length-1]|=128;
 assert.throws(()=>validateBitmap(malformed.toString('base64url')),/BITMAP_PADDING/);
});
test('portable catalog reuses strict framing/path identity/metadata; rejects duplicate and unsafe paths',()=>{
 const sample=[{bucket_id:BUCKETS[0],name:'x/a',id:'11111111-1111-1111-1111-111111111111',size:'3',etag:hash('abc','md5')},
 {bucket_id:BUCKETS[1],name:'x/b',id:'22222222-2222-2222-2222-222222222222',size:3,etag:hash('abc','md5')}];
 const v=normalizeInventory(sample);
 assert.equal(v.rows.length,2);assert.equal(v.total,6);assert.equal(pathHash(BUCKETS[0],'x/a'),hash(BUCKETS[0].length+':'+BUCKETS[0]+'3:x/a'));
 assert.throws(()=>normalizeInventory([...sample,sample[0]]),/INVENTORY_DUPLICATE/);
 assert.throws(()=>normalizeInventory([{...sample[0],name:'x/../a'},sample[1]]),/INVENTORY_PATH/);
});
test('missing token, wrong method, wrong issuer/repo/ref/expiry/aud/run never reaches runtime key',async()=>{
 const f=fixture();assert.equal((await f.handler(new Request('https://example.invalid'))).status,405);
 assert.equal((await f.handler(new Request('https://example.invalid/?batch=0&deployment='+DEP,{method:'POST'}))).status,401);
 for(const bad of [{iss:'https://evil.invalid'},{repository:'evil/repo'},{repository_id:'9'},{ref:'refs/heads/other'},{environment:'other'},
  {exp:NOW},{aud:'other'},{run_id:'9'},{run_attempt:'2'},{actor_id:'9'},{workflow_ref:'other'},{workflow_sha:'b'.repeat(40)},{sha:'b'.repeat(40)},
  {sub:'wrong'},{runner_environment:'self-hosted'},{event_name:'schedule'}]){
   assert.equal((await f.handler(req({...claims(),...bad}))).status,403,JSON.stringify(bad));
 }
 assert.deepEqual(f.hits,{signature:0,env:0,batch:0});
});
test('valid claims with invalid signature and fake verified claims fail closed',async()=>{
 for(const f of [fixture({signature:false}),fixture({verified:{...claims(),aud:'wrong'}})]){
   assert.equal((await f.handler(req())).status,403);assert.equal(f.hits.signature,1);assert.equal(f.hits.env,0);
 }
});
test('accepted exact claims may read once per isolate, no runtime key on expired window',async()=>{
 const f=fixture();assert.equal((await f.handler(req())).status,200);assert.equal(f.hits.batch,1);
 assert.equal((await f.handler(req())).status,409);assert.equal(f.hits.batch,1);
 const late=fixture({now:config.deadline});assert.equal((await late.handler(req())).status,410);assert.equal(late.hits.env,0);
 assert.throws(()=>validateConfig({...config,deadline:config.deadline+1}),/CONFIG_BOUND/);
 assert.equal(canStartBatch(config,NOW),true);assert.throws(()=>canStartBatch(config,config.deadline-99),/PROBE_TIME_BOUND/);
});
function bodyRequest(body,{length,identity=claims()}={}){
 const headers={Authorization:'Bearer '+jwt(identity)};
 if(length!==undefined)headers['Content-Length']=String(length);
 return new Request('https://example.invalid/?batch=0&deployment='+DEP,{method:'POST',headers,body,duplex:'half'});
}
const emptyStream=()=>new ReadableStream({start(c){c.close()}});
test('POST null body and gateway non-null zero-byte streams both admit exact identity',async()=>{
 for(const request of [
   req(),bodyRequest(emptyStream()),bodyRequest(emptyStream(),{length:0}),
   bodyRequest(new ReadableStream({start(c){c.enqueue(new Uint8Array(0));c.close()}}),{length:0})
 ]){
   const f=fixture();
   assert.equal((await f.handler(request)).status,200);
   assert.equal(f.hits.signature,1);assert.equal(f.hits.batch,1);
 }
});
test('explicit nonzero/invalid length is denied before signature, env or data',async()=>{
 for(const length of [1,'1, 0','bogus']){
   const f=fixture(),request=bodyRequest(emptyStream(),{length});
   const response=await f.handler(request);
   assert.equal(response.status,405);assert.equal((await response.json()).error,'METHOD_OR_BODY_DENIED');
   assert.deepEqual(f.hits,{signature:0,env:0,batch:0});
 }
});
test('actual body bytes are rejected even with declared zero, after identity and before keys',async()=>{
 for(const length of [undefined,0]){
   const f=fixture(),request=bodyRequest(new ReadableStream({start(c){c.enqueue(Uint8Array.of(7));c.close()}}),{length});
   const response=await f.handler(request);
   assert.equal(response.status,405);assert.equal((await response.json()).error,'METHOD_OR_BODY_DENIED');
   assert.deepEqual(f.hits,{signature:1,env:0,batch:0});
 }
});
test('unauthenticated non-null stream is never read by the handler',async()=>{
 const f=fixture(),request=bodyRequest(emptyStream(),{identity:{...claims(),run_id:'not-authorized'}});
 let reads=0;const original=request.body.getReader.bind(request.body);
 request.body.getReader=()=>{reads++;return original()};
 assert.equal((await f.handler(request)).status,403);
 assert.equal(reads,0);assert.deepEqual(f.hits,{signature:0,env:0,batch:0});
});
test('excessive zero-byte frames denied rather than spinning until timeout',async()=>{
 const f=fixture(),request=bodyRequest(new ReadableStream({start(c){for(let i=0;i<20;i++)c.enqueue(new Uint8Array(0));c.close()}}));
 const response=await f.handler(request);
 assert.equal(response.status,405);assert.deepEqual(f.hits,{signature:1,env:0,batch:0});
});
test('stalled authenticated body times out and cancels without awaiting an untrusted cancel hook',{timeout:3500},async()=>{
 let cancelled=false;
 const stream=new ReadableStream({pull(){return new Promise(()=>{})},cancel(){cancelled=true;return new Promise(()=>{})}});
 const f=fixture(),request=bodyRequest(stream,{length:0});
 const response=await f.handler(request);
 assert.equal(response.status,408);assert.equal((await response.json()).error,'PROBE_BODY_TIMEOUT');
 assert.equal(cancelled,true);assert.deepEqual(f.hits,{signature:1,env:0,batch:0});
});

test('wrong deployment or missing current runtime secret never invokes byte GET',async()=>{
 const f=fixture();assert.equal((await f.handler(req(claims(),0,'other'))).status,409);assert.equal(f.hits.batch,0);
 const bad=fixture({environment:name=>name==='DENO_DEPLOYMENT_ID'?DEP:name==='SUPABASE_URL'?'https://'+PROJECT+'.supabase.co':null});
 assert.equal((await bad.handler(req())).status,409);assert.equal(bad.hits.batch,0);
});
function byteFixture(failure){
 const catalog=Array.from({length:2298},(_,i)=>({bucket_id:BUCKETS[i%2],name:'file-'+i,id:String(i),size:3,etag:hash('abc','md5'),path:hash('p'+i)}));
 const gets=[],lists=[];
 const fetcher=async(url,options)=>{
   assert.equal(new URL(url).origin,'https://'+PROJECT+'.supabase.co');
   if(url.includes('/list-v2/')){
     assert.equal(options.method,'POST');lists.push(url);
     return Response.json({objects:[],folders:[],hasNext:false});
   }
   assert.equal(options.method,'GET');const i=Number(url.match(/file-(\d+)$/)[1]);gets.push(i);
   if(failure==='missing')return new Response(null,{status:404});
   if(failure==='md5')return new Response('bad');
   if(failure==='size')return new Response('a');
   return new Response('abc');
 };
 return {gets,lists,fetcher,catalog:()=>({rows:catalog,total:EXPECTED.bytes,digest:EXPECTED.portable})};
}
test('byte proof reads only selected missing indices exactly once, verifies before/after',async()=>{
 const f=byteFixture(),result=await readBatch({config,batch:0,headers:{},fetcher:f.fetcher,catalog:f.catalog});
 assert.equal(result.entries.length,96);assert.equal(new Set(f.gets).size,96);assert.deepEqual(f.gets.slice().sort((a,b)=>a-b),plan.batches[0]);assert.equal(f.lists.length,4);
 assert.equal(result.matchedMd5,96);assert.ok(!JSON.stringify(result).includes('file-'));
});
test('missing, corrupt MD5 or wrong size abort at first baseline without additional byte reads',async()=>{
 for(const failure of ['missing','md5','size']){
   const f=byteFixture(failure);
   await assert.rejects(readBatch({config,batch:0,headers:{},fetcher:f.fetcher,catalog:f.catalog}),/OBJECT_(HTTP_404|MD5|LENGTH)/);
   assert.equal(f.gets.length,1);
 }
});
function providerFixture({unknown=false,otherDrift=false,replaced=false,deleteUnknown=false,activeUnknown=false}={}){
 const row={slug:SLUG,id:'11111111-1111-1111-1111-111111111111',version:1,ezbr_sha256:hash('bundle'),status:'ACTIVE',verify_jwt:false,import_map:false,name:SLUG,entrypoint_path:'index.ts',import_map_path:null};
 const other={...row,slug:'old',name:'old',id:'22222222-2222-2222-2222-222222222222',verify_jwt:true};
 const tuple=r=>[r.slug,r.id,r.version,r.ezbr_sha256,r.status,r.verify_jwt,r.import_map,r.name,r.entrypoint_path,r.import_map_path];
 const state={config,attempted:true,original:[tuple(other)],hashes:{index:'abc'},owned:unknown?undefined:tuple(row)};
 let current=unknown&&!activeUnknown?null:replaced?{...row,version:2}:row,deleted=0;
 const api={list:async()=>[otherDrift?{...other,version:2}:other,...(current?[current]:[])],meta:async()=>current,body:async()=>state.hashes,
 remove:async()=>{deleted++;current=null;if(deleteUnknown)throw Error('ACK lost')}};
 return {state,api,deleted:()=>deleted};
}
test('cleanup exact owned function only, verifies native absence even if delete ACK lost',async()=>{
 const f=providerFixture({deleteUnknown:true});const r=await cleanProvider(f.api,f.state);assert.equal(r.cleanupVerified,true);assert.equal(r.deleteAckUncertain,true);assert.equal(f.deleted(),1);
});
test('unknown creation or changed ownership cannot be destroyed; unknown absent readback is permitted',async()=>{
 for(const f of [providerFixture({unknown:true,activeUnknown:true}),providerFixture({replaced:true})]){
   await assert.rejects(cleanProvider(f.api,f.state),/PROVIDER_(CREATE_OUTCOME_UNKNOWN|CLEANUP_IDENTITY)/);assert.equal(f.deleted(),0);
 }
 const absent=providerFixture({unknown:true});assert.equal((await cleanProvider(absent.api,absent.state)).status,'UNCONFIRMED_CREATE_ABSENT');
});
test('unrelated provider drift never leaves positively owned temp solely for that reason and cannot PASS',async()=>{
 const f=providerFixture({otherDrift:true});const result=await cleanProvider(f.api,f.state);
 assert.equal(result.cleanupVerified,true);assert.equal(result.originalFunctionsUnchanged,false);assert.equal(f.deleted(),1);
});
test('encrypted proof roundtrip, union exact no duplicates and plaintext never in envelope',()=>{
 const {publicKey,privateKey}=generateKeyPairSync('rsa',{modulusLength:3072,publicKeyEncoding:{type:'spki',format:'der'},privateKeyEncoding:{type:'pkcs8',format:'pem'}});
 const entries=plan.missing.map(i=>[i,rows[i][0],hash('new:'+rows[i][0]),rows[i][1]]);
 const payload={format:1,project:PROJECT,runId:RUN,sha:SHA,completed:true,catalogSha256:EXPECTED.portable,fullCatalogExpectedSha256:EXPECTED.full,
  acceptedSha256:prior.acceptedSha,acceptedCount:280,bitmap:prior.bitmap,entries};
 const envelope=seal(payload,publicKey.toString('base64url'));assert.ok(!JSON.stringify(envelope).includes(entries[0][1]));
 const opened=openEnvelope(envelope,privateKey);assert.deepEqual(opened,payload);
const evidence=p=>({runId:RUN,sha:SHA,summary:{project:PROJECT,runId:RUN,sha:SHA,acceptedCount:280,acceptedSha256:prior.acceptedSha,catalogSha256:EXPECTED.portable,
  newVerified:p.entries.length,newBytes:p.entries.reduce((n,e)=>n+e[3],0),newAggregateSha256:aggregate(p.entries.map(e=>[e[1],e[2]])),
  status:p.completed?'NEW_SUBSET_VERIFIED_PENDING_CLEANUP_AND_NATIVE_CATALOG':'PARTIAL_ONLY'}});
 const result=mergeProof(rows,accepted,opened,evidence(opened));assert.equal(result.objects,2298);assert.equal(result.bytes,107966);
 assert.equal(result.physicalSha256,aggregate([...Object.entries(accepted),...entries.map(e=>[e[1],e[2]])]));
 const wrong={...payload,entries:[...entries]};wrong.entries[0]=[...wrong.entries[0]];wrong.entries[0][1]=rows[0][0];assert.throws(()=>mergeProof(rows,accepted,wrong,evidence(wrong)),/LOCAL_PROOF_OVERLAP_OR_MISMATCH/);
 assert.throws(()=>openEnvelope({...envelope,tag:Buffer.alloc(16).toString('base64url')},privateKey));
 assert.throws(()=>mergeProof(rows,accepted,opened,{...evidence(opened),runId:'999'}),/LOCAL_PROOF_IDENTITY/);
 assert.throws(()=>mergeProof(rows,accepted,opened,{...evidence(opened),sha:'f'.repeat(40)}),/LOCAL_PROOF_IDENTITY/);
 assert.throws(()=>mergeProof(rows,accepted,opened,{...evidence(opened),summary:{...evidence(opened).summary,newVerified:1}}),/LOCAL_NATIVE_SUMMARY_MISMATCH/);
 const partial={...opened,completed:false,entries:opened.entries.slice(0,96)};
 const verified=partialProof(rows,accepted,partial,evidence(partial));assert.equal(verified.summary.objects,376);assert.equal(Object.keys(verified.candidate).length,376);
 assert.match(verified.summary.scope,/PARTIAL/);
 assert.throws(()=>mergeProof(rows,accepted,partial,evidence(partial)),/LOCAL_PROOF_IDENTITY/);
 const half={...partial,entries:partial.entries.slice(0,95)};assert.throws(()=>partialProof(rows,accepted,half,evidence(half)),/LOCAL_PROOF_COUNT/);
 const gap={...partial,entries:opened.entries.slice(96,192)};assert.throws(()=>partialProof(rows,accepted,gap,evidence(gap)),/LOCAL_PROOF_OVERLAP_OR_MISMATCH/);
});
test('workflow old E2E excludes new explicit mode; artifact allowlist only encrypted evidence',()=>{
 const y=readFileSync('.github/workflows/carrier124-v6-full-oidc-acceptance.yml','utf8');
 assert.match(y,/real-carrier124-full:[\s\S]+?inputs.mode != 'storage-byte-readback'/);
 const probe=y.split('\n  storage-byte-readback:\n')[1];
 assert.match(probe,/github.ref_protected/);assert.match(probe,/github.run_attempt == 1/);
 assert.match(probe,/owner-portal-production-release/);assert.match(probe,/if: always\(\)[\s\S]+?cleanup/);
 assert.doesNotMatch(probe,/tests\/.*e2e|secrets\.BACKEND_RELEASE|api-keys|actions\/deploy-pages/);
 assert.match(probe,/encrypted-leaves.json/);assert.doesNotMatch(probe,/\/state.json/);
});
