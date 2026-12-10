import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {join,resolve,extname} from "node:path";
import {chromium} from "playwright";

const root=resolve("test");
const mime={".js":"text/javascript; charset=utf-8",".mjs":"text/javascript; charset=utf-8",".html":"text/html; charset=utf-8",".css":"text/css; charset=utf-8",".json":"application/json"};
function server(){
 return createServer(async(req,res)=>{
  try{
   const url=new URL(req.url,"http://127.0.0.1");
   // The live staging receipt is generated at deployment, not a source asset. A local fixture must stay unattested.
   if(url.pathname==="/test/active-runtime-pair.json"){res.writeHead(200,{"Content-Type":"application/json","Cache-Control":"no-store"});res.end(JSON.stringify({environment:"staging",productionAuthorized:false,fixture:"unattested-local-source"}));return;}
   if(url.pathname==="/favicon.ico"){res.writeHead(204);res.end();return;}
   let p=url.pathname==="/test/"?"/test/index.html":url.pathname;
   if(!p.startsWith("/test/")){res.writeHead(404);res.end();return}
   const file=resolve("."+p);
   if(!file.startsWith(root+"/")){res.writeHead(403);res.end();return}
   const buffer=await readFile(file);
   res.writeHead(200,{"Content-Type":mime[extname(file)]||"application/octet-stream","Cache-Control":"no-store"});
   res.end(buffer);
  }catch{if(!res.headersSent)res.writeHead(404);res.end()}
 });
}
async function fixture(t){
 const srv=server();await new Promise(ok=>srv.listen(0,"127.0.0.1",ok));
 const browser=await chromium.launch({headless:true});
 t.after(async()=>{await browser.close();await new Promise(ok=>srv.close(ok))});
 const page=await browser.newPage({viewport:{width:1366,height:900}});
 const posted=[],errors=[],failedRequests=[];let maintenance=false, pauseOnNextWrite=true; const accepted=[];
 // A synthetic session is local to this intercepted QA origin; no real credentials.
 const token="a".repeat(64),origin="http://127.0.0.1:"+srv.address().port;
 const profile={authenticated:true,role:"owner",login:"qa-maintenance-owner",name:"QA Owner",permissions:["workspace.read","requests.manage","documents.read"]};
 await page.addInitScript(({token,origin})=>{if(location.origin===origin&&window===window.top)localStorage.setItem("freight-staging-ibclzdkxiozbzmniiygv-session-persistent-v1",token);},{token,origin});
 page.on("console",m=>{if(m.type()==="error")errors.push("console: "+m.text().slice(0,300)+" "+m.location().url)});
 page.on("requestfailed",r=>failedRequests.push(r.url()+": "+r.failure()?.errorText));
 page.on("pageerror",e=>errors.push(e.message));
 page.on("dialog",d=>d.accept());
 await page.route("https://ibclzdkxiozbzmniiygv.supabase.co/functions/v1/freight-api-qa-rc20261110/**",async(route)=>{
  const req=route.request(),url=new URL(req.url()),path=url.pathname.split("/freight-api-qa-rc20261110")[1]||"";
  const respond=(status,payload)=>route.fulfill({status,contentType:"application/json",body:JSON.stringify(payload),headers:{"Access-Control-Allow-Origin":"*","Access-Control-Expose-Headers":"X-Freight-Maintenance, Retry-After",...(payload.code==="BACKUP_MAINTENANCE"?{"X-Freight-Maintenance":"backup","Retry-After":"15"}:{})}});
  if(req.method()==="OPTIONS")return route.fulfill({status:204,headers:{"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"*","Access-Control-Allow-Methods":"GET,POST,OPTIONS"}});
  if(path==="/api/backup-maintenance")return respond(200,{protocol:"freight-backup-admission-v1",maintenance});
  if(path==="/api/test-cabinets")return respond(200,{environment:"staging",presets:[],users:[]});
  if(path==="/api/session"||path==="/api/access"){
   if(req.headers().authorization!=="Bearer "+token)return respond(401,{authenticated:false,role:null,error:"QA_SESSION_REQUIRED"});
   if(path==="/api/session")return respond(200,profile);
   return respond(200,{...profile,access:{...profile,owner:true},users:[],roles:[],profiles:[],roleProfiles:[]});
  }
  if(path==="/api/data")return respond(200,{role:"owner",bids:[],answers:[],selections:[],reports:[],approvals:[],notifications:[],requests:[]});
  if(path==="/api/documents"&&req.method()==="GET")return respond(200,{files:[],access:"QA-ISOLATED-ONLY"});
  if(path==="/api/workload")return respond(200,{total:0,requests:0,shipments:0,categories:[],counts:{deliveries:0,incidents:0},items:[]});
  if(path.startsWith("/api/requests")&&req.method()==="GET")return respond(200,{request:null});
  if(path==="/api/requests"&&req.method()==="POST"){
   const body=req.postDataJSON();posted.push(body);
   if(pauseOnNextWrite){maintenance=true;pauseOnNextWrite=false;}
   if(maintenance)return respond(503,{code:"BACKUP_MAINTENANCE",error:"Backup in progress"});
   accepted.push(body);
   if(!body.order||!body.deadline)return respond(400,{error:"QA: missing order/deadline"});
   return respond(200,{ok:true,round:"qa-round-1",recipients:3});
  }
  return respond(200,{ok:true,role:"owner",items:[],tasks:[],users:[],rows:[],rounds:[],responses:[],events:[]});
 });
 await page.goto("http://127.0.0.1:"+srv.address().port+"/test/#create-request",{waitUntil:"domcontentloaded",timeout:30000});
 const order=page.locator('input[aria-label="Номер заказа *"]').first();
 try{await order.waitFor({state:"attached",timeout:9000})}catch(e){
   await page.screenshot({path:"reports/t1-01-page-diagnostic.png",fullPage:true}).catch(()=>{});
   const snapshot=(await page.locator("body").innerText().catch(()=>"(no body)")).slice(0,1500);
   throw Error("Owner form absent. URL="+page.url()+" BODY="+snapshot+" JSERRORS="+JSON.stringify(errors.slice(0,5))+" REQFAIL="+JSON.stringify(failedRequests.slice(0,5))+" ORIGINAL="+e.message.slice(0,220));
 }
 if(!await order.isVisible()){
  const nav=page.locator('.cabinet-sidebar nav a[href="#create-request"]').first();
  if(await nav.count())await nav.evaluate(el=>el.click());
  else await page.evaluate(()=>{location.hash="#create-request";window.dispatchEvent(new HashChangeEvent("hashchange"))});
 }
 try{await order.waitFor({state:"visible",timeout:4500})}catch(e){
   const state=await page.evaluate(()=>({
     hash:location.hash,
     nav:[...document.querySelectorAll('.cabinet-sidebar nav a')].map(x=>({href:x.getAttribute('href'),current:x.getAttribute('aria-current')})).filter(x=>x.href==="#create-request"),
     panels:[...document.querySelectorAll('.cabinet-panel[data-section="create-request"]')].map(x=>({hidden:x.hidden,display:getComputedStyle(x).display,outer:x.outerHTML.slice(0,280)})),
     body:(document.body?.innerText||"").slice(0,550)
   }));
   await page.screenshot({path:"reports/t1-01-hidden-form.png",fullPage:true}).catch(()=>{});
   throw Error("Owner form hidden after sidebar click. STATE="+JSON.stringify(state)+" ERRORS="+JSON.stringify(errors.slice(0,5))+" ORIGINAL="+e.message.slice(0,150));
 }
 return {page,posted,errors,order,accepted,endMaintenance(){maintenance=false;}};
}
const input=(page,label)=>{
 const root=page.locator(".cabinet-panel[data-section='create-request']");
 const selectors={
  "Краткое описание":'input[placeholder^="Что перевозим"]',
  "Контакт отправителя":'input[placeholder^="Имя, телефон"]',
  "Пункт погрузки":'input[placeholder^="Страна, город, адрес склада"]',
  "Вес брутто, кг":'input[placeholder^="Например, 1250"]',
  "Конечная точка прибытия":'input[placeholder^="Страна, город, адрес доставки"]',
  "Условия перевозки · Incoterms":'fieldset.request-owner-fields select',
  "Место поставки Incoterms":'fieldset.request-owner-fields input[name="incoterm_place"]',
  "Дата готовности":'fieldset.request-owner-fields input[type=date]',
  "Объём, м³":'input[placeholder^="Например, 8,4"]',
  "Груз":'input[placeholder^="Наименование, упаковка"]',
  "Ставки принимаются до":'fieldset.request-owner-fields input[type=datetime-local]'
 };
 const selector=selectors[label];
 if(!selector)throw Error("T1-01 selector missing for "+label);
 return root.locator(selector).first();
};


// Actual React Owner form, using an isolated simulated API (no live credentials).
test("maintenance: real Owner request form retains draft and requires manual retry",async(t)=>{
 const {page,order,posted,errors,accepted,endMaintenance}=await fixture(t);
 await order.fill("QA-MAINTENANCE-OWNER");
 await page.waitForTimeout(700); // Allow request lookup to settle without hiding the form.
 const summaryField=input(page,"Краткое описание");
 try {
   await summaryField.waitFor({state:"visible",timeout:7000});
 } catch(e) {
   const state=await page.evaluate(()=>({hash:location.hash,body:(document.body?.innerText||"").slice(0,650),
     panel:[...document.querySelectorAll('.cabinet-panel[data-section="create-request"]')].map(p=>({hidden:p.hidden,fieldset:p.querySelector("fieldset.request-owner-fields")?.outerHTML.slice(0,300)})),
     requestFields:[...document.querySelectorAll("fieldset.request-owner-fields input")].map(x=>x.getAttribute("placeholder")).slice(0,12)}));
   await page.screenshot({path:"reports/t1-01-positive-form-not-found.png",fullPage:true}).catch(()=>{});
   throw Error("T1-01 OWNER_FORM_FIELDS_MISSING_AFTER_ORDER "+JSON.stringify({state,jsErrors:errors.slice(-8)}).slice(0,2100));
 }
 // Bitrix multi-task field is exercised separately in T1-05; keep this T1-01 scenario focused on required shipment data.
 await input(page,"Краткое описание").fill("QA isolated form test");
 await input(page,"Контакт отправителя").fill("Test sender");
 await input(page,"Пункт погрузки").fill("Yiwu, China");
 await input(page,"Вес брутто, кг").fill("1250");
 await input(page,"Конечная точка прибытия").fill("Minsk, Belarus");
 await input(page,"Условия перевозки · Incoterms").selectOption("EXW");
 await input(page,"Место поставки Incoterms").fill("Ningbo, China");
 await input(page,"Дата готовности").fill("2027-06-05");
 await input(page,"Объём, м³").fill("12.5");
 await input(page,"Груз").fill("QA packaged cargo");
 await input(page,"Ставки принимаются до").fill("2027-06-15T12:00");
 const publish=page.getByRole("button",{name:"Опубликовать и уведомить перевозчиков"});
 await page.locator("fieldset.request-owner-fields select").nth(1).selectOption("yes");
 assert.equal(await publish.isEnabled(),false,"Dangerous goods yes without details must stay disabled");
 await page.locator('input[placeholder^="UN номер"]').fill("UN3481, Class 9, QA test only");
 // React validates the dependent dangerous-goods field on an asynchronous
 // render. The positive acceptance must wait for the real button to become
 // enabled; timing cannot turn an invalid request into a passing test.
 try {
   await page.waitForFunction(() => {
     const button=[...document.querySelectorAll('button')].find(x=>x.textContent?.trim()==='Опубликовать и уведомить перевозчиков');
     return button&&!button.disabled;
   },null,{timeout:7500});
 } catch (e) {
   throw Error("Complete request did not enable publication after settled validation. "+
     JSON.stringify({errors,unNumber:await page.locator('input[placeholder^="UN номер"]').inputValue(),ready:await publish.isEnabled()}));
 }
 assert.equal(await publish.isEnabled(),true,"Complete request must enable publication");

 const blocked=page.waitForResponse(r=>r.request().method()==="POST"&&new URL(r.url()).pathname.endsWith("/api/requests")&&r.status()===503,{timeout:10000});
 await publish.click();await blocked;
 await page.locator("#freight-backup-maintenance").waitFor({state:"visible",timeout:10000});
 await page.waitForFunction(()=>[...document.querySelectorAll('button')].some(x=>x.textContent?.trim()==='Опубликовать и уведомить перевозчиков'&&!x.disabled),null,{timeout:10000});
 assert.equal(posted.length,1,"blocked action must reach API exactly once");
 assert.equal(accepted.length,0);
 assert.equal(await order.inputValue(),"QA-MAINTENANCE-OWNER");
 assert.equal(await input(page,"Груз").inputValue(),"QA packaged cargo");
 assert.equal(await input(page,"Пункт погрузки").inputValue(),"Yiwu, China");
 assert.equal(await input(page,"Конечная точка прибытия").inputValue(),"Minsk, Belarus");
 assert.equal(await input(page,"Ставки принимаются до").inputValue(),"2027-06-15T12:00");
 endMaintenance();
 await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
 await page.locator("#freight-backup-maintenance").waitFor({state:"detached",timeout:12000});
 assert.equal(posted.length,1,"unlock must not replay");
 const retried=page.waitForResponse(r=>r.request().method()==="POST"&&new URL(r.url()).pathname.endsWith("/api/requests")&&r.status()===200,{timeout:10000});
 await publish.click();await retried;
 assert.equal(posted.length,2);
 assert.equal(accepted.length,1);
 for(const key of ["order","deadline","logistics"])assert.deepEqual(posted[0][key],posted[1][key],"manual retry must preserve "+key);
 assert.deepEqual(errors.filter(x=>!x.includes("503")),[]);
});

test("maintenance: actual Task2 addressed document form retains selected file bytes and does not replay",async(t)=>{
 const modulePath="/test/task2-panel-sidebar-only-20261107.js";
 let maintenance=false, pauseOnNextWrite=true;const writes=[],committed=[];
 const srv=createServer(async(req,res)=>{
  const u=new URL(req.url,"http://127.0.0.1");
  const json=(status,body,headers={})=>{res.writeHead(status,{"Content-Type":"application/json","Cache-Control":"no-store",...headers});res.end(JSON.stringify(body));};
  if(u.pathname==="/test/"){
   res.writeHead(200,{"Content-Type":"text/html;charset=utf-8"});
   res.end('<!doctype html><html lang="ru"><body><div class="cabinet-app"><section class="cabinet-panel" data-section="approved-shipments"></section></div><script src="/test/backup-maintenance-client.js"></script><script src="'+modulePath+'"></script></body></html>');return;
  }
  if(u.pathname==="/api/backup-maintenance")return json(200,{protocol:"freight-backup-admission-v1",maintenance});
  if(u.pathname==="/api/task2"){
   if(req.method==="POST"){
    const chunks=[];for await(const chunk of req)chunks.push(chunk);const body=Buffer.concat(chunks).toString("utf8");writes.push(body);
    if(pauseOnNextWrite){maintenance=true;pauseOnNextWrite=false;}
    if(maintenance)return json(503,{code:"BACKUP_MAINTENANCE",error:"Backup in progress"},{"X-Freight-Maintenance":"backup","Retry-After":"15"});
    committed.push(body);return json(200,{ok:true});
   }
   if(u.searchParams.has("order"))return json(200,{role:"logistic",addressedOnly:true,shipment:{order_code:"QA-MAINT"},state:{status:"in_progress"},tasks:[{id:"task-1",task_type:"ved_request_logistic",status:"open",description:"QA addressed file",assigned_login:"qa"}],docs:[]});
   return json(200,{role:"logistic",addressedOnly:true,viewer:"qa",items:[{order_code:"QA-MAINT",process_status:"in_progress"}]});
  }
  if(["/test/backup-maintenance-client.js",modulePath].includes(u.pathname)){
   res.writeHead(200,{"Content-Type":"text/javascript;charset=utf-8"});res.end(await readFile(resolve("."+u.pathname)));return;
  }
  res.writeHead(u.pathname==="/favicon.ico"?204:404);res.end();
 });
 await new Promise(ok=>srv.listen(0,"127.0.0.1",ok));
 const browser=await chromium.launch({headless:true});
 t.after(async()=>{await browser.close();await new Promise(ok=>srv.close(ok))});
 const page=await browser.newPage({viewport:{width:390,height:844}});
 const pageErrors=[];page.on("pageerror",e=>pageErrors.push(e.message));
 await page.goto("http://127.0.0.1:"+srv.address().port+"/test/");
 const form=page.locator('form[data-t2-form="upload"]');
 const file=form.locator('input[type="file"]');
 await file.setInputFiles({name:"qa-maintenance.txt",mimeType:"text/plain",buffer:Buffer.from("QA original file bytes")});
 await form.locator('button[type="submit"]').click();
 await page.waitForFunction(()=>document.querySelector("#t2-alert")?.textContent.includes("Создаётся резервная копия"),null,{timeout:10000});
 assert.equal(writes.length,1);assert.equal(committed.length,0);
 assert.deepEqual(await file.evaluate(async node=>({name:node.files[0]?.name,text:await node.files[0]?.text()})),{name:"qa-maintenance.txt",text:"QA original file bytes"});
 assert.equal(await form.locator('select[name="taskId"]').inputValue(),"task-1");
 maintenance=false;await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
 await page.locator("#freight-backup-maintenance").waitFor({state:"detached",timeout:12000});
 assert.equal(writes.length,1,"unlock must not replay file upload");
 await form.locator('button[type="submit"]').click();
 await page.waitForFunction(()=>document.querySelector("#t2-alert")?.textContent.includes("Изменения сохранены"),null,{timeout:10000});
 assert.equal(writes.length,2);assert.equal(committed.length,1);assert.match(committed[0],/QA original file bytes/);
 assert.deepEqual(pageErrors,[]);
});

const entryScreenSource=await readFile(new URL('../test/backup-maintenance-client.js',import.meta.url));
test('technical work screen blocks login without losing draft, Escape cannot dismiss, access returns', async t=>{
 let paused=true, submitted=0;
 const server=createServer((q,r)=>{
   r.setHeader('Cache-Control','no-store');
   if(q.url==='/backup-maintenance-client.js'){r.setHeader('Content-Type','text/javascript');return r.end(entryScreenSource);}
   if(q.url==='/api/backup-maintenance'){r.setHeader('Content-Type','application/json');return r.end(JSON.stringify({protocol:'freight-backup-admission-v1',maintenance:paused}));}
   if(q.url==='/api/login'){submitted++; return r.end('{}');}
   r.setHeader('Content-Type','text/html; charset=utf-8');
   r.end('<!doctype html><html lang="ru"><head><meta name="viewport" content="width=device-width, initial-scale=1"><script src="/backup-maintenance-client.js"></script></head><body><main><form onsubmit="event.preventDefault();fetch(\'/api/login\',{method:\'POST\'});"><input aria-label="Логин" value="Сохранённый черновик"><button>Войти</button></form></main></body></html>');
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const browser=await chromium.launch();
 t.after(()=>browser.close());
 const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 await page.goto('http://127.0.0.1:'+server.address().port);
 const dlg=page.getByRole('dialog',{name:'Идут технические работы'});
 await dlg.waitFor({state:'visible'});
 assert.equal(await page.locator('dialog').evaluate(el=>el.matches(':modal')),true);
 await page.keyboard.press('Escape');
 assert.equal(await dlg.isVisible(),true);
 const button=page.locator('button');
 await assert.rejects(button.click({timeout:500}),/Timeout|intercepts pointer/);
 assert.equal(submitted,0);
 assert.equal(await page.locator('input').inputValue(),'Сохранённый черновик');
 paused=false;
 await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
 await dlg.waitFor({state:'detached'});
 assert.equal(await page.locator('input').inputValue(),'Сохранённый черновик');
 const post=page.waitForResponse(r=>r.url().endsWith('/api/login'));
 await page.getByRole('button',{name:'Войти'}).click();await post;
 assert.equal(submitted,1);
});
