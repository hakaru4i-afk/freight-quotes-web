import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {laneIdentity,checkLaneManifest,attestCandidateLane,requireProtectedLaneJob} from '../scripts/release/qa-candidate-lane-target.mjs';
const a={frontendSha:'a'.repeat(40),backendSha:'b'.repeat(40),workflowSha:'c'.repeat(40),runId:'123456789',attempt:1};
const b={...a,frontendSha:'d'.repeat(40),runId:'123456790'};
const digest=s=>createHash('sha256').update(s).digest('hex');
const sources={'api/index.ts':'api source','api/deno.json':'{}','broker/index.ts':'broker source','broker/policy.mjs':'broker policy'};
const manifest=input=>({...laneIdentity(input),releaseAuthorized:false,provisioningRequired:true,files:Object.fromEntries(Object.entries(sources).map(([k,v])=>[k,digest(v)]))});
const env=input=>({GITHUB_ACTIONS:'true',GITHUB_REPOSITORY:'hakaru4i-afk/freight-quotes-web',GITHUB_REF:'refs/heads/main',GITHUB_WORKFLOW_REF:'hakaru4i-afk/freight-quotes-web/.github/workflows/isolated-qa-oidc-browser.yml@refs/heads/main',GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_ACTOR:'hakaru4i-afk',GITHUB_ACTOR_ID:'349383214',GITHUB_TRIGGERING_ACTOR:'hakaru4i-afk',GITHUB_SHA:input.workflowSha,GITHUB_RUN_ID:input.runId,GITHUB_RUN_ATTEMPT:String(input.attempt)});
test('candidate target identity matches the Backend packaging contract and rejects any cross-lane substitution',()=>{
 const first=laneIdentity(a),second=laneIdentity(b);
 assert.notEqual(first.schema,second.schema);assert.notEqual(first.apiFunction,second.apiFunction);assert.notEqual(first.actorPrefix,second.actorPrefix);
 assert.deepEqual(checkLaneManifest(manifest(a),a),first);
 assert.throws(()=>checkLaneManifest(manifest(b),a));
 for(const changed of [{project:'production'},{apiFunction:second.apiFunction},{schema:second.schema},{releaseAuthorized:true},{files:{}}])assert.throws(()=>checkLaneManifest({...manifest(a),...changed},a));
 requireProtectedLaneJob(first,env(a));
 for(const changed of [{GITHUB_REF:'refs/heads/feature'},{GITHUB_RUN_ID:b.runId},{GITHUB_ACTOR:'someone'},{GITHUB_TRIGGERING_ACTOR:'someone'},{GITHUB_SHA:'e'.repeat(40)},{GITHUB_RUN_ATTEMPT:'2'}])assert.throws(()=>requireProtectedLaneJob(first,{...env(a),...changed}));
});
const mock=(input,corrupt='')=>{
 const lane=laneIdentity(input),calls=[];
 const meta=(slug)=>({slug,status:'ACTIVE',verify_jwt:false,id:slug===lane.apiFunction?'00000000-0000-4000-8000-000000000001':'00000000-0000-4000-8000-000000000002',version:7,ezbr_sha256:'f'.repeat(64)});
 const seen=new Map();
 const read=async(url,headers)=>{
  calls.push({url,headers});
  const base='https://api.supabase.com/v1/projects/'+lane.project+'/functions/';
  if(url=== 'https://'+lane.project+'.supabase.co/functions/v1/'+lane.apiFunction+'/health'){
   assert.equal(headers,undefined);
   return Response.json({ok:true,environment:'staging',projectRef:lane.project,qaRun:lane.lane,backendSha:corrupt==='health'?'0'.repeat(40):lane.backendSha,deploymentId:[lane.project,meta(lane.apiFunction).id,7].join('_')});
  }
  assert.ok(url.startsWith(base));assert.equal(headers.Authorization,'Bearer read-only-test');
  const slug=url.slice(base.length).replace(/\/body$/,'');
  assert.ok([lane.apiFunction,lane.brokerFunction].includes(slug));
  if(!url.endsWith('/body')){
   const n=(seen.get(slug)||0)+1;seen.set(slug,n);
   return Response.json({...meta(slug),...(corrupt==='drift'&&n>1?{version:8}:{})});
  }
  const part=slug===lane.apiFunction?'api':'broker',form=new FormData();
  for(const [path,source] of Object.entries(sources).filter(([p])=>p.startsWith(part+'/'))){
   if(corrupt==='missing'&&path==='broker/policy.mjs')continue;
   form.append('file',new File([corrupt==='hash'&&path==='api/index.ts'?'wrong':source],path.slice(part.length+1)));
  }
  return new Response(form);
 };
 return {read,calls};
};
test('two exact candidate targets can be independently attested without crossing endpoints; mocks never grant release',async()=>{
 const x=mock(a),y=mock(b);
 const [first,second]=await Promise.all([attestCandidateLane(manifest(a),a,'read-only-test',{env:env(a),read:x.read}),attestCandidateLane(manifest(b),b,'read-only-test',{env:env(b),read:y.read})]);
 assert.notEqual(first.apiBase,second.apiBase);assert.notEqual(first.brokerEndpoint,second.brokerEndpoint);
 assert.equal(first.releaseAuthorized,false);assert.equal(second.releaseAuthorized,false);
 assert.ok(x.calls.every(c=>!c.url.includes(second.lane)));
 assert.ok(y.calls.every(c=>!c.url.includes(first.lane)));
});
test('failed identity, incomplete source package, corrupted bytes and provider drift block candidate authentication prerequisites',async()=>{
 for(const bad of ['hash','missing','drift','health'])await assert.rejects(attestCandidateLane(manifest(a),a,'read-only-test',{env:env(a),read:mock(a,bad).read}));
 await assert.rejects(attestCandidateLane(manifest(b),a,'read-only-test',{env:env(a),read:mock(a).read}));
});
