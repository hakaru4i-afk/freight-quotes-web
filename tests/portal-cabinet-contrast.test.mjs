import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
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
const launchOptions={headless:true,executablePath:process.env.CONTRAST_CHROMIUM_PATH};
const reportPrefix=`portal-cabinet-contrast-${auditLanguage}-${auditScheme}`;
const viewports=[{width:1440,height:900},{width:390,height:844}];
// Task #467 is being independently accepted on the v97 runtime without unrelated procurement additions.
// This narrowly keyed profile retains every prior route and all measurement thresholds for that exact build.
// Other candidates retain the original inventory; absent or incomplete source does not select a reduced profile.
const candidateMeta=JSON.parse(readFileSync("test/build-info.json","utf8"));
const historical467=candidateMeta.stagingAssetBuildId==="68777ffe6388790376e6";
// Draft for independent review. This exact SH91-based source keeps the existing
// 26 Owner routes; it does not add procurement RFQ. A matching build marker
// without the trusted checkout identity must fail, as must a changed asset.
const stage12ContrastSource={
 frontendSha:"1f1e84b959ddef51684f522e80f081692888a70b",
 buildId:"1a74e4f6521de611cd29",
 assetManifest:"ed2e756446640f3b685c8fffcb63cddd88de1a1ee020fa83e7bd60378ee1dedf",
 visualManifest:"8735a0bfb04bca7609f18337cf375528566c54c6e7987dd71915eab41835420a",
 files:{
  "test/app.js":"38e8a3641c3799b25ed38c9321ab81d4710c2cf549be13f36167a89bf21c7d08",
  "test/index.html":"51d1b93f278bbaa814875b04d54290a19a638ac80e39c0eb4c80d6ebc32265dc",
  "test/manual/index.html":"1a13852fffd658fe2fb2cccd6370c810203211c313b30ad3a5310acc605c94bc",
  "test/manual-app.js":"562b4548171379bf7101142968414d5b80600fa29a6bf3d8a3925a10eb71f2c5",
  "test/manual-chat.js":"9f79b583fe591697f116450f157323a111f247236b1814f6c6819435c945f20b",
  "test/manual-transport.js":"33002c5bb652cc24ce2f494de7dc5917016bd87fda0e0ccc4ecb67b17dd13d87",
  "app.js":"65689f9b392d775b451bbf445f109cda9118ce811826f12cf29afcebc0dc0628",
  "index.html":"d149522daf72f9e53af35931bcb27ae97cd9246ee4f831008e17bd70e273c6d0",
  "bundle.css":"84f962d65cd6ff349f610e7a96192b87d46c6b791b8342a6b0ab31916f24415b",
  "lw-ved-shared-chat-20261109.js":"df057706ae3256e2b417cf653010166b9bd9b2d46209e05aa298dcab9bed235b",
  "ved-single-workspace-20261108.js":"dfe78639db2d69e9521bcb5bb0c6928c2d2524faae7f71d152b06181e8965163",
  "test/portal-feedback-center-20261107.js":"94f635babc7f9a9054879a8caefd88b07fb8da8255276ee9b9b69e2b474e70b4",
  "offer-scoring.mjs":"c9303b00e3b7bd66de6a374b3e3f4cb93b8767381f293725948e09e61d7f73a6",
  "test/offer-scoring.mjs":"c9303b00e3b7bd66de6a374b3e3f4cb93b8767381f293725948e09e61d7f73a6",
 },
};
// Exact SH91-based quota candidate. It preserves the existing cabinet route
// inventory, Manual Staging assets and legacy scoring contract.
const sh91QuotaContrastSource={
 frontendSha:"fca0c22ea9fa4f630dc72c3e4997a1cba9304e9a",
 tree:"92c0c8b1c39762292488cfe532e35167a0940c37",
 buildId:"c386e762adb6491d66c0",
 assetManifest:"11c7d0446484e5843d5a6ebf074fc203b06e61b5677cf79bcfa156695e168467",
 visualManifest:"8735a0bfb04bca7609f18337cf375528566c54c6e7987dd71915eab41835420a",
 files:{
  "test/build-info.json":"4373450386840dd26f3da609ac489fa88e8470dd2415aa4bb469354ecccab027",
  "test/staging-manifest.json":"3b9650fc9908b49d4c28e2c333d365d16bf9ac3e77f489c8d995374f4e241d2a",
  "test/app.js":"ed0f30d6a1a20380f0bb24df5a49a47f0e498f3c134331d8abb2bdb967db7375",
  "test/index.html":"845858f1e5969e8a3519dae7136ffb90f5d235eaf91d4886ac8f9ba6ed325ee5",
  "test/manual/index.html":"1a13852fffd658fe2fb2cccd6370c810203211c313b30ad3a5310acc605c94bc",
  "test/manual-app.js":"562b4548171379bf7101142968414d5b80600fa29a6bf3d8a3925a10eb71f2c5",
  "test/manual-chat.js":"9f79b583fe591697f116450f157323a111f247236b1814f6c6819435c945f20b",
  "test/manual-transport.js":"33002c5bb652cc24ce2f494de7dc5917016bd87fda0e0ccc4ecb67b17dd13d87",
  "app.js":"b559f4962a2d8b6ba2f88bf9727c4d1f4efb7fbf329d360ec24b1ee649205a42",
  "index.html":"17ca3d09d033b19112a92b9c6e6bba7e8e706aa813fb5d0f7cff403e784be274",
  "bundle.css":"84f962d65cd6ff349f610e7a96192b87d46c6b791b8342a6b0ab31916f24415b",
  "lw-ved-shared-chat-20261109.js":"df057706ae3256e2b417cf653010166b9bd9b2d46209e05aa298dcab9bed235b",
  "test/lw-ved-shared-chat-20261109.js":"1093645ed54b531ac95a09a590478eab9aaca4bfd57fcd0ed4ecf4158f5826ec",
  "ved-single-workspace-20261108.js":"dfe78639db2d69e9521bcb5bb0c6928c2d2524faae7f71d152b06181e8965163",
  "test/ved-single-workspace-20261108.js":"dfe78639db2d69e9521bcb5bb0c6928c2d2524faae7f71d152b06181e8965163",
  "tests/ved-navigation-dom.test.mjs":"8c0a1bcdc7683a7fa702460c23a573e64940b9e05ed3bb305eebda05238c24f0",
  "test/portal-feedback-center-20261107.js":"4416e0a408f2cf66eabb2973e2e61ee966ee3722194025558456c74930f52f96",
  "offer-scoring.mjs":"d9ce418884b1372b1b863752f1e336ff48f90f7b614adbeb5424189d3d92867d",
  "test/offer-scoring.mjs":"d9ce418884b1372b1b863752f1e336ff48f90f7b614adbeb5424189d3d92867d",
 },
};
const stage12Review467=process.env.LOCKED_FRONTEND_SHA===stage12ContrastSource.frontendSha||
 candidateMeta.stagingAssetBuildId===stage12ContrastSource.buildId;
const sh91QuotaReview=process.env.LOCKED_FRONTEND_SHA===sh91QuotaContrastSource.frontendSha||
 candidateMeta.stagingAssetBuildId===sh91QuotaContrastSource.buildId||
 candidateMeta.version===sh91QuotaContrastSource.buildId;
const noRfqInventory=historical467||stage12Review467||sh91QuotaReview;
const scopeProfile=sh91QuotaReview?"sh91-quota-contrast-review":stage12Review467?"stage12-sh91-467-contrast-review":
 historical467?"v97-plus-467-contrast-only":"full-current-route-inventory";
assert.ok(!(sh91QuotaReview&&(stage12Review467||historical467)),"CONTRAST_PROFILE_CONFLICT");
if(historical467){
 const digest=bytes=>createHash("sha256").update(bytes).digest("hex");
 const exactAssets=Object.fromEntries(Object.keys(candidateMeta.currentAssetSha256).sort().map(name=>[name,candidateMeta.currentAssetSha256[name]]));
 assert.equal(candidateMeta.version,"68777ffe6388790376e6","MINIMAL_467_BUILD_ID_MISMATCH");
 assert.equal(digest(JSON.stringify(exactAssets)),"c6d65080966e4daa1538ec6875b0437efd182f71b9e6de4b23fae20223a1cf9d","MINIMAL_467_ASSET_INVENTORY_MISMATCH");
 assert.equal(digest(readFileSync("test/app.js")),"e253d1d7752a1aaf6f1f1c87b4aa473b40d0429607eddc77305a25c3034c3867","MINIMAL_467_APP_MISMATCH");
 for(const [name,sha] of Object.entries(exactAssets))assert.equal(digest(readFileSync("test/"+name)),sha,"MINIMAL_467_ASSET_MISMATCH:"+name);
 assert.equal(digest(readFileSync("test/index.html")),"597dfaf80c120ffef1a181a71ce23c8b2a0e2bee63fb5bfa3c05e182318855d4","MINIMAL_467_INDEX_MISMATCH");
 assert.equal(digest(readFileSync("test/manual/index.html")),"fec850a65cbe02a2c87a876c248f27dee4b7f4f38fcfe775cc9a039cb2d46c23","MINIMAL_467_MANUAL_INDEX_MISMATCH");
 const exactVisuals=Object.fromEntries(Object.keys(candidateMeta.visualAssetSha256).sort().map(name=>[name,candidateMeta.visualAssetSha256[name]]));
 assert.equal(digest(JSON.stringify(exactVisuals)),"8735a0bfb04bca7609f18337cf375528566c54c6e7987dd71915eab41835420a","MINIMAL_467_VISUAL_INVENTORY_MISMATCH");
 for(const [name,sha] of Object.entries(exactVisuals))assert.equal(digest(readFileSync("test/"+name)),sha,"MINIMAL_467_VISUAL_MISMATCH:"+name);
}
if(stage12Review467||sh91QuotaReview){
 const source=sh91QuotaReview?sh91QuotaContrastSource:stage12ContrastSource;
 const scope=sh91QuotaReview?"SH91_QUOTA":"STAGE12_467";
 const digest=bytes=>createHash("sha256").update(bytes).digest("hex");
 assert.equal(process.env.LOCKED_FRONTEND_SHA,source.frontendSha,scope+"_LOCK_MISMATCH");
 assert.equal(execFileSync("git",["rev-parse","HEAD"],{encoding:"utf8"}).trim(),source.frontendSha,scope+"_CHECKOUT_MISMATCH");
 if(source.tree)assert.equal(execFileSync("git",["rev-parse","HEAD^{tree}"],{encoding:"utf8"}).trim(),source.tree,scope+"_TREE_MISMATCH");
 assert.equal(candidateMeta.stagingAssetBuildId,source.buildId,scope+"_BUILD_ID_MISMATCH");
 assert.equal(candidateMeta.version,source.buildId,scope+"_VERSION_MISMATCH");
 for(const [field,expected] of [["currentAssetSha256",source.assetManifest],["visualAssetSha256",source.visualManifest]]){
  const manifest=candidateMeta[field];
  const exact=Object.fromEntries(Object.keys(manifest).sort().map(name=>[name,manifest[name]]));
  assert.equal(digest(JSON.stringify(exact)),expected,scope+"_MANIFEST_MISMATCH:"+field);
  for(const [path,sha] of Object.entries(exact))assert.equal(digest(readFileSync("test/"+path)),sha,scope+"_ASSET_MISMATCH:"+path);
 }
 for(const [path,sha] of Object.entries(source.files))assert.equal(digest(readFileSync(path)),sha,scope+"_SOURCE_MISMATCH:"+path);
 if(sh91QuotaReview){
  // Complete regression validates its exact browser fixture overlay separately.
  // Here bind the original auth regression test in the immutable source tree.
  const committedAuthTest=execFileSync("git",["show","HEAD:tests/sh91-quota-access-startup-browser.test.mjs"]);
  assert.equal(digest(committedAuthTest),"bd44ba1e527605c670a20c8b20c06fb776be05104f340c5ff5f0b3cf0cb622a6","SH91_QUOTA_AUTH_TEST_SOURCE_MISMATCH");
 }
 for(const path of ["app.js","test/app.js"])assert.doesNotMatch(readFileSync(path,"utf8"),/(?:#|\/api\/)procurement-rfq/,scope+"_RFQ_SOURCE_PRESENT:"+path);
}
const exactSourceRfqRequests=[];
if(stage12Review467||sh91QuotaReview)test.after(()=>assert.deepEqual(exactSourceRfqRequests,[],
 sh91QuotaReview?"SH91_QUOTA_RFQ_REQUESTED":"STAGE12_467_RFQ_REQUESTED"));
const menuInventory={
 owner:{count:27,links:["#overview","#management-reports","#procurement-rfq","#supplier-orders","#content-tasks","#create-request","#request-registry","#offers","#answers","#approved-shipments","#winner-chats","#tender-hub","#incident-journal","#carrier-service","#sla","#team","#help","#transport-claims","#access-levels","#site-monitor","#portal-feedback","updates","remarks","developments","acceptance","cooperation","process"]},
 carrier:{count:5,links:["#overview","#carrier-orders","#carrier-offers","#help","#portal-feedback"]},
 logistic:{count:5,links:["#overview","#approved-shipments","#chats","#help","#portal-feedback"]},
 supplier:{count:4},designer:{count:3},content:{count:2},purchasing:{count:5},certification:{count:2},
};
if(noRfqInventory){
 // The reviewed pre-RFQ inventories retain the purchasing feedback/help shell.
 // Every actual route is traversed, measured and required to render.
 menuInventory.owner={count:26,links:menuInventory.owner.links.filter(link=>link!=="#procurement-rfq")};
 menuInventory.supplier={count:3};
 menuInventory.purchasing={count:2};
}
const sh91QuotaButtonLabels={
 ru:{orders:"Мои заказы",tasks:"Мои задачи",feedback:"Предложения",help:"FAQ и инструкции по кабинетам"},
 en:{orders:"My orders",tasks:"My tasks",feedback:"Offers",help:"FAQ & role instructions"},
 zh:{orders:"我的订单",tasks:"我的任务",feedback:"报价",help:"常见问题与岗位说明"},
};
const sh91QuotaButtonRoutes={
 supplier:["orders","feedback","help"],designer:["tasks","feedback","help"],
 content:["feedback","help"],purchasing:["feedback","help"],certification:["feedback","help"],
};

// The hidden-text raster supplies the actual composited background, including
// role gradients and translucent ancestors. Browser CSS supplies text fill,
// size, weight and effective opacity; foreground is blended over the raster.
async function readSamples(page, selectors, viewportOnly=false) {
  const samples=await page.evaluate(({selectors,viewportOnly})=>selectors.map(selector=>{
    const el=document.querySelector(selector.replace(/::placeholder$/, ""));
    if(!el)throw Error("Missing sample "+selector);
    const placeholder=selector.endsWith("::placeholder");
    const value=viewportOnly&&!placeholder&&el.matches("input:not([type=password]),textarea")&&el.value;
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
    const clip=el.getBoundingClientRect();
    let rect=placeholder?clip:range.getBoundingClientRect();
    if(value){
      context.font=style.font;
      const left=clip.left+parseFloat(style.borderLeftWidth)+parseFloat(style.paddingLeft);
      rect={left,right:left+context.measureText(value).width,top:clip.top,bottom:clip.bottom};
    }
    const left=Math.max(0,rect.left,clip.left);
    const right=Math.min(document.documentElement.scrollWidth,rect.right,clip.right);
    const y=(viewportOnly?0:scrollY)+Math.max(0,(Math.max(rect.top,clip.top)+Math.min(rect.bottom,clip.bottom))/2);
    if(right<=left||!clip.height)throw Error("Invisible sample "+selector);
    const textRects=[];
    if(viewportOnly&&!placeholder&&!value){
      const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
      for(let node=walker.nextNode();node;node=walker.nextNode()){
        if(!node.textContent.trim()||!node.parentElement.checkVisibility({visibilityProperty:true,opacityProperty:true}))continue;
        range.selectNodeContents(node);
        textRects.push(...range.getClientRects());
      }
    }
    const points=viewportOnly&&!placeholder&&!value?textRects.flatMap(line=>{
      const l=Math.max(0,line.left,clip.left),r=Math.min(innerWidth,line.right,clip.right);
      const top=Math.max(0,line.top,clip.top),bottom=Math.min(innerHeight,line.bottom,clip.bottom);
      return r>l&&bottom>top?[.15,.5,.85].map(f=>({x:l+(r-l)*f,y:(top+bottom)/2})):[];
    }):[.15,.5,.85].map(f=>({x:left+(right-left)*f+(viewportOnly?0:scrollX),y}));
    if(!points.length)throw Error("No visible text line for "+selector);
    const pointHits=viewportOnly?points.map(({x,y})=>{
      const top=document.elementFromPoint(x,y);
      return {x,y,own:!!top&&(top===el||el.contains(top)),cover:top?.closest("#lw-release-status,#lw-dev-notices")?.id||null,tag:top?.tagName||null,id:top?.id||null};
    }):[];
    return {selector,text:value||el.innerText?.trim().slice(0,140),tag:el.tagName,classes:el.className,rgba,opacity,points,pointHits,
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

const origin="https://contrast-qa.invalid";
const types={html:"text/html",js:"text/javascript",mjs:"text/javascript",css:"text/css",json:"application/json",svg:"image/svg+xml"};

async function serveContrastFixture(page,role,requests,{resetRequests=[],supportFixture,chatFixture}={}) {
 await page.route("**/*",async route=>{
  const url=new URL(route.request().url());
  if((stage12Review467||sh91QuotaReview)&&/\/api\/procurement-rfq(?:\/|$)/.test(url.pathname)){
   exactSourceRfqRequests.push(route.request().method());
   return route.abort();
  }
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
  if(supportFixture&&!role&&url.pathname.endsWith("/api/support-requests")&&route.request().method()==="POST"){
   const {status,json}=await supportFixture(route.request().postDataJSON());
   return route.fulfill({status,headers,json});
  }
  if(chatFixture&&role==="logistic"&&url.pathname.endsWith("/api/chats")){
   const id=url.searchParams.get("id");
   if(route.request().method()!=="GET")return route.fulfill({status:405,headers,json:{error:"Fixture accepts read-only chat requests"}});
   return route.fulfill({status:200,headers,json:chatFixture(id)});
  }
  if(url.pathname.endsWith("/api/password-resets")){
   if(role!=="owner"||route.request().method()!=="GET")return route.fulfill({status:403,headers,json:{error:"Forbidden"}});
   return route.fulfill({status:200,headers,json:{requests:resetRequests}});
  }
  if(url.pathname.endsWith("/api/test-cabinets"))return route.fulfill({status:200,headers,json:{environment:"staging",presets:[],users:[]}});
  if(!role){
   if(url.pathname.endsWith("/api/session"))return route.fulfill({status:200,headers,json:{role:null,authenticated:false,carrierPolicy:null}});
   return route.fulfill({status:403,headers,json:{error:"Forbidden"}});
  }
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
  if(url.pathname.endsWith("/api/procurement-rfq")){
   if(!["owner","purchasing","supplier"].includes(role)||route.request().method()!=="GET")
    return route.fulfill({status:403,headers,json:{error:"Forbidden"}});
   return route.fulfill({status:200,headers,json:{
    rfqs:[{id:"f5802472-fd93-491a-bae6-4c8ae8178a15",title:"RFQ contrast sample",requirements:"QA fixture",supplier_login:"qa-supplier@example.invalid",state:"open"}],
    suppliers:[{email:"qa-supplier@example.invalid",name:"QA supplier"}],
    can_create:role!=="supplier",can_respond:role==="supplier"
   }});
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
  const permissions=role==="owner"?["workspace.read","requests.manage","reports.read","documents.read"]:["workspace.read","requests.read","documents.read"];
  if(role==="logistic")permissions.push("execution.review","chats.read");
  if(role==="logistic"&&chatFixture)permissions.push("chats.write");
  const body={role,owner:role==="owner",events:[],authenticated:true,user:{role},access:{role,owner:role==="owner",permissions,addressedOnly:false},
   carrierPolicy:{blocked:false,level:90},presets:[],users:[],profiles:[],roleProfiles:[],catalog:[{key:"workspace.read",group:"Рабочий кабинет",label:"Чтение кабинета"}],history:[],requests:[],bids:[],answers:[],
   selections:[],reports:[],approvals:[],notifications:[],items:[],tasks:[],orders:[],rows:[],categories:[],messages:[],
   chats:[],awards:[],roles:[],counts:{deliveries:0,incidents:0},total:0};
  return route.fulfill({status:200,headers,json:body});
 });
}

// Run the actual staging bundle in an isolated browser session. All network
// calls are fulfilled locally, including auth, so no staging data is read or changed.
test("staging app role shells with synthetic sessions at both viewports",{timeout:360000},async()=>{
 const browser=await chromium.launch(launchOptions);
 const protocol=[];
 const errors=[];
 try {
  for(const viewport of viewports){
   for(const role of Object.keys(menuInventory)){
    const page=await browser.newPage({viewport,reducedMotion:"reduce",...browserOptions});
    await page.addInitScript(language=>{localStorage.setItem("freight-language",language);},auditLanguage);
    const pageErrors=[];const consoleErrors=[];const requests=[];const httpErrors=[];const failedRequests=[];
    page.on("response",response=>{if(!response.ok()){const url=new URL(response.url());httpErrors.push({method:response.request().method(),path:url.origin+url.pathname,status:response.status()});}});
    page.on("requestfailed",request=>{const url=new URL(request.url());failedRequests.push({method:request.method(),path:url.origin+url.pathname,error:request.failure()?.errorText});});
    page.on("pageerror",error=>pageErrors.push(String(error.stack||error.message).slice(0,800)));
    page.on("console",message=>{if(message.type()==="error")consoleErrors.push(message.text().slice(0,500));});
    try {
     await serveContrastFixture(page,role,requests);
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
     const expected=menuInventory[role];
     assert.ok(entries.length>=expected.count,`Missing ${role} menu entries: expected at least ${expected.count}, got ${entries.length}`);
     const observedLinks=new Set(entries.map(entry=>entry.register||entry.href));
     if(noRfqInventory)assert.ok(!observedLinks.has("#procurement-rfq"),
      sh91QuotaReview?"SH91_QUOTA_UNREVIEWED_RFQ_ROUTE":"MINIMAL_467_UNREVIEWED_ROUTE");
     if(stage12Review467)assert.equal(await page.locator('a[href="#procurement-rfq"]').count(),0,"STAGE12_467_RFQ_LINK_PRESENT");
     if(sh91QuotaReview){
      assert.equal(await page.locator('a[href="#procurement-rfq"]').count(),0,"SH91_QUOTA_RFQ_LINK_PRESENT");
      assert.equal(entries.length,expected.count,"SH91_QUOTA_MENU_COUNT_MISMATCH:"+role);
      if(expected.links){
       assert.deepEqual([...observedLinks].sort(),[...expected.links].sort(),"SH91_QUOTA_MENU_INVENTORY_MISMATCH:"+role);
      }else{
       const labels=sh91QuotaButtonRoutes[role].map(route=>sh91QuotaButtonLabels[auditLanguage][route]);
       assert.deepEqual(entries.map(entry=>entry.label),labels,"SH91_QUOTA_MENU_INVENTORY_MISMATCH:"+role);
      }
     }
     if(stage12Review467&&role==="owner"){
      assert.equal(entries.length,expected.count,"STAGE12_467_OWNER_MENU_COUNT_MISMATCH");
      assert.deepEqual([...observedLinks].sort(),[...expected.links].sort(),"STAGE12_467_OWNER_MENU_INVENTORY_MISMATCH");
     }
     assert.deepEqual((expected.links||[]).filter(link=>!observedLinks.has(link)),[],`Incomplete ${role} route inventory`);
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
      if(role==="owner"&&entry.href==="#procurement-rfq"){
       const rfq=page.locator("section.section[aria-label]").filter({has:page.getByText("RFQ contrast sample",{exact:true})});
       await rfq.locator("form select[required]").waitFor({state:"visible",timeout:8000});
      }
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
     if(noRfqInventory)assert.ok(requests.every(request=>!request.path.endsWith("/api/procurement-rfq")),
      sh91QuotaReview?"SH91_QUOTA_UNREVIEWED_RFQ_API":"MINIMAL_467_UNREVIEWED_API");
     protocol.push({role,viewport,actualRole,samples,sections,overflow,complete:sectionFailures.length===0,sectionFailures});
     if(["owner","logistic"].includes(role))
      await page.screenshot({path:`${reportPrefix}-${role}-${viewport.width}.png`,fullPage:true});
    } catch(error){
     errors.push({role,viewport,error:String(error.message).split("\n")[0],url:page.url(),pageErrors:pageErrors.slice(-8),consoleErrors:consoleErrors.slice(-8),requests:requests.slice(-12),httpErrors,failedRequests,body:(await page.locator("body").innerText().catch(()=>"")).slice(0,500)});
    } finally { await page.close(); }
   }
  }
 } finally {
  await browser.close();
  writeFileSync(`${reportPrefix}-menus.json`,JSON.stringify({scope:"isolated app navigation",scopeProfile,assetBuildId:candidateMeta.stagingAssetBuildId,language:auditLanguage,colorScheme:auditScheme,protocol,errors},null,2));
 }
 const violations=protocol.flatMap(({role,viewport,samples,sections})=>[
  ...samples.filter(sample=>sample.ratio<sample.threshold).map(({text,ratio,threshold})=>({role,width:viewport.width,text,ratio,threshold})),
  ...sections.flatMap(section=>[...section.samples,...section.overlaySamples].filter(sample=>sample.ratio<sample.threshold)
   .map(({text,ratio,threshold})=>({role,width:viewport.width,menu:section.label,text,ratio,threshold}))),
 ]);
 console.log(JSON.stringify({language:auditLanguage,colorScheme:auditScheme,appRoleViewports:protocol.filter(p=>p.complete).length,attemptedRoleViewports:protocol.length,menusVisited:protocol.reduce((n,p)=>n+p.sections.length,0),menuSamples:protocol.reduce((n,p)=>n+p.sections.reduce((m,s)=>m+s.samples.length,0),0),menusWithoutSamples:protocol.flatMap(p=>p.sections.filter(s=>!s.samples.length).map(s=>({role:p.role,width:p.viewport.width,label:s.label}))),errors:errors.length,violations:violations.length}));
 const overflow=protocol.filter(row=>row.overflow>4).map(({role,viewport,overflow})=>({role,viewport,overflow}));
 const menusWithoutSamples=protocol.flatMap(p=>p.sections.filter(s=>!s.samples.length).map(s=>({role:p.role,viewport:p.viewport,menu:s.label})));
 assert.deepEqual({violations,errors,overflow,menusWithoutSamples,roleViewports:protocol.filter(p=>p.complete).length},{violations:[],errors:[],overflow:[],menusWithoutSamples:[],roleViewports:16});
});

async function rasterContrast(page,{x,surface,indicator,fill}) {
 const png=await page.screenshot({scale:"css"});
 return page.evaluate(async({x,surface,indicator,fill,png})=>{
  const image=await createImageBitmap(new Blob([Uint8Array.from(atob(png),char=>char.charCodeAt(0))],{type:"image/png"}));
  const canvas=document.createElement("canvas");
  canvas.width=image.width;canvas.height=image.height;
  const context=canvas.getContext("2d",{willReadFrequently:true});
  context.drawImage(image,0,0);
  const luminance=y=>[...context.getImageData(x,y,1,1).data].slice(0,3)
   .map(value=>value/255).map(value=>value<=.04045?value/12.92:((value+.055)/1.055)**2.4)
   .reduce((sum,value,index)=>sum+value*[.2126,.7152,.0722][index],0);
  const background=luminance(surface);
  const ratio=y=>{
   const foreground=luminance(y);
   return (Math.max(foreground,background)+.05)/(Math.min(foreground,background)+.05);
  };
  return Math.max(ratio(indicator),fill===undefined?0:ratio(fill));
 },{x,surface,indicator,fill,png:png.toString("base64")});
}

// Read the painted outline and the adjacent surface at the actual keyboard focus.
async function readKeyboardOutline(page,control) {
 await control.evaluate(node=>node.scrollIntoView({block:"center",behavior:"instant"}));
 const points=await control.evaluate(node=>{
  const style=getComputedStyle(node),box=node.getBoundingClientRect();
  const width=parseFloat(style.outlineWidth),offset=parseFloat(style.outlineOffset);
  if(!node.matches(":focus-visible")||style.outlineStyle==="none"||width<1)throw Error("Missing keyboard focus outline");
  return {x:Math.floor(box.left+box.width/2),indicator:Math.floor(box.top-offset-width/2),surface:Math.floor(box.top-offset-width-2)};
 });
 return rasterContrast(page,points);
}

async function readControlBoundary(page,control) {
 await control.evaluate(node=>node.scrollIntoView({block:"center",behavior:"instant"}));
 const points=await control.evaluate(node=>{
  const box=node.getBoundingClientRect(),border=parseFloat(getComputedStyle(node).borderTopWidth);
  return {x:Math.floor(box.left+box.width/2),surface:Math.floor(box.top-2),
   indicator:Math.floor(box.top+border/2),fill:Math.floor(box.top+Math.max(3,border+2))};
 });
 return rasterContrast(page,points);
}

test("real Owner password-reset request and form contrast without submission",{timeout:60000},async()=>{
 const browser=await chromium.launch(launchOptions);
 const protocol=[];
 const login="qa-contrast-password-request";
 try {
  for(const viewport of viewports){
   const page=await browser.newPage({viewport,reducedMotion:"reduce",...browserOptions});
   try {
    await page.addInitScript(language=>{localStorage.setItem("freight-language",language);},auditLanguage);
    const requests=[];
    await serveContrastFixture(page,"owner",requests,{resetRequests:[{
     login,name:"QA contrast fixture",source:"requested",requested_at:"2026-12-08T00:00:00.000Z",failed_login_count:0,
    }]});
    await page.goto(origin+"/test/#team");
    const root=page.locator('[data-cabinet-role="owner"] .cabinet-panel[data-section="team"]');
    await root.waitFor({state:"visible",timeout:10000});
    const warning=page.locator('#lw-release-status [data-release-toggle="close"]');
    if(await warning.isVisible())await warning.click();
    const request=root.locator("article.notice").filter({hasText:login});
    await request.waitFor({state:"visible",timeout:8000});
    assert.equal(await request.locator("form").count(),0,"Password controls must start collapsed");
    await request.locator("button").first().click();
    const form=request.locator("form.section");
    await form.waitFor({state:"visible"});
    assert.equal(await form.locator('input[type="password"]').count(),2);
    await form.evaluate(node=>node.setAttribute("data-contrast-reset-form",""));
    const samples=[];
    for(const target of ["p > b","label.field:nth-of-type(1)","label.field:nth-of-type(2)","p.small",'.bar button:not([type="button"])']){
     const selector="[data-contrast-reset-form] "+target;
     await page.locator(selector).scrollIntoViewIfNeeded({timeout:8000});
     samples.push(...await readable(page,[selector],true));
    }
    const fieldBoundaries=[];
    for(const field of await form.locator('input[type="password"]').all()){
     const name=await field.getAttribute("name");
     const ratio=await readControlBoundary(page,field);
     fieldBoundaries.push({name,ratio});
     assert.ok(ratio>=3,`Password field ${name} boundary is ${ratio.toFixed(2)}:1 at width ${viewport.width}`);
    }
    const focusSamples=[];
    for(const control of await form.locator('input[type="password"], .bar > button').all()){
     await page.keyboard.press("Tab");
     const name=await control.evaluate(node=>node.getAttribute("name")||node.textContent.trim());
     const ratio=await readKeyboardOutline(page,control);
     focusSamples.push({name,ratio});
     assert.ok(ratio>=3,`Keyboard focus on ${name} is ${ratio.toFixed(2)}:1 at width ${viewport.width}`);
    }
    await page.keyboard.press("Enter");
    await form.waitFor({state:"detached"});
    await request.locator("button").first().click();
    await form.waitFor({state:"visible"});
    await form.locator('[name="password"]').fill("synthetic-password-a");
    await form.locator('[name="repeat"]').fill("synthetic-password-b");
    await form.locator(".bar button:not([type=button])").click();
    const error=form.locator('[role="alert"]');
    await error.waitFor({state:"visible"});
    await error.evaluate(node=>node.setAttribute("data-contrast-reset-error",""));
    samples.push(...await readable(page,["[data-contrast-reset-error]"],true));
    await form.locator('.bar button[type="button"]').click();
    await form.waitFor({state:"detached"});
    const resetMethods=requests.filter(request=>request.path.endsWith("/api/password-resets")).map(request=>request.method);
    assert.ok(resetMethods.length>0,"The real form must load the seeded password reset request");
    assert.ok(resetMethods.every(method=>method==="GET"),"Viewing the form must issue zero password changes");
    protocol.push({viewport,samples,focusSamples,fieldBoundaries});
   } finally { await page.close(); }
  }
 } finally {
  await browser.close();
  writeFileSync(`${reportPrefix}-password.json`,JSON.stringify({language:auditLanguage,colorScheme:auditScheme,protocol},null,2));
 }
 const violations=protocol.flatMap(({viewport,samples})=>samples.filter(sample=>sample.ratio<sample.threshold)
  .map(({selector,ratio,threshold})=>({width:viewport.width,selector,ratio,threshold})));
 const minimum=Math.min(...protocol.flatMap(({samples})=>samples.map(sample=>sample.ratio)));
 const minimumFocus=Math.min(...protocol.flatMap(({focusSamples})=>focusSamples.map(sample=>sample.ratio)));
 console.log(JSON.stringify({language:auditLanguage,colorScheme:auditScheme,resetViewports:protocol.length,minimumResetContrast:minimum,minimumFocusContrast:minimumFocus,violations:violations.length}));
 assert.deepEqual(violations,[],"The actual password reset form fails WCAG AA text contrast");
});

test("anonymous public entry and Support dialog contrast",{timeout:60000},async()=>{
 // Native address autofill requires newer full Chromium. The pinned CI shell
 // measures the populated field as part of the same contrast assertions.
 const nativeAutofill=process.env.CONTRAST_NATIVE_ADDRESS_AUTOFILL==="1";
 const browser=await chromium.launch(nativeAutofill?{...launchOptions,channel:"chromium"}:launchOptions);
 const protocol=[];
 const supportTitle={ru:"Поддержка",en:"Support",zh:"支持"}[auditLanguage];
 try {
  for(const viewport of viewports){
   const page=await browser.newPage({viewport,reducedMotion:"reduce",...browserOptions});
   try {
    await page.addInitScript(language=>{localStorage.setItem("freight-language",language);},auditLanguage);
    const requests=[];
    const submissions=[];
    let firstReply;
    const failedReply=new Promise(resolve=>{firstReply=resolve;});
    await serveContrastFixture(page,null,requests,{supportFixture:async body=>{
     submissions.push(body);
     if(submissions.length===1){
      await failedReply;
      return {status:503,json:{ok:false}};
     }
     return {status:200,json:{ok:true,reference:"QA-CONTRAST"}};
    }});
    await page.goto(origin+"/test/");
    const support=page.getByRole("button",{name:supportTitle,exact:true});
    await support.waitFor({state:"visible",timeout:10000});
    const warning=page.locator('#lw-release-status [data-release-toggle="close"]');
    if(await warning.isVisible())await warning.click();
    await support.evaluate(button=>button.setAttribute("data-contrast-public-support",""));
    await support.scrollIntoViewIfNeeded({timeout:8000});
    const samples=await readable(page,["[data-contrast-public-support]"],true);
    const controlBoundaries=[];
    for(const input of await page.locator('.cycle-login .auth-card input:visible').all()){
     const name=await input.getAttribute("type");
     const ratio=await readControlBoundary(page,input);
     controlBoundaries.push({section:"login",name,ratio});
    }
    assert.ok(controlBoundaries.filter(({section})=>section==="login").length>=2,"Public sign-in fields must be measured");
    const roleTabs=page.locator('.cycle-role-tabs [role="tab"]');
    assert.equal(await roleTabs.count(),2,"Expected both public partner routes");
    for(const [index,tab] of (await roleTabs.all()).entries()){
     await tab.evaluate(button=>button.setAttribute("data-contrast-public-tab",""));
     await tab.scrollIntoViewIfNeeded({timeout:8000});
     await page.mouse.move(0,0);
     samples.push(...await readable(page,["[data-contrast-public-tab]"],true));
     await tab.hover();
     assert.equal(await tab.evaluate(button=>button.matches(":hover")),true);
     samples.push(...await readable(page,["[data-contrast-public-tab]"],true));
     await tab.click();
     assert.equal(await tab.getAttribute("aria-selected"),"true");
     assert.equal(await roleTabs.nth(1-index).getAttribute("aria-selected"),"false");
     await page.mouse.move(0,0);
     samples.push(...await readable(page,["[data-contrast-public-tab]"],true));
     await tab.evaluate(button=>button.removeAttribute("data-contrast-public-tab"));
    }
    await support.click();
    const dialog=page.locator("dialog.public-support[open]");
    await dialog.waitFor({state:"visible",timeout:8000});
    assert.equal(await dialog.locator("#public-support-form").count(),1);
    const fields=await dialog.locator("h2,label,button").evaluateAll(nodes=>nodes.filter(node=>{
     return node.checkVisibility({visibilityProperty:true})&&node.innerText.trim();
    }).map((node,index)=>{
     node.setAttribute("data-contrast-support-dialog",index);
     return `[data-contrast-support-dialog="${index}"]`;
    }));
    assert.ok(fields.length>=4,"Support coverage requires a heading and form controls");
    for(const field of fields){
     await page.locator(field).scrollIntoViewIfNeeded({timeout:8000});
     samples.push(...await readable(page,[field],true));
    }
    const form=dialog.locator("#public-support-form");
    for(const input of await form.locator('input:not([type=checkbox]):not(.support-trap),textarea').all()){
     controlBoundaries.push({section:"support",name:await input.getAttribute("name"),ratio:await readControlBoundary(page,input)});
    }
    assert.ok(requests.every(({method})=>method==="GET"),"Viewing public Support must never submit data");
    const nameSelector='dialog.public-support input[name="name"]';
    const name=page.locator(nameSelector);
    if(nativeAutofill){
     const devtools=await page.context().newCDPSession(page);
     try{
      await devtools.send("Autofill.enable");
      await name.click();
      const {root}=await devtools.send("DOM.getDocument");
      const {nodeId}=await devtools.send("DOM.querySelector",{nodeId:root.nodeId,selector:nameSelector});
      const {node}=await devtools.send("DOM.describeNode",{nodeId});
      const {frameTree}=await devtools.send("Page.getFrameTree");
      await devtools.send("Autofill.trigger",{fieldId:node.backendNodeId,frameId:frameTree.frame.id,address:{fields:[
       {name:"NAME_FIRST",value:"QA"},{name:"NAME_LAST",value:"Contrast Fixture"},{name:"NAME_FULL",value:"QA Contrast Fixture"},
      ]}});
      await page.locator(`${nameSelector}:autofill`).waitFor({state:"visible"});
     }finally{await devtools.detach();}
    }else await name.fill("QA Contrast Fixture");
    assert.equal(await name.inputValue(),"QA Contrast Fixture");
    await name.scrollIntoViewIfNeeded();
    samples.push(...await readable(page,[nameSelector],true));
    await form.locator('[name="contact"]').fill("qa-contrast@example.invalid");
    await form.locator('[name="subject"]').fill("Synthetic contrast request");
    for(const field of ["contact","subject"]){
     const selector=`dialog.public-support input[name="${field}"]`;
     await page.locator(selector).scrollIntoViewIfNeeded();
     samples.push(...await readable(page,[selector],true));
    }
    await form.locator('[name="message"]').fill("This request is intercepted locally by the contrast test.");
    await form.locator('[name="consent"]').check();
    const send=form.locator('[type="submit"]');
    await send.click();
    try{
     await send.waitFor({state:"visible"});
     assert.equal(await send.isDisabled(),true,"A pending synthetic response must hold the disabled state");
    }finally{firstReply();}
    const error="dialog.public-support .support-result.support-error";
    await page.locator(error).waitFor({state:"visible"});
    samples.push(...await readable(page,[error],true));
    await send.click();
    const success="dialog.public-support .support-result.support-success";
    await page.locator(success).waitFor({state:"visible"});
    samples.push(...await readable(page,[success],true));
    assert.equal(submissions.length,2);
    assert.equal(submissions[0].requestId,submissions[1].requestId,"Retry must retain the synthetic submission identity");
    assert.deepEqual(requests.filter(({method})=>method!=="GET").map(({method,path})=>[method,path.split("/api/")[1]]),
     [["POST","support-requests"],["POST","support-requests"]]);
    await dialog.locator(".support-close").click();
    await dialog.waitFor({state:"hidden"});
    assert.equal(await support.evaluate(button=>document.activeElement===button),true,"Dialog dismissal restores keyboard focus");
    protocol.push({viewport,samples,controlBoundaries,nativeAutofill});
    assert.deepEqual(controlBoundaries.filter(({ratio})=>ratio<3),[],"Field boundaries need 3:1 against the surrounding surface");
   } finally { await page.close(); }
  }
 } finally {
  await browser.close();
  writeFileSync(`${reportPrefix}-public.json`,JSON.stringify({language:auditLanguage,colorScheme:auditScheme,protocol},null,2));
 }
 const violations=protocol.flatMap(({viewport,samples})=>samples.filter(sample=>sample.ratio<sample.threshold)
  .map(({selector,ratio,threshold})=>({width:viewport.width,selector,ratio,threshold})));
 assert.deepEqual(violations,[],"The public entry or Support dialog fails WCAG AA text contrast");
});

test("VED chat states use readable messages and real composer controls",{timeout:60000},async()=>{
 const browser=await chromium.launch(launchOptions);
 const protocol=[];
 const orders=[
  {id:"qa-chat-write",order_code:"QA-WRITE",source_kind:"request",writable:true,carrier_name:"QA carrier",unread:2},
  {id:"qa-chat-read",order_code:"QA-READ",source_kind:"request",writable:false,carrier_name:"QA carrier"},
 ];
 const messageTime="2026-12-08T10:24:00.000Z";
 const messages=[
  {sender_id:"carrier",sender_name:"QA carrier",body:"Incoming synthetic message",created:messageTime,
   files:[{id:"qa-fixture-document",name:"QA fixture document.pdf"}]},
  {sender_id:"qa-ved",sender_name:"QA VED",body:"Outgoing synthetic message",created:messageTime},
 ];
 try{
  for(const viewport of viewports){
   const page=await browser.newPage({viewport,reducedMotion:"reduce",...browserOptions});
   try{
    await page.addInitScript(language=>{localStorage.setItem("freight-language",language);},auditLanguage);
    const requests=[];
    await serveContrastFixture(page,"logistic",requests,{chatFixture:id=>{
     if(!id)return {chats:orders,awards:[]};
     const chat=orders.find(order=>order.id===id);
     assert.ok(chat,"Unexpected synthetic VED chat");
     return {chat,writable:chat.writable,messages,viewer:"qa-ved",reason:"Synthetic read-only chat",lastSeq:0};
    }});
    await page.goto(origin+"/test/#chats");
    const warning=page.locator('#lw-release-status [data-release-toggle="close"]');
    if(await warning.isVisible())await warning.click();
    const root=page.locator("#lw-ved-chat-page");
    const composer=root.locator("[data-vc-send]");
    await composer.waitFor({state:"visible",timeout:10000});
    const choice='[data-vc-order="QA-WRITE"]';
    assert.ok(await root.locator(choice+".is-current").isVisible());
    const samples=[];
    for(const target of [choice+" span",choice+" b",".lw-ved-chat-message:not(.mine) p",".lw-ved-chat-message.mine p",
     ".lw-ved-chat-message.mine time",".lw-ved-chat-file","[data-vc-submit]","textarea::placeholder"]){
     const selector="#lw-ved-chat-page "+target;
     await page.locator(selector.replace(/::placeholder$/,"")).scrollIntoViewIfNeeded();
     samples.push(...await readable(page,[selector],true));
    }
    const input=composer.locator("textarea");
    const inputBoundary=await readControlBoundary(page,input);
    await input.fill("Unsent synthetic chat draft");
    samples.push(...await readable(page,["#lw-ved-chat-page textarea"],true));
    await page.keyboard.press("Tab");
    await page.keyboard.press("Shift+Tab");
    const inputFocus=await readKeyboardOutline(page,input);
    await root.locator('[data-vc-order="QA-READ"]').click();
    assert.ok(await root.locator('[data-vc-order="QA-READ"].is-current').isVisible());
    await composer.waitFor({state:"hidden"});
    const readonly="#lw-ved-chat-page [data-vc-access]";
    await page.locator(readonly).scrollIntoViewIfNeeded();
    samples.push(...await readable(page,[readonly],true));
    const chatRequests=requests.filter(({path})=>path.endsWith("/api/chats"));
    assert.ok(chatRequests.length>0,"Must load the real VED chat UI through the fixture");
    assert.ok(chatRequests.every(({method})=>method==="GET"),"Viewing chats and typing an unsent draft must not send chat writes");
    protocol.push({viewport,samples,inputBoundary,inputFocus});
   }finally{await page.close();}
  }
 }finally{
  await browser.close();
  writeFileSync(`${reportPrefix}-ved-chat.json`,JSON.stringify({language:auditLanguage,colorScheme:auditScheme,protocol},null,2));
 }
 const violations=protocol.flatMap(({viewport,samples,inputBoundary,inputFocus})=>[
  ...samples.filter(({ratio,threshold})=>ratio<threshold).map(({selector,ratio,threshold})=>({selector,ratio,threshold})),
  ...(inputBoundary<3?[{selector:"textarea boundary",ratio:inputBoundary,threshold:3}]:[]),
  ...(inputFocus<3?[{selector:"textarea focus",ratio:inputFocus,threshold:3}]:[]),
 ].map(violation=>({...violation,width:viewport.width})));
 assert.deepEqual(violations,[],"The VED message list, composer and read-only status must remain readable");
});
