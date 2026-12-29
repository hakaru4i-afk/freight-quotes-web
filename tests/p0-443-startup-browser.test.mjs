import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {chromium} from 'playwright';
// Exact candidate files, entirely simulated API. No live requests, credentials or writes.
const origin='https://hakaru4i-afk.github.io';
const mime={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp','.woff2':'font/woff2','.ttf':'font/ttf'};
for(const env of ['production','staging'])test(env+' startup is bounded and access denial requires an explicit reload',{timeout:120000},async()=>{
 const site=origin+'/freight-quotes-web/'+(env==='staging'?'test/':''),root=resolve(env==='staging'?'test':'.');
 const host=env==='staging'?'ibclzdkxiozbzmniiygv.supabase.co':'ooclsrndeygojtofuyte.supabase.co';
 const browser=await chromium.launch({headless:true});
 const context=await browser.newContext({viewport:{width:1366,height:900},serviceWorkers:'block'});
 let owner=false,deny=false,failFirst=true,accessReads=0,unexpected=[],sessionReads=0,previewReads=0;
 const authHeaders={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'GET,POST,OPTIONS'};
 try{
  await context.route('**/*',async route=>{
   const req=route.request(),u=new URL(req.url());
   const json=(status,body)=>route.fulfill({status,contentType:'application/json',headers:authHeaders,body:JSON.stringify(body)});
   if(u.origin===origin&&u.pathname.startsWith(new URL(site).pathname)){
    const name=decodeURIComponent(u.pathname.slice(new URL(site).pathname.length))||'index.html';
    if(name==='active-runtime-pair.json')return json(200,{environment:env,productionAuthorized:false,fixture:'isolated-browser-no-live-api'});
    const file=resolve(root,name);assert.ok(file.startsWith(root+'/'));
    try{return route.fulfill({status:200,contentType:mime[extname(file)]||'application/octet-stream',body:await readFile(file)});}catch{return route.fulfill({status:404,body:'not found'});}
   }
   if(u.hostname!==host){if(u.hostname.endsWith('supabase.co'))unexpected.push('WRONG_API_HOST');return route.abort();}
   if(req.method()==='OPTIONS')return route.fulfill({status:204,headers:authHeaders});
   const path=u.pathname.slice(u.pathname.indexOf('/api/'));
   if(req.method()!=='GET')return route.abort();
   if(path==='/api/access'){
    accessReads++;
    if(failFirst){failFirst=false;return json(503,{error:'fixture temporary unavailable'});}
    if(!owner||deny)return json(403,{error:'fixture denied'});
    return json(200,{access:{role:'owner',owner:true,login:'qa-fixture',permissions:['workspace.read','requests.manage','documents.read'],scope:'assigned',tasks:[]},users:[],roles:[],profiles:[],roleProfiles:[]});
   }
   if(path==='/api/session'){sessionReads++;return json(200,{role:owner?'owner':null,authenticated:owner,carrierPolicy:null});}
   if(path==='/api/test-cabinets'){previewReads++;return json(200,{environment:env,presets:[],users:[]});}
   if(path==='/api/data')return json(200,{role:'owner',bids:[],answers:[],selections:[],reports:[],approvals:[],notifications:[],requests:[]});
   if(path==='/api/workload')return json(200,{total:0,requests:0,shipments:0,categories:[],counts:{deliveries:0,incidents:0},items:[]});
   return json(200,{ok:true,role:'owner',items:[],tasks:[],users:[],rows:[],rounds:[],responses:[],events:[]});
  });
  const page=await context.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  for(let iteration=0;iteration<3;iteration++){
   accessReads=0;failFirst=true;
   if(iteration===0)await page.goto(site,{waitUntil:'domcontentloaded'});else await page.reload({waitUntil:'domcontentloaded'});
   await page.locator('input[type=password]').first().waitFor({state:'visible',timeout:15000});
   assert.equal(accessReads,2,'temporary failure gets one retry; anonymous denial is terminal for this poll');
   assert.equal(await page.locator('.cabinet-sidebar').count(),0);
  }
  owner=true;failFirst=true;accessReads=0;
  await page.reload({waitUntil:'domcontentloaded'});
  await page.locator('.cabinet-sidebar').first().waitFor({state:'visible',timeout:15000});
  assert.equal(accessReads,2);
  assert.equal(previewReads,0,'Owner preview stays idle until opened');
  const loadPreview=page.getByRole('button',{name:'Загрузить кабинеты',exact:true});
  if(!await loadPreview.isVisible())await page.getByRole('button',{name:/Просмотр кабинетов/}).click();
  const previewCheck=page.waitForResponse(response=>new URL(response.url()).pathname.endsWith('/api/test-cabinets'));
  await loadPreview.click();
  await previewCheck;
  assert.equal(previewReads,1,'explicit Owner preview requests the role list once');
  deny=true;
  await page.clock.install();
  await page.evaluate(()=>{window.dispatchEvent(new Event('focus'));window.dispatchEvent(new Event('online'));document.dispatchEvent(new Event('visibilitychange'));});
  await page.clock.fastForward(120000);
  assert.equal(accessReads,2,'two minutes, focus and visibility add no access requests');
  accessReads=0;previewReads=0;failFirst=false;
  await page.reload({waitUntil:'domcontentloaded'});
  const denial=page.locator('#root [role=alert]').filter({hasText:/Права доступа не подтверждены/}).first();
  try{await denial.waitFor({state:'visible',timeout:15000});}catch(error){
   const state=await page.evaluate(()=>({hash:location.hash,rootText:document.querySelector('#root')?.textContent?.slice(0,350),alert:[...document.querySelectorAll('#root [role=alert]')].map(e=>({text:e.textContent?.slice(0,200),visible:!!(e.offsetWidth||e.offsetHeight||e.getClientRects().length)})),sidebar:document.querySelectorAll('.cabinet-sidebar').length,accessIsNull:window.freightAccess===null,lang:document.documentElement.lang}));
   throw Error('EXPLICIT_DENIAL_NOT_VISIBLE '+JSON.stringify({env,accessReads,sessionReads,state,errors:errors.slice(0,3)})+' '+error.message);
  }
  assert.equal(accessReads,1,'explicit reload sees the terminal access denial without retry');
  assert.equal(previewReads,0,'denied access cannot read Owner preview cabinets');
  assert.equal(await page.locator('.cabinet-sidebar').count(),0,'denied access must not mount authenticated workspace');
  assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
 }finally{await context.close();await browser.close();}
});

// Stage 12: native browser regression for the independently reviewed source,
// NOT a release approval. Read the immutable candidate from existing ancestry.
import {execFileSync as fqGitExec} from 'node:child_process';
import {mkdtempSync as fqMkdtemp,rmSync as fqRm} from 'node:fs';
import {tmpdir as fqTmpdir} from 'node:os';
import {join as fqJoin} from 'node:path';
const fqStage12Sha='b4b5224978b5f9cd410cdba00675a02f65b3ba6c';
const fqStage12Tree='754efe27bb39068971863df4363126678449ebc2';
const fqRepo=resolve('.');
let fqDir,fqSource;
function fqExactSource(){
 if(fqSource)return fqSource;
 const git=(...args)=>fqGitExec('git',['-C',fqRepo,...args],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
 assert.equal(git('rev-parse',fqStage12Sha+'^{tree}'),fqStage12Tree);
 git('merge-base','--is-ancestor',fqStage12Sha,'HEAD');
 fqDir=fqMkdtemp(fqJoin(fqTmpdir(),'fq-stage12-native-'));
 const source=fqJoin(fqDir,'source');
 git('worktree','add','--detach',source,fqStage12Sha);
 assert.equal(fqGitExec('git',['-C',source,'rev-parse','HEAD'],{encoding:'utf8'}).trim(),fqStage12Sha);
 fqSource=source;
 return source;
}
test.after(()=>{
 if(!fqDir)return;
 try{if(fqSource)fqGitExec('git',['-C',fqRepo,'worktree','remove','--force',fqSource],{stdio:'ignore'});}
 finally{fqRm(fqDir,{recursive:true,force:true});}
});
async function fqWaitForReads(read,expected){
 const deadline=Date.now()+8000;
 while(read()<expected&&Date.now()<deadline)await new Promise(r=>setTimeout(r,50));
 assert.equal(read(),expected,'exactly the required number of access reads');
}
for(const env of ['production','staging'])test('Stage 12 exact '+env+' access monitor is throttled, hidden-safe and fail-closed',{timeout:120000},async()=>{
 const site=origin+'/freight-quotes-web/'+(env==='staging'?'test/':''),root=resolve(fqExactSource(),env==='staging'?'test':'.');
 const host=env==='staging'?'ibclzdkxiozbzmniiygv.supabase.co':'ooclsrndeygojtofuyte.supabase.co';
 const browser=await chromium.launch({headless:true});
 const context=await browser.newContext({viewport:{width:1366,height:900},serviceWorkers:'block'});
 let accessReads=0,failFirst=true,revoke=false,previewReads=0,healthReads=0;
 const unexpected=[],errors=[],missingExecutable=[];
 const headers={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'GET,POST,OPTIONS'};
 try{
  await context.routeWebSocket('**/*',socket=>socket.close());
  await context.route('**/*',async route=>{
   const req=route.request(),u=new URL(req.url());
   const json=(status,body)=>route.fulfill({status,contentType:'application/json',headers,body:JSON.stringify(body)});
   if(req.method()==='GET'&&u.origin===origin&&u.pathname.startsWith(new URL(site).pathname)){
    const name=decodeURIComponent(u.pathname.slice(new URL(site).pathname.length))||'index.html';
    if(name==='active-runtime-pair.json')return json(200,{environment:env,productionAuthorized:false,fixture:'isolated-browser-no-live-api'});
    const file=resolve(root,name);assert.ok(file.startsWith(root+'/'));
    try{return route.fulfill({status:200,contentType:mime[extname(file)]||'application/octet-stream',body:await readFile(file)});}
    catch{if(/\.(?:m?js|css)$/.test(name))missingExecutable.push(name);return route.fulfill({status:404,body:'not found'});}
   }
   if(u.hostname!==host){if(u.hostname.endsWith('supabase.co'))unexpected.push('WRONG_API_HOST');return route.abort();}
   if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
   // The staging release-status widget has one read-only health probe. Do not
   // manufacture a verified runtime receipt or allow other non-API paths.
   if(env==='staging'&&req.method()==='GET'&&u.pathname==='/functions/v1/freight-api-qa-rc20261110/health'){
    healthReads++;
    return json(200,{ok:false,fixture:'isolated-health-not-release-proof'});
   }
   const apiStart=u.pathname.indexOf('/api/');
   if(apiStart<0){unexpected.push('UNKNOWN_API_PATH');return route.abort();}
   const path=u.pathname.slice(apiStart);
   // Expected application telemetry is acknowledged entirely inside the fixture.
   if(req.method()==='POST'&&path==='/api/site-events')return json(200,{ok:true});
   if(req.method()!=='GET'){unexpected.push('MUTATION_BLOCKED');return route.abort();}
   if(path==='/api/access'){
    accessReads++;
    if(failFirst){failFirst=false;return json(503,{error:'fixture temporary unavailable'});}
    if(revoke&&env==='production')return json(403,{error:'fixture denied'});
    return json(200,{access:{role:'owner',owner:true,login:'qa-fixture',permissions:revoke?['workspace.read']:['workspace.read','requests.manage','documents.read'],scope:'assigned',tasks:[]},users:[],roles:[],profiles:[],roleProfiles:[]});
   }
   if(path==='/api/session')return json(200,{role:'owner',authenticated:true,carrierPolicy:null});
   if(path==='/api/test-cabinets'){previewReads++;return json(200,{environment:env,presets:[],users:[]});}
   if(path==='/api/data')return json(200,{role:'owner',bids:[],answers:[],selections:[],reports:[],approvals:[],notifications:[],requests:[]});
   if(path==='/api/workload')return json(200,{total:0,requests:0,shipments:0,categories:[],counts:{deliveries:0,incidents:0},items:[]});
   return json(200,{ok:true,role:'owner',items:[],tasks:[],users:[],rows:[],rounds:[],responses:[],events:[]});
  });
  const page=await context.newPage();
  page.on('pageerror',e=>errors.push(e.message));
  // Controlled browser visibility and virtual time; the app's original bytes,
  // event handlers, HTTP client and React DOM all execute in real Chromium.
  await page.addInitScript(()=>{window.__fqFixtureHidden=false;Object.defineProperty(document,'hidden',{configurable:true,get:()=>window.__fqFixtureHidden});});
  await page.clock.install();
  await page.goto(site,{waitUntil:'domcontentloaded'});
  await page.locator('.cabinet-sidebar').first().waitFor({state:'visible',timeout:15000});
  assert.equal(accessReads,2,'startup retry is bounded');
  await page.clock.fastForward(20000);
  await page.evaluate(()=>{for(let i=0;i<5;i++){window.dispatchEvent(new Event('focus'));document.dispatchEvent(new Event('visibilitychange'));}});
  await page.waitForTimeout(250);
  assert.equal(accessReads,2,'focus before 60 seconds is coalesced');
  await page.clock.fastForward(45000);
  await fqWaitForReads(()=>accessReads,3);
  await page.waitForTimeout(250);
  assert.ok(await page.locator('.cabinet-sidebar').count(),'unchanged permissions retain access');
  await page.evaluate(()=>{window.__fqFixtureHidden=true;document.dispatchEvent(new Event('visibilitychange'));window.dispatchEvent(new Event('focus'));});
  await page.clock.fastForward(125000);
  await page.waitForTimeout(250);
  assert.equal(accessReads,3,'hidden tab issues no access read');
  revoke=true;
  const beforePreview=previewReads;
  await page.evaluate(()=>{window.__fqFixtureHidden=false;document.dispatchEvent(new Event('visibilitychange'));window.dispatchEvent(new Event('focus'));});
  await fqWaitForReads(()=>accessReads,4);
  await page.locator('#root [role=alert]').filter({hasText:/Права доступа/}).first().waitFor({state:'visible',timeout:15000});
  assert.equal(await page.locator('.cabinet-sidebar').count(),0,'revoked identity/permissions unmount workspace');
  assert.equal(await page.evaluate(()=>window.freightAccess===null),true,'revoked access cleared');
  assert.equal(previewReads,beforePreview,'no new preview read after revoke');
  await page.clock.fastForward(125000);
  await page.waitForTimeout(250);
  assert.equal(accessReads,4,'revoked monitor stops');
  assert.equal(healthReads,env==='staging'?1:0,'only the exact expected staging health read is allowed');
  assert.deepEqual(missingExecutable,[]);
  assert.deepEqual(unexpected,[]);
  assert.deepEqual(errors,[]);
 }finally{await context.close();await browser.close();}
});
