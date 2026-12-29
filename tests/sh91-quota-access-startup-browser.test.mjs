import {readFile} from 'node:fs/promises';
import {extname,join,normalize} from 'node:path';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const source=fileURLToPath(new URL('../',import.meta.url));
const origin='https://quota-qa.invalid';
const types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml'};
const permissions=['workspace.read','requests.manage','reports.read','documents.read'];
const testOptions={timeout:20000};
const defer=()=>{let resolve;const promise=new Promise(done=>{resolve=done;});return {promise,resolve};};
async function open(t,env,{accessStatus=200,sessionRole='owner',holdAccess,hash=''}={}){
 const staging=env==='staging',prefix=staging?'test/':'';
 const browser=await chromium.launch({headless:true});
 t.after(()=>browser.close());
 const context=await browser.newContext({viewport:{width:1440,height:900},serviceWorkers:'block'});
 const page=await context.newPage();
 const api=[];
 await page.route('**/*',async route=>{
  const url=new URL(route.request().url()),method=route.request().method();
  if(url.origin===origin){
   const path=normalize(url.pathname.slice(1).replace(/^(test\/)?$/,(_,directory)=>`${directory||''}index.html`));
   if(path.startsWith('..')||path.startsWith('/'))return route.abort();
   if(path==='test/active-runtime-pair.json')return route.fulfill({status:200,json:{environment:'staging',productionAuthorized:false,fixture:'unattested-local-source'}});
   try {
    return await route.fulfill({body:await readFile(join(source,path)),contentType:types[extname(path)]||'application/octet-stream'});
   }catch{return route.fulfill({status:404,body:'QA asset not present'});}
  }
  if(!['https://ibclzdkxiozbzmniiygv.supabase.co','https://ooclsrndeygojtofuyte.supabase.co'].includes(url.origin))return route.abort();
  const headers={'access-control-allow-origin':origin,'access-control-allow-credentials':'true','access-control-allow-headers':route.request().headers()['access-control-request-headers']||'content-type','access-control-allow-methods':'GET, OPTIONS'};
  if(method==='OPTIONS')return route.fulfill({status:204,headers});
  const path=url.pathname.slice(url.pathname.indexOf('/api/'));
  api.push({path,method});
  if(path==='/api/session')return route.fulfill({status:200,headers,json:{role:sessionRole,authenticated:!!sessionRole}});
  if(path==='/api/access'){
   if(holdAccess){holdAccess.started.resolve();await holdAccess.release.promise;}
   const access={role:'owner',login:'qa-actor',owner:true,permissions,addressedOnly:false};
   try {await route.fulfill({status:accessStatus,headers,json:accessStatus===200?{access}:{error:'Synthetic access forbidden'}});}
   catch(error){if(!holdAccess)throw error;}
   return;
  }
  if(method!=='GET')return route.fulfill({status:403,headers,json:{error:'No business writes in this diagnostic'}});
  return route.fulfill({status:200,headers,json:{environment:env,role:sessionRole,authenticated:!!sessionRole,items:[],tasks:[],users:[],requests:[],bids:[],reports:[],notifications:[],profiles:[],orders:[],rows:[],events:[],total:0}});
 });
 await page.goto(`${origin}/${prefix}${hash}`);
 const cabinet=page.locator('[data-cabinet-role="owner"]');
 const accessCalls=()=>api.filter(row=>row.path==='/api/access').map(row=>row.method);
 return {page,cabinet,api,accessCalls};
}
async function rotate(page,env){
 const key=env==='staging'?'freight-staging-ibclzdkxiozbzmniiygv-session-persistent-v1':'freight-session-persistent-v1';
 await page.evaluate(key=>{
  localStorage.setItem(key,'changed-synthetic-credential');
  window.dispatchEvent(new StorageEvent('storage',{key,storageArea:localStorage,newValue:'changed-synthetic-credential'}));
 },key);
}
async function denied(state){
 await state.page.getByRole('alert').filter({hasText:/доступ/i}).first().waitFor({state:'visible',timeout:8000});
 await noOwner(state);
}
async function noOwner({page,cabinet,accessCalls,api}){
 assert.equal(await cabinet.count(),0);
 assert.equal(await page.locator('.cabinet-sidebar a[href="#create-request"]').count(),0);
 assert.equal(await page.evaluate(()=>window.freightAccess),null);
 assert.deepEqual(accessCalls(),['GET']);
 assert.ok(api.every(row=>row.method==='GET'),JSON.stringify(api));
}
for(const env of ['staging','production']){
 test(`${env}: access 403 denies a still-authenticated Owner session`,testOptions,async t=>{
  await denied(await open(t,env,{accessStatus:403}));
 });
 test(`${env}: anonymous session sees login after access 403`,testOptions,async t=>{
  const state=await open(t,env,{accessStatus:403,sessionRole:null});
  await state.page.locator('input[type="password"]').first().waitFor({state:'visible',timeout:8000});
  await noOwner(state);
 });
 test(`${env}: authorized Owner opens canonical shipment form`,testOptions,async t=>{
  const state=await open(t,env,{hash:'#create-request'});
  await state.cabinet.first().waitFor({state:'visible',timeout:8000});
  await state.page.locator('input[aria-label="Номер заказа *"]').first().waitFor({state:'visible',timeout:8000});
  assert.equal(await state.page.evaluate(()=>window.freightAccess?.role),'owner');
  assert.deepEqual(state.accessCalls(),['GET']);
  assert.ok(state.api.every(row=>row.method==='GET'),JSON.stringify(state.api));
 });
 test(`${env}: credential rotation discards held access success`,testOptions,async t=>{
  const holdAccess={started:defer(),release:defer()};
  t.after(()=>holdAccess.release.resolve());
  const state=await open(t,env,{holdAccess});
  await holdAccess.started.promise;
  await rotate(state.page,env);
  holdAccess.release.resolve();
  await denied(state);
 });
 test(`${env}: credential rotation unmounts active Owner locally`,testOptions,async t=>{
  const state=await open(t,env);
  await state.cabinet.first().waitFor({state:'visible',timeout:8000});
  await rotate(state.page,env);
  await state.cabinet.first().waitFor({state:'detached',timeout:8000});
  await noOwner(state);
 });
}
