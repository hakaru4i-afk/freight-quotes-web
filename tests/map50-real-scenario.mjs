import {fetchWithRetry} from './helpers/fetch-with-retry.mjs';
import assert from'node:assert/strict';import{readFile,writeFile}from'node:fs/promises';import{createHash,randomUUID}from'node:crypto';

async function clickRenderedGeocodeRetry(page,order,pointId){
 const stop=Date.now()+10000;
 do{
  const clicked=await page.evaluate(({order,pointId})=>{
   const root=document.querySelector('#task2-root');
   if(root?.querySelector('#t2-select')?.value!==order||root.getAttribute('aria-busy')==='true')return false;
   const forms=[...root.querySelectorAll('global-route-view .gv-geocode-form')].filter(form=>form.dataset.geoId===pointId);
   const [form]=forms;
   const details=form?.parentElement;
   if(forms.length!==1||details?.tagName!=='DETAILS')return false;
   const visible=element=>element?.isConnected&&element.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&element.getClientRects().length>0;
   if(!details.open){
    const summary=details.querySelector(':scope > summary');
    if(!visible(summary))return false;
    summary.click();
   }
   const button=form.querySelector('button[data-geo-retry]');
   if(!visible(button)||button.disabled||button.dataset.geoRetry!==pointId||
     button.textContent.trim()!=='Повторить геокодирование')return false;
   button.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
   if(!visible(button)||button.disabled)return false;
   button.click();
   return true;
  },{order,pointId});
  if(clicked)return;
  // Only retry a missing, hidden or stale control before clicking anything
  // that writes. An uncertain click or write must fail the scenario.
  await page.waitForTimeout(100);
 }while(Date.now()<stop);
 throw Error('MAP50_VISIBLE_GEOCODE_RETRY_CONTROL_TIMEOUT');
}

async function retryRenderedOwnerPoint(page,order,pointId){
 const [response]=await Promise.all([
  page.waitForResponse(r=>{
   if(!new URL(r.url()).pathname.endsWith('/api/task2')||r.request().method()!=='POST')return false;
   const body=r.request().postDataJSON();
   return body?.action==='geocode_retry'&&body.order===order&&body.pointId===pointId&&!body.queryText&&!body.candidateId;
  },{timeout:60000}),
  clickRenderedGeocodeRetry(page,order,pointId),
 ]);
 assert.equal(response.status(),200);
 await page.waitForTimeout(400);
}

export async function map50Scenario({page,actor,base,sessions,rec,report,evidenceDir}){
 const owner=JSON.parse(await readFile(evidenceDir+'/browser-results-owner.json','utf8')).roles[0],order=owner.createdOrder,winner=owner.selection.winnerActor;rec.mapOrder=order;
 async function api(who,path,body){const r=await fetchWithRetry(base+path+(path.includes('?')?'&':'?')+'forceFunctionRegion=eu-central-1',{method:body?'POST':'GET',headers:{Origin:'https://hakaru4i-afk.github.io','Content-Type':'application/json',...(who?{Authorization:'Bearer '+sessions[who]}:{})},body:body?JSON.stringify(body):undefined});return{status:r.status,data:await r.json()};}
 const detail=async who=>api(who,'/api/task2?order='+encodeURIComponent(order));let d=(await detail(actor)).data;
 await page.locator('.cabinet-sidebar nav a[href="#approved-shipments"]').first().evaluate(el=>el.click());await page.locator('#t2-select').selectOption(order,{timeout:60000});const map=page.locator('global-route-view').first();await map.waitFor({state:'visible',timeout:60000});
 if(actor==='owner'){
  const ordinaryMap50=process.env.QA_MAP50==='true'&&process.env.QA_NOV14_RAIL!=='true';
  for(const p of d.plannedGeocodes.owner.filter(p=>p.status!=='resolved')){
   if(ordinaryMap50){await retryRenderedOwnerPoint(page,order,p.id);continue;}
   const response=page.waitForResponse(r=>r.url().includes('/api/task2')&&r.request().method()==='POST'&&r.request().postDataJSON()?.action==='geocode_retry',{timeout:60000});const form=page.locator('.gv-geocode-form[data-geo-id="'+p.id+'"]');await form.locator('..').locator('summary').click();await form.getByRole('button',{name:'Повторить геокодирование',exact:true}).click();assert.equal((await response).status(),200);await page.waitForTimeout(400);
  }
  d=(await detail(actor)).data;
  for(const p of d.plannedGeocodes.owner.filter(p=>p.status==='ambiguous')){
   const candidate=p.candidates.find(c=>c.objectType==='station')||p.candidates[0];assert.ok(candidate);
   const form=page.locator('.gv-geocode-form[data-geo-id="'+p.id+'"]');await form.locator('..').locator('summary').click();await form.locator('[name="candidateId"]').selectOption(candidate.candidateId);await form.locator('[name="reason"]').fill('Synthetic confirmed station selection for MAP50');await form.locator('[name="confirmed"]').check();const saved=page.waitForResponse(r=>r.url().includes('/api/task2')&&r.request().method()==='POST'&&r.request().postDataJSON()?.candidateId===candidate.candidateId);await form.getByRole('button',{name:'Сохранить уточнение',exact:true}).click();assert.equal((await saved).status(),200);await page.waitForTimeout(500);
  }
  d=(await detail(actor)).data;
  const remaining=d.plannedGeocodes.owner.filter(p=>p.status!=='resolved');
  const [unresolved]=remaining;
  if(ordinaryMap50&&remaining.length===1&&
    unresolved.point_role==='origin'&&unresolved.status==='unavailable'&&unresolved.reason==='PROVIDER_CIRCUIT_OPEN'){
   const cooldownMs=30000;
   await page.waitForTimeout(cooldownMs);
   await retryRenderedOwnerPoint(page,order,unresolved.id);
   d=(await detail(actor)).data;
   const observed=d.plannedGeocodes.owner.find(p=>p.id===unresolved.id);
   assert.ok(observed,'The retried Owner origin must remain present in server readback');
   rec.ownerGeocodeCircuitRetry={role:'origin',cooldownMs,status:observed.status,reason:observed.reason??null};
  }
  assert.ok(d.plannedGeocodes.owner.every(p=>p.status==='resolved'));
  const p=d.plannedGeocodes.owner[0],before=p.original_text;
  for(const[body,status]of [[{queryText:'Беларусь, Шэньчжэнь',reason:'Synthetic country conflict for MAP50',confirmed:true},'not_found'],[{},'resolved']]){const r=await api('owner','/api/task2',{action:'geocode_retry',order,pointId:p.id,...body});assert.equal(r.status,200);assert.equal(r.data.result.status,status);}
  const checked=(await detail('owner')).data.plannedGeocodes.owner.find(q=>q.id===p.id);assert.equal(checked.original_text,before);
  rec.ownerGeocodes={count:d.plannedGeocodes.owner.length,allResolved:true,wrongCountryRejected:true,originalPreserved:true};return;
 }
 if(actor==='ved'){assert.equal(await map.locator('.gv-geocode-form').count(),0);await page.waitForFunction(()=>document.querySelector('global-route-view')?.routeSnapshot?.markers?.filter(p=>p.tracking).length===2);rec.map50ReadOnly={result:'PASS',points:d.points.length,mutationsAllowed:false};return;}
 assert.equal(actor,winner);if(!d.state.actual_departure){const form=page.locator('[data-t2-form="actual"]');await form.locator('[name="actual_departure"]').fill('2026-11-02T06:00');const saved=page.waitForResponse(r=>r.url().includes('/api/task2')&&r.request().method()==='POST'&&r.request().postDataJSON()?.fields?.actual_departure,{timeout:60000});await form.getByRole('button',{name:'Сохранить',exact:true}).click();assert.equal((await saved).status(),200);await page.waitForFunction(()=>document.querySelector('#task2-root')?.getAttribute('aria-busy')==='false');}
 const entries=[['Китай, Нинбо','2026-11-06T06:00'],['Беларусь, Брест','2026-11-13T06:00']];
 for(const[index,[where,date]]of entries.entries()){
  d=(await detail(actor)).data;if(d.points.length>index){assert.equal(d.points[index].location_text,where);const ids=d.points.map(p=>p.id);const replay=await api(actor,'/api/task2',{action:'save',order,fields:{location:where,location_date:d.points[index].observed_at}});assert.equal(replay.status,200);assert.deepEqual((await detail(actor)).data.points.map(p=>p.id),ids);continue;}
  const form=page.locator('[data-t2-form="weekly-point"]').first();await form.locator('[name="location"]').fill(where);await form.locator('[name="location_date"]').fill(date);
  const saved=page.waitForResponse(r=>r.url().includes('/api/task2')&&r.request().method()==='POST'&&r.request().postDataJSON()?.fields?.location===where,{timeout:60000});await form.getByRole('button',{name:'Сохранить',exact:true}).click();const response=await saved;assert.equal(response.status(),200);await page.waitForFunction(()=>document.querySelector('#task2-root')?.getAttribute('aria-busy')==='false');
  const first=(await detail(actor)).data.points;assert.equal(first.length,index+1);const retry=await api(actor,'/api/task2',response.request().postDataJSON());assert.equal(retry.status,200);const after=(await detail(actor)).data.points;assert.deepEqual(after.map(p=>p.id),first.map(p=>p.id),'Replay must preserve tracking identities');
 }
 d=(await detail(actor)).data;
 // No addresses, response bodies, or credentials in failure details.
 rec.offerGeocodeStatus=d.plannedGeocodes.offer.map(p=>({role:p.point_role,ordinal:p.ordinal,status:p.status,reason:p.reason??null,precision:p.precision??null}));
 assert.equal(d.points.length,2);assert.ok(d.points.every(p=>p.geocode.status==='resolved'&&Number.isFinite(p.geocode.lat)&&Number.isFinite(p.geocode.lon)));assert.ok(d.plannedGeocodes.owner.every(p=>p.status==='resolved'));assert.ok(d.plannedGeocodes.offer.every(p=>p.status==='resolved'));assert.ok(d.plannedGeocodes.offer.some(p=>p.precision==='facility'));assert.ok(d.plannedGeocodes.offer.some(p=>p.original_text===(actor==='carrierA'?'Китай, Шанхай':'Китай, Нинбо')));assert.ok(!d.plannedGeocodes.offer.some(p=>p.original_text===(actor==='carrierA'?'Китай, Нинбо':'Китай, Шанхай')));

 for(const[who,body,expected]of [[actor,{action:'location',location:'',date:d.points[1].observed_at},400],['ved',{action:'location',location:'Беларусь, Брест',date:d.points[1].observed_at},403],[actor,{action:'geocode_retry',pointId:d.points[1].geocode.geoPointId,queryText:'China, Shenzhen',confirmed:false,reason:'Synthetic missing confirmation'},400]]){const r=await api(who,'/api/task2',{order,...body});assert.equal(r.status,expected);}
 // Owner may administer tracking, but replaying an existing point must not change its identity or create a duplicate.
 const beforeOwnerReplay=(await detail(actor)).data.points;
 const ownerReplay=await api('owner','/api/task2',{action:'location',order,location:beforeOwnerReplay[1].location_text,date:beforeOwnerReplay[1].observed_at});
 assert.equal(ownerReplay.status,200,'Owner must be allowed to replay an existing tracking point');
 assert.equal(ownerReplay.data.already,true);
 assert.equal(ownerReplay.data.pointId,beforeOwnerReplay[1].id);
 const afterOwnerReplay=(await detail(actor)).data.points;
 assert.deepEqual(afterOwnerReplay,beforeOwnerReplay,'Owner replay must preserve the complete tracking history');
 for(const who of [actor==='carrierA'?'carrierB':'carrierA','supplier','supplierB']) {
  const denied=await api(who,'/api/task2',{action:'location',order,location:beforeOwnerReplay[1].location_text,date:beforeOwnerReplay[1].observed_at});
  assert.ok([403,404].includes(denied.status),'Unrelated role cannot mutate tracking: '+who);
 }
 assert.deepEqual((await detail(actor)).data.points,beforeOwnerReplay,'Denied actions must preserve history');
 const own=d.points[1].geocode.geoPointId,ownerPoint=d.plannedGeocodes.owner[0].id;
 for(const[who,body,expected]of [[actor,{pointId:ownerPoint},403],['ved',{pointId:own},403],[actor,{pointId:randomUUID()},403],[actor,{pointId:own,lat:0,lon:0},400]]){const r=await api(who,'/api/task2',{action:'geocode_retry',order,...body});assert.equal(r.status,expected);}
 for(const who of[actor==='carrierA'?'carrierB':'carrierA','supplier','supplierB',null])assert.ok([401,403,404].includes((await detail(who)).status));
 const snapshots=[];
 for(const size of[{width:1440,height:900},{width:390,height:844}]){await page.setViewportSize(size);for(const mode of['3d','2d']){await map.getByRole('button',{name:mode==='3d'?'3D-глобус':'2D-карта',exact:true}).click();await page.waitForFunction(({mode})=>document.querySelector('global-route-view')?.dataset.mode===mode,{mode});await map.locator(mode==='3d'?'.gv-stage-globe canvas':'.gv-stage-map.leaflet-container').waitFor({state:'visible',timeout:60000});await page.waitForTimeout(1000);const snapshot=await map.evaluate(el=>el.routeSnapshot);assert.ok(snapshot.stops.every(p=>p.position));assert.equal(snapshot.markers.filter(p=>p.tracking).length,2);assert.equal(snapshot.markers.find(p=>p.current).pointId,d.points[1].id);assert.equal(snapshot.markers.find(p=>p.current).observed_at,d.points[1].observed_at);assert.ok(await map.locator('.gv-distance').isVisible());assert.ok((await map.locator('.gv-current-caption').innerText()).includes(d.points[1].observed_at.slice(0,10)));assert.ok((await map.innerText()).includes('не GPS'));assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+4));snapshots.push(snapshot);const path=evidenceDir+'/map50-'+mode+'-'+size.width+'.png';await map.screenshot({path});(rec.mapScreenshots??=[]).push({path,sha256:createHash('sha256').update(await readFile(path)).digest('hex'),mode,...size});}}
 for(const s of snapshots)assert.deepEqual(s,snapshots[0]);
 let mutations=0;const count=req=>{if(req.method()==='POST'&&req.url().includes('/api/task2'))mutations++;};page.on('request',count);await page.reload({waitUntil:'domcontentloaded'});await page.getByText(/^(Выйти|Sign out|退出)$/).first().waitFor({timeout:60000});await page.locator('.cabinet-sidebar nav a[href="#approved-shipments"]').first().evaluate(el=>el.click());await page.locator('#t2-select').selectOption(order);await page.waitForFunction(()=>document.querySelector('global-route-view')?.routeSnapshot?.markers?.filter(p=>p.tracking).length===2,{timeout:60000});assert.deepEqual(await page.locator('global-route-view').first().evaluate(el=>el.routeSnapshot),snapshots[0]);assert.equal(mutations,0);page.off('request',count);

 const identity=s=>({stops:s.stops.map(p=>({label:p.label,position:p.position})),tracking:s.markers.filter(p=>p.tracking).map(p=>({pointId:p.pointId,lat:p.lat,lng:p.lng,observed_at:p.observed_at}))});
 // Exact accessible names follow global-view/view.mjs, including the Chinese space after 2D.
 rec.mapLocales=[];
 await page.route('**/qa-axe.min.js',route=>route.fulfill({path:process.env.AXE_CORE_PATH||'/tmp/freight-axe/node_modules/axe-core/axe.min.js',contentType:'text/javascript'}));
 for(const[lang,label,prefix,modeName]of [['ru','Русский','Последнее местонахождение груза','2D-карта'],['en','English','Last reported cargo location','2D map'],['zh','中文','货物最后报告位置','2D 地图']]){
  await page.setViewportSize({width:1440,height:900});await page.getByRole('button',{name:label,exact:true}).first().click();await page.waitForFunction(l=>document.documentElement.lang.startsWith(l),lang);await page.waitForFunction(p=>document.querySelector('global-route-view')?.routeSnapshot?.markers?.some(m=>m.current&&m.label.startsWith(p)),prefix);const currentMap=page.locator('global-route-view').first();await currentMap.getByRole('button',{name:modeName,exact:true}).click();await page.addScriptTag({url:new URL('./qa-axe.min.js',page.url()).href});
  for(const width of[1440,390]){await page.setViewportSize({width,height:width===390?844:900});await page.waitForTimeout(350);assert.deepEqual(identity(await currentMap.evaluate(el=>el.routeSnapshot)),identity(snapshots[0]));const axe=await page.evaluate(async()=>{const r=await window.axe.run(document.querySelector('global-route-view'),{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa']}});return{passes:r.passes.length,violations:r.violations.map(v=>({id:v.id,impact:v.impact,nodes:v.nodes.map(n=>n.target)}))}});if(lang==='en')assert.ok((await currentMap.locator('.gv-distance').innerText()).includes('Total distance:'));if(lang==='zh')assert.ok((await currentMap.locator('.gv-distance').innerText()).includes('总里程：'));rec.mapLocales.push({lang,width,axe});assert.equal(axe.violations.length,0,JSON.stringify(axe));const path=evidenceDir+'/map50-'+lang+'-'+width+'.png';await currentMap.screenshot({path});rec.mapScreenshots.push({path,sha256:createHash('sha256').update(await readFile(path)).digest('hex'),lang,width});}
 }
 rec.map50={result:'PASS',order,owner:d.plannedGeocodes.owner,offer:d.plannedGeocodes.offer,tracking:d.points.map(p=>({id:p.id,location_text:p.location_text,observed_at:p.observed_at,latitude:p.latitude,longitude:p.longitude,geocode:p.geocode})),route:snapshots[0],reloadPreserved:true,replayDeduplicated:true,negativeRoles:true,distancePanelVisible:true,mutationsAfterReload:0};await writeFile(evidenceDir+'/map50-server-readback.json',JSON.stringify(rec.map50,null,2)+'\n');
}
