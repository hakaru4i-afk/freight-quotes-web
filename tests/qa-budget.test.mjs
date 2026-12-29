import test from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import {createQaRequestBudget,isIsolatedQaRequest,withQaRequestBudget} from './helpers/real-http-response.mjs';
import {fetchWithRetry} from './helpers/fetch-with-retry.mjs';
const qa='https://ibclzdkxiozbzmniiygv.supabase.co/functions/v1/freight-api-qa-rc20261110/api/task2';
test('budget preserves every operation, caps active requests and spaces starts',async()=>{
 const budget=createQaRequestBudget({maxInFlight:2,minStartGapMs:25});let active=0,peak=0;const starts=[];
 const result=await Promise.all(Array.from({length:6},(_,i)=>budget(async()=>{starts.push(performance.now());peak=Math.max(peak,++active);await delay(85);active--;return i;})));
 assert.deepEqual(result,[0,1,2,3,4,5]);assert.equal(peak,2);for(let i=1;i<starts.length;i++)assert.ok(starts[i]-starts[i-1]>=24);
});
test('pacing starts when the operation runs even if the event loop delayed it',async()=>{
 const budget=createQaRequestBudget({maxInFlight:2,minStartGapMs:25});
 const first=budget(()=>performance.now());
 const second=budget(()=>performance.now());
 const unblockAt=performance.now()+45;
 while(performance.now()<unblockAt) { /* let the original pacing timer expire before either operation starts */ }
 const [firstStart,secondStart]=await Promise.all([first,second]);
 assert.ok(secondStart-firstStart>=24);
});
test('failed and aborted requests do not block queued work',async()=>{
 const budget=createQaRequestBudget({maxInFlight:1,minStartGapMs:5});const controller=new AbortController();let called=false;
 const first=budget(async()=>{await delay(20);throw new Error('failure');});const second=budget(()=>{called=true;},controller.signal);const third=budget(()=>42);controller.abort();
 await assert.rejects(first,/failure/);await assert.rejects(second,{name:'AbortError'});assert.equal(called,false);assert.equal(await third,42);
});
test('only approved isolated endpoints are paced',()=>{assert.equal(isIsolatedQaRequest(qa),true);assert.equal(isIsolatedQaRequest('https://ooclsrndeygojtofuyte.supabase.co/functions/v1/freight-api/api/task2'),false);assert.equal(isIsolatedQaRequest('https://ibclzdkxiozbzmniiygv.supabase.co/functions/v1/freight-api-qa-rc20261110-evil/api/task2'),false);});
test('two client entry points share pacing; 546 is returned unchanged and never retried',async()=>{
 const starts=[];let calls=0;const results=await Promise.all([withQaRequestBudget(qa,()=>{starts.push(performance.now());return 403;}),fetchWithRetry(qa,{},{fetchImpl:async()=>{starts.push(performance.now());calls++;return new Response('resource limit',{status:546});}})]);
 assert.equal(results[0],403);assert.equal(results[1].status,546);assert.equal(await results[1].text(),'resource limit');assert.equal(calls,1);assert.ok(starts[1]-starts[0]>=249);
});
test('ambiguous writes never retry and GET transport retry preserves body',async()=>{
 let calls=0;await assert.rejects(fetchWithRetry('https://example.invalid',{method:'POST'},{fetchImpl:async()=>{calls++;throw new TypeError('fetch failed');}}),/fetch failed/);assert.equal(calls,1);
 calls=0;const pauses=[];const r=await fetchWithRetry('https://example.invalid',{},{fetchImpl:async()=>{if(++calls<3)throw new TypeError('fetch failed');return new Response('real response',{status:200});},sleep:async ms=>pauses.push(ms)});assert.equal(await r.text(),'real response');assert.deepEqual(pauses,[2000,4000]);
});
