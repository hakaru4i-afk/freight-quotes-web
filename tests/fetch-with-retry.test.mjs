import test from 'node:test';
import assert from 'node:assert/strict';
import {fetchWithRetry} from './helpers/fetch-with-retry.mjs';
test('GET retries transport failure twice and preserves successful HTTP body',async()=>{
 let calls=0;const pauses=[];
 const r=await fetchWithRetry('https://example.invalid',{},{fetchImpl:async(_url,options)=>{assert.ok(options.signal);if(++calls<3)throw new TypeError('fetch failed');return new Response('real response',{status:200});},sleep:async ms=>pauses.push(ms)});
 assert.equal(calls,3);assert.deepEqual(pauses,[2000,4000]);assert.equal(await r.text(),'real response');
});
test('HTTP error stays an HTTP error, not retried',async()=>{let calls=0;const r=await fetchWithRetry('https://example.invalid',{},{fetchImpl:async()=>{calls++;return new Response('conflict',{status:409});}});assert.equal(r.status,409);assert.equal(calls,1);});
test('ambiguous writes never retry',async()=>{let calls=0;await assert.rejects(fetchWithRetry('https://example.invalid',{method:'POST'},{fetchImpl:async()=>{calls++;throw new TypeError('fetch failed');}}),/fetch failed/);assert.equal(calls,1);});
test('failure after headers is retried and third failure is not suppressed',async()=>{let calls=0;const pauses=[];await assert.rejects(fetchWithRetry('https://example.invalid',{},{fetchImpl:async()=>{calls++;return new Response(new ReadableStream({start(c){c.error(new TypeError('body failed'));}}));},sleep:async ms=>pauses.push(ms)}),/body failed/);assert.equal(calls,3);assert.deepEqual(pauses,[2000,4000]);});

import {createServer} from 'node:http';
import {exactLogisticCompletion,fetchLogisticCompletion,RECOVERY_BACKEND,RECOVERY_FRONTEND} from './helpers/qa-logistic-completion-transport.mjs';
const endpoint='https://ibclzdkxiozbzmniiygv.supabase.co/functions/v1/freight-api-qa-rc20261110/api/task2?forceFunctionRegion=eu-central-1';
const c={backend:RECOVERY_BACKEND,frontend:RECOVERY_FRONTEND,actor:'rc20261110-logistic',token:'synthetic-local-only',order:'QA-UI-123',taskId:'00000000-0000-4000-8000-000000000001',fileId:'00000000-0000-4000-8000-000000000002',sourceId:'source',awardId:'award'};
const opts={method:'POST',headers:{Authorization:'Bearer '+c.token,'Content-Type':'application/json'},body:JSON.stringify({order:c.order,taskId:c.taskId,action:'complete_task'})};
function snapshot(status='open'){return {ok:true,addressedOnly:true,role:'logistic',viewer:c.actor,shipment:{order_code:c.order,source_id:c.sourceId,award_id:c.awardId},tasks:[{id:c.taskId,order_code:c.order,source_kind:'request',source_id:c.sourceId,award_id:c.awardId,task_type:'ved_request_logistic',assigned_role:'logistic',assigned_login:c.actor,status,payload:{files:[c.fileId]}}],docs:[{id:c.fileId,actor:c.actor}]};}
const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'content-type':'application/json'}});
test('logistic exact scope rejects different runtime, actor, token, endpoint, query, action and body',async()=>{
 assert.ok(exactLogisticCompletion(endpoint,opts,c));
 for(const [u,o,x] of [
  [endpoint,opts,{...c,backend:'wrong'}],[endpoint,opts,{...c,frontend:'wrong'}],[endpoint,opts,{...c,actor:'owner'}],[endpoint,opts,{...c,fileId:'bad'}],
  [endpoint.replace('ibclz','oocls'),opts,c],[endpoint+'&other=1',opts,c],[endpoint.replace('eu-central-1','us-east-1'),opts,c],[endpoint,{...opts,headers:{...opts.headers,Authorization:'Bearer wrong'}},c],
  [endpoint,{...opts,method:'GET'},c],[endpoint,{...opts,body:JSON.stringify({...JSON.parse(opts.body),extra:1})},c],
  [endpoint,{...opts,body:JSON.stringify({...JSON.parse(opts.body),action:'upload'})},c]
 ]){assert.equal(exactLogisticCompletion(u,o,x),false);await assert.rejects(fetchLogisticCompletion(u,o,x,{fetchImpl:()=>assert.fail('Must not dispatch')}),/QA_LOGISTIC_RECOVERY_SCOPE/);}
});
test('logistic healthy response uses one real POST, no readback or retry',async()=>{
 const calls=[];const r=await fetchLogisticCompletion(endpoint,opts,c,{fetchImpl:async(u,o)=>{calls.push([u,o.method,o.body]);return json({ok:true});}});
 assert.equal(r.status,200);assert.deepEqual(await r.json(),{ok:true});assert.deepEqual(calls,[[endpoint,'POST',opts.body]]);
});
for(const status of [403,409,546])test('logistic explicit HTTP '+status+' remains failure without replay',async()=>{
 let calls=0;const r=await fetchLogisticCompletion(endpoint,opts,c,{fetchImpl:async()=>{calls++;return json({ok:false},status);}});assert.equal(r.status,status);assert.equal(calls,1);
});
for(const committed of [false,true])test('loopback lost response '+(committed?'after commit':'before commit')+' reads exact file then completes once',async()=>{
 let count=0,status='open',events=0;const calls=[],stages=[];
 const server=createServer(async(req,res)=>{
  calls.push(req.method);assert.equal(req.headers.authorization,'Bearer '+c.token);
  if(req.method==='GET'){assert.equal(new URL(req.url,'http://localhost').searchParams.get('order'),c.order);res.setHeader('content-type','application/json');return res.end(JSON.stringify(snapshot(status)));}
  let body='';for await(const chunk of req)body+=chunk;assert.equal(body,opts.body);
  if(++count===1){if(committed){status='completed';events++;}return;}
  if(status==='completed'){res.end(JSON.stringify({ok:true,already:true}));return;}
  status='completed';events++;res.end(JSON.stringify({ok:true}));
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{
  const result=await fetchLogisticCompletion(endpoint,opts,c,{timeoutSignal:ms=>AbortSignal.timeout(ms===20000?850:800),fetchImpl:(u,o)=>fetch('http://127.0.0.1:'+server.address().port+new URL(u).pathname+new URL(u).search,o),onRecovery:e=>stages.push(e.stage)});
  assert.equal(result.status,200);assert.equal((await result.json()).ok,true);assert.equal(events,1);assert.equal(count,2);assert.deepEqual(calls,['POST','GET','POST']);assert.deepEqual(stages,['first-transport-failure','verified-readback','recovery-response']);
 }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});
for(const mutate of [
 s=>s.shipment.award_id='foreign',s=>s.shipment.source_id='foreign',s=>s.tasks[0].order_code='foreign',s=>s.tasks[0].source_id='foreign',s=>s.tasks[0].award_id='foreign',s=>s.tasks[0].source_kind='foreign',s=>s.tasks[0].assigned_login='other',
 s=>s.tasks[0].payload.files=[],s=>s.docs[0].actor='other',s=>s.tasks[0].status='cancelled',s=>s.addressedOnly=false
])test('logistic mismatched readback fails closed without second write',async()=>{
 const calls=[];const s=snapshot();mutate(s);
 await assert.rejects(fetchLogisticCompletion(endpoint,opts,c,{fetchImpl:async(u,o)=>{calls.push(o.method);if(o.method==='POST')throw new TypeError('lost');return json(s);}}));
 assert.deepEqual(calls,['POST','GET']);
});
test('logistic unavailable readback blocks recovery',async()=>{
 const calls=[];await assert.rejects(fetchLogisticCompletion(endpoint,opts,c,{fetchImpl:async(u,o)=>{calls.push(o.method);if(o.method==='POST')throw new TypeError('lost');return json({},503);}}),/QA_LOGISTIC_RECOVERY_READBACK_HTTP/);assert.deepEqual(calls,['POST','GET']);
});
test('logistic second transport failure terminates, no third POST',async()=>{
 const calls=[];await assert.rejects(fetchLogisticCompletion(endpoint,opts,c,{fetchImpl:async(u,o)=>{calls.push(o.method);if(o.method==='POST')throw new TypeError('lost');return json(snapshot());}}),/lost/);assert.deepEqual(calls,['POST','GET','POST']);
});
test('logistic completed readback requires actual already receipt',async()=>{
 const calls=[];await assert.rejects(fetchLogisticCompletion(endpoint,opts,c,{fetchImpl:async(u,o)=>{calls.push(o.method);if(calls.length===1)throw new TypeError('lost');return json(o.method==='GET'?snapshot('completed'):{ok:true});}}),/QA_LOGISTIC_RECOVERY_EXPECTED_NOOP/);assert.deepEqual(calls,['POST','GET','POST']);
});
test('logistic external cancellation never replays',async()=>{
 const ctl=new AbortController();const calls=[];
 await assert.rejects(fetchLogisticCompletion(endpoint,{...opts,signal:ctl.signal},c,{fetchImpl:async(u,o)=>{calls.push(o.method);ctl.abort();throw new TypeError('lost');}}));assert.deepEqual(calls,['POST']);
});

for(const status of [302,307])test('logistic redirect '+status+' is not followed or retried',async()=>{
 const calls=[];await assert.rejects(fetchLogisticCompletion(endpoint,opts,c,{fetchImpl:async(u,o)=>{calls.push(o.method);assert.equal(o.redirect,'manual');return new Response(null,{status,headers:{location:'https://example.invalid'}});}}),/QA_LOGISTIC_RECOVERY_REDIRECT_FORBIDDEN/);assert.deepEqual(calls,['POST']);
});
test('logistic explicit denial with lost body never replays',async()=>{
 const calls=[];await assert.rejects(fetchLogisticCompletion(endpoint,opts,c,{fetchImpl:async(u,o)=>{calls.push(o.method);return new Response(new ReadableStream({start(ctrl){ctrl.error(new TypeError('body failed'));}}),{status:403});}}),/body failed/);assert.deepEqual(calls,['POST']);
});
