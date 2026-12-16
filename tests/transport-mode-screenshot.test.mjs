import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {stableMapScreenshot,captureMapRegion} from './transport-mode-real-scenarios.mjs';
function pngHeader(width,height){const b=Buffer.alloc(33);Buffer.from('89504e470d0a1a0a','hex').copy(b);b.write('IHDR',12);b.writeUInt32BE(width,16);b.writeUInt32BE(height,20);return b.toString('base64');}
const dir=await mkdtemp(join(tmpdir(),'fq-map-test-'));
test.after(()=>rm(dir,{recursive:true,force:true}));
function fixture({detach=0,invalid=false,error=null,moving=0}={}){
 let attempts=0,readbacks=0,geometryReads=0;
 const snapshot={mode:invalid?'air':'sea',stops:[{},{}],markers:[{pointId:'point',lat:1,lng:2}]};
 const panel={evaluate:async()=>{geometryReads++;if(geometryReads<=detach)throw Error('Element is not attached to the DOM');return {x:0,y:20,width:390,height:500+(geometryReads%2===0&&geometryReads<=moving*2?20:0)};}};
 const args={page:{waitForFunction:async()=>{readbacks++;},context:()=>({newCDPSession:async()=>({send:async(method,opts)=>{if(method==='Page.getLayoutMetrics')return {cssVisualViewport:{pageX:0,pageY:0,clientWidth:390,clientHeight:844,scale:1}};attempts++;assert.equal(method,'Page.captureScreenshot');assert.equal(opts.captureBeyondViewport,false);assert.equal(opts.clip.width,390);assert.equal(opts.clip.scale,1);assert.equal(opts.fromSurface,true);if(error)throw Error(error);return {data:pngHeader(opts.clip.width,opts.clip.height)};},detach:async()=>{}})})},map:{evaluate:async()=>snapshot,locator:selector=>{assert.equal(selector,'.gv-hero');return panel;}},fixture:{tag:'SEA',order:'synthetic'},mode:'2d',width:390,expectedMode:'sea',file:join(dir,'capture.png'),points:[{id:'point',geocode:{status:'resolved',lat:1,lon:2}}]};
 return {args,counts:()=>({attempts,readbacks})};
}
test('real Chromium surface capture uses the complete clip without full-page screenshot',async()=>{const x=fixture();await stableMapScreenshot(x.args);assert.deepEqual(x.counts(),{attempts:1,readbacks:2});});
test('detached map is reacquired and verified before and after screenshot',async()=>{const x=fixture({detach:1});await stableMapScreenshot(x.args);assert.deepEqual(x.counts(),{attempts:1,readbacks:3});});
test('persistent detachment remains failure',async()=>{const x=fixture({detach:3});await assert.rejects(stableMapScreenshot(x.args),/not attached/);assert.equal(x.counts().attempts,0);});
test('wrong route cannot be captured as success',async()=>{const x=fixture({invalid:true});await assert.rejects(stableMapScreenshot(x.args));assert.equal(x.counts().attempts,0);});
test('unrelated screenshot errors are not retried',async()=>{const x=fixture({error:'permission denied'});await assert.rejects(stableMapScreenshot(x.args),/permission denied/);assert.equal(x.counts().attempts,1);});
test('transient geometry change recaptures and revalidates',async()=>{const x=fixture({moving:1});await stableMapScreenshot(x.args);assert.deepEqual(x.counts(),{attempts:2,readbacks:4});});
test('persistent geometry change remains failure',async()=>{const x=fixture({moving:3});await assert.rejects(stableMapScreenshot(x.args),/QA_MAP_CAPTURE_GEOMETRY_CHANGED/);assert.equal(x.counts().attempts,3);});

test('oversized region captures beyond viewport without truncating the map',async()=>{let options,detached=false;const page={context:()=>({newCDPSession:async()=>({send:async(method,opts)=>{if(method==='Page.getLayoutMetrics')return {cssVisualViewport:{pageX:0,pageY:0,clientWidth:390,clientHeight:844,scale:1}};options=opts;return {data:pngHeader(390,900)};},detach:async()=>{detached=true;}})})};const file=join(dir,'oversized.png');await captureMapRegion(page,{x:0,y:20,width:390,height:900},file);assert.equal(options.captureBeyondViewport,true);assert.equal(options.clip.height,900);assert.equal((await readFile(file)).readUInt32BE(20),900);assert.equal(detached,true);});
test('truncated dimensions fail and release the CDP session',async()=>{let detached=false;const page={context:()=>({newCDPSession:async()=>({send:async(method)=>method==='Page.getLayoutMetrics'?{cssVisualViewport:{pageX:0,pageY:0,clientWidth:390,clientHeight:844,scale:1}}:{data:pngHeader(390,499)},detach:async()=>{detached=true;}})})};await assert.rejects(captureMapRegion(page,{x:0,y:20,width:390,height:500},join(dir,'invalid.png')),/QA_MAP_CAPTURE_HEIGHT_MISMATCH/);assert.equal(detached,true);});

for(const stage of ['layout_metrics','surface_capture']){
 test('CDP timeout identifies '+stage+' under the unchanged deadline',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  let detached=false;
  const page={context:()=>({newCDPSession:async()=>({
   send:async method=>method==='Page.getLayoutMetrics'&&stage==='surface_capture'
    ?{cssVisualViewport:{pageX:0,pageY:0,clientWidth:320,clientHeight:320,scale:1}}
    :new Promise(()=>{}),
   detach:async()=>{detached=true;}
  })})};
  const file=join(dir,stage+'.png');
  const outcome=assert.rejects(captureMapRegion(page,{x:0,y:0,width:20,height:30},file),
   error=>error.message==='QA_MAP_CAPTURE_CDP_TIMEOUT_20000MS'&&error.captureStage===stage);
  await new Promise(setImmediate);
  t.mock.timers.tick(20000);
  await outcome;
  assert.equal(detached,true);
  await assert.rejects(readFile(file),{code:'ENOENT'});
 });
}

test('unresponsive CDP attach fails within its own deadline',async()=>{
 const page={context:()=>({newCDPSession:()=>new Promise(()=>{})})};
 await assert.rejects(captureMapRegion(page,{},join(dir,'no-attach.png'),{lifecycleTimeoutMs:20}),/CDP_ATTACH_TIMEOUT/);
});
test('unresponsive CDP detach rejects before writing screenshot evidence',async()=>{
 const clip={x:0,y:0,width:20,height:30}, file=join(dir,'no-detach.png');
 const page={context:()=>({newCDPSession:async()=>({
  send:async method=>method==='Page.getLayoutMetrics'
   ?{cssVisualViewport:{pageX:0,pageY:0,clientWidth:100,clientHeight:100,scale:1}}
   :{data:pngHeader(20,30)},
  detach:()=>new Promise(()=>{}),
 })})};
 await assert.rejects(captureMapRegion(page,clip,file,{lifecycleTimeoutMs:20}),/CDP_DETACH_TIMEOUT/);
 await assert.rejects(readFile(file),{code:'ENOENT'});
});
test('unresponsive detach does not mask original capture failure',async()=>{
 const page={context:()=>({newCDPSession:async()=>({
  send:async()=>{throw Error('capture-primary-failure');},detach:()=>new Promise(()=>{}),
 })})};
 await assert.rejects(captureMapRegion(page,{},join(dir,'failed.png'),{lifecycleTimeoutMs:20}),/capture-primary-failure/);
});

test('late attach is detached without sending a command or writing evidence',async()=>{
 let resolveSession,detached=0,sent=0;
 const session=new Promise(resolve=>{resolveSession=resolve;});
 const page={context:()=>({newCDPSession:()=>session})},file=join(dir,'late-attach.png');
 await assert.rejects(captureMapRegion(page,{},file,{lifecycleTimeoutMs:20}),/CDP_ATTACH_TIMEOUT/);
 resolveSession({detach:async()=>{detached++;},send:async()=>{sent++;}});
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(detached,1);assert.equal(sent,0);
 await assert.rejects(readFile(file),{code:'ENOENT'});
});
test('late layout response cannot dispatch a screenshot after timeout',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 let resolveLayout,detached=0;
 const layout=new Promise(resolve=>{resolveLayout=resolve;});
 const commands=[];
 const page={context:()=>({newCDPSession:async()=>({
  send:method=>{commands.push(method);return layout;},detach:async()=>{detached++;}
 })})};
 const file=join(dir,'late-layout.png');
 const promise=assert.rejects(captureMapRegion(page,{},file),/CDP_TIMEOUT_20000MS/);
 await new Promise(resolve=>setImmediate(resolve));
 t.mock.timers.tick(20000);
 await promise;
 resolveLayout({cssVisualViewport:{pageX:0,pageY:0,clientWidth:100,clientHeight:100,scale:1}});
 await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(commands,['Page.getLayoutMetrics']);assert.equal(detached,1);
 await assert.rejects(readFile(file),{code:'ENOENT'});
});
test('failed map geometry produces no final screenshot',async()=>{
 const x=fixture({moving:3});
 await assert.rejects(stableMapScreenshot(x.args),/QA_MAP_CAPTURE_GEOMETRY_CHANGED/);
 await assert.rejects(readFile(x.args.file),{code:'ENOENT'});
});
