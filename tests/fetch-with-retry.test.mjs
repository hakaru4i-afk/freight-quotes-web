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
