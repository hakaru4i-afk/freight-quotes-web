import {fetchWithRetry} from './helpers/fetch-with-retry.mjs';
// Real API-created sea/air/multimodal shipments, shown by actual portal components.
import assert from'node:assert/strict';import{readFile,writeFile,rename,rm}from'node:fs/promises';import{createHash,randomUUID}from'node:crypto';
import {fixtureOrder,modeCheck,requireBusinessFixture} from './helpers/isolated-qa-acceptance.mjs';
export async function transportModeScenarios({page,actor,base,sessions,rec,report,runtime,evidenceDir}){
 assert.equal(actor,'carrierA');assert.ok(base.endsWith('/freight-api-qa-rc20261110'));
 const evidence=JSON.parse(await readFile(evidenceDir+'/business-api-real.json','utf8'));
 const {shipments}=requireBusinessFixture(evidence,modeCheck,{runId:report.runId,runAttempt:report.runAttempt,runtime});
 assert.deepEqual(shipments.map(fixture=>fixture.tag).sort(),['AIR','MULTI','SEA'],'DATA_FIXTURE_ERROR:THREE_TRANSPORT_MODE_FIXTURES_REQUIRED');
 rec.modeMatrix=[];
 const detail=async order=>{const r=await fetchWithRetry(base+'/api/task2?order='+order+'&forceFunctionRegion=eu-central-1',{headers:{Origin:'https://hakaru4i-afk.github.io',Authorization:'Bearer '+sessions[actor]}});assert.equal(r.status,200);return r.json();};
 const expected={SEA:'sea',AIR:'air',MULTI:'multi'};
 // Diagnostic only: distinguish route-specific failure from accumulated renderer load.
 const diagnostic=process.env.QA_MODE_MATRIX_DIAGNOSTIC==='true';
 const ordered=diagnostic?[...shipments].sort((a,b)=>Number(b.tag==='MULTI')-Number(a.tag==='MULTI')):shipments;
 for(const fixture of ordered){fixtureOrder(fixture.order,report.runId,fixture.tag);const d=await detail(fixture.order);assert.equal(d.shipment.mode,fixture.mode);await page.setViewportSize({width:1440,height:900});await page.locator('.cabinet-sidebar nav a[href="#approved-shipments"]').first().evaluate(el=>el.click());await page.locator('#t2-select').selectOption(fixture.order);await page.waitForFunction(({order,mode})=>document.querySelector('#t2-select')?.value===order&&document.querySelector('global-route-view')?.routeSnapshot?.mode===mode,{order:fixture.order,mode:expected[fixture.tag]});
  const map=page.locator('global-route-view').first(),screens=[];for(const width of[1440,390]){await page.setViewportSize({width,height:844});for(const mode of['3d','2d']){await map.getByRole('button',{name:mode==='3d'?'3D-глобус':'2D-карта',exact:true}).click();await page.waitForFunction(mode=>document.querySelector('global-route-view')?.dataset.mode===mode,mode);const snapshot=await map.evaluate(e=>e.routeSnapshot);assert.equal(snapshot.mode,expected[fixture.tag]);assert.ok(snapshot.stops.length>=2);for(const point of d.points){const marker=snapshot.markers.find(x=>x.pointId===point.id);if(marker){assert.equal(point.geocode?.status,'resolved','Unverified text must not create a guessed tracking coordinate');assert.equal(marker.lat,point.geocode.lat);assert.equal(marker.lng,point.geocode.lon);}}const file='reports/isolated-rc/'+fixture.tag+'-'+mode+'-'+width+'.png';await stableMapScreenshot({page,map,fixture,mode,width,expectedMode:expected[fixture.tag],file,points:d.points});screens.push({width,mode,file,sha256:createHash('sha256').update(await readFile(file)).digest('hex')});}assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+4));}
  const before=report.calls.filter(c=>c.path==='/api/task2'&&c.method==='POST').length;await page.reload();await page.locator('.cabinet-sidebar nav a[href="#approved-shipments"]').first().evaluate(el=>el.click());await page.locator('#t2-select').selectOption(fixture.order);await page.waitForFunction(order=>document.querySelector('#t2-select')?.value===order,fixture.order);assert.deepEqual((await detail(fixture.order)).points.map(x=>x.id),fixture.pointIds);assert.equal(report.calls.filter(c=>c.path==='/api/task2'&&c.method==='POST').length,before);rec.modeMatrix.push({order:fixture.order,mode:fixture.mode,reloadPreserved:true,noGuessedCoordinates:true,screenshots:screens});
 }
}

// Capture only the actual Chromium surface region, not Playwright's full-page
// preparation path. Keep a bounded deadline and require the complete PNG.
async function cdpLifecycle(operation,timeout,code,onLate){
 let timer,expired=false;
 try{
  return await Promise.race([Promise.resolve().then(operation).then(value=>{
    if(expired&&onLate)void Promise.resolve().then(()=>onLate(value)).catch(()=>{});
    return value;
   }),
   new Promise((_,reject)=>{timer=setTimeout(()=>{expired=true;reject(Error(code));},timeout);})]);
 }finally{clearTimeout(timer);}
}
export async function captureMapRegion(page,clip,file,{lifecycleTimeoutMs=5000}={}){
 const cdp=await cdpLifecycle(()=>page.context().newCDPSession(page),lifecycleTimeoutMs,'QA_MAP_CAPTURE_CDP_ATTACH_TIMEOUT',late=>late.detach());
 let bytes,captureFailed=false;
 let timer,stage='layout_metrics',captureExpired=false;
 try{
  bytes=await Promise.race([
   (async()=>{
    const {cssVisualViewport:v}=await cdp.send('Page.getLayoutMetrics');
    if(captureExpired)throw Error('QA_MAP_CAPTURE_CDP_EXPIRED');
    assert.ok(v&&v.scale===1,'QA_MAP_CAPTURE_UNEXPECTED_VIEWPORT_SCALE');
    const inside=clip.x>=v.pageX&&clip.y>=v.pageY&&clip.x+clip.width<=v.pageX+v.clientWidth&&clip.y+clip.height<=v.pageY+v.clientHeight;
    stage='surface_capture';
    const {data}=await cdp.send('Page.captureScreenshot',{format:'png',clip:{...clip,scale:1},fromSurface:true,captureBeyondViewport:!inside,optimizeForSpeed:true});
    const bytes=Buffer.from(data,'base64');
    assert.ok(bytes.length>24&&bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))&&bytes.toString('ascii',12,16)==='IHDR','QA_MAP_CAPTURE_INVALID_PNG');
    assert.equal(bytes.readUInt32BE(16),clip.width,'QA_MAP_CAPTURE_WIDTH_MISMATCH');
    assert.equal(bytes.readUInt32BE(20),clip.height,'QA_MAP_CAPTURE_HEIGHT_MISMATCH');
    return bytes;
   })(),
   new Promise((_,reject)=>{timer=setTimeout(()=>{captureExpired=true;reject(Object.assign(Error('QA_MAP_CAPTURE_CDP_TIMEOUT_20000MS'),{captureStage:stage}));},20000);})
  ]);
 }catch(error){
  captureFailed=true;
  throw error;
 }finally{
  clearTimeout(timer);
  try{await cdpLifecycle(()=>cdp.detach(),lifecycleTimeoutMs,'QA_MAP_CAPTURE_CDP_DETACH_TIMEOUT');}
  catch(error){if(!captureFailed)throw error;}
 }
 await writeFile(file,bytes);
}

export async function stableMapScreenshot({page,map,fixture,mode,width,expectedMode,file,points}){
 // Capture the rendered map, its title and controls. The sibling route
 // summary can expand independently as its distance/details are updated.
 const panel=map.locator('.gv-hero');
 const verify=async()=>{
  await page.waitForFunction(({order,mode,expectedMode,width})=>{
   const node=document.querySelector('global-route-view');
   if(innerWidth!==width||document.querySelector('#t2-select')?.value!==order||node?.dataset.mode!==mode||node.routeSnapshot?.mode!==expectedMode)return false;
   const panel=node.querySelector('.gv-hero');
   const stage=panel?.querySelector(mode==='3d'?'.gv-stage-globe:not([hidden]) > canvas':'.gv-stage-map.leaflet-container:not([hidden]) .leaflet-map-pane');
   const bounds=stage?.parentElement?.getBoundingClientRect();
   return panel?.querySelector('.gv-message')?.hidden===true&&!!bounds&&bounds.width>0&&bounds.height>0;
  },{order:fixture.order,mode,expectedMode,width},{timeout:10000});
  const snapshot=await map.evaluate(node=>node.routeSnapshot);
  assert.equal(snapshot.mode,expectedMode);assert.ok(snapshot.stops.length>=2);
  for(const point of points){const marker=snapshot.markers.find(x=>x.pointId===point.id);if(marker){assert.equal(point.geocode?.status,'resolved');assert.equal(marker.lat,point.geocode.lat);assert.equal(marker.lng,point.geocode.lon);}}
 };
 // The live WebGL panel may keep changing its layout even when the map is
 // fully rendered. Capture the real page region, not a locator action that
 // waits for a stationary element. Check the visible stage and panel bounds
 // both before and after the capture; never accept an absent or wrong map.
 const geometry=(scroll=false)=>panel.evaluate((el,{mode,scroll})=>{
  if(scroll)el.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
  const stage=el.querySelector(mode==='3d'?'.gv-stage-globe:not([hidden]) > canvas':'.gv-stage-map.leaflet-container:not([hidden]) .leaflet-map-pane')?.parentElement;
  const r=el.getBoundingClientRect(),s=stage?.getBoundingClientRect();
  if(!el.isConnected||!s||r.width<=0||r.height<=0||s.width<=0||s.height<=0||s.left<r.left-1||s.right>r.right+1||s.top<r.top-1||s.bottom>r.bottom+1)throw Error('QA_MAP_CAPTURE_INVALID_GEOMETRY');
  const x=Math.floor(r.left+scrollX),y=Math.floor(r.top+scrollY),right=Math.ceil(r.right+scrollX),bottom=Math.ceil(r.bottom+scrollY);
  if(x<0||y<0||right>document.documentElement.scrollWidth+1||bottom>document.documentElement.scrollHeight+1)throw Error('QA_MAP_CAPTURE_OUTSIDE_DOCUMENT');
  return {x,y,width:right-x,height:bottom-y};
 },{mode,scroll});
 await rm(file,{force:true});
 for(let attempt=1;attempt<=3;attempt++){
  await verify();
  const attemptFile=file+'.'+randomUUID()+'.tmp';
  try{
   const clip=await geometry(true);
   const captureStarted=Date.now();
   console.log('QA_MAP_CAPTURE_START',JSON.stringify({tag:fixture.tag,mode,width,clip,attempt}));
   try{
    await captureMapRegion(page,clip,attemptFile);
   }catch(error){
    console.log('QA_MAP_CAPTURE_FAILURE',JSON.stringify({tag:fixture.tag,mode,width,clip,elapsedMs:Date.now()-captureStarted,error:error.name,stage:error.captureStage??null}));
    throw error;
   }
   console.log('QA_MAP_CAPTURE_DONE',JSON.stringify({tag:fixture.tag,mode,width,elapsedMs:Date.now()-captureStarted}));
   await verify();
   const after=await geometry();
   if(Object.keys(clip).every(k=>Math.abs(clip[k]-after[k])<=2)){await rename(attemptFile,file);return;}
   if(attempt===3)throw Error('QA_MAP_CAPTURE_GEOMETRY_CHANGED');
   console.log('QA_MAP_CAPTURE_GEOMETRY_RETRY',fixture.tag,mode,width,attempt);
  }catch(error){
   if(attempt===3||!String(error.message).includes('Element is not attached to the DOM'))throw error;
   console.log('QA_MAP_SCREENSHOT_REATTACH',fixture.tag,mode,width,attempt);
  }finally{
   await rm(attemptFile,{force:true}).catch(()=>{});
  }
 }
}
