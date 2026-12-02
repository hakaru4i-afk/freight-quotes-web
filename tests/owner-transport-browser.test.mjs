import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
// IM-2026-000265: exact candidate script, isolated API fixture.
const html='<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/owner.css"><body><div id="root"><div class="cabinet-app staff-portal" data-cabinet-role="owner"><div class="cabinet-layout"><aside class="cabinet-sidebar"><nav><a href="#overview">Главная</a></nav></aside><div class="cabinet-body"><header class="cabinet-topbar"><div class="bar">Владелец</div></header><main class="cabinet-content"><div class="cabinet-panel" data-section="overview"></div></main></div></div></div></div><script src="/owner.js"></script></body></html>';
const modes=Array.from({length:33},(_,i)=>["ЖД","Ж / Д","铁路"][i%3]).concat(Array(3).fill("Авто"));
const rows=modes.map((transport,i)=>({order_code:"QA-"+i,transport,origin:"Ningbo",destination:"Minsk",cargo_status:"in_transit"}));
rows.push({order_code:"QA-archived",transport:"ЖД",archived:true},{order_code:"QA-completed",transport:"Авто",cargo_status:"completed"});
const api={"/api/workload":{total:0,requests:0,shipments:36,counts:{},items:[]},"/api/registry":{items:[]},"/api/shipments":{items:rows},"/api/service-level?overview=1":{policies:[]},"/api/portal-feedback":{owner:true,items:[]},"/api/portal-feedback?view=notices":{items:[]}};
test("Owner actual candidate dashboard displays 33 rail + 3 road on desktop and mobile",{timeout:60000},async()=>{
 const source=await readFile("test/owner-command-center-20261108.js","utf8");
 const css=await readFile("test/owner-command-center-20261108.css","utf8");
 const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH});
 try{
  for(const viewport of [{width:1440,height:900},{width:390,height:844}]){
   const page=await browser.newPage({viewport});
   const errors=[];page.on("pageerror",error=>errors.push(error.message));
   try{
    await page.route("**/*",async route=>{
     const url=new URL(route.request().url()),key=url.pathname+url.search;
     if(url.hostname!=="owner-fixture.test")return route.abort();
     if(key==="/")return route.fulfill({contentType:"text/html; charset=utf-8",body:html});
     if(key==="/owner.js")return route.fulfill({contentType:"text/javascript; charset=utf-8",body:source});
     if(key==="/owner.css")return route.fulfill({contentType:"text/css; charset=utf-8",body:css});
     if(Object.hasOwn(api,key))return route.fulfill({json:api[key]});
     return route.fulfill({status:404,body:""});
    });
    await page.goto("http://owner-fixture.test/");
    await page.waitForFunction(()=>document.querySelector("#lw-owner-command .lw-cc-donut strong")?.textContent==="36");
    const panel=page.locator("#lw-owner-command .lw-cc-transport");
    const values=await panel.locator(".lw-cc-legend > div").evaluateAll(nodes=>Object.fromEntries(nodes.map(n=>[n.querySelector("span").textContent,n.querySelector("strong").textContent])));
    assert.deepEqual(values,{"Авто":"3","Ж/Д":"33"});
    assert.equal(await panel.locator(".lw-cc-donut strong").textContent(),"36");
    assert.ok(await panel.isVisible());
    assert.deepEqual(errors,[]);
   }finally{await page.close();}
  }
 }finally{await browser.close();}
});
