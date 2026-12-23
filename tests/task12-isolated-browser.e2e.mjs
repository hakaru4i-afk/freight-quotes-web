import {qaQuoteValidity} from './helpers/qa-quote-validity.mjs';
import {task25,task25DeploymentFromReceipt} from '../scripts/release/locked-qa-task25.mjs';
import {fetchWithRetry} from './helpers/fetch-with-retry.mjs';
import {routeLifetime} from './helpers/route-lifetime.mjs';
import {qaApiOrigin, ownerCreateFixture, continuedOwnerCreate, publishSharedBrowserReport} from './helpers/qa-owner-create-fixture.mjs';
import {businessProof, priorOwnerCreate} from './helpers/task25-continuation.mjs';
import{map50Scenario}from'./map50-real-scenario.mjs';
import{addressedLogisticScenario}from'./addressed-logistic-real-scenario.mjs';
import {runActors,cabinetParallelism,verifyPrivateDenials} from './helpers/qa-parallel-actors.mjs';
import {businessReadScope,reviewedGroupOperation} from './helpers/qa-reviewed-browser-scope.mjs';
import {cabinetMatrix} from "./alignment-cabinet-matrix.mjs";
import {alignmentScenarios} from "./alignment-real-scenarios.mjs";
import {fixtureOrder,requireBusinessFixture,tenderCheck,browserRuntimeReceipt,isolatedHealthRequest,verifyBrowserHealth,task25BrowserHealthView,task25BrowserPairView} from './helpers/isolated-qa-acceptance.mjs';
/** Real local candidate UI + real isolated Edge API. No mocked server responses.
 * Node transports HTTPS with the environment CA and proxy; Chromium loads local
 * candidate assets. No TLS checks are disabled and no machine trust is changed.
 */
import {chromium} from 'playwright';
import {createServer} from 'node:http';
import {readFile,mkdir,writeFile,cp,mkdtemp,rm} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
async function revealForm(form){await form.waitFor({state:'attached',timeout:60000});const summary=form.locator('xpath=ancestor::details[1]/summary');if(await summary.count()&&await form.isHidden())await summary.click();}
const evidenceDir=process.env.QA_BROWSER_EVIDENCE_DIR||'reports/isolated-rc';
const map50=process.env.QA_MAP50==='true';
// Freeze source bytes before browser startup: a concurrent merge must never
// change a running test's HTML or assets underneath it.
assert.equal(execFileSync('git',['diff','--name-only','--diff-filter=U'],{encoding:'utf8'}).trim(),'','Resolve merge conflicts before QA');
const sourceTreeDirty=execFileSync('git',['diff','HEAD','--name-only','--','test'],{encoding:'utf8'}).trim().length>0;
if(process.env.QA_BROWSER_PUBLISHED==='true')assert.equal(sourceTreeDirty,false,'Commit runtime source before published QA');
const lockedCandidate=process.env.QA_LOCKED_FRONTEND_DIR;
const gitRoot=lockedCandidate||'.';
const gitSha=execFileSync('git',['-C',gitRoot,'rev-parse','HEAD'],{encoding:'utf8'}).trim();
if(lockedCandidate)assert.equal(execFileSync('git',['-C',gitRoot,'status','--porcelain','--','test'],{encoding:'utf8'}).trim(),'');
const frozenSource=await mkdtemp('/tmp/freight-browser-source-');
await cp(resolve(gitRoot,'test'),resolve(frozenSource,'test'),{recursive:true});
const qaRun=process.env.QA_ISOLATED_RUN||'rc20261110';
assert.ok(['rc20261110','carrier124nov18'].includes(qaRun),'Unapproved QA target');
const qaFunction='freight-api-qa-'+qaRun;
const metadata=qaRun==='carrier124nov18'
 ? {isolatedQaFunction:qaFunction,isolatedQaVersion:9,isolatedQaBundleSha256:'b938d85da685f5ab931877647483a5e209cdc021aef2550e7265fd4ce83e91db',isolatedQaSourceCommit:'09d20b01feca07bfc6c9d82e2068cb3ffac9ed0c'}
 : JSON.parse(await readFile(resolve(frozenSource,'test/build-info.json'),'utf8')).stabilizationQa20261110;
// An isolated backend candidate can be verified before changing published metadata.
const proofFile=process.env.QA_BROWSER_BACKEND_PROOF_FILE;
const runtime=proofFile?JSON.parse(await readFile(proofFile,'utf8')):undefined;
const dedicated=process.env.QA_TASK25_ROUTE==='true';
const apiDeploymentId=dedicated?task25DeploymentFromReceipt(runtime):undefined;
if(dedicated){
 assert.equal(qaRun,task25.gatewayRun,'TASK25_BROWSER_GATEWAY_ALIAS_REQUIRED');
}
const actualFunction=dedicated?task25.api:qaFunction;
if(runtime){
 const proof=runtime;
 if(lockedCandidate)assert.equal(proof.frontendSha,gitSha);
 assert.equal(proof.function,actualFunction);assert.ok(Number.isInteger(proof.version)&&proof.version>0);assert.match(proof.bundle,/^[a-f0-9]{64}$/);assert.match(proof.sourceCommit,/^[a-f0-9]{40}$/);
 Object.assign(metadata,{isolatedQaVersion:proof.version,isolatedQaBundleSha256:proof.bundle,isolatedQaSourceCommit:proof.sourceCommit});
}
if(lockedCandidate&&process.env.QA_BROWSER_PUBLISHED==='true'){
 assert.ok(runtime?.activeRuntimePair,'ATTESTED_BROWSER_RUNTIME_RECEIPT_REQUIRED');
 // Add only the attested generated file to the private frozen copy, not Git.
 await writeFile(resolve(frozenSource,'test/active-runtime-pair.json'),browserRuntimeReceipt(frozenSource,runtime,gitSha),{flag:'wx'});
}
assert.equal(metadata.isolatedQaFunction,qaFunction);
assert.ok(Number.isInteger(metadata.isolatedQaVersion)&&metadata.isolatedQaVersion>0);
assert.match(metadata.isolatedQaBundleSha256,/^[a-f0-9]{64}$/);
const phase=process.env.QA_BROWSER_SMOKE==='true'?'cabinet-smoke':process.env.QA_BROWSER_MATRIX_RETRY==='true'?'matrix-retry':process.env.QA_BROWSER_MODE_MATRIX==='true'?'mode-matrix':process.env.QA_NOV14_PHASE?'nov14-'+process.env.QA_NOV14_PHASE:process.env.QA_MAP_GEOCODES==='true'?'map50':process.env.QA_BROWSER_LOGISTIC_SECURITY==='true'?'logistic-security':process.env.QA_BROWSER_ALIGNMENT==='true'?'alignment':process.env.QA_BROWSER_CREATE==='true'?'create':process.env.QA_BROWSER_SELECT==='true'?'select':process.env.QA_BROWSER_ACCEPT==='true'?'accept':process.env.QA_BROWSER_TRACK==='true'?'tracking':process.env.QA_BROWSER_LOGISTIC_DOCUMENT==='true'?'logistic-document':process.env.QA_BROWSER_VED_VERIFY==='true'?'ved-verify':process.env.QA_BROWSER_VED_WORK==='true'?'ved-work':process.env.QA_BROWSER_EXECUTION==='true'?'execution':process.env.QA_BROWSER_BID==='true'?'bid-'+(['csv','xlsx'].includes(process.env.QA_BROWSER_IMPORT)?process.env.QA_BROWSER_IMPORT:'manual'):'cabinet-read';
const root=frozenSource,base='https://ibclzdkxiozbzmniiygv.supabase.co/functions/v1/'+qaFunction;
// Direct readback/replay must use the same isolated region as the published browser transport.
// Do not retry mutations or accept non-200 responses: replay idempotency is an actual assertion.
const directQaUrl=path=>{assert.ok(path.startsWith('/api/'));const url=new URL(base+path);url.searchParams.set('forceFunctionRegion','eu-central-1');return url.href;};
const directQaFetch=(path,{headers,...options}={})=>{
 const requestHeaders=new Headers(headers);
 requestHeaders.set('Origin',qaApiOrigin);
 return fetchWithRetry(directQaUrl(path),{...options,headers:requestHeaders,redirect:'error'});
};
const sessions=JSON.parse(await readFile(process.env.QA_SESSIONS_FILE||'/tmp/freight-rc20261110-private/sessions.json','utf8'));
const mime={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg'};
const server=createServer(async(req,res)=>{const path=new URL(req.url,'http://localhost').pathname;const file=resolve(root,'.'+(path==='/test/'?'/test/index.html':path));if(!file.startsWith(root+'/test/')){res.writeHead(403).end();return;}try{res.writeHead(200,{'Content-Type':mime[extname(file)]||'application/octet-stream'});res.end(await readFile(file));}catch{res.writeHead(404).end();}});
await new Promise(done=>server.listen(0,'127.0.0.1',done));const published=process.env.QA_BROWSER_PUBLISHED==='true';
const origin=dedicated?new URL(task25.browserSite).origin:published?'https://hakaru4i-afk.github.io':'http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({headless:true,args:map50?['--use-angle=swiftshader','--enable-unsafe-swiftshader']:[]});const report={frontendSha:gitSha,runId:process.env.GITHUB_RUN_ID,runAttempt:process.env.GITHUB_RUN_ATTEMPT,backendFunction:actualFunction,backendVersion:metadata.isolatedQaVersion,backendBundle:metadata.isolatedQaBundleSha256,backendSourceCommit:metadata.isolatedQaSourceCommit||metadata.backendSourceCommit,startedAt:new Date().toISOString(),apiDeploymentId,sourceSite:dedicated?task25.browserSite:published?'https://hakaru4i-afk.github.io/freight-quotes-web/test/':origin,frontendTransport:dedicated?'RUNNER_FROZEN_GIT':'PUBLISHED_PAGES',servedAssetHashes:{},sourceAssets:{},environment:'isolated-qa-'+qaRun,transport:'TLS_VERIFIED_REAL_HTTP',sourceTreeDirty,immutableSource:true,mocks:false,roles:[],calls:[]};
await mkdir(evidenceDir,{recursive:true});
const html=await readFile(resolve(root,'test/index.html'),'utf8');
for(const name of new Set([...html.matchAll(/(?:src|href)="\.\/([^"?]+)(?:\?[^"]*)?"/g)].map(m=>m[1]))){report.sourceAssets[name]=createHash('sha256').update(await readFile(resolve(root,'test',name))).digest('hex');}

const openContexts=new Map();
async function installTransport(context,transport){
 const life=routeLifetime(transport);
 openContexts.set(context,life);
 await context.route('**/*',life.routeHandler);
}
async function closeContext(context){
 const life=openContexts.get(context);
 if(!life)return;
 try{await life.close(()=>context.close());}finally{openContexts.delete(context);}
}
const actors=(process.env.QA_BROWSER_ACTORS||'owner,carrierA,carrierB,ved,logistic,supplier,supplierB,designer,content,purchasing,certification').split(',');
// Parallelize the independent locale/layout matrix only. Keep mutation chains
// and all other diagnostics sequential. Each actor owns its context and files.
const reviewedConcurrency=cabinetParallelism(process.env,phase,actors);
if(phase==='cabinet-smoke')assert.equal(reviewedConcurrency,2,'QA_SMOKE_REVIEWED_MODE_REQUIRED');
// Two independent read-only groups share a two-context total budget.
const actorConcurrency=phase==='cabinet-smoke'&&process.env.QA_READ_ONLY_GROUP_PARALLEL==='true'?1:reviewedConcurrency;
const reviewedGroup=process.env.QA_REVIEWED_BROWSER_GROUP||(phase==='cabinet-smoke'?'CABINET_READ':null);
let modeOrders=[];
if(reviewedGroup){
 if(reviewedGroup==='CABINET_READ')assert.equal(phase,'cabinet-smoke');
 else{
  assert.ok(['MODE_MATRIX','TENDER_PDF'].includes(reviewedGroup));
  assert.deepEqual(actors,reviewedGroup==='MODE_MATRIX'?['carrierA']:['owner']);
  assert.equal(phase,reviewedGroup==='MODE_MATRIX'?'mode-matrix':'cabinet-read');
  if(reviewedGroup==='TENDER_PDF')assert.equal(process.env.QA_BROWSER_TENDER,'true');
  const source=businessProof(evidenceDir,{runId:report.runId,runAttempt:report.runAttempt,runtime});
   const scope=businessReadScope(source.report,source.identity);
  modeOrders=scope.modeOrders;
  report.reviewedFixtureOrders=reviewedGroup==='MODE_MATRIX'?modeOrders:[scope.tenderOrder];
 }
 report.reviewedGroup=reviewedGroup;
 report.suppressedWrites=0;
}

// The Owner draft-editor workload and the following private-denial workload
// share the isolated Edge worker pool. Give the pool a quiet interval without
// changing actors, assertions, the exact candidate pair or response codes.
if(phase==='alignment'&&process.env.QA_BROWSER_PRIVATE_DENIALS==='true'){
 console.log('QA_STAGE_COOLDOWN_MS',15000);
 await new Promise(resolve=>setTimeout(resolve,15000));
}
console.log('QA_ACTOR_CONCURRENCY',actorConcurrency,actors.length);
try{await runActors(actors,async actor=>{
 const rec={actor,status:'RUNNING',viewports:[]};report.roles.push(rec);
 const context=await browser.newContext({viewport:{width:1440,height:900}});const errors=[];
 rec.contextOpenedMs=performance.now();
 await context.addInitScript(({token})=>{if(window.top===window&&/^https?:$/.test(location.protocol))localStorage.setItem('freight-staging-ibclzdkxiozbzmniiygv-session-persistent-v1',token);},{token:sessions[actor]});
 const realTransport=async route=>{
  const req=route.request(),url=new URL(req.url());
  if(url.hostname==='ooclsrndeygojtofuyte.supabase.co')throw Error('PRODUCTION_REQUEST_BLOCKED');
  const path=url.hostname==='ibclzdkxiozbzmniiygv.supabase.co'
   ?url.pathname.replace(/^\/functions\/v1\/freight-api(?:-qa-[a-z0-9]+)?(?=\/api\/)/,'')
   :url.origin===origin?url.pathname:null;
  const apiPath=path?.startsWith('/api/')?path:null;
  if(apiPath){
   if(req.method()==='OPTIONS'){await route.fulfill({status:204,headers:{'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,PATCH,OPTIONS','access-control-allow-credentials':'true'}});return;}
   let operation;
   if(reviewedGroup){
    let body;
    if(req.method()==='POST'){try{body=req.postDataJSON();}catch{}}
    operation=reviewedGroupOperation(reviewedGroup,{method:req.method(),path,body,modeOrders,dedicated});
    if(operation==='suppress'){report.suppressedWrites++;await route.abort('blockedbyclient');return;}
    if(operation==='deny'){
     if(reviewedGroup==='TENDER_PDF'&&req.method()==='POST'&&path==='/api/task2'){
      const action=['geocode_route','geocode_retry'].find(value=>value===body?.action)||'other';
      console.log('QA_TENDER_BLOCKED_TASK2_ACTION',action);
     }
     throw Error('QA_UNREVIEWED_GROUP_MUTATION:'+reviewedGroup+':'+req.method()+':'+path);
    }
   }
   const start=Date.now(),headers={...req.headers(),origin:qaApiOrigin};delete headers.host;delete headers['content-length'];
   let r;try{r=await fetchWithRetry(base+path+url.search,{method:req.method(),headers,body:['GET','HEAD'].includes(req.method())?undefined:req.postDataBuffer()});}catch(error){report.calls.push({actor,path,method:req.method(),status:null,durationMs:Date.now()-start,error:'REAL_HTTP_TRANSPORT_FAILED'});await route.abort('timedout');return;}
   const body=Buffer.from(await r.arrayBuffer());const chatOperation=path==='/api/chats'&&req.method()==='POST'&&req.headers()['content-type']?.includes('multipart/form-data')?'send':undefined;report.calls.push({actor,path,method:req.method(),status:r.status,requestId:r.headers.get('x-freight-request-id'),durationMs:Date.now()-start,requestedRegion:url.searchParams.get('forceFunctionRegion'),actualRegion:r.headers.get('x-sb-edge-region'),...(chatOperation?{chatOperation}:{}),...(operation?{reviewedOperation:operation}:{})});
   const out=Object.fromEntries(r.headers);delete out['content-encoding'];delete out['content-length'];out['access-control-allow-origin']=origin;out['access-control-allow-credentials']='true';
   await route.fulfill({status:r.status,headers:out,body});return;
  }
  if(published&&url.origin===origin&&url.pathname.startsWith('/freight-quotes-web/test/')){
   const r=await fetchWithRetry(url.href,{redirect:'error',cache:'no-store'});const bytes=Buffer.from(await r.arrayBuffer());
   const name=decodeURIComponent(url.pathname.slice('/freight-quotes-web/test/'.length))||'index.html';
   if(r.ok){const local=resolve(root,'test',name);assert.ok(local.startsWith(root+'/test/'));if(lockedCandidate||/\.(?:html|js|mjs|css|svg|ttf|png)$/.test(name)||name==='build-info.json')assert.deepEqual(bytes,await readFile(local),'Published asset differs: '+name);report.servedAssetHashes[name]=createHash('sha256').update(bytes).digest('hex');}
   const headers=Object.fromEntries(r.headers);delete headers['content-encoding'];delete headers['content-length'];
   // Hash and compare the raw receipt above; only the frozen browser gets an alias view.
   let body=bytes;
   if(dedicated&&r.ok&&name==='active-runtime-pair.json'){
    body=Buffer.from(JSON.stringify(task25BrowserPairView(JSON.parse(bytes.toString('utf8')),runtime)));
    headers['x-freight-qa-presentation']='gateway-alias';
   }
   await route.fulfill({status:r.status,headers,body});return;
  }
  if(isolatedHealthRequest(url.href,req.method(),qaFunction)){
   // Read the actual isolated public health endpoint, without browser credentials.
   const r=await fetchWithRetry(url.href,{redirect:'error',cache:'no-store'});
   assert.equal(r.status,200,'ISOLATED_BROWSER_HEALTH_HTTP');
   const raw=Buffer.from(await r.arrayBuffer()),health=JSON.parse(raw.toString('utf8'));
   const headers=Object.fromEntries(r.headers);delete headers['content-encoding'];delete headers['content-length'];headers['access-control-allow-origin']=origin;
   let body=raw;
   if(dedicated){
    body=Buffer.from(JSON.stringify(task25BrowserHealthView(health,runtime)));
    headers['x-freight-qa-presentation']='gateway-alias';
   }else verifyBrowserHealth(health,runtime);
   await route.fulfill({status:r.status,headers,body});return;
  }
  if(map50&&url.hostname==='router.project-osrm.org'&&url.pathname.startsWith('/route/v1/driving/')&&req.method()==='GET'){
   try{const r=await fetchWithRetry(url.href,{});const bytes=Buffer.from(await r.arrayBuffer());(report.externalRoutes??=[]).push({provider:'OSRM',status:r.status,realHttp:true,authorizationForwarded:false});await route.fulfill({status:r.status,contentType:'application/json',body:bytes});}catch{await route.abort('timedout');}return;
  }
  if(url.origin===origin||['data:','blob:'].includes(url.protocol)){await route.continue();return;}
  await route.abort();
 };await installTransport(context,realTransport);
 const createPublicPage=async()=>{const ctx=await browser.newContext({viewport:{width:1366,height:768}});await installTransport(ctx,realTransport);const anonymous=await ctx.newPage();anonymous.on('pageerror',e=>errors.push(e.message));await anonymous.goto(origin+(published?'/freight-quotes-web/test/':'/test/')+'#lw-partners',{waitUntil:'domcontentloaded'});return{page:anonymous,close:()=>closeContext(ctx)};};
 const page=await context.newPage();const consoleErrors=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error'){let value=m.text();for(const token of Object.values(sessions))value=value.replaceAll(token,'[REDACTED_SESSION]');consoleErrors.push(value.slice(0,1500));}});
 try{
  await page.goto(origin+(published?'/freight-quotes-web/test/':'/test/'),{waitUntil:'domcontentloaded'});
  await page.getByText(/^(Выйти|Sign out|退出)$/).first().waitFor({timeout:60000});
  rec.dom=await page.evaluate(()=>[...document.querySelectorAll('main,section,[class*=workspace],[class*=cabinet]')].slice(0,35).map(x=>({tag:x.tagName,cls:x.className,section:x.getAttribute('data-section'),role:x.getAttribute('data-cabinet-role')})));
  await writeFile(evidenceDir+'/'+actor+'-dom.json',JSON.stringify(rec.dom,null,2));
  if(process.env.QA_FQ_R01_BROWSER==='true'){
   assert.ok(['owner','carrierB'].includes(actor));assert.equal(published,true);
   const fixture=JSON.parse(await readFile('reports/isolated-rc/fq-r01-acceptance.json','utf8'));
   assert.equal(fixture.result,'PASS');assert.equal(fixture.runId,process.env.GITHUB_RUN_ID);assert.equal(fixture.runAttempt,process.env.GITHUB_RUN_ATTEMPT);
   assert.equal(fixture.frontendSha,gitSha);assert.equal(fixture.runtime.backendSha,runtime.backendSha);
   const order=fixture.order;assert.match(order,/^QA-CI-\d+-FQ-R01-[A-F0-9]{8}$/);
   await page.locator('.cabinet-sidebar nav a[href="#approved-shipments"]').first().evaluate(el=>el.click());
   await page.locator('#t2-select').selectOption(order,{timeout:60000});
   await page.waitForFunction(()=>document.querySelector('#task2-root')?.getAttribute('aria-busy')==='false');
   await page.getByText('Ставка победителя',{exact:true}).waitFor({state:'visible',timeout:60000});
   const history=page.locator('[data-t2-assignment-history]');
   if(actor==='owner'){
    // Historical panel is read-only and contains the previous assignment.
    if(!await history.count()){
     const tab=page.locator('[data-t2-tab="history"]');
     await tab.click({timeout:30000});
    }
    await history.waitFor({state:'visible',timeout:60000});
    const previous=history.locator('details').filter({hasText:'rc20261110-carriera'}).first();
    await previous.locator('summary').click();
    assert.ok(await previous.getByText('Контрольные точки',{exact:true}).isVisible());
    assert.ok(await previous.getByText(/Brest/).first().isVisible());
    assert.equal(await previous.locator('button,input,select,textarea,[data-t2-action]').count(),0);
   }else{
    assert.equal(await history.count(),0);
    assert.equal(await page.locator('#task2-root').getByText('rc20261110-carriera',{exact:false}).count(),0);
   }
   rec.fqR01={order,role:actor,historyVisible:actor==='owner',readOnly:true,actualPublishedUi:true};
  }
  if(process.env.QA_BROWSER_LOGISTIC_SECURITY==='true'&&actor==='logistic')await addressedLogisticScenario({page,rec,base,sessions});
  if(process.env.QA_OWNER_REGISTERS==='true')await (await import('./nov14-owner-registers-real.mjs')).ownerRegistersScenario({page,actor,base,sessions,rec,report,evidenceDir});
  if(process.env.QA_NOV14_PHASE)await (await import('./nov14-real-scenario.mjs')).nov14Scenario({page,actor,base,sessions,rec,report,evidenceDir});
  if(process.env.QA_MAP_GEOCODES==='true')await map50Scenario({page,actor,base,sessions,rec,report,evidenceDir});
  if(process.env.QA_BROWSER_CREATE==='true'&&actor==='owner'){
   const order=process.env.QA_MAP_ORDER||'QA-UI-'+Date.now();rec.createdOrder=order;
   const nav=page.locator('.cabinet-sidebar nav a[href="#create-request"]').first();await nav.evaluate(el=>el.click());
   const panel=page.locator('.cabinet-panel[data-section="create-request"]');await panel.waitFor({state:'visible'});
   await panel.locator('input[aria-label="Номер заказа *"]').fill(order);
   const fields=panel.locator('fieldset.request-owner-fields');
   const incompletePublish=panel.getByRole('button',{name:/Опубликовать и уведомить/});
   assert.equal(await incompletePublish.isEnabled(),false,'Number alone cannot enable publication');
   await fields.locator('input[type="datetime-local"]').fill('2026-12-15T12:00');
   assert.equal(await incompletePublish.isEnabled(),false,'Number and deadline cannot publish without mandatory shipment fields');
   await panel.locator('textarea[placeholder^="Например, 5324"]').fill('910001, 910002');
   rec.requiredFieldUiValidation={numberOnlyDisabled:true,numberAndDeadlineDisabled:true,publishedUi:true};
   for(const [selector,value] of [['input[placeholder^="Что перевозим"]','Synthetic browser shipment'],['input[placeholder^="Имя, телефон"]','Synthetic QA sender'],['input[placeholder^="Страна, город, адрес склада"]',process.env.QA_NOV14_RAIL==='true'?'Китай, Нинбо':map50?'Китай, Шеньчжэнь':'Brest, Belarus'],['input[placeholder^="Например, 1250"]','1250'],['input[placeholder^="Страна, город, адрес доставки"]',map50?'Беларусь, Минск, Колядичи':'Minsk, Belarus'],['input[placeholder^="Например, 8,4"]','12.5'],['input[placeholder^="Наименование, упаковка"]','Synthetic QA cargo']])await fields.locator(selector).fill(value);
   await fields.locator('select').first().selectOption('EXW');await fields.locator('select').nth(1).selectOption('no');
    await fields.locator('input[name="incoterm_place"]').fill('Brest warehouse · synthetic QA');
    await fields.locator('input[name="supplier_order_number"]').fill('QA-PI-'+order);
    assert.equal(await fields.locator('input[name="incoterm_place"]').inputValue(),'Brest warehouse · synthetic QA');
   await fields.locator('input[type="date"]').fill(map50?'2026-11-01':'2026-12-05');
   // Synthetic fixtures use a short real intake window, never a changed server clock.
   const intakeDeadline=new Date(Date.now()+3*60000+3*3600000).toISOString().slice(0,16);
   await fields.locator('input[type="datetime-local"]').fill(intakeDeadline);
   const files=panel.locator('input[type="file"]');rec.fileInputs=await files.count();
   const uploaded=page.waitForResponse(r=>r.url().includes('/api/documents')&&r.request().method()==='POST',{timeout:60000});
   await files.last().setInputFiles({name:'qa-browser.txt',mimeType:'text/plain',buffer:Buffer.from('Synthetic browser upload\n')});
   const upload=panel.getByRole('button',{name:/Загрузить/}).first();if(await upload.count())await upload.click();
   assert.equal((await uploaded).status(),200,'Real browser file upload failed');
   const publish=panel.getByRole('button',{name:/Опубликовать и уведомить/});
   const saved=page.waitForResponse(r=>r.url().includes('/api/requests')&&r.request().method()==='POST',{timeout:60000});await publish.click({timeout:60000});
   const r=await saved;assert.equal(r.status(),200);const result=await r.json();assert.equal(result.recipients,2);rec.publication={http:200,round:result.round,recipients:2};
   const readback=await fetchWithRetry(base+'/api/requests?order='+encodeURIComponent(order)+'&forceFunctionRegion=eu-central-1',{headers:{Origin:'https://hakaru4i-afk.github.io',Authorization:'Bearer '+sessions.owner},redirect:'error'});
    assert.equal(readback.status,200,'POST publication must be readable through the same isolated API');
    const payload=await readback.json(),stored=payload.request;
    assert.equal(stored?.order_code,order,'GET /api/requests returned a different request');
    assert.equal(stored.round_id,result.round,'GET /api/requests returned a different publication round');
    assert.ok(typeof stored.registration_no==='string','API_CONTRACT_REGISTRATION_MISSING: canonical GET /api/requests must return the trigger-assigned number, not a client-generated placeholder');
    assert.match(stored.registration_no,/^TR-\d{2}-\d{6}$/,'GET /api/requests returned an invalid canonical registration number');
    assert.deepEqual(stored.bitrix_task.split(/[,;\s]+/).filter(Boolean),['910001','910002']);
    rec.publication.registrationNumber=stored.registration_no;rec.publication.registrationReadbackRequestId=readback.headers.get('x-freight-request-id');rec.publication.bitrixNumbers=2;
  }
  if(process.env.QA_BROWSER_BID==='true'&&['carrierA','carrierB'].includes(actor)){
   const quoteValidity=qaQuoteValidity();
   const previous=JSON.parse(await readFile(evidenceDir+'/browser-results-owner.json','utf8'));const order=previous.roles[0].createdOrder;rec.bidOrder=order;
   await page.locator('.cabinet-sidebar nav a[href="#carrier-orders"]').first().evaluate(el=>el.click());
   const card=page.locator('article.carrier-request').filter({hasText:order}).first();await card.waitFor({state:'visible',timeout:60000});
   await card.locator('a[href*="quote"]').first().click();
   const form=page.locator('form').filter({has:page.locator('input[name="carrier"]')});
   await revealForm(form);await form.waitFor({state:'visible',timeout:120000});
   await form.locator('input[name="carrier"]').fill('Synthetic browser carrier');await form.locator('input[name="contact"]').fill('Synthetic QA contact');
   const v=form.locator('fieldset.quote-variant').first();
   await v.locator('input[aria-label="Общая ставка за партию"]').fill('1550');await v.locator('select[aria-label="Валюта"]').selectOption('USD');
   await v.locator('select[name$=".mode"]').selectOption({label:process.env.QA_NOV14_RAIL==='true'?'ЖД':'Авто'});await v.locator('input[name$=".pickup"]').fill(map50?'2026-11-02':'2026-12-05');await v.locator('input[name$=".days"]').fill(process.env.QA_NOV14_RAIL==='true'?'65':'21');
   await v.locator('input[name$=".incotermPlace"]').fill(process.env.QA_NOV14_RAIL==='true'?'Китай, Пекин, станция Beijing Railway Station':map50?'Китай, Шэньчжэнь, порт Yantian':'Brest warehouse');
   if(map50)await v.locator('textarea[name$=".waypoints"]').fill(process.env.QA_NOV14_RAIL==='true'?'Россия, Забайкальск, станция Забайкальск':(actor==='carrierA'?'Китай, Шанхай':'Китай, Нинбо')+'\nБеларусь, Брест');await v.locator('select[name$=".insurance"]').selectOption({label:'Включено'});
   await v.locator('input[name$=".validUntil"]').fill(quoteValidity.iso);await v.locator('textarea[name$=".includes"]').fill('Transport and documents');await v.locator('textarea[name$=".extras"]').fill('No extras');
   if(process.env.QA_BROWSER_IMPORT==='xlsx'){
    const downloaded=page.waitForEvent('download');
    await form.getByRole('button',{name:'Скачать Excel-шаблон',exact:true}).click();
    const download=await downloaded;const bytes=await readFile(await download.path());
    assert.equal(bytes.subarray(0,2).toString(),'PK','A real XLSX archive must be exported');
    await v.locator('input[aria-label="Общая ставка за партию"]').fill('1');
    const before=report.calls.filter(c=>c.path==='/api/quote'&&c.method==='POST').length;
    const dialogs=[];page.on('dialog',async dialog=>{dialogs.push({type:dialog.type(),message:dialog.message()});await dialog.accept();});
    await form.locator('input[type="file"][accept^=".xlsx,.csv"]').setInputFiles({name:'qa-roundtrip.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:bytes});
    await page.waitForFunction(()=>[...document.querySelectorAll('input[aria-label="Общая ставка за партию"]')].some(e=>e.value==='1550'));
    assert.equal(report.calls.filter(c=>c.path==='/api/quote'&&c.method==='POST').length,before,'Import must not submit a quote');
    assert.ok(dialogs.some(d=>d.type==='confirm'),'Actual import preview must be confirmed');
    rec.workbookImport={status:'PASS',format:'xlsx',bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex'),previewConfirmed:true,importDidNotSubmit:true,amountRestored:'1550'};
   }
   if(process.env.QA_BROWSER_IMPORT==='csv'){
    const dialogs=[];page.on('dialog',async dialog=>{dialogs.push({type:dialog.type(),message:dialog.message()});await dialog.accept();});
    const amount=v.locator('input[aria-label="Общая ставка за партию"]');await amount.fill('1');
    const upload=form.locator('input[type="file"][accept^=".xlsx,.csv"]');
    rec.csvFieldNames=await form.locator('input[name],select[name],textarea[name]').evaluateAll(xs=>xs.map(x=>x.name));rec.csvDialogs=dialogs;
    const names=await Promise.all(['amount','validUntil','insurance'].map(key=>v.locator('[name$=".'+key+'"]').getAttribute('name')));
    const invalid=Buffer.from(names.slice(0,2).join(';')+'\n1550;31.02.2026\n');
    await upload.setInputFiles({name:'qa-invalid.csv',mimeType:'text/csv',buffer:invalid});
    await page.waitForFunction(()=>document.querySelector('input[type="file"][accept^=".xlsx,.csv"]').value==='');
    assert.equal(await amount.inputValue(),'1','Invalid date must reject the entire import');
    assert.ok(dialogs.some(d=>d.type==='alert'&&/дата/i.test(d.message)),'Invalid date needs an actionable message: '+JSON.stringify(dialogs));
    const before=report.calls.filter(c=>c.path==='/api/quote'&&c.method==='POST').length;
    // Each imported row replaces one whole variant; supply all already filled fields,
    // rather than expecting the three-column fixture to retain omitted values.
    const filled=await v.locator('input[name],select[name],textarea[name]').evaluateAll(xs=>xs.filter(x=>!x.disabled&&!x.readOnly&&!['file','hidden','checkbox','radio','button'].includes(x.type)&&x.value.trim()!=='').map(x=>[x.name,x.value]));
    const cells=new Map(filled);cells.set(names[0],'1550');cells.set(names[1],quoteValidity.csv);cells.set(names[2],'ВКЛЮЧЕНО');
    const csvCell=x=>'"'+String(x).replaceAll('"','""')+'"';
    const bytes=Buffer.from('\uFEFF'+[...cells.keys()].map(csvCell).join(';')+'\r\n'+[...cells.values()].map(csvCell).join(';')+'\r\n');
    await upload.setInputFiles({name:'qa-valid.csv',mimeType:'text/csv',buffer:bytes});
    await page.waitForFunction(()=>document.querySelector('input[aria-label="Общая ставка за партию"]').value==='1550');
    assert.equal(await v.locator('input[name$=".validUntil"]').inputValue(),quoteValidity.iso);
    assert.equal(report.calls.filter(c=>c.path==='/api/quote'&&c.method==='POST').length,before);
    assert.ok(dialogs.some(d=>d.type==='confirm'));
    rec.csvImport={status:'PASS',utf8Bom:true,invalidDateRejectedAtomically:true,previewConfirmed:true,importDidNotSubmit:true,sha256:createHash('sha256').update(bytes).digest('hex')};
   }
   await form.locator('input[type="checkbox"][required]').check();
   const invalidFields=await form.locator(':invalid').evaluateAll(xs=>xs.filter(x=>x.name).map(x=>({name:x.name,message:x.validationMessage})));
   assert.deepEqual(invalidFields,[],'QA_QUOTE_FIXTURE_INVALID_BEFORE_SUBMISSION');
   const sent=page.waitForResponse(r=>r.url().includes('/api/quote')&&r.request().method()==='POST',{timeout:60000});await form.getByRole('button',{name:/Отправить все варианты/}).click();
   const r=await sent;assert.equal(r.status(),200);rec.quote={http:200};
   const check=await directQaFetch('/api/carrier',{headers:{Origin:'https://hakaru4i-afk.github.io',Authorization:'Bearer '+sessions[actor]}});assert.equal(check.status,200,'Quote readback must succeed');const saved=await check.json();assert.ok(saved.bids.some(b=>b.order_code===order&&Number(b.amount)===1550));rec.quote.readbackVerified=true;
   if(map50){const replay=await directQaFetch('/api/quote',{method:'POST',headers:{Origin:'https://hakaru4i-afk.github.io','Content-Type':'application/json',Authorization:'Bearer '+sessions[actor]},body:JSON.stringify(r.request().postDataJSON())});assert.equal(replay.status,200,'Unchanged bid replay must be accepted');const repeatRead=await directQaFetch('/api/carrier',{headers:{Origin:'https://hakaru4i-afk.github.io',Authorization:'Bearer '+sessions[actor]}});assert.equal(repeatRead.status,200,'Replay readback must succeed');const again=await repeatRead.json();assert.deepEqual(again.bids.filter(b=>b.order_code===order).map(b=>b.id),saved.bids.filter(b=>b.order_code===order).map(b=>b.id));rec.quote.replayPreservedIds=true;}

  }
  if((process.env.QA_BROWSER_LOGISTIC_DOCUMENT==='true'||process.env.QA_BROWSER_LOGISTIC_COMPLETE_ONLY==='true')&&actor==='logistic'){
   const owner=JSON.parse(await readFile(evidenceDir+'/browser-results-owner.json','utf8')).roles[0];const order=owner.createdOrder;rec.bidOrder=order;
   const api=async(id,path,body)=>{const r=await fetchWithRetry(base+path+(path.includes('?')?'&':'?')+'forceFunctionRegion=eu-central-1',{method:body?'POST':'GET',headers:{Origin:'https://hakaru4i-afk.github.io',Authorization:'Bearer '+sessions[id],...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});return{status:r.status,data:await r.json()};};
   const snapshot=await api('logistic','/api/task2?order='+encodeURIComponent(order));assert.equal(snapshot.status,200);const tasks=snapshot.data.tasks.filter(t=>t.task_type==='ved_request_logistic'&&t.assigned_login===qaRun+'-logistic'&&t.status==='open');assert.equal(tasks.length,1);const task=tasks[0];
   assert.equal((await api('ved','/api/task2',{order,action:'complete_task',taskId:task.id})).status,403,'Sender cannot impersonate the addressed recipient');if(process.env.QA_BROWSER_LOGISTIC_COMPLETE_ONLY!=='true')assert.equal((await api('logistic','/api/task2',{order,action:'complete_task',taskId:task.id})).status,409,'Document handoff cannot finish without a file');
   await page.locator('.cabinet-sidebar nav a[href="#approved-shipments"]').first().evaluate(el=>el.click());await page.locator('#t2-select').selectOption(order,{timeout:60000});const form=page.locator('[data-t2-form="upload"]');await revealForm(form);await form.waitFor({state:'visible',timeout:60000});const bytes=Buffer.from('Synthetic requested packing list '+order+'\n');let doc;if(process.env.QA_BROWSER_LOGISTIC_COMPLETE_ONLY==='true'){doc=task.payload?.files?.[0];assert.ok(doc);}else{await form.locator('select[name="taskId"]').selectOption(task.id);await form.locator('input[name="files"]').setInputFiles({name:'qa-requested-packing.txt',mimeType:'text/plain',buffer:bytes});
   const uploaded=page.waitForResponse(r=>r.url().includes('/api/task2')&&r.request().method()==='POST'&&(r.request().headers()['content-type']||'').includes('multipart/form-data'),{timeout:60000});await form.locator('button[type="submit"]').click();const upload=await uploaded;assert.equal(upload.status(),200);doc=(await upload.json()).id;assert.ok(doc);}
   page.once('dialog',d=>d.accept());const completed=page.waitForResponse(r=>r.url().includes('/api/task2')&&r.request().method()==='POST'&&(r.request().headers()['content-type']||'').includes('application/json')&&r.request().postDataJSON()?.action==='complete_task',{timeout:60000});await revealForm(page.locator('[data-t2-task-complete="'+task.id+'"]'));await page.locator('[data-t2-task-complete="'+task.id+'"]').click();assert.equal((await completed).status(),200);
   const checked=await api('ved','/api/task2?order='+encodeURIComponent(order));assert.equal(checked.status,200);assert.equal(checked.data.tasks.find(t=>t.id===task.id).status,'completed');assert.equal(checked.data.state.pto_checked_at,null,'Addressed document handoff must not complete the separate PTO review');
   const feed=await api('logistic','/api/pending-tasks');assert.ok(!feed.data.items.some(t=>t.id===task.id));const file=await fetchWithRetry(base+'/api/task2?order='+encodeURIComponent(order)+'&download='+doc+'&forceFunctionRegion=eu-central-1',{headers:{Origin:'https://hakaru4i-afk.github.io',Authorization:'Bearer '+sessions.ved}});assert.equal(file.status,200);report.calls.push({actor:'ved',path:'/api/task2',method:'GET',status:file.status,requestId:file.headers.get('x-freight-request-id'),download:true});assert.deepEqual(Buffer.from(await file.arrayBuffer()),bytes);rec.documentHandoff={http:200,taskId:task.id,fileId:doc,sha256:createHash('sha256').update(bytes).digest('hex'),completed:true,wrongActorDenied:true,missingFileDenied:process.env.QA_BROWSER_LOGISTIC_COMPLETE_ONLY!=='true',recipientFeedCleared:true,ptoReviewUnchanged:true};
  }
  if(process.env.QA_BROWSER_VED_VERIFY==='true'&&actor==='ved'){
   const owner=JSON.parse(await readFile(evidenceDir+'/browser-results-owner.json','utf8')).roles[0],order=owner.createdOrder;rec.bidOrder=order;
   const prior=JSON.parse(await readFile(evidenceDir+'/browser-results-ved-ved-work.json','utf8')).roles[0];assert.equal(prior.bidOrder,order);
   const api=async(id,path)=>{const r=await fetchWithRetry(base+path+(path.includes('?')?'&':'?')+'forceFunctionRegion=eu-central-1',{headers:{Origin:'https://hakaru4i-afk.github.io',Authorization:'Bearer '+sessions[id]}});return{status:r.status,data:await r.json()};};
   let mutations=0;const observe=req=>{if(req.method()!=='POST')return;const path=new URL(req.url()).pathname;if(path.endsWith('/api/task2')||path.endsWith('/api/chats')&&(req.headers()['content-type']||'').includes('multipart/form-data'))mutations++;};page.on('request',observe);
   await page.locator('.cabinet-sidebar nav a[href="#approved-shipments"]').first().evaluate(el=>el.click());await page.locator('#t2-select').selectOption(order,{timeout:60000});const form=page.locator('[data-t2-form="ved_logistic_docs"]');await revealForm(form);await form.waitFor({state:'visible',timeout:60000});const draft='Unsent draft preserved on reselect';await form.locator('[name="assignedLogin"]').selectOption(qaRun+'-logistic');await form.locator('[name="description"]').fill(draft);await form.locator('[name="types"]').selectOption({label:'Упаковочный лист'});
   let duplicateReads=0;const count=req=>{const url=new URL(req.url());if(req.method()==='GET'&&url.pathname.endsWith('/api/task2')&&url.searchParams.get('order')===order)duplicateReads++;};page.on('request',count);await page.locator('#t2-select').selectOption(order);await page.waitForTimeout(500);page.off('request',count);assert.equal(duplicateReads,0);assert.equal(await form.locator('[name="assignedLogin"]').inputValue(),'rc20261110-logistic');assert.equal(await form.locator('[name="description"]').inputValue(),draft);assert.deepEqual(await form.locator('[name="types"]').evaluate(el=>[...el.selectedOptions].map(x=>x.value)),['Упаковочный лист']);
   const taskData=await api('ved','/api/task2?order='+encodeURIComponent(order));assert.equal(taskData.status,200);const tasks=taskData.data.tasks.filter(t=>t.id===prior.addressedRequest.taskId);assert.equal(tasks.length,1);assert.equal(tasks[0].status,'completed');assert.equal(tasks[0].payload.files.length,1);
   const verifyChat=async()=>{await page.locator('.cabinet-sidebar nav a[href="#chats"]').first().evaluate(el=>el.click());const chatPage=page.locator('#lw-ved-chat-page');await chatPage.locator('[data-vc-order="'+order+'"]').click({timeout:60000});const chat=await api('ved','/api/chats?id='+prior.sharedChat.chatId);assert.equal(chat.status,200);assert.equal(chat.data.messages.length,1);assert.equal(chat.data.messages[0].files.length,1);await chatPage.getByText(chat.data.messages[0].body,{exact:true}).waitFor({state:'visible',timeout:60000});return chat.data.messages[0].files[0].id;};
   const fileId=await verifyChat();await page.reload({waitUntil:'domcontentloaded'});await page.getByText(/^(Выйти|Sign out|退出)$/).first().waitFor({timeout:60000});assert.equal(await verifyChat(),fileId);
   for(const id of ['ved','owner',owner.selection.winnerActor]){const r=await fetchWithRetry(base+'/api/chat-files?id='+fileId+'&forceFunctionRegion=eu-central-1',{headers:{Origin:'https://hakaru4i-afk.github.io',Authorization:'Bearer '+sessions[id]}});assert.equal(r.status,200);assert.equal(createHash('sha256').update(Buffer.from(await r.arrayBuffer())).digest('hex'),prior.sharedChat.sha256);}
   page.off('request',observe);assert.equal(mutations,0,'Verification and reload must not resend documents, tasks or messages');rec.persistence={duplicateDetailReads:0,draftPreserved:true,addressedTasks:1,documentHandoff:'completed',taskFiles:1,chatMessages:1,chatFiles:1,attachmentSha256:prior.sharedChat.sha256,recipients:3,reloadVerified:true,submissionRequests:0};
  }
  if((process.env.QA_BROWSER_VED_WORK==='true'||process.env.QA_BROWSER_VED_CHAT_ONLY==='true')&&actor==='ved'){
   const owner=JSON.parse(await readFile(evidenceDir+'/browser-results-owner.json','utf8')).roles[0];const order=owner.createdOrder;rec.bidOrder=order;
   const api=async(id,path)=>{const r=await fetchWithRetry(base+path+(path.includes('?')?'&':'?')+'forceFunctionRegion=eu-central-1',{headers:{Origin:'https://hakaru4i-afk.github.io',Authorization:'Bearer '+sessions[id]}});return{status:r.status,data:await r.json()};};
   await page.locator('.cabinet-sidebar nav a[href="#approved-shipments"]').first().evaluate(el=>el.click());await page.locator('#t2-select').selectOption(order,{timeout:60000});
   if(process.env.QA_BROWSER_VED_CHAT_ONLY!=='true'){
   const form=page.locator('[data-t2-form="ved_logistic_docs"]');await revealForm(form);await form.waitFor({state:'visible',timeout:60000});await form.locator('select[name="assignedLogin"]').selectOption(qaRun+'-logistic');await form.locator('textarea[name="description"]').fill('Synthetic browser request: provide the original packing list.');await form.locator('select[name="types"]').selectOption({label:'Упаковочный лист'});
   const saved=page.waitForResponse(r=>r.url().includes('/api/task2')&&r.request().method()==='POST'&&r.request().postDataJSON()?.action==='request_logistic_docs',{timeout:60000});await form.getByRole('button',{name:'Направить логисту',exact:true}).click();const response=await saved;assert.equal(response.status(),200);const task=(await response.json()).task;assert.ok(task.id);
   const recipient=await api('logistic','/api/pending-tasks');assert.equal(recipient.status,200);assert.ok(recipient.data.items.some(x=>x.id===task.id));const sender=await api('ved','/api/pending-tasks');assert.equal(sender.status,200);assert.ok(!sender.data.items.some(x=>x.id===task.id));rec.addressedRequest={http:200,taskId:task.id,recipientFeedVerified:true,senderFeedExcludesRecipientTask:true};
   }
   await page.locator('.cabinet-sidebar nav a[href="#chats"]').first().evaluate(el=>el.click());const chatPage=page.locator('#lw-ved-chat-page');await chatPage.locator('[data-vc-order="'+order+'"]').click({timeout:60000});const root=chatPage.locator('[data-lw-ved-chat-order="'+order+'"]');const composer=root.locator('[data-vc-send]');await composer.waitFor({state:'visible',timeout:60000});
   await page.waitForFunction(order=>document.querySelector('#lw-ved-chat-page [data-lw-ved-chat-order="'+order+'"]')?.dataset.vedChatId,order);const chatId=await root.getAttribute('data-ved-chat-id');const before=await api('ved','/api/chats?id='+chatId);assert.equal(before.status,200);assert.equal(before.data.messages.length,0,'Uploads and document requests must not create template messages');
   const message='Synthetic browser VED message '+Date.now(),bytes=Buffer.from('Synthetic VED chat attachment '+order+'\n');await composer.locator('textarea[name="body"]').fill(message);await composer.locator('input[name="files"]').setInputFiles({name:'qa-ved-chat.txt',mimeType:'text/plain',buffer:bytes});
   const sent=page.waitForResponse(r=>r.url().includes('/api/chats')&&r.request().method()==='POST'&&(r.request().headers()['content-type']||'').includes('multipart/form-data'),{timeout:60000});await composer.getByRole('button',{name:'Отправить',exact:true}).click();const sentResponse=await sent;assert.equal(sentResponse.status(),200);const sendRequestId=await sentResponse.headerValue('x-freight-request-id');assert.match(sendRequestId||'',/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/,'CHAT_SEND_REQUEST_ID_REQUIRED');await root.getByText(message,{exact:true}).waitFor({timeout:60000});
   let fileId;for(const id of ['ved','owner',owner.selection.winnerActor]){const r=await api(id,'/api/chats?id='+chatId);assert.equal(r.status,200);assert.equal(r.data.messages.length,1);assert.equal(r.data.messages[0].body,message);assert.equal(r.data.messages[0].files.length,1);fileId=r.data.messages[0].files[0].id;const file=await fetchWithRetry(base+'/api/chat-files?id='+fileId+'&forceFunctionRegion=eu-central-1',{headers:{Origin:'https://hakaru4i-afk.github.io',Authorization:'Bearer '+sessions[id]}});assert.equal(file.status,200);assert.deepEqual(Buffer.from(await file.arrayBuffer()),bytes);}
   const loser=owner.selection.winnerActor==='carrierA'?'carrierB':'carrierA';assert.ok([403,404].includes((await api(loser,'/api/chats?id='+chatId)).status));const file=await fetchWithRetry(base+'/api/chat-files?id='+fileId+'&forceFunctionRegion=eu-central-1',{headers:{Origin:'https://hakaru4i-afk.github.io',Authorization:'Bearer '+sessions[loser]}});assert.ok([403,404].includes(file.status));rec.sharedChat={http:200,chatId,sendRequestId,manualMessages:1,files:1,realRecipients:3,sha256:createHash('sha256').update(bytes).digest('hex'),loserDenied:true,automaticTemplates:0};
  }
  if(process.env.QA_BROWSER_TRACK==='true'&&['carrierA','carrierB'].includes(actor)){
   const owner=JSON.parse(await readFile(evidenceDir+'/browser-results-owner.json','utf8')).roles[0];const order=owner.createdOrder;assert.equal(owner.selection.winnerActor,actor);rec.bidOrder=order;rec.tracking={uiPlanSaves:0};
   const api=async(path,body,id=actor)=>{const r=await fetchWithRetry(base+path+(path.includes('?')?'&':'?')+'forceFunctionRegion=eu-central-1',{method:body?'POST':'GET',headers:{Origin:'https://hakaru4i-afk.github.io',Authorization:'Bearer '+sessions[id],...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});return{status:r.status,data:await r.json()};};
   const details=()=>api('/api/task2?order='+encodeURIComponent(order));const initial=await details();assert.equal(initial.status,200);assert.equal(initial.data.plans.filter(x=>!x.is_baseline).length,0,'Fresh journey fixture required');const baseline=initial.data.state.original_departure;
   await page.locator('.cabinet-sidebar nav a[href="#approved-shipments"]').first().evaluate(el=>el.click());await page.locator('#t2-select').selectOption(order,{timeout:60000});
   const submit=async(form,field,planDraft)=>{
    const saved=page.waitForResponse(r=>r.url().includes('/api/task2')&&r.request().method()==='POST'&&(r.request().headers()['content-type']||'').includes('application/json')&&Object.hasOwn(r.request().postDataJSON()?.fields||{},field),{timeout:60000});
    // A background map update can replace the form between Playwright calls.
    // Enter the full draft and submit the same form in one browser event turn.
    const action=planDraft?form.evaluate((node,{date,reason})=>{
     const dateInput=node.elements.namedItem('new_plan_date'),reasonInput=node.elements.namedItem('new_plan_reason');
     const button=node.querySelector('button[type="submit"]');
     if(!node.isConnected||!dateInput||!reasonInput||!button||button.disabled)throw Error('QA_TRACK_PLAN_FORM_NOT_READY');
     dateInput.value=date;
     reasonInput.value=reason;
     if(!node.checkValidity())throw Error('QA_TRACK_PLAN_FORM_INVALID');
     button.click();
    },planDraft):form.getByRole('button',{name:'Сохранить',exact:true}).click();
    const [response]=await Promise.all([saved,action]);
    assert.equal(response.status(),200);
    await page.waitForFunction(()=>document.querySelector('#task2-root')?.getAttribute('aria-busy')==='false');
   };
   for(let index=0;index<3;index++){
    const form=page.locator('[data-t2-form="plan"]');await revealForm(form);await form.waitFor({state:'visible'});await submit(form,'new_plan_date',{date:'2026-12-'+String(6+index).padStart(2,'0')+'T12:00',reason:'Synthetic browser reschedule reason '+(index+1)});await page.locator('#t2-alert').filter({hasText:'Перенос № '+(index+1)+' сохранён'}).waitFor();rec.tracking.uiPlanSaves++;
   }
   const competing=[{action:'save',order,fields:{new_plan_date:'2026-12-09T12:00',new_plan_reason:'Synthetic fourth reschedule race A'}},{action:'save',order,fields:{new_plan_date:'2026-12-10T12:00',new_plan_reason:'Synthetic fourth reschedule race B'}}];
   const race=await Promise.all(competing.map(body=>api('/api/task2',body)));assert.deepEqual(race.map(r=>r.status).sort(),[200,409]);rec.tracking.concurrentFourthStatuses=race.map(r=>r.status);const accepted=competing[race.findIndex(r=>r.status===200)];
   const fourth=await details();assert.equal(fourth.data.plans.filter(x=>!x.is_baseline).length,4);assert.equal(fourth.data.plans.filter(x=>x.is_baseline).length,1);assert.equal(fourth.data.state.original_departure,baseline);await page.reload();await page.locator('#t2-select').selectOption(order,{timeout:60000});await page.locator('[data-t2-form="container"]').waitFor();assert.equal(await page.locator('[data-t2-form="plan"]').count(),0);
   const fifth=await api('/api/task2',{action:'save',order,fields:{new_plan_date:'2026-12-10T12:00:00+03:00',new_plan_reason:'Synthetic forbidden fifth reschedule'}});rec.tracking.fifthStatus=fifth.status;rec.tracking.afterFifthCount=(await details()).data.plans.filter(x=>!x.is_baseline).length;assert.equal(fifth.status,409,'Server must reject the fifth date reschedule');assert.equal(rec.tracking.afterFifthCount,4);
   for(let attempt=0;attempt<2;attempt++){const retry=await api('/api/task2',accepted);assert.equal(retry.status,200);assert.equal(retry.data.already,true);}
   const legacyRetry=await api('/api/task2',{action:'new_plan',order,date:accepted.fields.new_plan_date,reason:accepted.fields.new_plan_reason});assert.equal(legacyRetry.status,200);assert.equal(legacyRetry.data.already,true);
   const legacyFifth=await api('/api/task2',{action:'new_plan',order,date:'2026-12-11T12:00',reason:'Synthetic legacy fifth denied'});assert.equal(legacyFifth.status,409);
   const afterRetry=await details();assert.equal(afterRetry.data.plans.filter(x=>!x.is_baseline).length,4);assert.equal(afterRetry.data.events.length,fourth.data.events.length);rec.tracking.retryHistoryAndAuditUnchanged=true;rec.tracking.legacyFifthStatus=legacyFifth.status;
   const ownerRetry=await api('/api/task2',accepted,'owner');assert.equal(ownerRetry.status,200,'Owner may administer the existing reschedule');assert.equal(ownerRetry.data.already,true,'Owner retry must be idempotent');
    for(const deniedActor of ['ved',actor==='carrierA'?'carrierB':'carrierA'])assert.equal((await api('/api/task2',accepted,deniedActor)).status,403);
    const afterOwnerRetry=await details();assert.equal(afterOwnerRetry.data.plans.filter(x=>!x.is_baseline).length,4);assert.equal(afterOwnerRetry.data.state.original_departure,baseline);assert.equal(afterOwnerRetry.data.events.length,fourth.data.events.length,'Owner retry must not duplicate audit history');rec.tracking.ownerRetryStatus=ownerRetry.status;
   const minsk=minutes=>new Date(Date.now()-minutes*60000+3*3600000).toISOString().slice(0,16);const actual=minsk(90),locationAt=minsk(60);const actualForm=page.locator('[data-t2-form="actual"]');await actualForm.locator('[name="actual_departure"]').fill(actual);await submit(actualForm,'actual_departure');await page.locator('#t2-alert').filter({hasText:'Фактическая дата отправления сохранена'}).waitFor();
   for(const value of ['QA1234567','QA7654321']){const form=page.locator('[data-t2-form="container"]');await form.locator('[name="container_no"]').fill(value);await submit(form,'container_no');}
   const point='QA-unresolvable-checkpoint-'+Date.now(),weekly=page.locator('[data-t2-form="weekly-point"]');await weekly.locator('[name="location"]').fill(point);await weekly.locator('[name="location_date"]').fill(locationAt);await submit(weekly,'location');
   const saved=await details();assert.equal(saved.status,200);assert.equal(saved.data.state.original_departure,baseline);assert.ok(saved.data.state.actual_departure);for(const value of ['QA1234567','QA7654321'])assert.ok(saved.data.containers.some(x=>x.container_no===value));assert.ok(saved.data.points.some(x=>x.location_text===point&&x.observed_at));
   rec.tracking={...rec.tracking,http:200,baselinePreserved:true,actualDeparture:saved.data.state.actual_departure,containers:2,location:point,locationAt,readbackVerified:true};
  }
  if(process.env.QA_BROWSER_EXECUTION==='true'&&['carrierA','carrierB','ved'].includes(actor)){
   const previous=JSON.parse(await readFile(evidenceDir+'/browser-results-owner.json','utf8'));const owner=previous.roles[0];const order=owner.createdOrder;if(actor!=='ved')assert.equal(owner.selection.winnerActor,actor);rec.bidOrder=order;
   await page.locator('.cabinet-sidebar nav a[href="#approved-shipments"]').first().evaluate(el=>el.click());await page.locator('#t2-select').selectOption(order,{timeout:60000});if(actor!=='ved')await page.locator('[data-t2-form="container"]').waitFor({state:'visible',timeout:60000});else await page.getByText('Ставка победителя',{exact:true}).waitFor({state:'visible',timeout:60000});
   const r=await fetchWithRetry(base+'/api/task2?order='+encodeURIComponent(order)+'&forceFunctionRegion=eu-central-1',{headers:{Origin:'https://hakaru4i-afk.github.io',Authorization:'Bearer '+sessions[actor]}});assert.equal(r.status,200);assert.equal((await r.json()).state.status,'in_progress');rec.execution={http:200,loadedAcceptedShipment:true};
  }
  if(process.env.QA_BROWSER_ACCEPT==='true'&&['carrierA','carrierB'].includes(actor)){
   const previous=JSON.parse(await readFile(evidenceDir+'/browser-results-owner.json','utf8'));const owner=previous.roles[0];const order=owner.createdOrder;assert.equal(owner.selection.winnerActor,actor);rec.bidOrder=order;
   const roleCheck=async id=>{const r=await fetchWithRetry(base+'/api/task2?order='+encodeURIComponent(order)+'&forceFunctionRegion=eu-central-1',{headers:{Origin:'https://hakaru4i-afk.github.io',Authorization:'Bearer '+sessions[id]}});return{status:r.status,data:await r.json()};};
   assert.equal((await roleCheck('ved')).status,403,'VED must wait for carrier acceptance');const loser=actor==='carrierA'?'carrierB':'carrierA';assert.equal((await roleCheck(loser)).status,403,'Losing carrier cannot execute the shipment');
   await page.locator('.cabinet-sidebar nav a[href="#carrier-orders"]').first().evaluate(el=>el.click());
   const winningCard=page.locator('article.carrier-request').filter({hasText:order}).first();await winningCard.waitFor({state:'visible'});assert.doesNotMatch(await winningCard.innerText(),/Приём ставок открыт/,'Winner card must not advertise open bidding');
   const button=page.locator('[data-flow-action="take"][data-flow-order="'+order+'"]');await button.waitFor({timeout:60000});page.once('dialog',d=>d.accept());
   const saved=page.waitForResponse(r=>r.url().includes('/api/task2')&&r.request().method()==='POST'&&r.request().postDataJSON()?.action==='take',{timeout:60000});await button.click();assert.equal((await saved).status(),200);
   const readback=await roleCheck(actor);assert.equal(readback.status,200);assert.equal(readback.data.state.status,'in_progress');assert.equal((await roleCheck('ved')).status,200);assert.equal((await roleCheck(loser)).status,403);
   rec.acceptance={http:200,winner:actor,loserDenied:true,vedDeniedBefore:true,vedAvailableAfter:true,state:'in_progress'};
  }
  if(process.env.QA_BROWSER_SELECT==='true'&&actor==='owner'){
   const previous=priorOwnerCreate(evidenceDir);
   // The archived input was verified against its original deployment at preflight.
   const {order,round:sourceRound}=previous?continuedOwnerCreate(previous):
    ownerCreateFixture(JSON.parse(await readFile(evidenceDir+'/browser-results-owner-create.json','utf8')),report);
   rec.createdOrder=order;
   const until=Date.now()+7*60000;
   for(;;){
    const status=await directQaFetch('/api/requests?order='+encodeURIComponent(order),{headers:{Authorization:'Bearer '+sessions.owner}});
    assert.equal(status.status,200);const payload=await status.json();
    assert.equal(payload.request.round_id,sourceRound);assert.equal(payload.request.lifecycle_state,'active');
    if(payload.closed===true)break;
    assert.ok(Date.now()<until&&Date.parse(payload.request.deadline+'+03:00')<=until,'Synthetic intake deadline did not close in the expected window');
    await page.waitForTimeout(3000);
   }
   await page.reload({waitUntil:'domcontentloaded'});
   await page.locator('.cabinet-sidebar nav a[href="#answers"]').first().evaluate(el=>el.click());
   const answers=page.locator('.cabinet-panel[data-section="answers"]');await answers.waitFor({state:'visible'});
   const approval=answers.locator('tbody tr').filter({hasText:order}).getByRole('button',{name:'Согласовать участие',exact:true});
   await answers.locator('tbody tr').filter({hasText:order}).first().waitFor({timeout:60000});
   // Timely eligible bids may already be admitted automatically. Do not invent
   // a mandatory Owner approval step where the actual server does not need one.
   let approvalActions=0;while(await approval.count()){
    assert.ok(approvalActions<2);const saved=page.waitForResponse(r=>r.url().includes('/api/request-status')&&r.request().method()==='POST',{timeout:60000});await approval.first().click();assert.equal((await saved).status(),200);approvalActions++;await page.waitForTimeout(500);
   }
   await page.locator('.cabinet-sidebar nav a[href="#offers"]').first().evaluate(el=>el.click());
   const offers=page.locator('.cabinet-panel[data-section="offers"]');await offers.waitFor({state:'visible'});
   const rows=offers.locator('tbody tr').filter({hasText:order});await rows.first().waitFor({timeout:60000});assert.equal(await rows.count(),2,'Owner must compare both actual carrier bids');
   await rows.first().getByRole('button',{name:'Выбрать предварительно',exact:true}).click();
   const preliminaryDialog=page.getByRole('dialog',{name:'Предварительный выбор'});await preliminaryDialog.locator('textarea').fill('Synthetic QA comparison: confirmed route, price and delivery terms.');
   const preliminarySaved=page.waitForResponse(r=>r.url().includes('/api/offer-selection')&&r.request().method()==='POST',{timeout:60000});await preliminaryDialog.getByRole('button',{name:'Предварительный выбор',exact:true}).click();
   const preliminary=await preliminarySaved;assert.equal(preliminary.status(),200);const preCommand=preliminary.request().postDataJSON(),preResult=await preliminary.json();assert.equal(preCommand.action,'preliminary');assert.equal(preResult.preliminary,true);assert.ok(preResult.preliminaryId);
   const preRead=await directQaFetch('/api/offer-analysis',{headers:{Authorization:'Bearer '+sessions.owner}});assert.equal(preRead.status,200);const preData=await preRead.json();
   assert.equal(preData.selections.filter(x=>x.round_id===sourceRound).length,0,'Preselection must not assign execution');
   const storedPre=preData.preselections.find(x=>x.round_id===sourceRound);assert.equal(storedPre.id,preResult.preliminaryId);assert.equal(storedPre.bidId,preCommand.bidId);
   await rows.getByRole('button',{name:'Подтвердить без тендера',exact:true}).click({timeout:60000});
   const dialog=page.getByRole('dialog',{name:'Окончательно подтвердить победителя'});
   const saved=page.waitForResponse(r=>r.url().includes('/api/offer-selection')&&r.request().method()==='POST',{timeout:60000});await dialog.getByRole('button',{name:'Окончательно подтвердить победителя',exact:true}).click();const selected=await saved;assert.equal(selected.status(),200);const command=selected.request().postDataJSON();
   assert.equal(command.action,'confirm');assert.equal(command.preliminaryId,preResult.preliminaryId);assert.equal(command.bidId,preCommand.bidId);
   const readback=await fetchWithRetry(base+'/api/offer-analysis?forceFunctionRegion=eu-central-1',{headers:{Origin:'https://hakaru4i-afk.github.io',Authorization:'Bearer '+sessions.owner}});assert.equal(readback.status,200);const data=await readback.json();const selections=data.selections.filter(x=>x.round_id===command.expected.round_id);assert.equal(selections.length,1);assert.equal(selections[0].bidId,command.bidId);assert.equal(selections[0].reason,command.reason);
   const winnerActor=['carrierA','carrierB'].find(id=>selections[0].bid.submitted_email===qaRun+'-'+id.toLowerCase());assert.ok(winnerActor);rec.selection={http:200,comparedBids:2,approvalActions,winnerActor,bidId:command.bidId,notificationId:selections[0].notificationId,round:selections[0].round_id,uniqueWinnerReadback:true,preselectionReadback:true,noAwardBeforeConfirmation:true,realIntakeClosed:true};
  }
  if(process.env.QA_BROWSER_MANUAL_REVIEW==='true'&&actor==='owner'){
   const order=JSON.parse(await readFile((process.env.QA_SCENARIO_STATE_DIR||'/tmp/freight-'+qaRun+'-private')+'/manual-ui-state.json','utf8')).order;
   await page.locator('.cabinet-sidebar nav a[href="#approved-shipments"]').first().evaluate(el=>el.click());
   await page.locator('#t2-select').selectOption(order,{timeout:60000});
   const form=page.locator('form[data-t2-form="manual_pto_review"]');await form.waitFor({state:'attached',timeout:60000});await form.locator('xpath=..').locator('summary').click();
   await form.locator('[name="reason"]').fill('Synthetic browser: sea route has no supported kilometre provider');
   await form.locator('[name="evidence"]').fill('QA sea checkpoint recorded in shipment history');
   const response=page.waitForResponse(r=>r.url().includes('/api/task2')&&r.request().method()==='POST',{timeout:60000});await form.getByRole('button',{name:'Запустить единственную проверку ВЭД'}).click();const r=await response;assert.equal(r.status(),200);const result=await r.json();assert.ok(result.taskId);
   rec.manualReview={status:'PASS',order,taskId:result.taskId,realBrowserSubmission:true};
  }
  if(process.env.QA_BROWSER_TENDER==='true'&&actor==='owner'){
   const source=businessProof(evidenceDir,{runId:report.runId,runAttempt:report.runAttempt,runtime});
   const fixture=requireBusinessFixture(source.report,tenderCheck,source.identity);
   fixtureOrder(fixture.order,source.identity.runId,'TENDER');
   assert.match(fixture.id,/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/);
   assert.equal(fixture.winningAmount,1480);
   await page.locator('.cabinet-sidebar nav a[href="#tender-hub"]').first().evaluate(el=>el.click());
   const tender=page.locator('.cabinet-panel[data-section="tender-hub"]');await tender.waitFor({state:'visible'});
   const card=tender.locator('#tender-'+fixture.id);
   await card.getByText(fixture.order,{exact:true}).waitFor({timeout:60000});
   const button=card.getByRole('button',{name:/Скачать итоговый протокол PDF/});await button.waitFor({timeout:60000});
   const downloaded=page.waitForEvent('download',{timeout:60000});
   const protocolResponse=page.waitForResponse(r=>{
    const url=new URL(r.url());
    return url.pathname.endsWith('/api/tenders')&&url.searchParams.get('protocol')===fixture.id;
   },{timeout:60000});
   await button.click();const download=await downloaded;const response=await protocolResponse;
   assert.equal(response.status(),200);const protocol=await response.json();assert.equal(protocol.final,true);
   const {tender:finalTender,offers,events}=protocol.protocol;
   assert.deepEqual([finalTender.id,finalTender.order_code,finalTender.protocol,finalTender.title,finalTender.winner,finalTender.currency],
    [fixture.id,fixture.order,fixture.protocol,fixture.title,fixture.winner,fixture.currency]);
   const offer=offers.find(offer=>offer.id===fixture.winningOffer);
   assert.deepEqual([Number(offer?.amount),offer?.participant_id,offer?.decision],[fixture.winningAmount,fixture.winner,'accepted']);
   assert.equal(events.filter(event=>event.type==='finalized').at(-1)?.detail.offer_id,fixture.winningOffer);
   const path=await download.path();const bytes=await readFile(path);assert.equal(bytes.subarray(0,5).toString(),'%PDF-');
   const text=execFileSync('pdftotext',['-layout',path,'-'],{encoding:'utf8'}).replace(/\s+/g,' ');
   for(const value of [fixture.protocol,fixture.order,fixture.title,`Итоговое предложение победителя: ${fixture.winningAmount} ${fixture.currency}`])assert.ok(text.includes(value),'PDF missing '+value);
   rec.tenderPdf={status:'PASS',http:200,final:true,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex'),protocolNumber:fixture.protocol,order:fixture.order,tenderId:fixture.id,winningAmount:fixture.winningAmount,serverValuesVerifiedInPdf:true};
  }
  if(process.env.QA_BROWSER_EXPAND_TASKS==='true'&&actor==='content'){
   const inbox=page.locator('#lw-pending-tasks-all-roles');await inbox.getByText('Business QA assignment 6',{exact:true}).waitFor({timeout:60000});
   assert.equal(await inbox.locator('li').count(),5);assert.equal(await inbox.getByText('Business QA assignment 1',{exact:true}).count(),0);
   const before=report.calls.length;await inbox.getByRole('button',{name:'Показать ещё',exact:true}).click();
   await inbox.getByText('Business QA assignment 1',{exact:true}).waitFor();assert.equal(await inbox.locator('li').count(),7);
   assert.equal(await inbox.getByText('Foreign QA task must stay hidden',{exact:true}).count(),0);
   assert.equal(report.calls.length,before,'Expanding already loaded work must not issue new requests');
   rec.taskExpansion={status:'PASS',initialVisible:5,afterExpand:7,foreignTaskVisible:false,extraRequests:0};
  }
  if(process.env.QA_EXPECT_TASK_FEED==='true'){
   await page.locator('#lw-pending-tasks-all-roles').waitFor({timeout:60000});
   if(['content','purchasing','certification'].includes(actor)){
    await page.getByText('Assigned QA '+actor,{exact:true}).waitFor({timeout:60000});
    assert.equal(await page.getByText('Foreign QA task must stay hidden',{exact:true}).count(),0);
   }
  }
  if(process.env.QA_BROWSER_ALIGNMENT==='true')await alignmentScenarios({page,actor,base,sessions,rec,report,createPublicPage});
  if(process.env.QA_BROWSER_MODE_MATRIX==='true')await(await import('./transport-mode-real-scenarios.mjs')).transportModeScenarios({page,actor,base,sessions,rec,report,runtime,evidenceDir});
  if(process.env.QA_BROWSER_MATRIX==='true')await cabinetMatrix({page,actor,rec});
  for(const viewport of [{width:1440,height:900},{width:390,height:844}]){
   await page.setViewportSize(viewport);await page.waitForTimeout(1200);
   const layout=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,text:document.body.innerText.length,role:document.querySelector('[data-cabinet-role]')?.getAttribute('data-cabinet-role')}));
   assert.ok(layout.text>100,'Blank cabinet');if(layout.scroll>viewport.width+4){layout.overflowElements=await page.evaluate(()=>[...document.querySelectorAll('body *')].map(e=>{const r=e.getBoundingClientRect();return{tag:e.tagName,id:e.id||undefined,cls:typeof e.className==='string'?e.className.slice(0,160):undefined,right:Math.round(r.right),width:Math.round(r.width),scrollWidth:e.scrollWidth,clientWidth:e.clientWidth};}).filter(e=>e.width>0&&e.right>innerWidth+4).sort((a,b)=>b.right-a.right).slice(0,25));}assert.ok(layout.scroll<=viewport.width+4,'Horizontal overflow: '+JSON.stringify(layout));
   const file=evidenceDir+'/'+actor+'-'+phase+'-'+viewport.width+'.png';await page.screenshot({path:file,fullPage:false,animations:"disabled",timeout:60000});rec.viewports.push({...viewport,...layout,screenshot:file,screenshotSha256:createHash('sha256').update(await readFile(file)).digest('hex')});
  }
  rec.runtimeErrors=consoleErrors.filter(value=>/^(?:[A-Za-z]+Error:|Error:)|Minified React error|The above error occurred/.test(value)).slice(0,5);assert.deepEqual(rec.runtimeErrors,[],'Caught application render error');assert.equal(await page.getByText('Не удалось открыть раздел',{exact:true}).count(),0,'Application error boundary');assert.deepEqual(errors,[]);assert.equal(report.calls.filter(c=>c.actor===actor&&c.error).length,0,'Real API transport failure');rec.status='SCENARIO_PASS';
 }catch(e){rec.failureScreenshot=evidenceDir+'/'+actor+'-'+phase+'-failure.png';await page.screenshot({path:rec.failureScreenshot,fullPage:false,animations:"disabled",timeout:60000}).catch(error=>{rec.failureScreenshotError=String(error.message).slice(0,300);});
   await writeFile(evidenceDir+'/'+actor+'-'+phase+'-failure.txt',(await page.locator('body').innerText()).slice(0,20000));
   rec.errorStack=String(e.stack||'').slice(0,5000);for(const token of Object.values(sessions))rec.errorStack=rec.errorStack.replaceAll(token,'[REDACTED_SESSION]');rec.status='FAIL';rec.pageErrors=errors;rec.consoleErrors=consoleErrors.slice(0,20);rec.error=e.message.slice(0,600);console.log('REAL_BROWSER_FAIL',actor,rec.error);if(rec.cabinetMatrixFailures)console.log('QA_MATRIX_FAILURES',JSON.stringify(rec.cabinetMatrixFailures.map(f=>({lang:f.lang,screen:f.screen,width:f.width,error:f.error?.slice(0,120),violations:f.violations?.map(v=>({id:v.id,impact:v.impact,targets:v.nodes?.map(n=>n.target)}))}))));console.log('QA_FAILURE_CONTEXT',JSON.stringify({phase,pageErrors:errors,apiCalls:report.calls.filter(c=>c.actor===actor).slice(-12).map(({path,method,status,error})=>({path,method,status,error}))}));process.exitCode=1;}
 try{await closeContext(context);rec.contextClosedMs=performance.now();if(rec.status==='SCENARIO_PASS'){assert.equal(report.calls.filter(c=>c.actor===actor&&c.error).length,0,'Late real API transport failure');rec.status='PASS';console.log('REAL_BROWSER_PASS',actor);}}
 catch(error){rec.status='FAIL';rec.error=String(error.message).slice(0,600);console.log('REAL_BROWSER_TRANSPORT_DRAIN_FAIL',actor,rec.error);process.exitCode=1;}
},{concurrency:actorConcurrency});}finally{for(const context of [...openContexts.keys()]){try{await closeContext(context);}catch(error){console.error('REAL_BROWSER_TRANSPORT_DRAIN_FAIL',String(error.message).slice(0,600));process.exitCode=1;}}await browser.close();await new Promise(done=>server.close(done));await rm(frozenSource,{recursive:true,force:true});report.completedAt=new Date().toISOString();report.roles.sort((a,b)=>actors.indexOf(a.actor)-actors.indexOf(b.actor));const actorName=(process.env.QA_BROWSER_ACTORS||'all').replaceAll(',','-');report.scenario=phase;report.actorConcurrency=actorConcurrency;const bytes=JSON.stringify(report,null,2);await writeFile(evidenceDir+'/browser-results-'+actorName+'-'+phase+'.json',bytes);if(publishSharedBrowserReport(actorName,report))await writeFile(evidenceDir+'/browser-results-'+actorName+'.json',bytes);}

if(process.env.QA_BROWSER_PRIVATE_DENIALS==='true'&&!process.exitCode){
 const proof=verifyPrivateDenials(report,{runId:process.env.GITHUB_RUN_ID,attempt:process.env.GITHUB_RUN_ATTEMPT,runtime});
 console.log('QA_PRIVATE_DENIALS_PARALLEL_LIVE_PASS',JSON.stringify(proof));
}
