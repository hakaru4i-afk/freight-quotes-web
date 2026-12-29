import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {extname,resolve,sep} from "node:path";
import {chromium} from "playwright";
const origin="https://owner-command-fixture.invalid";
const base=origin+"/test/";
const stage=resolve("test");
const assetTypes={".html":"text/html",".js":"text/javascript",".mjs":"text/javascript",".css":"text/css",".json":"application/json",".svg":"image/svg+xml",".jpg":"image/jpeg",".png":"image/png",".webp":"image/webp",".woff2":"font/woff2"};
const fixture={
 workload:{total:4,requests:3,shipments:2,counts:{incidents:1,deliveries:0},items:[{label:"Рассмотреть ставку",order_code:"DEMO-ORDER-A",section:"offers",created:"2026-11-08T09:00:00Z"}]},
 registry:{items:[
  {kind:"request",id:"mock-a",order_code:"DEMO-ORDER-A",bitrix_task:"QA-001",protocol:"DEMO-TR-001",summary:"Оборудование",state:"new",published:"2026-11-08T08:00:00Z"},
  {kind:"request",id:"mock-b",order_code:"DEMO-ORDER-B",bitrix_task:"QA-002",protocol:"DEMO-TR-002",summary:"Комплектующие",state:"accepted",published:"2026-11-07T08:00:00Z"},
  {kind:"tender",id:"mock-c",order_code:"DEMO-ORDER-C",bitrix_task:"QA-003",protocol:"DEMO-TN-001",summary:"Тендер",state:"open",published:"2026-11-06T08:00:00Z"}
 ]},
 shipments:{items:[
  {order_code:"DEMO-ORDER-A",origin:"Нинбо",destination:"Минск",carrier_name:"Тестовый перевозчик A",transport:"sea",cargo_status:"in_transit"},
  {order_code:"DEMO-ORDER-B",origin:"Шэньчжэнь",destination:"Минск",carrier_name:"Тестовый перевозчик B",transport:"rail",cargo_status:"in_transit"}
 ]},
 sl:{policies:[{score:91},{score:64},{score:45}]}
};
const routes=["overview","create-request","request-registry","offers","answers","tender-hub","approved-shipments","winner-chats","transport-claims","incident-journal","supplier-orders","content-tasks","management-reports","carrier-service","sla","site-monitor","team","access-levels","portal-feedback","help"];
async function setup(page,role="owner"){
 await page.route("**/*",async route=>{
  const request=route.request(),url=new URL(request.url());
  if(url.origin!==origin||request.method()!=="GET"||!url.pathname.startsWith("/test/"))return route.abort();
  const name=url.pathname.slice("/test/".length)||"index.html";
  const path=resolve(stage,name);
  if(!path.startsWith(stage+sep))return route.abort();
  const contentType=assetTypes[extname(path)];
  if(!contentType)return route.abort();
  try{return await route.fulfill({body:await readFile(path),contentType});}
  catch(error){if(error.code!=="ENOENT")throw error;return route.fulfill({status:404,body:"Fixture asset not found"});}
 });
 await page.goto(base+"?page=login",{waitUntil:"domcontentloaded",timeout:40000});
 await page.waitForFunction(()=>window.lwOwnerCommandVersion==="owner-command-04",null,{timeout:20000});
 const preview=page.locator('.test-cabinets[aria-label="Просмотр кабинетов владельцем"]');
 await preview.waitFor({state:"attached",timeout:8000});
 assert.equal(await page.locator(".test-cabinets").count(),1,"The actual Stage login mounts one role preview");
 await page.evaluate(({fixture,routes,role})=>{
  const titles={overview:"Рабочий стол","create-request":"Новая заявка","request-registry":"Мои заявки",offers:"Рассмотрение ставок",answers:"Сроки и ответы","tender-hub":"Тендеры","approved-shipments":"Исполнение перевозок","winner-chats":"Чаты с перевозчиками","transport-claims":"Претензии и акты","incident-journal":"Инциденты","supplier-orders":"Заказы поставщиков","content-tasks":"Контент-менеджер","management-reports":"Отчёты","carrier-service":"Service Level",sla:"Сроки и SLA","site-monitor":"Мониторинг",team:"Пользователи","access-levels":"Уровни доступа","portal-feedback":"Центр доработок",help:"FAQ и инструкции"};
  const original=window.fetch;
  window.fetch=(input,opts)=>{const name=String(input);
   const data=name.startsWith("/api/workload")?fixture.workload:name.startsWith("/api/registry")?fixture.registry:name.startsWith("/api/shipments")?fixture.shipments:name.startsWith("/api/service-level?overview=1")?fixture.sl:null;
   return data?Promise.resolve(new Response(JSON.stringify(data),{status:200,headers:{"Content-Type":"application/json"}})):original(input,opts);
  };
  const preview=document.querySelector('.test-cabinets[aria-label="Просмотр кабинетов владельцем"]');
  const fixtureRoot=document.getElementById("root")||document.body;
  for(const existing of [...fixtureRoot.children])if(!existing.contains(preview))existing.style.display="none";
  // Remove anonymous-login banners from this isolated visual fixture; they are not Owner UI.
  for(const sibling of [...document.body.children])if(sibling!==fixtureRoot&&!["SCRIPT","STYLE"].includes(sibling.tagName))sibling.style.display="none";
  const app=document.createElement("div");app.className="cabinet-app staff-portal";app.setAttribute("data-cabinet-role",role);
  app.innerHTML='<div class="cabinet-layout"><aside class="cabinet-sidebar"><a class="cabinet-brand" href="#overview"><span>↗</span><div>Маршрут</div></a><div class="cabinet-role">Кабинет владельца</div><nav>'+routes.map(id=>'<a href="#'+id+'"><span>◇</span>'+(titles[id]||id)+'</a>').join("")+'</nav></aside><div class="cabinet-body"><header class="cabinet-topbar"><div class="bar"><div><small>Кабинет владельца</small><h1>Моя нагрузка</h1></div></div><div class="bar"><span class="cabinet-online"><i></i>Кабинет работает</span><button class="btn secondary" type="button">Выйти</button></div></header><main class="cabinet-content"><div class="cabinet-panel" data-section="overview"><section class="overview-welcome"><h2>Старый экран</h2></section></div></main></div></div>';
  app.querySelector(".cabinet-content").insertAdjacentHTML("beforeend", '<section class="cabinet-panel" data-section="request-registry" hidden><div class="card"><h2>Реестр заявок</h2><label>Номер заказа <input placeholder="Номер заказа" value="DEMO-ORDER-A"></label><small class="field-help">Подсказка: используйте номер заказа из документов поставщика.</small></div></section>');
  fixtureRoot.append(app);
 },{fixture,routes,role});
}
async function assertRolePanel(page){
 const trigger=page.locator(".lw-cc-role-trigger");
 const panel=page.locator("#lw-cc-role-panel.test-cabinets");
 assert.equal(await page.locator(".test-cabinets").count(),1,"The Owner shell reuses the actual Stage preview");
 assert.equal(await panel.count(),1);
 assert.equal(await trigger.getAttribute("aria-controls"),"lw-cc-role-panel");
 assert.equal(await trigger.getAttribute("aria-expanded"),"false");
 assert.equal(await panel.isVisible(),false,"Role panel must be collapsed initially");
 await trigger.click();
 assert.equal(await trigger.getAttribute("aria-expanded"),"true");
 assert.equal(await panel.isVisible(),true,"Role panel should open");
 await page.keyboard.press("Escape");
 assert.equal(await trigger.getAttribute("aria-expanded"),"false");
 assert.equal(await panel.isVisible(),false,"Escape closes role panel");
}
test("approved Owner dashboard with real-API mock only and responsive visuals",{timeout:240000},async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  for(const size of [{width:2048,height:1050},{width:1440,height:900},{width:390,height:844}]){
   const page=await browser.newPage({viewport:size,serviceWorkers:"block"});const errors=[];page.on("pageerror",e=>errors.push(e.message));
   try{
    await setup(page);
    await page.waitForFunction(()=>document.querySelector("#lw-owner-command .lw-cc-kpi-info strong")?.textContent==="3",{timeout:18000});
    const detail=await page.evaluate(()=>{
     const $=s=>document.querySelector(s);
     const dashboard=$("#lw-owner-command");
     return {
      exists:!!dashboard,visible:!!dashboard&&getComputedStyle(dashboard).display!=="none",
      values:[...dashboard.querySelectorAll(".lw-cc-kpi-info strong")].map(n=>n.textContent.trim()),
      sl:dashboard.querySelector(".lw-cc-sl-donut strong")?.textContent,
      high:dashboard.querySelector(".lw-cc-sl-stat")?.textContent,
      route:dashboard.querySelector(".lw-cc-route-list")?.textContent,
      table:dashboard.querySelector("table")?.textContent,
      sidebar:!!document.querySelector(".lw-owner-nav"),
      shellLeft:document.querySelector('.cabinet-layout')?.getBoundingClientRect().left,
      shellWidth:document.querySelector('.cabinet-layout')?.getBoundingClientRect().width,
      roleHidden:getComputedStyle($("#lw-cc-role-panel")).display==="none",
      roleTrigger:!!document.querySelector(".lw-cc-role-trigger"),
      overflow:document.documentElement.scrollWidth-window.innerWidth,
      oldHidden:getComputedStyle($(".overview-welcome")).display==="none",
      hero:dashboard.querySelector(".lw-cc-hero")?.getBoundingClientRect().height,
      heroPhoto:getComputedStyle(dashboard.querySelector(".lw-cc-hero-image")).backgroundImage,
      planePhoto:getComputedStyle(dashboard.querySelector(".lw-cc-hero-image"),"::after").backgroundImage,
      dashboardWidth:dashboard.getBoundingClientRect().width,
      availableWidth:(()=>{const c=$(".cabinet-content"),style=getComputedStyle(c);return c.getBoundingClientRect().width-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight)})(),
      links:[...dashboard.querySelectorAll("a[href]")].map(x=>x.getAttribute("href"))
     };
    });
    assert.deepEqual(detail.values,["3","4","1","2","1"],"KPI must reflect actual fixture response");
    assert.equal(detail.sl,"67%","SL average from real scores");
    assert.match(detail.high,/76–100%/);
    assert.match(detail.route,/Нинбо/);
    assert.match(detail.table,/DEMO-ORDER-A/);
    // Group label is implemented with ::before. When its anchor becomes the
    // active route, the global navigation active-marker must NOT paint a long
    // cyan vertical stroke through the "01 · Заявки и ставки" heading.
    const group = await page.locator('.lw-owner-nav a[href="#create-request"]').evaluate(el=>{
      el.setAttribute("aria-current","page");
      const style=getComputedStyle(el,"::before");
      const height=style.height, bottom=style.bottom;
      return {height,bottom,backgroundImage:style.backgroundImage,
        backgroundColor:style.backgroundColor,content:style.content};
    });
    // Browsers report the USED pixel value for bottom:auto on absolutely positioned pseudos.\n    // The regression is actual paint/geometry, so test its size and transparent background.
    assert.equal(group.backgroundImage,"none","Owner group heading inherited the active-marker gradient");
    assert.equal(group.backgroundColor,"rgba(0, 0, 0, 0)","Owner group heading inherited the active-marker background");
    assert.ok(group.height==="auto" || (Number.isFinite(parseFloat(group.height)) && parseFloat(group.height)<24),"Owner group label created a long cyan strip: "+JSON.stringify(group));
    assert.match(group.content,/Заявки и ставки/);
    assert.equal(detail.sidebar,true);
    assert.equal(detail.oldHidden,true);
    assert.ok(Math.abs(detail.shellLeft)<=2,"Unexpected left layout gutter: "+JSON.stringify(detail));
    assert.ok(Math.abs(detail.shellWidth-size.width)<=8,"Main shell not full-bleed: "+JSON.stringify(detail));
    assert.equal(detail.roleHidden,true,"Large role preview must be collapsed by default");
    assert.equal(detail.roleTrigger,true,"Role preview must be reachable from topbar");
    await assertRolePanel(page);
    assert.ok(detail.hero>=(size.width<=760?160:190));
    assert.match(detail.heroPhoto,/lw-approved-freight-20261108\.jpg/);
    assert.match(detail.planePhoto,/lw-approved-plane-20261108\.jpg/);
    assert.ok(detail.dashboardWidth >= detail.availableWidth-4, "Dashboard still has the 1750px centered cap: "+JSON.stringify(detail));
    assert.ok(detail.overflow<=8,"No horizontal page overflow: "+JSON.stringify(detail));
    assert.ok(detail.links.includes("#carrier-service"));
    await page.locator('[data-lw-cc-tab="shipments"]').click();
    assert.match(await page.locator("#lw-owner-command table").innerText(),/Тестовый перевозчик A/);
    await page.locator('[data-lw-cc-tab="tenders"]').click();
    assert.match(await page.locator("#lw-owner-command table").innerText(),/DEMO-TN-001/);
    assert.deepEqual(errors,[]);
    await page.evaluate(()=>window.scrollTo(0,0));
    await page.screenshot({path:"owner-command-center-"+size.width+".png",fullPage:true});
    // The Owner shell (dark background, full width, role picker) must survive leaving Overview.
    await page.evaluate(()=>{
      document.querySelector('.cabinet-panel[data-section="overview"]').hidden=true;
      document.querySelector('.cabinet-panel[data-section="request-registry"]').hidden=false;
      window.dispatchEvent(new Event("hashchange"));
    });
    await page.waitForFunction(()=>document.querySelector('.cabinet-app[data-cabinet-role="owner"]')?.classList.contains("lw-cc-active") && document.body.classList.contains("lw-cc-owner-view"));
    const section=await page.evaluate(()=>{
      const cab=document.querySelector('.cabinet-app[data-cabinet-role="owner"]');
      const card=document.querySelector('.cabinet-panel[data-section="request-registry"] .card');
      const page=document.querySelector(".cabinet-layout");
      return {background:getComputedStyle(cab).backgroundColor,surface:getComputedStyle(cab).getPropertyValue("--pr-surface").trim(),
        text:getComputedStyle(card).color,hint:getComputedStyle(card.querySelector(".field-help")).color,roleButton:!!document.querySelector(".lw-cc-role-trigger"),
        roleHidden:getComputedStyle(document.querySelector("#lw-cc-role-panel")).display==="none",
        shellWidth:page.getBoundingClientRect().width,left:page.getBoundingClientRect().left};
    });
    assert.equal(section.surface,"#102a45", "Owner workspace sections must share the approved dark palette");
    assert.equal(section.text,"rgb(233, 243, 255)", "Owner forms must remain readable on dark cards");
    assert.equal(section.hint,"rgb(189, 215, 236)", "Field hints must be legible on dark Owner forms");
    assert.equal(section.roleButton,true,"Role picker must remain in header on other pages");
    assert.equal(section.roleHidden,true,"No persistent role panel/extra strip on other pages");
    assert.ok(Math.abs(section.left)<=2 && Math.abs(section.shellWidth-size.width)<=8,JSON.stringify(section));
    await assertRolePanel(page);
    if(size.width>=1400){await page.evaluate(()=>window.scrollTo(0,0));await page.screenshot({path:"owner-command-center-section-"+size.width+".png",fullPage:true});}
   }finally{await page.close()}
  }
  const page=await browser.newPage({viewport:{width:1180,height:800},serviceWorkers:"block"});
  try{await setup(page,"carrier");await page.waitForTimeout(350);assert.equal(await page.locator("#lw-owner-command").count(),0,"Carrier must not receive Owner view");}
  finally{await page.close()}
 }finally{await browser.close()}
});
