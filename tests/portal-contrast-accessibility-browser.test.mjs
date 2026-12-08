import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync,writeFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {chromium} from "playwright";

// Each CI job runs one real browser language and OS color preference.
// Preserve the baseline Russian/light run and its independent assertions.
const auditLanguage=process.env.CONTRAST_LOCALE||"ru";
const auditScheme=process.env.CONTRAST_COLOR_SCHEME||"light";
assert.ok(["ru","en","zh"].includes(auditLanguage),"Unknown contrast locale");
assert.ok(["light","dark"].includes(auditScheme),"Unknown contrast color preference");
const auditDocumentLanguage=auditLanguage==="zh"?"zh-CN":auditLanguage;
const browserOptions={locale:auditDocumentLanguage,colorScheme:auditScheme};

// Match the real cascade, including late role/component styles.
const entry=readFileSync("test/index.html","utf8");
const files=[...entry.matchAll(/<link\s+rel="stylesheet"\s+href="\.\/([^"?]+)(?:\?[^"]*)?"/g)].map(match=>match[1]);
const css=files.map(file=>readFileSync("test/"+file,"utf8"));
const roles=["owner","carrier","logistic","ved","supplier","designer","content","purchasing","certification"];
const html=(role)=>`<!doctype html><html lang="ru"><meta charset="utf-8"><body>
<div class="cabinet-app ${role==="owner"?"staff-portal lw-cc-active":role==="carrier"?"carrier-portal":"staff-portal"}" data-cabinet-role="${role}">
<div class="cabinet-layout">
  <aside class="cabinet-sidebar mobile-open"><nav class="${role==="owner"?"lw-owner-nav":""}"><a id="nav-item" href="#answers">Контроль ответов</a><a id="nav-current" href="#offers" aria-current="page">Рассмотрение ставок</a></nav></aside>
  <main class="cabinet-content">
    <div class="cabinet-panel" data-section="answers">
      <section class="card">
        <h2>Контроль ответов по заявкам</h2>
        <p class="notice" id="light-notice"><span id="light-notice-copy">Здесь согласуется перевозчик.</span></p>
        <p class="error"><span id="error-copy">Проверьте номер заявки.</span></p>
        <p class="warning"><span id="warning-copy">Проверьте срок.</span></p>
        <label class="field">Название<input id="field" placeholder="Введите название"></label>
        <button class="btn" id="disabled-button" disabled>Публикация недоступна</button>
        <div class="tablewrap"><table><thead><tr><th>ПЕРЕВОЗЧИК</th><th>СТАТУС</th></tr></thead>
          <tbody><tr id="answer-row"><td><span id="answer-cell-text">test.carrier.alpha</span></td>
            <td><span class="badge" id="answer-badge">Допущен к рассмотрению</span></td></tr></tbody>
        </table></div>
      </section>
    </div>
    <div class="cabinet-panel" data-section="offers">
      <section class="card">
       <h2>Рассмотрение ставок</h2>
       <div class="tablewrap"><table><thead><tr><th>ЗАКАЗ / ПОЛУЧЕНО</th><th>ТРАНСПОРТ</th><th>СТАВКА</th></tr></thead>
        <tbody>
         <tr class="offer-row-unavailable"><td><div class="small" id="red-small">Битрикс: 7654</div></td>
          <td><div class="offer-insight"><p id="red-copy">Ставка не допущена или перевозчик заблокирован</p><b class="offer-label offer-label-unavailable" id="red-label">Вне сопоставления</b></div></td>
          <td><button type="button" class="btn secondary" id="red-button">Изменить ставку</button></td></tr>
         <tr class="offer-row-good"><td><div class="small" id="green-small">08.11.2026</div></td>
          <td><div class="offer-insight"><p id="green-copy">Станция отправления: Нинбо</p><b class="offer-label offer-label-good" id="green-label">Выгодно по цене и сроку</b></div></td>
          <td><button type="button" class="btn" id="green-button">Выбрать этот вариант</button></td></tr>
         <tr class="offer-row-review"><td id="amber-cell">Проверить маршрут</td><td colspan="2">Условия доставки</td></tr>
         <tr class="offer-row-alternative"><td id="neutral-cell">Есть выгоднее</td><td colspan="2">Срок</td></tr>
        </tbody>
       </table></div>
      </section>
    </div>
  </main>
</div>
</div></body></html>`;

// The hidden-text raster supplies the actual composited background, including
// role gradients and translucent ancestors. Browser CSS supplies text fill,
// size, weight and effective opacity; foreground is blended over the raster.
async function readSamples(page, selectors, viewportOnly=false) {
  const samples=await page.evaluate(({selectors,viewportOnly})=>selectors.map(selector=>{
    const el=document.querySelector(selector.replace(/::placeholder$/, ""));
    if(!el)throw Error("Missing sample "+selector);
    const placeholder=selector.endsWith("::placeholder");
    const style=getComputedStyle(el,placeholder?"::placeholder":null);
    const canvas=document.createElement("canvas");
    const context=canvas.getContext("2d",{willReadFrequently:true});
    context.fillStyle=style.getPropertyValue("-webkit-text-fill-color")||style.color;
    context.fillRect(0,0,1,1);
    const rgba=[...context.getImageData(0,0,1,1).data];
    let opacity=placeholder?Number(style.opacity):1;
    for(let node=el;node;node=node.parentElement) opacity*=Number(getComputedStyle(node).opacity);
    const range=document.createRange();
    range.selectNodeContents(el);
    const rect=placeholder?el.getBoundingClientRect():range.getBoundingClientRect();
    const clip=el.getBoundingClientRect();
    const left=Math.max(0,rect.left,clip.left);
    const right=Math.min(document.documentElement.scrollWidth,rect.right,clip.right);
    const y=(viewportOnly?0:scrollY)+Math.max(0,(Math.max(rect.top,clip.top)+Math.min(rect.bottom,clip.bottom))/2);
    if(right<=left||!clip.height)throw Error("Invisible sample "+selector);
    const points=viewportOnly&&!placeholder?[...range.getClientRects()].flatMap(line=>{
      const l=Math.max(0,line.left,clip.left),r=Math.min(innerWidth,line.right,clip.right);
      const top=Math.max(0,line.top,clip.top),bottom=Math.min(innerHeight,line.bottom,clip.bottom);
      return r>l&&bottom>top?[.15,.5,.85].map(f=>({x:l+(r-l)*f,y:(top+bottom)/2})):[];
    }):[.15,.5,.85].map(f=>({x:left+(right-left)*f+(viewportOnly?0:scrollX),y}));
    if(!points.length)throw Error("No visible text line for "+selector);
    const pointHits=viewportOnly?points.map(({x,y})=>{
      const top=document.elementFromPoint(x,y);
      return {x,y,own:!!top&&(top===el||el.contains(top)),cover:top?.closest("#lw-release-status,#lw-dev-notices")?.id||null,tag:top?.tagName||null,id:top?.id||null};
    }):[];
    return {selector,text:el.innerText?.trim().slice(0,140),tag:el.tagName,classes:el.className,rgba,opacity,points,pointHits,
      threshold:parseFloat(style.fontSize)>=(Number(style.fontWeight)>=700?18.667:24)?3:4.5};
  }),{selectors,viewportOnly});
  const hide=await page.addStyleTag({content:"@layer lw-audit { *,*::placeholder{-webkit-text-fill-color:transparent!important;text-shadow:none!important} }"});
  let png;
  try { png=await page.screenshot({fullPage:!viewportOnly,scale:"css"}); }
  finally { await hide.evaluate(node=>node.remove()); }
  return page.evaluate(async({samples,png})=>{
    const image=await createImageBitmap(new Blob([Uint8Array.from(atob(png),c=>c.charCodeAt(0))],{type:"image/png"}));
    const canvas=document.createElement("canvas");
    canvas.width=image.width;canvas.height=image.height;
    const ctx=canvas.getContext("2d",{willReadFrequently:true});
    ctx.drawImage(image,0,0);
    const luminance=rgb=>rgb.map(v=>{const s=v/255;return s<=.04045?s/12.92:((s+.055)/1.055)**2.4})
      .reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
    return samples.map(sample=>{
      const alpha=sample.opacity*sample.rgba[3]/255;
      const backgrounds=sample.points.map(({x,y})=>[...ctx.getImageData(Math.floor(x),Math.floor(y),1,1).data].slice(0,3));
      const ratio=Math.min(...backgrounds.map(bg=>{
        const a=luminance(bg),b=luminance(bg.map((v,i)=>v*(1-alpha)+sample.rgba[i]*alpha));
        return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
      }));
      return {...sample,backgrounds,ratio};
    });
  },{samples,png:png.toString("base64")});
}
async function readable(page,selectors,viewportOnly=false) {
 const samples=await readSamples(page,selectors,viewportOnly);
 if(viewportOnly){
  for(let i=0;i<samples.length;i++){
   const first=samples[i];
   if(first.pointHits.every(hit=>hit.own))continue;
   const target=page.locator(first.selector);
   // Measure the original text at a different genuine scroll position.
   // No hidden overlay, CSS override, dropped point or reduced threshold.
   const initialScroll=await target.evaluate(el=>{
    const positions=[];
    for(let n=el.parentElement;n;n=n.parentElement)if(n.scrollHeight>n.clientHeight||n.scrollWidth>n.clientWidth)positions.push([n,n.scrollLeft,n.scrollTop]);
    window.__contrastAuditScroll=positions;
    return [scrollX,scrollY];
   });
   let resolved=false;
   try{
    for(const block of ["center","start","end"]){
     await target.evaluate((el,block)=>el.scrollIntoView({block,inline:"nearest",behavior:"instant"}),block);
     const [retry]=await readSamples(page,[first.selector],true);
     if(retry.pointHits.length>=first.pointHits.length&&retry.pointHits.every(hit=>hit.own)){
      samples[i]=retry;resolved=true;break;
     }
    }
   }finally{
    await page.evaluate(([x,y])=>{for(const [el,left,top] of window.__contrastAuditScroll||[])if(el.isConnected)el.scrollTo({left,top,behavior:"instant"});window.scrollTo({left:x,top:y,behavior:"instant"});delete window.__contrastAuditScroll;},initialScroll);
   }
   assert.ok(resolved,"Text remains occluded: "+JSON.stringify({selector:first.selector,text:first.text,points:first.pointHits}));
  }
 }
 return samples.map(({selector,text,tag,classes,ratio,threshold,rgba,backgrounds,opacity,pointHits})=>({selector,text,tag,classes,ratio,threshold,rgba,backgrounds,opacity,pointHits}));
}

test("shared component palettes / text and background at desktop and mobile",{timeout:180000},async()=>{
 const browser=await chromium.launch({headless:true});
 const protocol=[];
 const layoutFailures=[];
 try{
  for(const viewport of [{width:1440,height:900},{width:390,height:844}]){
   const page=await browser.newPage({viewport,...browserOptions});
   try{
    for(const role of roles){
     await page.goto("about:blank");
     await page.setContent(html(role));
     for(const styles of css)await page.addStyleTag({content:styles});
     // Fixture injects CSS after DOM; real Pages parses linked styles before the DOM.
     // Wait for the legacy nav color transition so sampling checks final contrast.
     await page.evaluate(async()=>{await document.fonts.ready;await Promise.all(document.getAnimations().filter(a=>a.effect?.getTiming().iterations!==Infinity).map(a=>a.finished.catch(()=>{})));});
     const record=async(state,selectors)=>protocol.push({role,viewport,state,samples:await readable(page,selectors)});
     await record("default-selected-disabled",["#light-notice-copy","#nav-item","#nav-current","#error-copy","#warning-copy",
       "#field::placeholder","#disabled-button","#red-small","#red-copy","#red-label","#green-small","#green-copy",
       "#green-label","#amber-cell","#neutral-cell"]);
     for(const selector of ["#red-button","#green-button"]){
      await page.locator(selector).scrollIntoViewIfNeeded();
      await record("button-default",[selector]);
     }
     await page.locator("#nav-item").hover();
     await record("menu-hover",["#nav-item"]);
     await page.locator("#answer-row").hover();
     await record("row-hover",["#answer-cell-text","#answer-badge"]);
     await page.locator("#green-button").hover();
     await record("button-hover",["#green-button"]);
     await page.mouse.down();
     try { await record("button-active",["#green-button"]); } finally { await page.mouse.up(); }
     await page.keyboard.press("Tab");
     await page.locator("#field").focus();
     assert.notEqual(await page.locator("#field").evaluate(el=>getComputedStyle(el).outlineStyle),"none");
     await record("field-focus",["#field::placeholder"]);
     const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
     if(overflow>4) layoutFailures.push({role,viewport,overflow});
     if(role==="owner")await page.screenshot({path:"portal-contrast-"+viewport.width+"-owner.png",fullPage:true});
     if(role==="carrier")await page.screenshot({path:"portal-contrast-"+viewport.width+"-carrier.png",fullPage:true});
    }
   }finally{await page.close();}
  }
  const failures=protocol.flatMap(({role,viewport,state,samples})=>samples.filter(s=>s.ratio<s.threshold).map(s=>({role,width:viewport.width,state,...s})));
  console.log(JSON.stringify({samples:protocol.reduce((n,row)=>n+row.samples.length,0),violations:failures.length,layoutFailures:layoutFailures.length}));
  assert.deepEqual({violations:failures.slice(0,15),layoutFailures},{violations:[],layoutFailures:[]});
 }finally{writeFileSync("portal-contrast-protocol.json",JSON.stringify(protocol,null,2));await browser.close();}
});

// Run the actual staging bundle in an isolated browser session. All network
// calls are fulfilled locally, including auth, so no staging data is read or changed.
test("staging app role shells with synthetic sessions at both viewports",{timeout:360000},async()=>{
 const browser=await chromium.launch({headless:true});
 const protocol=[];
 const errors=[];
 const roles=["owner","carrier","logistic","supplier","designer","content","purchasing","certification"];
 const origin="https://contrast-qa.invalid";
 const types={html:"text/html",js:"text/javascript",mjs:"text/javascript",css:"text/css",json:"application/json",svg:"image/svg+xml"};
 try {
  for(const viewport of [{width:1440,height:900},{width:390,height:844}]){
   for(const role of roles){
    const page=await browser.newPage({viewport,reducedMotion:"reduce",...browserOptions});
    await page.addInitScript(language=>{localStorage.setItem("freight-language",language);},auditLanguage);
    const pageErrors=[];const consoleErrors=[];const requests=[];const httpErrors=[];const failedRequests=[];
    page.on("response",response=>{if(!response.ok()){const url=new URL(response.url());httpErrors.push({method:response.request().method(),path:url.origin+url.pathname,status:response.status()});}});
    page.on("requestfailed",request=>{const url=new URL(request.url());failedRequests.push({method:request.method(),path:url.origin+url.pathname,error:request.failure()?.errorText});});
    page.on("pageerror",error=>pageErrors.push(String(error.stack||error.message).slice(0,800)));
    page.on("console",message=>{if(message.type()==="error")consoleErrors.push(message.text().slice(0,500));});
    try {
     await page.route("**/*",async route=>{
      const url=new URL(route.request().url());
      if(url.origin===origin&&url.pathname.startsWith("/test/")){
       const file=url.pathname==="/test/"?"index.html":url.pathname.slice(6);
       // A source checkout has no deployment receipt. Like task12-role-robots,
       // supply an explicitly UNATTESTED local marker, never a live release proof.
       if(file==="active-runtime-pair.json")return route.fulfill({status:200,json:{environment:"staging",productionAuthorized:false,fixture:"unattested-local-source"}});
       try {
        return await route.fulfill({body:readFileSync("test/"+file),contentType:types[file.split(".").at(-1)]||"application/octet-stream"});
       } catch { return route.fulfill({status:404,body:"Fixture asset unavailable"}); }
      }
      const qaHost=url.origin==="https://ibclzdkxiozbzmniiygv.supabase.co";
      const apiRoot="/functions/v1/freight-api-qa-rc20261110";
      if(qaHost&&url.pathname===apiRoot+"/health"&&route.request().method()==="GET"){
       // Deliberately not a healthy or attested deployment. No live request.
       return route.fulfill({status:200,headers:{"access-control-allow-origin":origin,"access-control-allow-credentials":"true"},json:{ok:false,environment:"staging",fixture:"isolated-browser-no-live-api"}});
      }
      if(!(qaHost&&url.pathname.startsWith(apiRoot+"/api/")))return route.abort();
      const headers={"access-control-allow-origin":origin,"access-control-allow-credentials":"true","access-control-allow-headers":route.request().headers()["access-control-request-headers"]||"content-type"};
      if(route.request().method()==="OPTIONS")return route.fulfill({status:204,headers});
      requests.push({method:route.request().method(),path:url.pathname});
      if(url.pathname.endsWith("/api/test-cabinets"))return route.fulfill({status:200,headers,json:{environment:"staging",presets:[],users:[]}});
      // /api/reports has its own contract (see security-gate-real.e2e.mjs).
      // The generic fixture omitted sources, causing Owner management reports
      // to throw during rendering and abort the remaining navigation traversal.
      if(url.pathname.endsWith("/api/reports")&&route.request().method()==="GET"){
       const allowed=role==="owner";
       if(!allowed)return route.fulfill({status:403,headers,json:{error:"Forbidden"}});
       const report={role,owner:true,viewer:"contrast-owner@example.invalid",asof:"2026-12-08T00:00:00.000Z",users:[],rows:[],sources:[]};
       assert.ok(Array.isArray(report.rows)&&Array.isArray(report.sources),"REPORT_FIXTURE_CONTRACT");
       return route.fulfill({status:200,headers,json:report});
      }
      // Owner Service Level overview is not a generic list. Cd reads both
      // arrays directly; a 200 without rules/policies is a malformed fixture.
      if(url.pathname.endsWith("/api/service-level")&&url.searchParams.get("overview")==="1"&&route.request().method()==="GET"){
       if(role!=="owner")return route.fulfill({status:403,headers,json:{error:"Forbidden"}});
       return route.fulfill({status:200,headers,json:{policies:[],rules:[{kind:"completed_on_time",label:"Выполненная перевозка без нарушений",delta:3}]}});
      }
      // Team native renderer L0 reads members; the Owner overlay also
      // consumes creatableRoles (see owner-team-users-browser.test.mjs).
      if(url.pathname.endsWith("/api/team")&&route.request().method()==="GET"){
       if(role!=="owner")return route.fulfill({status:403,headers,json:{error:"Forbidden"}});
       return route.fulfill({status:200,headers,json:{members:[{email:"qa-content",name:"QA Content",role:"content"}],creatableRoles:["carrier","logistic","supplier","designer","content","purchasing","certification"]}});
      }
      // Explicit contracts for Owner-only data; never represent an API failure as successful empty data.
      if(role==="owner"&&route.request().method()==="GET"){
       if(url.pathname.endsWith("/api/engineering-registers")){
        const name=url.searchParams.get("name"),markdown="Synthetic contrast QA archive "+name;
        const record={register:name,id:"contrast-"+name,sourceTaskKey:"contrast-"+name,title:"Тестовая запись контрастности",description:"Проверка читаемости записи",area:"Документы",roles:["owner"],priority:"P2",status:"awaiting_decision",detectedAt:"2026-12-08",version:"SH-01.30.59 v",responsible:"QA",expected:"Читаемый текст",impact:"Контраст",reason:"QA",verification:"Изолированная фикстура"};
        return route.fulfill({status:200,headers,json:{ok:true,name,markdown,sha256:createHash("sha256").update(markdown).digest("hex"),records:[record],liveRevision:"synthetic-"+name}});
       }
       if(url.pathname.endsWith("/api/owner-register-execution"))return route.fulfill({status:200,headers,json:{ok:true,items:[]}});
       if(url.pathname.endsWith("/api/portal-feedback"))return route.fulfill({status:200,headers,json:{ok:true,owner:true,items:[],events:[],hasMore:false}});
       if(url.pathname.endsWith("/api/partner-inquiries"))return route.fulfill({status:200,headers,json:{ok:true,items:[],nextOffset:null}});
       if(url.pathname.endsWith("/api/process-models")){
        const raw=readFileSync("test/business-process-model.json","utf8");
        return route.fulfill({status:200,headers,json:{approvedModel:JSON.parse(raw),approvedHash:createHash("sha256").update(raw).digest("hex"),revisions:[],nextOffset:null}});
       }
      }
      const body={role,owner:role==="owner",events:[],authenticated:true,user:{role},access:{role,owner:role==="owner",permissions:role==="owner"?["workspace.read","requests.manage","reports.read","documents.read"]:["workspace.read","requests.read","documents.read"]},
       carrierPolicy:{blocked:false,level:90},presets:[],users:[],profiles:[],roleProfiles:[],catalog:[{key:"workspace.read",group:"Рабочий кабинет",label:"Чтение кабинета"}],history:[],requests:[],bids:[],answers:[],
       selections:[],reports:[],approvals:[],notifications:[],items:[],tasks:[],orders:[],rows:[],categories:[],messages:[],
       chats:[],awards:[],roles:[],counts:{deliveries:0,incidents:0},total:0};
      return route.fulfill({status:200,headers,json:body});
     });
     await page.goto(origin+"/test/");
     const shell=page.locator("[data-cabinet-role]");
     await shell.first().waitFor({state:"visible",timeout:8000});
     await page.waitForTimeout(1000);
     const toggle=page.locator(".cabinet-menu-toggle").first();
     if(await toggle.isVisible())await toggle.click();
     const menu=".cabinet-sidebar nav a,.sw-sidebar nav button";
     await page.locator(menu).first().waitFor({state:"visible",timeout:8000});
     const selectors=await page.evaluate(menu=>{
      const nodes=[...document.querySelectorAll(menu)]
       .filter(el=>el.checkVisibility({visibilityProperty:true})&&el.innerText.trim());
      for(const [index,el] of nodes.entries())el.setAttribute("data-contrast-qa",String(index));
      return nodes.map((_,i)=>'[data-contrast-qa="'+i+'"]');
     },menu);
     assert.ok(selectors.length,"role navigation has no visible text");
     const visible=await page.evaluate(selectors=>selectors.filter(selector=>{
      const r=document.querySelector(selector).getBoundingClientRect();
      return r.top>=0&&r.bottom<=innerHeight&&r.left>=0&&r.right<=innerWidth;
     }),selectors);
     const deferred=selectors.filter(selector=>!visible.includes(selector));
     const samples=await readable(page,visible);
     for(const selector of deferred){
      await page.locator(selector).scrollIntoViewIfNeeded();
      samples.push(...await readable(page,[selector]));
     }
     const actualRole=await shell.first().getAttribute("data-cabinet-role");
     assert.equal(actualRole,role,"Wrong synthetic cabinet role");
     assert.equal(await page.locator("html").getAttribute("lang"),auditDocumentLanguage,"Wrong active document language");
     assert.equal(await page.evaluate(scheme=>matchMedia("(prefers-color-scheme: "+scheme+")").matches,auditScheme),true,"Wrong browser color preference");
     const entries=await page.locator(menu).evaluateAll(nodes=>nodes.filter(el=>el.checkVisibility({visibilityProperty:true})&&el.getAttribute("aria-hidden")!=="true"&&el.innerText.trim()).map(el=>({label:el.innerText.trim(),href:el.getAttribute("href"),register:el.dataset.owRegister||null,title:el.getAttribute("title"),aria:el.getAttribute("aria-label"),text:el.textContent.trim()})));
     const sections=[];
     const sectionFailures=[];
     for(const entry of entries){
      const consoleStart=consoleErrors.length,pageStart=pageErrors.length;
      try {
      // Only cabinet navigation, never submit, reset, approve or other business actions.
      const toggle=page.locator(".cabinet-menu-toggle").first();
      if(await toggle.isVisible()&&!(await page.locator(menu).first().isVisible()))await toggle.click();
      const items=page.locator(menu);
      const index=await items.evaluateAll((nodes,entry)=>nodes.findIndex(el=>el.getAttribute("aria-hidden")!=="true"&&(entry.register?el.dataset.owRegister===entry.register:entry.href?el.getAttribute("href")===entry.href:el.getAttribute("href")===null&&(entry.aria?el.getAttribute("aria-label")===entry.aria:entry.title?el.getAttribute("title")===entry.title:el.textContent.trim()===entry.text))),entry);
      assert.ok(index>=0,"Navigation disappeared: "+JSON.stringify(entry)+"; available: "+JSON.stringify(await items.evaluateAll(nodes=>nodes.map(el=>({href:el.getAttribute("href"),label:el.innerText,hidden:el.getAttribute("aria-hidden")})))));
      await items.nth(index).click({timeout:5000});
      await shell.first().waitFor({state:"visible",timeout:8000});
      await page.waitForTimeout(350);
      if(entry.register){
       await page.waitForFunction(name=>new URL(location.href).searchParams.get("ownerView")===name,entry.register);
       const workspace=page.locator("#ow-workspace");
       await workspace.waitFor({state:"visible",timeout:8000});
       if(["remarks","developments","updates","acceptance"].includes(entry.register)){
        await page.locator("#ow-workspace[data-archive-ready='true']").waitFor({timeout:8000});
       }
       if(entry.register==="process")await workspace.locator("svg [data-editor-node]").first().waitFor({timeout:8000});
       if(entry.register==="cooperation")await workspace.locator("#lw-owner-inquiries .lw-owner-list").waitFor({timeout:8000});
      }
      if(await page.locator(".cabinet-sidebar.mobile-open").count()&&await toggle.isVisible())await toggle.click();
      await page.evaluate(async()=>{await document.fonts.ready;await Promise.all(document.getAnimations().filter(a=>a.effect?.getTiming().iterations!==Infinity).map(a=>a.finished.catch(()=>{})));});
      // Fail on the section that actually crashed, not the next menu click.
      assert.deepEqual(pageErrors.slice(pageStart),[],"Uncaught section JavaScript error");
      assert.deepEqual(consoleErrors.slice(consoleStart).filter(message=>/TypeError:|ReferenceError:|RangeError:|SyntaxError:/i.test(message)),[],"Section render error");
      assert.ok(await page.locator(menu).count(),"Cabinet navigation was unmounted");
      const methodology=entry.href==="#offers"&&role==="owner";
      const overlaySamples=[];
      {
       // An unattested local checkout deliberately displays the release warning.
       // Measure the warning, then use the same collapse action as a real user.
       const banner=page.locator("#lw-release-status");
       const close=banner.locator('[data-release-toggle="close"]');
       if(await close.isVisible()){
        const noticeSelectors=await banner.evaluate(root=>{
         const nodes=[...root.querySelectorAll("strong,button,a,.lw-release-version,li,.lw-release-subtitle")].filter(el=>el.checkVisibility({visibilityProperty:true})&&el.innerText.trim());
         nodes.forEach((el,i)=>el.setAttribute("data-notice-contrast-qa",String(i)));
         return nodes.map((_,i)=>'[data-notice-contrast-qa="'+i+'"]');
        });
        assert.ok(noticeSelectors.length,"Visible release warning has no samples");
        overlaySamples.push(...await readable(page,noticeSelectors,true));
        await close.click();
        await banner.locator('[data-release-toggle="open"]').waitFor({state:"visible",timeout:5000});
        overlaySamples.push(...await readable(page,['#lw-release-status [data-release-toggle="open"]'],true));
       }
      }
      const targets=await page.evaluate(methodology=>{
       const panels=[...document.querySelectorAll(".cabinet-panel,.sw-page,#portal-feedback-root,#ow-workspace,[role=region][data-section]")].filter(el=>el.checkVisibility({visibilityProperty:true})&&el.getBoundingClientRect().height>0);
       const nodes=[...new Set(panels.flatMap(panel=>[...panel.querySelectorAll("h1,h2,h3,h4,p,label,legend,small,summary,th,td,button,a,.small,.quiet,.field-help,[data-vc-orders],span,strong,b,div")]))].filter(el=>{
        const r=el.getBoundingClientRect();
        const range=document.createRange();range.selectNodeContents(el);const text=range.getBoundingClientRect();
        return (!methodology||!el.closest(".offer-methodology-table"))&&el.checkVisibility({visibilityProperty:true,opacityProperty:true})&&r.width>0&&r.height>0&&el.innerText.trim()&&![...el.children].some(child=>child.innerText?.trim())&&Math.min(r.right,text.right)>Math.max(0,r.left,text.left)&&Math.min(r.bottom,text.bottom)>Math.max(0,r.top,text.top)&&r.top>=0&&r.bottom<=innerHeight&&r.left>=0&&r.right<=innerWidth&&(()=>{const x=(Math.max(r.left,text.left)+Math.min(r.right,text.right))/2,y=(Math.max(r.top,text.top)+Math.min(r.bottom,text.bottom))/2;const top=document.elementFromPoint(x,y);return top&&(top===el||el.contains(top));})();
       });
       for(const [i,el] of nodes.entries())el.setAttribute("data-section-contrast-qa",String(i));
       return {panels:panels.length,selectors:nodes.map((_,i)=>'[data-section-contrast-qa="'+i+'"]')};
      },methodology);
      const sectionSamples=targets.selectors.length?await readable(page,targets.selectors,true):[];
      if(methodology){
       const cells=page.locator(".offer-methodology-table :is(th,td)");
       await cells.first().waitFor({state:"visible",timeout:8000});
       const count=await cells.count();
       assert.equal(count,24,"All seven methodology rows plus header must be measured");
       for(let i=0;i<count;i++){
        const cell=cells.nth(i);
        await cell.evaluate((el,index)=>{el.setAttribute("data-methodology-contrast-qa",String(index));el.scrollIntoView({block:"center",inline:"nearest",behavior:"instant"});},i);
        const selector='[data-methodology-contrast-qa="'+i+'"]';
        const measured=await readable(page,[selector],true);
        assert.equal(measured.length,1,"Missing methodology cell "+i);
        assert.ok(measured[0].pointHits.length>0&&measured[0].pointHits.every(hit=>hit.own),"Methodology text occluded: "+JSON.stringify({index:i,text:measured[0].text,hits:measured[0].pointHits}));
        sectionSamples.push(...measured);
       }
       assert.equal(sectionSamples.filter(s=>s.selector.startsWith("[data-methodology-contrast-qa")).length,24,"Incomplete methodology sampling");
       await cells.first().evaluate(el=>el.scrollIntoView({block:"start",inline:"nearest",behavior:"instant"}));
       await page.evaluate(()=>document.querySelectorAll("[data-methodology-contrast-qa],[data-notice-contrast-qa]").forEach(el=>{el.removeAttribute("data-methodology-contrast-qa");el.removeAttribute("data-notice-contrast-qa");}));
      }
      sections.push({label:entry.label,href:entry.href,panels:targets.panels,samples:sectionSamples,overlaySamples});
      await page.evaluate(()=>document.querySelectorAll("[data-section-contrast-qa]").forEach(el=>el.removeAttribute("data-section-contrast-qa")));
      } catch(error) {
       const failure={role,viewport,menu:entry.label,href:entry.href,url:page.url(),error:String(error.message).slice(0,1600),consoleErrors:consoleErrors.slice(consoleStart),pageErrors:pageErrors.slice(pageStart),httpErrors:httpErrors.slice(-12),failedRequests:failedRequests.slice(-12)};
       sectionFailures.push(failure);
       errors.push(failure);
       // Collect remaining menus after a fresh isolated shell. A recovery
       // does NOT pass the failed menu or the failed role/viewport.
       await page.goto(origin+"/test/");
       await shell.first().waitFor({state:"visible",timeout:8000});
       await page.waitForTimeout(1000);
      }
     }
     assert.equal(sections.length+sectionFailures.length,entries.length,"Incomplete navigation traversal");
     if(!sectionFailures.length)assert.deepEqual(pageErrors,[],"Uncaught cabinet JavaScript errors");
     const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
     protocol.push({role,viewport,actualRole,samples,sections,overflow,complete:sectionFailures.length===0,sectionFailures});
     if(["owner","carrier","logistic","supplier","content"].includes(role))
      await page.screenshot({path:"portal-contrast-"+viewport.width+"-app-"+role+".png",fullPage:true});
    } catch(error){
     errors.push({role,viewport,error:String(error.message).split("\n")[0],url:page.url(),pageErrors:pageErrors.slice(-8),consoleErrors:consoleErrors.slice(-8),requests:requests.slice(-12),httpErrors,failedRequests,body:(await page.locator("body").innerText().catch(()=>"")).slice(0,500)});
    } finally { await page.close(); }
   }
  }
 } finally {
  await browser.close();
  writeFileSync("portal-contrast-app-protocol.json",JSON.stringify({scope:"isolated app navigation",language:auditLanguage,colorScheme:auditScheme,protocol,errors},null,2));
 }
 const violations=protocol.flatMap(({role,viewport,samples,sections})=>[...samples.filter(s=>s.ratio<s.threshold).map(s=>({role,viewport,...s})),...sections.flatMap(section=>[...section.samples,...(section.overlaySamples||[])].filter(s=>s.ratio<s.threshold).map(s=>({role,viewport,menu:section.label,...s})))]);
 console.log(JSON.stringify({language:auditLanguage,colorScheme:auditScheme,appRoleViewports:protocol.filter(p=>p.complete).length,attemptedRoleViewports:protocol.length,menusVisited:protocol.reduce((n,p)=>n+p.sections.length,0),menuSamples:protocol.reduce((n,p)=>n+p.sections.reduce((m,s)=>m+s.samples.length,0),0),menusWithoutSamples:protocol.flatMap(p=>p.sections.filter(s=>!s.samples.length).map(s=>({role:p.role,width:p.viewport.width,label:s.label}))),errors:errors.length,violations:violations.length}));
 const overflow=protocol.filter(row=>row.overflow>4).map(({role,viewport,overflow})=>({role,viewport,overflow}));
 const menusWithoutSamples=protocol.flatMap(p=>p.sections.filter(s=>!s.samples.length).map(s=>({role:p.role,viewport:p.viewport,menu:s.label})));
 assert.deepEqual({violations,errors,overflow,menusWithoutSamples,roleViewports:protocol.filter(p=>p.complete).length},{violations:[],errors:[],overflow:[],menusWithoutSamples:[],roleViewports:16});
});

/* #467: nested forms must use the palette of their closest surface, not the
   outer cabinet. Exercise the actual password-reset component structure. */
test("nested Owner notice form follows its own surface at desktop and mobile",{timeout:60000},async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  for(const viewport of [{width:1440,height:900},{width:390,height:844}]){
   const page=await browser.newPage({viewport,reducedMotion:"reduce",...browserOptions});
   try{
    await page.setContent(html("owner"));
    for(const styles of css)await page.addStyleTag({content:styles});
    await page.locator(".cabinet-panel").first().evaluate(panel=>{
     const item=document.createElement("article");item.className="notice";
     item.innerHTML='<b>Тестовая запись</b><div><form class="section" id="nested-form"><p><b id="nested-title">Новый пароль</b></p><div class="grid"><label class="field" id="nested-label">Новый пароль<input type="password" name="password"></label><label class="field">Повторите пароль<input type="password" name="repeat"></label></div><p class="small" id="nested-hint">Не менее 12 символов.</p><div class="bar"><button class="btn" type="button">Заменить пароль</button><button class="btn secondary" type="button">Отмена</button></div></form></div>';
     panel.querySelector(".card").append(item);
    });
    const results=await page.evaluate(()=>{
     const form=document.querySelector("#nested-form");
     const rgb=s=>{const m=s.match(/\d+(?:\.\d+)?/g);if(!m||m.length<3)throw Error("Unsupported color "+s);return m.slice(0,3).map(Number)};
     const lum=s=>rgb(s).map(n=>n/255).map(n=>n<=.04045?n/12.92:((n+.055)/1.055)**2.4).reduce((a,n,i)=>a+n*[.2126,.7152,.0722][i],0);
     const bg=getComputedStyle(form).backgroundColor;
     return ["#nested-title","#nested-label","#nested-hint"].map(selector=>{
      const style=getComputedStyle(document.querySelector(selector));
      const fg=style.webkitTextFillColor||style.color;
      const a=lum(fg),b=lum(bg);
      return {selector,fg,bg,ratio:(Math.max(a,b)+.05)/(Math.min(a,b)+.05)};
     });
    });
    for(const sample of results)assert.ok(sample.ratio>=4.5,JSON.stringify({viewport,...sample}));
   }finally{await page.close()}
  }
 }finally{await browser.close()}
});
