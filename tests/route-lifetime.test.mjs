import test from 'node:test';
import assert from 'node:assert/strict';
import {routeLifetime} from './helpers/route-lifetime.mjs';
test('shutdown waits for a real response asset read before removing frozen source',async()=>{
 let release;const gate=new Promise(done=>{release=done;});let assetExists=true,closed=false,read=false;
 const life=routeLifetime(async()=>{await gate;assert.equal(assetExists,true);read=true;});
 const request=life.routeHandler({abort:async()=>{}});
 const shutdown=life.close(async()=>{closed=true;assetExists=false;});
 await Promise.resolve();assert.equal(closed,false);release();
 await request;await shutdown;assert.equal(read,true);assert.equal(closed,true);
});
test('late route is aborted and never reaches real transport',async()=>{
 let calls=0,aborts=0;const life=routeLifetime(async()=>{calls++;});
 await life.close(async()=>{await life.routeHandler({abort:async reason=>{assert.equal(reason,'aborted');aborts++;}});});
 assert.equal(calls,0);assert.equal(aborts,1);
});
test('real asset integrity errors are not hidden by draining',async()=>{
 const life=routeLifetime(async()=>{throw Error('Published asset differs');});
 await life.routeHandler({abort:async()=>{}});
 let closed=false;
 await assert.rejects(life.close(async()=>{closed=true;}),/Published asset differs/);
 assert.equal(closed,true);
});
test('expected close cancellation is benign only during shutdown',async()=>{
 let release;const gate=new Promise(done=>{release=done;});
 const life=routeLifetime(async()=>{await gate;throw Error('Target page, context or browser has been closed');});
 const r=life.routeHandler({abort:async()=>{}});const closing=life.close(async()=>{});release();await r;await closing;
 const live=routeLifetime(async()=>{throw Error('Target page, context or browser has been closed');});
 await live.routeHandler({abort:async()=>{}});
 await assert.rejects(live.close(async()=>{}),/Target page/);
});
