import assert from 'node:assert/strict';
import test from 'node:test';
import {createOwner467RunnerStageAdapters} from './owner-467-runner-stage-https.mjs';

const base='https://ibclzdkxiozbzmniiygv.supabase.co/functions/v1/freight-owner-467-runner-dispatch-qa';
const oidc=audience=>'eyJhbGciOiJSUzI1NiJ9.'+Buffer.from(JSON.stringify({aud:audience})).toString('base64url')+'.synthetic';
const reserveToken=oidc('freight-owner-467-runner-reserve');
const ackToken=oidc('freight-owner-467-runner-ack');
const eligibleToken=oidc('freight-owner-467-bot-sink');
const finalizerToken=oidc('freight-owner-467-runner-finalize');
const nonce='0b255cac-8a46-48f4-83fa-22654d4aa692';
const dispatchKey='17ae1c47-371f-409a-8fea-3b97b21f3a8b';
const opaqueZip=Uint8Array.of(80,75,3,4,1,2,3);
const rawAck=Uint8Array.of(0,251,255,0,1,0).subarray(1,5);
const reserve={oidcToken:reserveToken,sourceRunId:501000,artifactId:701001,archiveBytes:opaqueZip};
const ack={oidcToken:ackToken,nonce,requestDigest:'c'.repeat(64),dispatchKey,epoch:'2',githubStatus:200,
  postedAtMs:1798532701000,acknowledgedAtMs:1798532701020,githubResponseBytes:rawAck};
const eligible={oidcToken:eligibleToken,nonce,launcherRunId:501001,sinkRunId:501002};
const finalize={oidcToken:finalizerToken,sourceRunId:501002,launcherRunId:501001,artifactId:701002,archiveBytes:opaqueZip};

function fixture(respond=()=>Response.json({verified:true})){
  const requests=[];
  const adapters=createOwner467RunnerStageAdapters(async(url,options)=>{
    requests.push({url,options});
    return respond(url,options);
  });
  return {adapters,requests};
}

test('only the four fixed POST routes receive their respective signed-purpose bearer, with no redirects',async()=>{
  const {adapters,requests}=fixture();
  assert.deepEqual(await adapters.reserve(reserve),{verified:true});
  assert.deepEqual(await adapters.acknowledge(ack),{verified:true});
  assert.deepEqual(await adapters.readEligibility(eligible),{verified:true});
  assert.deepEqual(await adapters.finalize(finalize),{verified:true});
  assert.equal(requests.length,4);
  for(const [index,endpoint,token,media] of [[0,'/reserve',reserveToken,'application/zip'],
    [1,'/ack',ackToken,'application/json'],[2,'/eligible',eligibleToken,'application/json'],[3,'/finalize',finalizerToken,'application/zip']]){
    const {url,options}=requests[index];
    assert.equal(url,base+endpoint);
    assert.equal(options.method,'POST');
    assert.equal(options.redirect,'error');
    assert.equal(options.cache,'no-store');
    assert.ok(options.signal instanceof AbortSignal);
    assert.equal(options.headers.Authorization,'Bearer '+token);
    assert.equal(options.headers['Content-Type'],media);
    assert.equal(options.headers.Accept,'application/json');
  }
  const reserveRequest=requests[0].options;
  assert.deepEqual(reserveRequest.body,opaqueZip);
  assert.notEqual(reserveRequest.body,opaqueZip);
  assert.equal(reserveRequest.headers['X-FQ-Source-Run-Id'],'501000');
  assert.equal(reserveRequest.headers['X-FQ-Artifact-Id'],'701001');
  const finalizeRequest=requests[3].options;
  assert.deepEqual(finalizeRequest.body,opaqueZip);
  assert.notEqual(finalizeRequest.body,opaqueZip);
  assert.equal(finalizeRequest.headers['X-FQ-Source-Run-Id'],'501002');
  assert.equal(finalizeRequest.headers['X-FQ-Launcher-Run-Id'],'501001');
  assert.equal(finalizeRequest.headers['X-FQ-Artifact-Id'],'701002');
  const {oidcToken:_token,githubResponseBytes:_raw,...expectedAck}=ack;
  assert.deepEqual(JSON.parse(requests[1].options.body),{...expectedAck,githubResponseBase64:'+/8AAQ=='});
  assert.deepEqual(JSON.parse(requests[2].options.body),{nonce,launcherRunId:501001,sinkRunId:501002});
  assert.doesNotMatch(requests[1].options.body+requests[2].options.body,/(?:oidcToken|githubResponseBytes)/);
});

test('only a pending read-only ACK can be checked again, with time for the protected receipt upload',async()=>{
  let requests=0;
  const waits=[];
  const adapters=createOwner467RunnerStageAdapters(async()=>{
    requests++;
    return Response.json({error:'RUNNER_ACK_PENDING'},{status:409});
  },async delay=>{waits.push(delay);});
  await assert.rejects(adapters.readEligibility(eligible),/ACK_PENDING/);
  assert.equal(requests,3);
  assert.deepEqual(waits,[2000,8000]);
  await assert.rejects(adapters.acknowledge(ack),/HTTP_UNVERIFIED/);
  await assert.rejects(adapters.finalize(finalize),/HTTP_UNVERIFIED/);
  assert.equal(requests,5);
});

test('invalid scope, extra input, malformed bearer or wrong OIDC purpose cannot make an HTTPS request',async()=>{
  const cases=[
    ['reserve',{...reserve,sourceRunId:'501000'},/RESERVE_REQUEST_UNVERIFIED/],
    ['reserve',{...reserve,archiveBytes:new Uint8Array(65537)},/RESERVE_REQUEST_UNVERIFIED/],
    ['reserve',{...reserve,archiveBytes:new Uint8Array()},/RESERVE_REQUEST_UNVERIFIED/],
    ['reserve',{...reserve,url:'https://wrong.invalid'},/RESERVE_REQUEST_UNVERIFIED/],
    ['reserve',{...reserve,oidcToken:ackToken},/OIDC_PURPOSE_UNVERIFIED/],
    ['reserve',{...reserve,oidcToken:'ghs_not_an_oidc_token'},/OIDC_UNVERIFIED/],
    ['reserve',{...reserve,oidcToken:'signed.not_json.fixture'},/OIDC_UNVERIFIED/],
    ['acknowledge',{...ack,oidcToken:reserveToken},/OIDC_PURPOSE_UNVERIFIED/],
    ['acknowledge',{...ack,requestDigest:'bad'},/ACK_REQUEST_UNVERIFIED/],
    ['acknowledge',{...ack,githubResponseBytes:new Uint8Array(4097)},/ACK_REQUEST_UNVERIFIED/],
    ['acknowledge',{...ack,acknowledgedAtMs:ack.postedAtMs+10001},/ACK_REQUEST_UNVERIFIED/],
    ['acknowledge',{...ack,githubStatus:204},/ACK_REQUEST_UNVERIFIED/],
    ['acknowledge',{...ack,githubResponseBase64:'AA=='},/ACK_REQUEST_UNVERIFIED/],
    ['readEligibility',{...eligible,oidcToken:ackToken},/OIDC_PURPOSE_UNVERIFIED/],
    ['readEligibility',{...eligible,sinkRunId:eligible.launcherRunId},/ELIGIBILITY_REQUEST_UNVERIFIED/],
    ['readEligibility',{...eligible,receivedBy:'different-user'},/ELIGIBILITY_REQUEST_UNVERIFIED/]
  ];
  for(const [method,input,error] of cases){
    const {adapters,requests}=fixture();
    await assert.rejects(async()=>adapters[method](input),error);
    assert.deepEqual(requests,[]);
  }
});

test('redirect, uncertain outcome and malformed or excessive responses never retry or expose response bodies',async()=>{
  const overflowingStream=()=>new ReadableStream({start(controller){
    controller.enqueue(new Uint8Array(4096));
    controller.enqueue(Uint8Array.of(255));
    controller.close();
  }});
  const cases=[
    [()=>{throw Error(reserveToken);},/TRANSPORT_UNVERIFIED/],
    [()=>new Response(reserveToken,{status:403}),/HTTP_UNVERIFIED/],
    [()=>new Response(null,{status:302,headers:{location:'https://wrong.invalid/other'}}),/HTTP_UNVERIFIED/],
    [()=>new Response(null,{status:204}),/HTTP_UNVERIFIED/],
    [()=>new Response('{}',{headers:{'Content-Type':'text/plain'}}),/CONTENT_TYPE_UNVERIFIED/],
    [()=>new Response(reserveToken,{headers:{'Content-Type':'application/json'}}),/JSON_UNVERIFIED/],
    [()=>new Response(Uint8Array.of(255),{headers:{'Content-Type':'application/json; charset=UTF-8'}}),/JSON_UNVERIFIED/],
    [()=>Response.json([]),/RESPONSE_UNVERIFIED/],
    [()=>new Response('{}',{headers:{'Content-Type':'application/json','Content-Length':'4097'}}),/RESPONSE_LIMIT/],
    [()=>new Response(overflowingStream(),{headers:{'Content-Type':'application/json'}}),/RESPONSE_LIMIT/]
  ];
  for(const [respond,error] of cases){
    for(const [method,input,token] of [['reserve',reserve,reserveToken],['acknowledge',ack,ackToken],
      ['readEligibility',eligible,eligibleToken]]){
      const {adapters,requests}=fixture(respond);
      await assert.rejects(adapters[method](input),err=>{
        assert.match(err.message,error);
        assert.equal(err.message.includes(token),false);
        assert.equal(err.message.includes(reserveToken),false);
        return true;
      });
      assert.equal(requests.length,1);
    }
  }
});
