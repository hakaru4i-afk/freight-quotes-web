import test from 'node:test';
import assert from 'node:assert/strict';
import {stableMapScreenshot} from './transport-mode-real-scenarios.mjs';
function fixture({detach=0,invalid=false,error=null,settling=0}={}){
 let attempts=0,readbacks=0;
 const snapshot={mode:invalid?'air':'sea',stops:[{},{}],markers:[{pointId:'point',lat:1,lng:2}]};
 const panel={screenshot:async()=>{attempts++;if(error)throw Error(error);if(attempts<=settling)throw Object.assign(Error('taking element screenshot\n  - waiting for element to be stable'),{name:'TimeoutError'});if(attempts<=detach)throw Error('Element is not attached to the DOM');}};
 const args={page:{waitForFunction:async()=>{readbacks++;}},map:{evaluate:async()=>snapshot,locator:selector=>{assert.equal(selector,'.gv-hero');return panel;}}, fixture:{tag:'SEA',order:'synthetic'},mode:'2d',width:390,expectedMode:'sea',file:'unused',points:[{id:'point',geocode:{status:'resolved',lat:1,lon:2}}]};
 return {args,counts:()=>({attempts,readbacks})};
}
test('detached map is reacquired and verified before and after genuine screenshot',async()=>{const x=fixture({detach:1});await stableMapScreenshot(x.args);assert.deepEqual(x.counts(),{attempts:2,readbacks:3});});
test('persistent detachment is still a failure',async()=>{const x=fixture({detach:3});await assert.rejects(stableMapScreenshot(x.args),/not attached/);assert.equal(x.counts().attempts,3);});
test('wrong route cannot be captured as success',async()=>{const x=fixture({invalid:true});await assert.rejects(stableMapScreenshot(x.args));assert.equal(x.counts().attempts,0);});
test('unrelated screenshot errors are not retried',async()=>{const x=fixture({error:'permission denied'});await assert.rejects(stableMapScreenshot(x.args),/permission denied/);assert.equal(x.counts().attempts,1);});

test('transient screenshot stability timeout is retried and the route is verified again',async()=>{const x=fixture({settling:1});await stableMapScreenshot(x.args);assert.deepEqual(x.counts(),{attempts:2,readbacks:3});});
test('persistent screenshot stability timeout still fails',async()=>{const x=fixture({settling:3});await assert.rejects(stableMapScreenshot(x.args),/waiting for element to be stable/);assert.equal(x.counts().attempts,3);});
