import test from "node:test";
import assert from "node:assert/strict";
import {chromium} from "playwright";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
const served=process.env.FQ_OWNER_REGISTER_SERVED_LIVE==='STAGING API CHECK';
assert.ok(!process.env.FQ_OWNER_REGISTER_SERVED_LIVE||served,'INVALID_SERVED_MODE');
if(served){
 assert.equal(process.env.GITHUB_EVENT_NAME,'workflow_dispatch');
 assert.equal(process.env.GITHUB_REF,'refs/heads/main');
 assert.equal(process.env.GITHUB_REF_PROTECTED,'true');
 assert.equal(process.env.GITHUB_ACTOR,'hakaru4i-afk');
 assert.equal(process.env.GITHUB_ACTOR_ID,'349383214');
 assert.equal(process.env.GITHUB_TRIGGERING_ACTOR,'hakaru4i-afk');
 assert.equal(process.env.GITHUB_RUN_ATTEMPT,'1');
}
const modules=['lw-public-cooperation-20261108.js','owner-registers-20261111.js','process-editor-20261111.mjs','process-model-graph.mjs','process-model-diff.mjs'];
const root=new URL('../test/',import.meta.url);
const content=name=>readFileSync(new URL(name,root));
const pinned=name=>{const bytes=content(name);return createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex').slice(0,12)};
const fixture=()=>`<!doctype html><html lang="ru"><head><meta charset="UTF-8"></head><body><main id="root"></main>${modules.slice(0,3).map(name=>'<script '+(name.endsWith('.mjs')?'type="module" ':'')+'src="./'+name+'?v='+pinned(name)+'"></script>').join('')}</body></html>`;
const url="https://hakaru4i-afk.github.io/freight-quotes-web/test/";
const api="https://ibclzdkxiozbzmniiygv.supabase.co/functions/v1/freight-api/api/partner-inquiries";
async function localRoute(r,denied,unexpected){
     const u=new URL(r.request().url()),base=new URL(url);
     if(u.origin!==base.origin){unexpected.push(u.origin);return r.abort();}
     if(u.pathname===base.pathname&&r.request().method()==='GET')return r.fulfill({contentType:'text/html; charset=utf-8',body:fixture()});
     if(u.pathname.startsWith(base.pathname)){
      const name=u.pathname.slice(base.pathname.length);
      if(modules.includes(name)&&r.request().method()==='GET'){
       assert.equal(u.searchParams.get('v'),pinned(name),'fixture module cache key');
       return r.fulfill({contentType:'text/javascript; charset=utf-8',body:content(name)});
      }
     }
     if(u.pathname.startsWith('/api/')){
      denied.push({path:u.pathname,method:r.request().method()});
      return r.fulfill({status:403,contentType:'application/json',body:JSON.stringify({ok:false,error:'OWNER_ACCESS_REQUIRED'})});
     }
     if(u.pathname==='/favicon.ico')return r.fulfill({status:204,body:''});
     unexpected.push(u.pathname);return r.abort();
}
test("Offline router fails closed and never reaches a public or Supabase URL",async()=>{
 const denied=[],unexpected=[],operations=[];
 const mock=(url,method='GET')=>({request:()=>({url:()=>url,method:()=>method}),fulfill:async x=>operations.push(['fixture',x.status||200]),abort:async()=>operations.push(['blocked'])});
 await localRoute(mock(url),denied,unexpected);
 await localRoute(mock(new URL(modules[1]+'?v='+pinned(modules[1]),url).href),denied,unexpected);
 await localRoute(mock(new URL('/api/engineering-registers?name=updates',url).href),denied,unexpected);
 await localRoute(mock(api),denied,unexpected);
 await localRoute(mock(new URL('unknown.js',url).href),denied,unexpected);
 assert.deepEqual(operations,[['fixture',200],['fixture',200],['fixture',403],['blocked'],['blocked']]);
 assert.equal(denied.length,1);assert.equal(unexpected.length,2);
});
test("Owner menu DOM integration: six distinct screens and "+(served?"real served behavior":"isolated authorization-denial fixture"),async()=>{
 const browser=await chromium.launch({headless:true,...(!served&&process.env.FQ_LOCAL_CHROMIUM?{executablePath:process.env.FQ_LOCAL_CHROMIUM}:{})});
 try{
  for(const size of [{width:1366,height:768},{width:390,height:844}]){
   const page=await browser.newPage({viewport:size});
   const denied=[],unexpected=[];
   if(served){
    // Retain the explicit protected live diagnostic and exact candidate overrides.
    for(const name of modules)await page.route('**/'+name+'*',r=>r.fulfill({body:content(name),contentType:'text/javascript'}));
   }else{
    // All browser HTTP is intercepted. No route.continue(), requests to actual Pages
    // or Supabase, or external fallbacks. The exact candidate controllers run locally.
    await page.route('**/*',r=>localRoute(r,denied,unexpected));
   }
   const errors=[];page.on("pageerror",e=>errors.push(e.message));
   await page.goto(url+"?page=login&owqa=01112026",{waitUntil:"domcontentloaded",timeout:45000});
   await page.waitForFunction(()=>window.owOwnerRegistersVersion==="OW-REG-20261117-ACCEPTANCE",{timeout:20000});
   await page.evaluate(()=>{
    const fixture=document.createElement("section");fixture.className="cabinet-app staff-portal";fixture.dataset.cabinetRole="owner";
    fixture.innerHTML='<div class="cabinet-layout"><aside class="cabinet-sidebar mobile-open"><nav class="lw-owner-nav">'+
     '<a href="#overview"><span>◉</span>Главная</a><a href="#portal-feedback"><span>✎</span>Центр доработок</a>'+
     '<a href="#help"><span>?</span>Помощь / FAQ</a></nav></aside>'+
     '<main class="cabinet-content"><div class="cabinet-panel" data-section="overview"><div class="overview-welcome">Главная</div></div>'+
     '<section id="portal-feedback-root"></section></main></div>';
    document.getElementById("root").append(fixture);
   });
   // Import the exact existing module URL, including its cache key. Loading the same
   // module under a second URL creates two observers competing for the same editor.
   await page.evaluate(async()=>{
    const script=document.querySelector('script[type="module"][src*="process-editor-20261111.mjs"]');
    if(!script)throw Error('Published editor module is missing');
    await import(script.src);
   });
   const nav=page.locator('.cabinet-app[data-cabinet-role="owner"] [data-ow-register]');
   await page.waitForFunction(()=>document.querySelectorAll('.cabinet-app[data-cabinet-role="owner"] a[data-ow-register]').length===6,{timeout:16000});
   assert.equal(await nav.count(),6,'Three engineering registers plus acceptance, processes and cooperation');
   assert.match(await page.locator('.cabinet-app[data-cabinet-role="owner"] .cabinet-sidebar nav a[href="#help"]').innerText(),/FAQ и инструкции/);
   await page.locator('[data-ow-register="updates"]').click();
   await page.waitForFunction(id=>document.querySelector('#ow-workspace')?.dataset.archiveName===id,'updates');
   await page.locator("#ow-workspace").waitFor({timeout:12000});
   assert.match(await page.locator("#ow-workspace h2").innerText(),/Реестр обновлений/);
   if(!served)await page.locator('#ow-workspace [role="alert"]').waitFor();
   await page.locator('[data-ow-register="remarks"]').click();
   await page.waitForFunction(id=>document.querySelector('#ow-workspace')?.dataset.archiveName===id,'remarks');
   assert.match(await page.locator("#ow-workspace h2").innerText(),/Реестр замечаний/);
   await page.locator('[data-ow-register="developments"]').click();
   await page.waitForFunction(id=>document.querySelector('#ow-workspace')?.dataset.archiveName===id,'developments');
   assert.match(await page.locator("#ow-workspace h2").innerText(),/Реестр разработок/);
   await page.locator('[data-ow-register="acceptance"]').click();
   await page.waitForFunction(()=>document.querySelector('#ow-workspace')?.dataset.archiveName==='acceptance' || document.querySelector('#ow-workspace h2')?.textContent?.includes('Реестр приёмки владельцем'),null,{timeout:12000});
   assert.match(await page.locator('#ow-workspace h2').innerText(),/Реестр приёмки владельцем/);
   await page.locator('[data-ow-register="process"]').click();
   await page.locator('#ow-process-editor').waitFor({timeout:12000});
   assert.equal(await page.locator('#ow-process-frame').count(),0,'Editor replaces the old iframe viewer');
   await page.locator('[data-ow-register="cooperation"]').click();await page.locator('#ow-cooperation-screen').waitFor();
   assert.match(await page.locator('[data-ow-register="cooperation"]').getAttribute("aria-current"),/page/);
   await page.screenshot({path:"ow-registers-"+size.width+".png",fullPage:true});
   assert.deepEqual(errors.filter(e=>!e.includes("NetworkError")),[],"Browser runtime errors");
   if(!served){
    assert.deepEqual(unexpected,[],'no unclassified/external request');
    assert.ok(denied.some(x=>x.path==='/api/engineering-registers'),'exercise registry denial');
    assert.ok(denied.every(x=>x.method==='GET'),'fixture must never mutate');
   }
   await page.close();
  }
  if(served){
   // A real anonymous denial is never replaced by a synthetic PASS.
   const anon=await fetch(api,{signal:AbortSignal.timeout(20000),redirect:'error'});
   assert.ok([401,403].includes(anon.status),"unauthorized partner register is accessible: "+anon.status);
  }
 }finally{await browser.close()}
});
