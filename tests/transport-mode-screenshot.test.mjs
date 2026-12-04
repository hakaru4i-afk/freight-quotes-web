import test from 'node:test';
import assert from 'node:assert/strict';
import {stableMapScreenshot} from './transport-mode-real-scenarios.mjs';
function fixture({detach=0,invalid=false,error=null,moving=0}={}){
 let attempts=0,readbacks=0,geometryReads=0;
 const snapshot={mode:invalid?'air':'sea',stops:[{},{}],markers:[{pointId:'point',lat:1,lng:2}]};
 const panel={evaluate:async()=>{geometryReads++;if(geometryReads<=detach)throw Error('Element is not attached to the DOM');return {x:0,y:20,width:390,height:500+(geometryReads%2===0&&geometryReads<=moving*2?20:0)};}};
 const args={page:{waitForFunction:async()=>{readbacks++;},screenshot:async opts=>{attempts++;assert.equal(opts.fullPage,true);assert.equal(opts.clip.width,390);assert.equal(opts.path,'unused');if(error)throw Error(error);}},map:{evaluate:async()=>snapshot,locator:selector=>{assert.equal(selector,'.gv-hero');return panel;}},fixture:{tag:'SEA',order:'synthetic'},mode:'2d',width:390,expectedMode:'sea',file:'unused',points:[{id:'point',geocode:{status:'resolved',lat:1,lon:2}}]};
 return {args,counts:()=>({attempts,readbacks})};
}
test('real page capture uses clip without waiting for a stationary locator',async()=>{const x=fixture();await stableMapScreenshot(x.args);assert.deepEqual(x.counts(),{attempts:1,readbacks:2});});
test('detached map is reacquired and verified before and after screenshot',async()=>{const x=fixture({detach:1});await stableMapScreenshot(x.args);assert.deepEqual(x.counts(),{attempts:1,readbacks:3});});
test('persistent detachment remains failure',async()=>{const x=fixture({detach:3});await assert.rejects(stableMapScreenshot(x.args),/not attached/);assert.equal(x.counts().attempts,0);});
test('wrong route cannot be captured as success',async()=>{const x=fixture({invalid:true});await assert.rejects(stableMapScreenshot(x.args));assert.equal(x.counts().attempts,0);});
test('unrelated screenshot errors are not retried',async()=>{const x=fixture({error:'permission denied'});await assert.rejects(stableMapScreenshot(x.args),/permission denied/);assert.equal(x.counts().attempts,1);});
test('transient geometry change recaptures and revalidates',async()=>{const x=fixture({moving:1});await stableMapScreenshot(x.args);assert.deepEqual(x.counts(),{attempts:2,readbacks:4});});
test('persistent geometry change remains failure',async()=>{const x=fixture({moving:3});await assert.rejects(stableMapScreenshot(x.args),/QA_MAP_CAPTURE_GEOMETRY_CHANGED/);assert.equal(x.counts().attempts,3);});
